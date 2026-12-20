import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createProxyServer } from '../src/services/proxy-server.js';
import { collectAnthropicMessageFromSse } from '../src/proxy/anthropic-sse-collector.js';
import { emitFinalAnthropicResponse } from '../src/proxy/anthropic-sse.js';

const event = (type, fields = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const results = [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: {
  web_original: { type: 'evaluated', outcome: 'flagged', explanation: 'private verdict explanation' },
  bash_original: { type: 'unavailable', reason: 'timeout' },
} }, future_field: { retain: true } }];
const content = [
  { type: 'text', text: 'A reviewed tool response; retain this English text.' },
  { type: 'tool_use', id: 'web_original', name: 'WebSearch', input: { query: 'do not execute inside proxy' } },
  { type: 'tool_use', id: 'bash_original', name: 'Bash', input: { command: 'echo untouched' } },
];
const message = model => ({ id: 'msg_reviewed', type: 'message', role: 'assistant', model,
  content: structuredClone(content), stop_reason: 'tool_use', stop_sequence: null,
  safeguard_results: structuredClone(results), usage: { input_tokens: 21, output_tokens: 9 } });
function streamMessage(value) {
  let wire = event('message_start', { message: { ...value, content: [], stop_reason: null, safeguard_results: undefined } });
  for (const [index, block] of value.content.entries()) {
    wire += event('content_block_start', { index, content_block: block });
    wire += event('content_block_stop', { index });
  }
  return wire + event('message_delta', { delta: { stop_reason: value.stop_reason, stop_sequence: null,
    safeguard_results: value.safeguard_results }, usage: { output_tokens: 9 } }) + event('message_stop');
}
async function listen(t, handler) {
  const server = handler instanceof http.Server ? handler : http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(error => { res.writeHead(500); res.end(error.message); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function fixture(t, { protocol = 'anthropic', compactUseRoute = true, routing = true, dedicated = false } = {}) {
  const calls = [], logs = [];
  const endpoint = label => listen(t, async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    calls.push({ label, body, headers: req.headers, path: req.url });
    if (req.url.includes('count_tokens')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ input_tokens: 73 }));
    } else if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(streamMessage(message(body.model)));
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(message(body.model)));
    }
  });
  const base = await endpoint('base'), route = await endpoint('route'), auxiliary = await endpoint('auxiliary');
  const config = { ...loadConfig({
    VLLM_BASE_URL: base, VLLM_BASE_MODEL: 'Base/Actual-Case', VLLM_BASE_API_PROTOCOL: 'anthropic', VLLM_BASE_API_KEY: 'base-key',
    ...(routing ? { VLLM_MODEL_ROUTES: JSON.stringify({ 'claude-opus-*': { url: route, protocol,
      model: 'Route/Actual-Case', api_key: 'route-key', compact_use_route: compactUseRoute } }) } : {}),
    ...(dedicated ? { CONTEXT_COMPACT_URL: auxiliary, CONTEXT_COMPACT_MODEL: 'Dedicated-Compact' } : {}),
    VLLM_VISION_URL: auxiliary, VLLM_VISION_MODEL: 'Vision-Auxiliary',
    SEARXNG_URL: auxiliary, WEB_FETCH_URL: auxiliary,
    WEB_FETCH_PROCESSOR_URL: auxiliary, WEB_FETCH_PROCESSOR_MODEL: 'Repair-Auxiliary',
    MODEL_RESPONSE_LANGUAGE: 'zh-TW', PROXY_RUNTIME_TIME_ENABLED: 'true',
    MEDIA_HISTORY_NORMALIZATION_ENABLED: 'true', MEDIA_HISTORY_MAX_TOTAL_IMAGES: '0',
    MEDIA_CACHE_ENABLED: 'false', LOG_LEVEL: 'info',
  }), logSink: entry => logs.push(entry), usagePreflightEnabled: true };
  const proxy = await listen(t, createProxyServer(config));
  const post = (body, path = '/v1/messages?beta=true') => fetch(proxy + path, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer client-secret',
      'x-api-key': 'client-secret', 'anthropic-beta': 'dangerous-tool-use-2026-09-03,future-beta',
      'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  return { calls, logs, post };
}
function request(overrides = {}) {
  return { model: 'CLAUDE-Opus-5-5', max_tokens: 512, stream: false,
    system: [{ type: 'text', text: 'Original system', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: [
      { type: 'text', text: 'Keep <system-reminder>original</system-reminder> exactly.' },
      { type: 'image', source: { type: 'url', url: 'https://example.invalid/never-fetch.png' } },
    ] }],
    tools: [{ name: 'WebSearch', input_schema: { type: 'object', properties: { query: { type: 'string' } } } },
      { name: 'Bash', input_schema: { type: 'object' } }],
    safeguards: [{ type: 'dangerous_tool_use', classifier_context: { user_context: 'private classifier transcript' }, future: { keep: true } }],
    ...overrides };
}

for (const stream of [false, true]) {
  test(`V0.29.85 safeguards full HTTP preserves reviewed context and tools without managed execution (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t), input = request({ stream });
    const response = await p.post(input);
    assert.equal(response.status, 200);
    const value = stream ? await collectAnthropicMessageFromSse({ body: Readable.from([Buffer.from(await response.text())]) }) : await response.json();
    assert.equal(value.model, input.model);
    assert.deepEqual(value.content, content);
    assert.deepEqual(value.safeguard_results, results);
    assert.equal(p.calls.length, 1, 'no token preflight, local tools, media, completion, repair, or retry inference');
    assert.equal(p.calls[0].label, 'route');
    assert.deepEqual(p.calls[0].body, { ...input, model: 'Route/Actual-Case' });
    assert.equal(p.calls[0].headers['anthropic-beta'], 'dangerous-tool-use-2026-09-03,future-beta');
    assert.equal(p.calls[0].headers.authorization, 'Bearer route-key');
    assert.equal(p.calls[0].headers['x-api-key'], 'route-key');
    assert.match(p.calls[0].path, /beta=true/);
    assert.doesNotMatch(JSON.stringify(p.logs), /private classifier transcript|private verdict explanation|client-secret|route-key|echo untouched/);
    assert.ok(p.logs.some(entry => String(entry.event).startsWith('safeguards_')));
  });
}

test('V0.29.85 safeguards OpenAI route rejects before network or managed tool execution', async t => {
  const p = await fixture(t, { protocol: 'openai' });
  const response = await p.post(request());
  assert.equal(response.status, 400);
  const value = await response.json();
  assert.match(value.error.type, /safeguards/);
  assert.match(value.error.message, /safeguards/);
  assert.equal(p.calls.length, 0);
});

test('V0.29.85 Chat Completions cannot silently strip the Anthropic safeguards extension', async t => {
  const p = await fixture(t);
  const response = await p.post(request(), '/v1/chat/completions');
  assert.equal(response.status, 400);
  const value = await response.json();
  assert.equal(value.error.code, 'safeguards_unsupported_client_protocol');
  assert.equal(value.error.param, 'safeguards');
  assert.equal(p.calls.length, 0);
});

for (const safeguards of [null, {}, 'invalid', [null], [{ classifier_context: {} }]]) {
  test(`V0.29.85 malformed safeguards cannot fall into ordinary managed handling (${JSON.stringify(safeguards)})`, async t => {
    const p = await fixture(t);
    const response = await p.post(request({ safeguards }));
    assert.equal(response.status, 400);
    assert.match((await response.json()).error.message, /safeguards/);
    assert.equal(p.calls.length, 0);
  });
}

test('V0.29.85 safeguards compact false honors complete Base route despite wildcard and dedicated compact configuration', async t => {
  const p = await fixture(t, { protocol: 'openai', compactUseRoute: false, dedicated: true });
  const input = request({ messages: [{ role: 'user', content: 'Your task is to create a detailed summary of the conversation so far. This summary will be used as context when continuing the conversation.' }] });
  const response = await p.post(input);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).model, input.model);
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].label, 'base');
  assert.deepEqual(p.calls[0].body, { ...input, model: 'Base/Actual-Case' });
  assert.equal(p.calls[0].headers.authorization, 'Bearer base-key');
  assert.equal(p.calls[0].headers['x-api-key'], 'base-key');
});

test('V0.29.85 safeguards cannot silently downgrade through dedicated compact transport', async t => {
  const p = await fixture(t, { routing: false, dedicated: true });
  const response = await p.post(request({ messages: [{ role: 'user', content: 'Your task is to create a detailed summary of the conversation so far. This summary will be used as context when continuing the conversation.' }] }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.type, 'safeguards_unsupported_compact_transport');
  assert.equal(p.calls.length, 0);
});

test('V0.29.85 native safeguards count_tokens keeps original context and route without invoking inference', async t => {
  const p = await fixture(t), input = request();
  const response = await p.post(input, '/v1/messages/count_tokens');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { input_tokens: 73 });
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].path, '/v1/messages/count_tokens');
  assert.deepEqual(p.calls[0].body, { ...input, model: 'Route/Actual-Case' });
});

test('V0.29.85 collected and rebuilt Anthropic SSE retains opaque safeguards and tool ID mapping', async () => {
  const original = message('Actual');
  const collected = await collectAnthropicMessageFromSse({ body: Readable.from([Buffer.from(streamMessage(original))]) });
  const writes = [];
  const progress = { visible: false, closeProgress: async () => {}, writeRaw: async value => writes.push(value),
    stopKeepalive() {}, stop: async () => {}, res: { end() {} } };
  await emitFinalAnthropicResponse(progress, collected);
  const trailer = writes.map(frame => /^event: message_delta\ndata: (.+)/.exec(frame)).find(Boolean);
  assert.deepEqual(JSON.parse(trailer[1]).delta.safeguard_results, results);
  const replay = event('message_start', { message: { ...original, content: [], stop_reason: null, safeguard_results: undefined } }) + writes.join('');
  const roundTrip = await collectAnthropicMessageFromSse({ body: Readable.from([Buffer.from(replay)]) });
  assert.deepEqual(roundTrip.safeguard_results, results);
  assert.deepEqual(roundTrip.content, content);
  writes.length = 0;
  const absent = { ...original }; delete absent.safeguard_results;
  await emitFinalAnthropicResponse(progress, absent);
  assert.doesNotMatch(writes.join(''), /safeguard_results|not_flagged/);
});
