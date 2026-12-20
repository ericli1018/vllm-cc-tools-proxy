import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { sendError } from '../src/lib/http.js';
import { forwardSafeguardedMessages } from '../src/services/safeguards-pass-through.js';

// Synthetic transport fixtures. Opaque provider fields are intentionally not
// evidence of an official or complete safeguards classifier schema.
const reviews = [{ type: 'dangerous_tool_use', status: {
  type: 'available', tool_uses: {
    tool_fixture: { type: 'evaluated', outcome: 'not_flagged', provider_extension: { retain: true } },
  },
}, future_review: ['opaque', 7] }];
const event = (name, payload) => `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
const start = event('message_start', { type: 'message_start', message: {
  id: 'msg-fixture', type: 'message', role: 'assistant', model: 'provider-model',
  content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 },
}, future_start: { retain: true } });
const terminal = event('message_delta', { type: 'message_delta', delta: {
  stop_reason: 'tool_use', stop_sequence: null, safeguard_results: reviews, future_delta: { retain: true },
}, usage: { output_tokens: 2 } });
const stop = event('message_stop', { type: 'message_stop', future_stop: ['keep'] });

async function listen(t, handler) {
  const server = http.createServer((req, res) => Promise.resolve(handler(req, res)).catch(error => {
    if (!res.headersSent) sendError(res, error); else res.destroy(error);
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function relay(t, wire) {
  const logs = [];
  const upstream = await listen(t, async (req, res) => {
    for await (const _chunk of req) { /* Drain the fixture request. */ }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(wire);
  });
  const proxy = await listen(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    await forwardSafeguardedMessages(req, res, {
      modelRouting: { enabled: true }, limits: { maxRequestBytes: 1024 * 1024 },
      sseDrainTimeoutMs: 1000,
      vllmBaseTimeouts: { connectTimeoutMs: 1000, headersTimeoutMs: 1000, bodyTimeoutMs: 1000 },
    }, {
      request: JSON.parse(Buffer.concat(chunks)),
      route: { protocol: 'anthropic', url: `${upstream}/v1`, model: 'provider-model', apiKey: '' },
      clientModelAlias: 'client-alias', onEvent: (name, fields) => logs.push({ name, ...fields }),
    });
  });
  const response = await fetch(`${proxy}/v1/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'client-alias', stream: true, max_tokens: 100,
      messages: [{ role: 'user', content: 'Read the test fixture.' }],
      safeguards: [{ type: 'dangerous_tool_use', classifier_context: { fixture: true } }],
    }),
  });
  assert.equal(response.status, 200);
  return { output: await response.text(), logs };
}

for (const [label, malformed] of [
  ['message_stop disguised as ping', event('message_stop', { type: 'ping' })],
  ['message_delta disguised as ping', event('message_delta', {
    type: 'ping', delta: { stop_reason: 'tool_use', safeguard_results: reviews },
  })],
  ['ping disguised as message_stop', event('ping', { type: 'message_stop' })],
  ['vendor event disguised as message_stop', event('future_vendor_event', { type: 'message_stop' })],
  ['nameless event disguised as message_stop', 'data: {"type":"message_stop"}\n\n'],
  ['message_stop without JSON type', event('message_stop', { future_stop: true })],
  ['message_stop with non-string JSON type', event('message_stop', { type: 7 })],
  ['message_stop with unknown JSON type', event('message_stop', { type: 'future_vendor_event' })],
  ['message_delta without data', 'event: message_delta\n\n'],
  ['message_delta with empty data', 'event: message_delta\ndata:\n\n'],
  ['message_stop without data', 'event: message_stop\n\n'],
  ['message_stop with empty data', 'event: message_stop\ndata:\n\n'],
  ['whitespace message_stop without data', 'event:  message_stop  \n\n'],
  ['whitespace message_stop without JSON type', event(' message_stop ', { future_stop: true })],
  ['whitespace message_stop with invalid JSON', 'event:  message_stop  \ndata: not-json\n\n'],
]) {
  test(`V0.29.86 native safeguards rejects ${label} before releasing a completed review`, async t => {
    // Even a subsequent valid stop cannot make the ambiguous event safe.
    const { output, logs } = await relay(t, start + terminal + malformed + stop);
    assert.match(output, /event: error\ndata: .*invalid_upstream_response/);
    assert.doesNotMatch(output, /event: message_delta|event: message_stop|safeguard_results/);
    assert.equal(logs.some(entry => entry.name === 'safeguards_response_observed'), false);
  });
}

test('V0.29.86 native safeguards preserves unknown event data and genuine provider verdicts', async t => {
  const extensions = ': provider-comment\n\n'
    + 'event: future_vendor_event\nid: vendor-id\nretry: 1500\ndata: not-json-vendor-data\n\n'
    + event('future_vendor_event_2', { type: 'future_vendor_payload', extension: { keep: true } })
    + 'event: future_vendor_event_3\n: no-data-vendor-extension\n\n';
  const ping = event('ping', { type: 'ping', provider_extension: { retain: true } });
  const { output, logs } = await relay(t, start + extensions + terminal + ping + stop);
  assert.match(output, /"model":"client-alias"/);
  assert.ok(output.includes(extensions));
  assert.ok(output.includes(ping));
  assert.ok(output.includes(terminal));
  assert.ok(output.endsWith(stop));
  assert.doesNotMatch(output, /event: error/);
  assert.ok(logs.some(entry => entry.name === 'safeguards_response_observed' && entry.results_present));
});

test('V0.29.86 native safeguards rejects an ambiguous terminal event before any final delta', async t => {
  const malformed = event('message_delta', {
    type: 'ping', delta: { stop_reason: 'tool_use', safeguard_results: reviews },
  });
  const { output } = await relay(t, start + malformed + terminal + stop);
  assert.match(output, /event: error/);
  assert.doesNotMatch(output, /event: message_delta|event: message_stop|safeguard_results/);
});
