import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { sendError } from '../src/lib/http.js';
import { hasSafeguardsRequest, forwardSafeguardedMessages } from '../src/services/safeguards-pass-through.js';

const safeguards = [{ type: 'dangerous_tool_use', classifier_context: {
  permission_mode: 'auto', user_identity: 'private-user', rules: ['private-rule'],
  future_context: { value: 'DO_NOT_LOG_CONTEXT' },
}, future_option: { retain: true } }];
const results = [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: {
  toolu_read: { type: 'evaluated', outcome: 'not_flagged', future_verdict: 'opaque' },
  toolu_bash: { type: 'evaluated', outcome: 'flagged', explanation: 'DO_NOT_LOG_EXPLANATION' },
  toolu_web: { type: 'unavailable', reason: 'timeout' },
} }, future_status: { retain: true } }];
const request = (overrides = {}) => ({
  model: 'CLAUDE-Opus-5-5', max_tokens: 1000, stream: false, safeguards: structuredClone(safeguards),
  messages: [{ role: 'user', content: 'Check my project.' }],
  tools: [{ name: 'Bash', input_schema: { type: 'object' } }, { type: 'web_search_20250305', name: 'web_search' }],
  future_request: { preserve: true }, ...overrides,
});
const response = (overrides = {}) => ({
  id: 'msg-original', type: 'message', role: 'assistant', model: 'Actual/Model-Cased',
  content: [
    { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: '/project/Case.txt' } },
    { type: 'tool_use', id: 'toolu_bash', name: 'Bash', input: { command: 'printf "DO_NOT_LOG_INPUT"' } },
    { type: 'tool_use', id: 'toolu_web', name: 'WebSearch', input: { query: '臺灣 UTF8' } },
  ],
  stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 14, output_tokens: 18 },
  safeguard_results: structuredClone(results), future_response: { preserve: true }, ...overrides,
});
const json = (res, value, status = 200, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(value));
};
const event = (type, fields = {}, prefix = '') => `${prefix}event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const parseEvents = wire => wire.split(/\n\n/).filter(Boolean).flatMap(frame => {
  const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
  if (!data) return [];
  try { return [JSON.parse(data)]; } catch { return []; }
});
function wireResponse({ trailer = true, stop = true, result = results, omitResults = false, prefix = '' } = {}) {
  const start = response({ content: [], stop_reason: null }); delete start.safeguard_results;
  return event('message_start', { message: start, future_start: 'keep' }, prefix)
    + ': upstream-heartbeat\n\n'
    + event('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_web', name: 'WebSearch', input: {}, future_tool: true } })
    + event('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"臺灣 UTF8"}' } })
    + event('content_block_stop', { index: 0 })
    + 'event: future_vendor_event\nid: future-id\ndata: not-json-future-payload\n\n'
    + (trailer ? event('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null, ...(omitResults ? {} : { safeguard_results: result }), future_delta: 'keep' }, usage: { output_tokens: 18 } }) : '')
    + (stop ? event('message_stop', { future_stop: 'keep' }) : '');
}
async function listen(t, handler) {
  const server = http.createServer((req, res) => Promise.resolve(handler(req, res)).catch(error => {
    if (!res.headersSent) sendError(res, error); else res.destroy(error);
  }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}
async function setup(t, handler = (_req, res) => json(res, response()), { route = {}, config = {}, alias = 'CLAUDE-Opus-5-5' } = {}) {
  const seen = [], logs = [];
  const backend = await listen(t, async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks)); seen.push({ headers: req.headers, body, url: req.url });
    await handler(req, res, body);
  });
  const settings = {
    modelRouting: { enabled: true }, proxyAuthEnabled: false,
    limits: { maxRequestBytes: 48 * 1024 * 1024 }, sseDrainTimeoutMs: 1000,
    vllmBaseTimeouts: { connectTimeoutMs: 500, headersTimeoutMs: 1000, bodyTimeoutMs: 1000 }, ...config,
  };
  const selected = { url: `${backend}/v1`, protocol: 'anthropic', model: 'Actual/Model-Cased', apiKey: 'route-secret', ...route };
  const proxy = await listen(t, async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    await forwardSafeguardedMessages(req, res, settings, {
      request: JSON.parse(Buffer.concat(chunks)), route: selected,
      path: new URL(req.url, 'http://test.local').pathname,
      clientModelAlias: alias, onEvent: (event, fields) => logs.push({ event, ...fields }),
    });
  });
  const post = (body = request(), endpoint = '/v1/messages?beta=true') => fetch(proxy + endpoint, {
    method: 'POST', headers: {
      'content-type': 'application/json', authorization: 'Bearer caller-secret', 'x-api-key': 'caller-api-secret',
      cookie: 'caller-cookie-secret', 'anthropic-version': '2023-06-01',
      'anthropic-beta': 'dangerous-tool-use-2026-09-03,future-beta-2099-01-01', 'anthropic-workspace-id': 'workspace-preserved',
    }, body: JSON.stringify(body),
  });
  return { seen, logs, post };
}

test('V0.29.85 safeguards detection validates shape without constraining opaque future fields', () => {
  assert.equal(hasSafeguardsRequest({}), false);
  assert.equal(hasSafeguardsRequest({ safeguards: [] }), false);
  assert.equal(hasSafeguardsRequest(request()), true);
  assert.equal(hasSafeguardsRequest({ safeguards: [{ type: 'future_review', unknown: [] }] }), true);
  for (const value of [null, {}, '', 2, [null], ['dangerous_tool_use'], [{}], [{ type: '' }], [{ type: '  ' }], [{ type: 7 }]]) {
    assert.throws(() => hasSafeguardsRequest({ safeguards: value }), error => error.status === 400
      && error.code === 'invalid_safeguards' && /safeguards/.test(error.message));
  }
});

test('V0.29.85 safeguards JSON preserves mixed calls, request context, verdicts and alias casing', async t => {
  const { post, seen, logs } = await setup(t);
  const original = request(), snapshot = structuredClone(original);
  const res = await post(original), result = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(result, { ...response(), model: 'CLAUDE-Opus-5-5' });
  assert.deepEqual(original, snapshot);
  assert.deepEqual(seen[0].body, { ...original, model: 'Actual/Model-Cased' });
  assert.equal(seen[0].url, '/v1/messages?beta=true');
  assert.equal(seen.length, 1, 'no managed tool rounds, model repair or classifier calls');
  assert.equal(seen[0].headers['anthropic-beta'], 'dangerous-tool-use-2026-09-03,future-beta-2099-01-01');
  assert.equal(seen[0].headers['anthropic-version'], '2023-06-01');
  assert.equal(seen[0].headers['anthropic-workspace-id'], 'workspace-preserved');
  assert.equal(seen[0].headers.authorization, 'Bearer route-secret');
  assert.equal(seen[0].headers['x-api-key'], 'route-secret');
  assert.equal(seen[0].headers.cookie, undefined);
  assert.doesNotMatch(JSON.stringify(logs), /DO_NOT_LOG|private-user|private-rule|route-secret|caller-secret|toolu_|classifier_context/);
  assert.ok(logs.some(entry => entry.results_present === true && entry.results_count === 1));
});

for (const value of [undefined, [], [{ type: 'dangerous_tool_use', status: { type: 'unsupported' } }]]) {
  test(`V0.29.85 safeguards JSON ${value === undefined ? 'missing' : value.length ? 'unsupported' : 'empty'} review is never synthesized`, async t => {
    const expected = response();
    if (value === undefined) delete expected.safeguard_results; else expected.safeguard_results = value;
    const { post } = await setup(t, (_req, res) => json(res, expected));
    const res = await post(); assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ...expected, model: 'CLAUDE-Opus-5-5' });
  });
}

test('V0.29.85 safeguards unsupported OpenAI route fails before any backend request', async t => {
  const { post, seen } = await setup(t, undefined, { route: { protocol: 'openai' } });
  const res = await post(); const body = await res.json();
  assert.equal(res.status, 400); assert.equal(body.error.type, 'safeguards_unsupported_protocol');
  assert.match(body.error.message, /safeguards/); assert.equal(seen.length, 0);
});

test('V0.29.85 safeguards malformed request fails before any backend request', async t => {
  const { post, seen } = await setup(t);
  const res = await post(request({ safeguards: null }));
  assert.equal(res.status, 400); assert.equal((await res.json()).error.type, 'invalid_safeguards');
  assert.equal(seen.length, 0);
});

for (const settings of [
  { config: { modelRouting: { enabled: true } }, route: { apiKey: '' }, shouldPass: false },
  { config: { modelRouting: { enabled: false }, proxyAuthEnabled: true }, route: { apiKey: '' }, shouldPass: false },
  { config: { modelRouting: { enabled: false }, proxyAuthEnabled: false }, route: { apiKey: '' }, shouldPass: true },
]) test(`V0.29.85 safeguards credential isolation route=${settings.config.modelRouting.enabled} proxyAuth=${settings.config.proxyAuthEnabled}`, async t => {
  const { post, seen } = await setup(t, undefined, settings);
  assert.equal((await post()).status, 200);
  assert.equal(seen[0].headers.authorization, settings.shouldPass ? 'Bearer caller-secret' : undefined);
  assert.equal(seen[0].headers['x-api-key'], settings.shouldPass ? 'caller-api-secret' : undefined);
});

test('V0.29.85 safeguards errors retain status, opaque body, retry and request identifiers without retrying', async t => {
  const upstreamError = { type: 'error', error: { type: 'invalid_request_error', message: 'safeguards unsupported here', future_error: 9 }, future: ['retain'] };
  const { post, seen } = await setup(t, (_req, res) => json(res, upstreamError, 503, {
    'retry-after': '23', 'x-should-retry': 'false', 'request-id': 'req-safeguards', 'x-request-id': 'alt-request',
  }));
  const res = await post();
  assert.equal(res.status, 503); assert.deepEqual(await res.json(), upstreamError);
  assert.equal(res.headers.get('retry-after'), '23'); assert.equal(res.headers.get('x-should-retry'), 'false');
  assert.equal(res.headers.get('request-id'), 'req-safeguards'); assert.equal(res.headers.get('x-request-id'), 'alt-request');
  assert.equal(seen.length, 1);
});

test('V0.29.85 safeguards native token counting preserves body and does not demand verdicts', async t => {
  const { post, seen, logs } = await setup(t, (_req, res) => json(res, { input_tokens: 123, future_usage: true }));
  const original = request(); delete original.stream;
  const res = await post(original, '/v1/messages/count_tokens?beta=true');
  assert.equal(res.status, 200); assert.deepEqual(await res.json(), { input_tokens: 123, future_usage: true });
  assert.equal(seen[0].url, '/v1/messages/count_tokens?beta=true');
  assert.deepEqual(seen[0].body, { ...original, model: 'Actual/Model-Cased' });
  assert.equal(logs.some(entry => entry.event === 'safeguards_response_observed'), false);
});

test('V0.29.85 safeguards SSE preserves unknown events, tool fragments, verdicts and split UTF8/CRLF', async t => {
  const wire = wireResponse({ prefix: 'id: start-id\nretry: 1500\n: start-comment\n' }).replaceAll('\n', '\r\n');
  const bytes = Buffer.from(wire);
  const { post, logs } = await setup(t, async (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (let i = 0; i < bytes.length; i += 1) {
      res.write(bytes.subarray(i, i + 1));
      if (i % 97 === 0) await delay(1);
    }
    res.end();
  });
  const res = await post(request({ stream: true })), output = await res.text();
  assert.equal(res.status, 200); assert.match(output, /id: start-id\nretry: 1500\n: start-comment/);
  assert.match(output, /event: future_vendor_event\nid: future-id\ndata: not-json-future-payload/);
  assert.match(output, /: upstream-heartbeat/);
  const parsed = parseEvents(output), expected = parseEvents(wire.replaceAll('\r\n', '\n'));
  expected[0].message.model = 'CLAUDE-Opus-5-5';
  assert.deepEqual(parsed, expected);
  assert.equal(parsed.find(value => value.type === 'content_block_delta').delta.partial_json, '{"query":"臺灣 UTF8"}');
  assert.deepEqual(parsed.find(value => value.type === 'message_delta').delta.safeguard_results, results);
  assert.ok(logs.some(entry => entry.response_mode === 'streaming' && entry.results_present));
  assert.doesNotMatch(JSON.stringify(logs), /DO_NOT_LOG|toolu_|private-user/);
});

test('V0.29.85 safeguards upstream SSE error is retained without completion or a synthesized review', async t => {
  const failure = { type: 'error', error: { type: 'overloaded_error', message: 'Please retry later.', future_error: true } };
  const wire = wireResponse({ stop: false }) + `event: error\ndata: ${JSON.stringify(failure)}\n\n`;
  const { post } = await setup(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(wire); });
  const output = await (await post(request({ stream: true }))).text();
  assert.deepEqual(parseEvents(output).at(-1), failure);
  assert.doesNotMatch(output, /event: message_stop|event: message_delta|safeguard_results/);
});

for (const value of [undefined, [], [{ type: 'dangerous_tool_use', status: { type: 'unsupported' } }]]) {
  test(`V0.29.85 safeguards SSE ${value === undefined ? 'missing' : value.length ? 'unsupported' : 'empty'} review is retained without synthesis`, async t => {
    const wire = wireResponse({ result: value, omitResults: value === undefined });
    const { post } = await setup(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(wire); });
    const output = await (await post(request({ stream: true }))).text();
    const delta = parseEvents(output).find(entry => entry.type === 'message_delta').delta;
    if (value === undefined) assert.equal(Object.hasOwn(delta, 'safeguard_results'), false);
    else assert.deepEqual(delta.safeguard_results, value);
    assert.match(output, /event: message_stop/);
  });
}

test('V0.29.85 safeguards usage-only deltas, provider pings and comments remain live before completion', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { post } = await setup(t, async (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const start = response({ content: [], stop_reason: null }); delete start.safeguard_results;
    res.write(event('message_start', { message: start }));
    res.write(event('message_delta', { delta: {}, usage: { output_tokens: 1 } }));
    res.write(event('ping', { future_ping: 'before-terminal' }));
    res.write(event('message_delta', { delta: { stop_reason: 'end_turn', safeguard_results: results } }));
    res.write(event('ping', { future_ping: 'after-terminal' }));
    res.write(': after-terminal-comment\n\n');
    await gate;
    res.end(event('message_stop'));
  });
  let timer;
  try {
    const res = await post(request({ stream: true })), reader = res.body.getReader();
    let live = '';
    const readUntilLive = async () => {
      while (!live.includes('after-terminal-comment')) {
        const next = await reader.read();
        if (next.done) break;
        live += new TextDecoder().decode(next.value);
      }
    };
    await Promise.race([readUntilLive(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Provider liveness was buffered')), 1000); })]);
    clearTimeout(timer);
    assert.match(live, /"delta":\{\},"usage":\{"output_tokens":1\}/);
    assert.match(live, /before-terminal/); assert.match(live, /after-terminal/);
    assert.doesNotMatch(live, /safeguard_results|event: message_stop/);
    release();
    let tail = '';
    while (true) { const next = await reader.read(); if (next.done) break; tail += new TextDecoder().decode(next.value); }
    assert.match(tail, /safeguard_results/); assert.match(tail, /event: message_stop/);
  } finally { clearTimeout(timer); release(); }
});

test('V0.29.85 safeguards message_start result metadata is observed and retained opaquely', async t => {
  const initialResults = [{ type: 'future_review', status: { type: 'future_status' }, future: true }];
  const wire = event('message_start', { message: response({ content: [], stop_reason: null, safeguard_results: initialResults }) })
    + event('message_delta', { delta: { stop_reason: 'end_turn' } }) + event('message_stop');
  const { post, logs } = await setup(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(wire); });
  const output = await (await post(request({ stream: true }))).text();
  assert.deepEqual(parseEvents(output)[0].message.safeguard_results, initialResults);
  assert.ok(logs.some(entry => entry.results_present && entry.results_count === 1));
});

for (const [name, wire] of [
  ['missing message_stop', wireResponse({ stop: false })],
  ['missing message_delta', wireResponse({ trailer: false })],
  ['unterminated frame', wireResponse({ stop: false }) + 'event: message_stop\ndata: {"type":"message_stop"}'],
  ['malformed known event', wireResponse({ stop: false }) + 'event: message_stop\ndata: bad-json\n\n'],
]) test(`V0.29.85 safeguards incomplete SSE ${name} emits failure without completed verdict`, async t => {
  const { post } = await setup(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(wire); });
  const output = await (await post(request({ stream: true }))).text();
  assert.match(output, /event: error/);
  assert.doesNotMatch(output, /event: message_stop|event: message_delta|safeguard_results/);
});

test('V0.29.85 safeguards JSON response is bounded before writing success', async t => {
  const { post } = await setup(t, (_req, res) => json(res, response({ future_response: 'x'.repeat(8000) })), {
    config: { limits: { maxRequestBytes: 2048 } },
  });
  const res = await post(); assert.equal(res.status, 502);
  assert.equal((await res.json()).error.type, 'invalid_upstream_response');
});

test('V0.29.85 safeguards SSE frame is bounded without success markers', async t => {
  const { post } = await setup(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('event: future_event\ndata: ' + 'x'.repeat(8000));
  }, { config: { limits: { maxRequestBytes: 2048 } } });
  const output = await (await post(request({ stream: true }))).text();
  assert.match(output, /event: error/); assert.doesNotMatch(output, /message_stop|safeguard_results/);
});

test('V0.29.85 safeguards body timeout aborts stream without approval or completion', async t => {
  const { post } = await setup(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': waiting\n\n');
  }, { config: { vllmBaseTimeouts: { connectTimeoutMs: 500, headersTimeoutMs: 1000, bodyTimeoutMs: 40 } } });
  const output = await (await post(request({ stream: true }))).text();
  assert.match(output, /vllm_body_timeout/); assert.doesNotMatch(output, /message_stop|safeguard_results/);
});
