import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { loadConfig } from '../src/config.js';
import { resolveModelRoute, selectCompactRoute } from '../src/proxy/model-router.js';
import { applyCompactOutputBudget, compactOutputPolicy } from '../src/proxy/context-compact-budget.js';
import { buildContextCompactRequest, parseContextCompactResponse } from '../src/services/context-compact-client.js';
import { createProxyServer } from '../src/services/proxy-server.js';

const prompt = 'Your task is to create a detailed summary of the conversation so far. This summary will be used as context when continuing the conversation.';
const baseEnv = { VLLM_BASE_URL: 'http://base:8000' };
const routes = settings => JSON.stringify({ 'claude-opus-*': { url: 'http://route:8000', model: 'local', protocol: 'openai', ...settings } });
const req = { model: 'CLAUDE-OPUS-5-5', max_tokens: 65536, messages: [{ role: 'user', content: prompt }] };
test('v0.29.90 config: default, explicit zero, large integer, invalid values', () => {
  assert.equal(loadConfig(baseEnv).contextCompact.maxOutputTokens, 0);
  assert.equal(loadConfig({ ...baseEnv, COMPACT_MAX_OUTPUT_TOKENS: '0' }).contextCompact.maxOutputTokens, 0);
  assert.equal(loadConfig({ ...baseEnv, COMPACT_MAX_OUTPUT_TOKENS: '65536' }).contextCompact.maxOutputTokens, 65536);
  for (const value of ['-1','1.5','32768abc','Infinity','9007199254740992','true','  ']) {
    assert.throws(() => loadConfig({ ...baseEnv, COMPACT_MAX_OUTPUT_TOKENS: value }), /COMPACT_MAX_OUTPUT_TOKENS/);
  }
  for (const value of [-1,1.5,'32768',null,false,9007199254740992]) {
    assert.throws(() => loadConfig({ ...baseEnv, VLLM_MODEL_ROUTES: routes({ compact_max_output_tokens: value }) }), /compact_max_output_tokens/);
  }
});
test('v0.29.90 route budget override and explicit zero; complete Base fallback uses global', () => {
  for (const [settings, expected] of [
    [{},32768], [{ compact_max_output_tokens: 0 },0], [{ compact_max_output_tokens: 131072 },131072],
    [{ compact_max_output_tokens: 131072, compact_use_route: false },32768],
  ]) {
    const config = loadConfig({ ...baseEnv, COMPACT_MAX_OUTPUT_TOKENS: '32768', VLLM_MODEL_ROUTES: routes(settings) });
    const route = selectCompactRoute(resolveModelRoute(req.model, config), config);
    assert.equal(compactOutputPolicy(route, config), expected);
    const out = applyCompactOutputBudget(req, expected);
    assert.equal(out.max_tokens, expected || req.max_tokens);
    assert.equal(req.max_tokens, 65536);
  }
});
for (const provider of ['vllm', 'ollama']) {
  test(`v0.29.90 ${provider} maps client/override without artificial 16k or invented default`, () => {
    const tokens = body => provider === 'ollama' ? body.options.num_predict : body.max_tokens;
    const build = (request, maxOutputTokens = 0) => buildContextCompactRequest(request, { provider, model: 'worker', maxOutputTokens });
    for (const max_tokens of [1, 8192, 16384, 32768, 65536, 131072]) assert.equal(tokens(build({ ...req, max_tokens })), max_tokens);
    assert.equal(tokens(build(req, 32768)), 32768);
    assert.equal(tokens(build(req, 131072)), 131072);
    const { max_tokens, ...omitted } = req;
    assert.equal(tokens(build(omitted)), undefined);
    assert.equal(tokens(build(omitted, 32768)), 32768);
    for (const invalid of [0,-1,1.5,'32768',null]) assert.throws(() => build({ ...req, max_tokens: invalid }), /positive integer/);
    const partial = provider === 'ollama' ? { done_reason: 'length', message: { content: 'partial' } } : { choices: [{ finish_reason: 'length', message: { content: 'partial' } }] };
    assert.equal(parseContextCompactResponse(partial, provider), '');
  });
}

const json = (res, payload) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(payload)); };
const event = (type, fields = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
async function listen(t, handler) {
  const server = handler instanceof http.Server ? handler : http.createServer((req, res) => Promise.resolve(handler(req, res)).catch(error => { res.statusCode = 500; res.end(error.message); }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}
async function fixture(t, opts = {}) {
  const { protocol = 'anthropic', route, global = '0', worker, workerStop = 'stop', upstreamStop, nativeSafeguards = false, localSafeguards = false } = opts;
  const seen = [], logs = [];
  const endpoint = label => listen(t, async (request, res) => {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw); seen.push({ label, body, path: request.url });
    if (request.url.endsWith('/count_tokens')) return json(res, { input_tokens: 20 });
    if (request.url.endsWith('/tokenize')) return json(res, { count: 20 });
    if (label === 'worker') {
      const content = workerStop === 'stop' ? 'WORKER_OK' : 'WORKER_PARTIAL';
      return worker === 'ollama' ? json(res, { done: true, done_reason: workerStop, message: { content } })
        : json(res, { choices: [{ finish_reason: workerStop, message: { content } }] });
    }
    const text = label.toUpperCase() + '_OK';
    if (protocol === 'openai') {
      const finish_reason = upstreamStop || 'stop';
      if (!body.stream) return json(res, { choices: [{ finish_reason, message: { content: text } }], usage: { prompt_tokens: 20, completion_tokens: 5 } });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason }] })}\n\ndata: [DONE]\n\n`);
      return;
    }
    const stop_reason = upstreamStop || 'end_turn';
    const msg = { id: 'msg-local', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text }], stop_reason, usage: { input_tokens: 20, output_tokens: 5 } };
    if (!body.stream) return json(res, msg);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(event('message_start', { message: { ...msg, content: [], stop_reason: null } }) +
      event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
      event('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }) +
      event('content_block_stop', { index: 0 }) + event('message_delta', { delta: { stop_reason }, usage: { output_tokens: 5 } }) + event('message_stop'));
  });
  const baseUrl = await endpoint('base');
  const routeUrl = await endpoint('route');
  const workerUrl = await endpoint('worker');
  const config = { ...loadConfig({
    VLLM_BASE_URL: baseUrl, VLLM_BASE_MODEL: 'base-model', VLLM_BASE_API_PROTOCOL: protocol,
    ...(route ? { VLLM_MODEL_ROUTES: routes({ url: routeUrl, protocol, ...route }) } : {}),
    ...(worker ? { CONTEXT_COMPACT_URL: workerUrl, CONTEXT_COMPACT_MODEL: 'compact-worker', CONTEXT_COMPACT_PROVIDER: worker } : {}),
    ...(localSafeguards ? { SAFEGUARDS_MODE: 'local', SAFEGUARDS_REVIEW_URL: workerUrl, SAFEGUARDS_REVIEW_MODEL: 'reviewer', SAFEGUARDS_REVIEW_MAX_TOKENS: '2048' } : {}),
    COMPACT_MAX_OUTPUT_TOKENS: global, LANG_PROCESSOR_ENABLED: 'false', COMPLETION_PROBE_ENABLED: 'false',
    MEDIA_CACHE_ENABLED: 'false', LOG_LEVEL: 'info',
  }), logSink: entry => logs.push(entry), usagePreflightEnabled: false, progressPingIntervalMs: 10 };
  const proxy = await listen(t, createProxyServer(config));
  const post = (overrides = {}, path = '/v1/messages') => fetch(proxy + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(nativeSafeguards ? { 'anthropic-beta': 'dangerous-tool-use-2026-09-03' } : {}) },
    body: JSON.stringify({ ...req, stream: false, ...(nativeSafeguards || localSafeguards ? { safeguards: [{ type: 'dangerous_tool_use', classifier_context: { user_context: 'auth' } }] } : {}), ...overrides }),
    signal: AbortSignal.timeout(8000),
  });
  return { seen, logs, post };
}
for (const protocol of ['anthropic', 'openai']) for (const stream of [false, true]) {
  for (const [route, global, expected, label] of [
    [undefined,'0',65536,'base'], [{ compact_max_output_tokens: 0 },'32768',65536,'route'],
    [{ compact_max_output_tokens: 131072 },'32768',131072,'route'],
    [{ compact_max_output_tokens: 131072, compact_use_route: false },'32768',32768,'base'],
  ]) test(`v0.29.90 ${protocol} stream=${stream} ${label} budget=${expected}`, async t => {
    const p = await fixture(t, { protocol, route, global, worker: route ? 'ollama' : undefined });
    const response = await p.post({ stream, tools: [{ name: 'Read', input_schema: { type: 'object' } }] });
    assert.equal(response.status, 200);
    assert.match(await response.text(), new RegExp(label.toUpperCase() + '_OK'));
    assert.equal(p.seen.length, 1);
    assert.equal(p.seen[0].label, label);
    assert.equal(p.seen[0].body.max_tokens, expected);
    assert.equal(p.seen[0].body.tools, undefined);
  });
  test(`v0.29.90 ${protocol} stream=${stream} routed truncation stays max_tokens, not end_turn`, async t => {
    const p = await fixture(t, { protocol, route: {}, upstreamStop: protocol === 'openai' ? 'length' : 'max_tokens' });
    const response = await p.post({ stream });
    assert.equal(response.status, 200);
    const wire = await response.text();
    assert.match(wire, /"stop_reason":"max_tokens"/);
    assert.doesNotMatch(wire, /"stop_reason":"end_turn"/);
  });
}
for (const worker of ['vllm', 'ollama']) for (const stream of [false, true]) {
  test(`v0.29.90 ${worker} stream=${stream} truncated dedicated result is discarded and Base fallback keeps budget`, async t => {
    const p = await fixture(t, { worker, workerStop: 'length', global: '32768' });
    const res = await p.post({ stream });
    assert.equal(res.status, 200);
    const wire = await res.text();
    assert.match(wire, /BASE_OK/); assert.doesNotMatch(wire, /WORKER_PARTIAL/);
    assert.deepEqual(p.seen.map(x => x.label), ['worker','base']);
    assert.equal(worker === 'ollama' ? p.seen[0].body.options.num_predict : p.seen[0].body.max_tokens, 32768);
    assert.equal(p.seen[1].body.max_tokens, 32768);
    assert.ok(p.logs.some(x => x.event === 'context_compact_backend_fallback' && x.reason === 'compact_output_truncated'));
  });
  test(`v0.29.90 ${worker} stream=${stream} successful dedicated result follows original max_tokens`, async t => {
    const p = await fixture(t, { worker });
    const res = await p.post({ stream });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /WORKER_OK/);
    assert.equal(p.seen.length, 1);
    assert.equal(worker === 'ollama' ? p.seen[0].body.options.num_predict : p.seen[0].body.max_tokens, 65536);
  });
}
test('v0.29.90 noncompact generation and count_tokens ignore Compact overrides', async t => {
  const p = await fixture(t, { global: '32768', route: { compact_max_output_tokens: 131072 } });
  let res = await p.post({ messages: [{ role: 'user', content: 'Hello' }] });
  assert.equal(res.status, 200); await res.text();
  assert.equal(p.seen[0].body.max_tokens, 65536);
  res = await p.post({}, '/v1/messages/count_tokens'); assert.equal(res.status, 200); await res.text();
  assert.ok(p.seen.slice(1).every(x => x.body.max_tokens === undefined || x.body.max_tokens === 65536));
});
test('v0.29.90 native safeguards keeps opaque context and applies only Compact budget', async t => {
  const p = await fixture(t, { nativeSafeguards: true, route: { compact_max_output_tokens: 32768 } });
  const res = await p.post();
  assert.equal(res.status, 200); await res.text();
  assert.equal(p.seen[0].body.max_tokens, 32768);
  assert.equal(p.seen[0].body.safeguards[0].classifier_context.user_context, 'auth');
});
test('v0.29.90 malformed explicit client max_tokens is rejected before worker/fallback', async t => {
  const p = await fixture(t, { worker: 'vllm' });
  const res = await p.post({ max_tokens: -1 });
  assert.equal(res.status, 400); await res.text();
  assert.equal(p.seen.length, 0);
});
for (const protocol of ['anthropic', 'openai']) for (const stream of [false, true]) {
  test(`v0.29.90 ${protocol} stream=${stream} dedicated truncation followed by Base truncation does not create success`, async t => {
    const p = await fixture(t, { protocol, worker: 'vllm', workerStop: 'length', global: '32768',
      upstreamStop: protocol === 'openai' ? 'max_tokens' : 'max_tokens' });
    const res = await p.post({ stream });
    assert.equal(res.status, 200);
    const wire = await res.text();
    assert.doesNotMatch(wire, /WORKER_PARTIAL|"stop_reason":"end_turn"/);
    assert.match(wire, /"stop_reason":"max_tokens"/);
    assert.deepEqual(p.seen.map(x => x.label), ['worker','base']);
  });
}
test('v0.29.90 local safeguards Compact uses route budget without classifier inference', async t => {
  const p = await fixture(t, { localSafeguards: true, route: { compact_max_output_tokens: 32768 } });
  const res = await p.post();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Object.hasOwn(body, 'safeguard_results'));
  assert.equal(p.seen.length, 1);
  assert.equal(p.seen[0].body.max_tokens, 32768);
  assert.equal(p.seen[0].body.safeguards, undefined);
});
test('v0.29.90 missing client budget stays omitted in actual worker HTTP request', async t => {
  const p = await fixture(t, { worker: 'vllm' });
  const res = await p.post({ max_tokens: undefined });
  assert.equal(res.status, 200); await res.text();
  assert.equal(p.seen.length, 1);
  assert.equal(Object.hasOwn(p.seen[0].body, 'max_tokens'), false);
});
