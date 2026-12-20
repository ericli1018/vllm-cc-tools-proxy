import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { loadConfig } from '../src/config.js';
import { createProxyServer } from '../src/services/proxy-server.js';

const png = await fs.readFile(new URL('./fixtures/text-image.png', import.meta.url));
const compactPrompt = 'Your task is to create a detailed summary of the conversation so far. This summary will be used as context when continuing the conversation.';
const json = (res, value) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
const event = (type, fields = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const data = value => `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\n\n`;
const hasImages = body => /"type":"(?:image|image_url)"/.test(JSON.stringify(body));
const frames = wire => wire.split(/\r?\n\r?\n/).map(frame => frame.split(/\r?\n/)
  .filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'))
  .filter(value => value && value !== '[DONE]').map(value => JSON.parse(value));
const image = () => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } });

async function listen(t, handler) {
  const server = handler instanceof http.Server ? handler : http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(error => { res.writeHead(500); res.end(error.message); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

function answer(res, protocol, request, label) {
  const text = `${label}: physical model ${request.model} stays in text`;
  const plan = request.tools?.some(tool => (tool.name || tool.function?.name) === 'SubmitVisualPlan');
  const planInput = { objective: 'Inspect image', questions: [{ id: 'q1', question: 'What is visible?' }] };
  const message = { id: 'msg_route85', type: 'message', role: 'assistant', model: request.model,
    content: plan ? [{ type: 'tool_use', id: 'plan85', name: 'SubmitVisualPlan', input: planInput }] : [{ type: 'text', text }],
    stop_reason: plan ? 'tool_use' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: 23, output_tokens: 7 } };
  if (protocol === 'anthropic') {
    if (!request.stream || plan) return json(res, message);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(event('message_start', { message: { ...message, content: [], stop_reason: null } })
      + event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      + event('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
      + event('content_block_stop', { index: 0 })
      + event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } })
      + event('message_stop'));
    return;
  }
  const completion = { id: 'chat_route85', object: 'chat.completion', model: request.model,
    choices: [{ index: 0, finish_reason: plan ? 'tool_calls' : 'stop', message: plan
      ? { role: 'assistant', content: null, tool_calls: [{ id: 'plan85', type: 'function', function: { name: 'SubmitVisualPlan', arguments: JSON.stringify(planInput) } }] }
      : { role: 'assistant', content: text } }],
    usage: { prompt_tokens: 23, completion_tokens: 7 } };
  if (!request.stream || plan) return json(res, completion);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(data({ ...completion, object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })
    + data({ ...completion, object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
    + data('[DONE]'));
}

async function fixture(t, { protocol = 'anthropic', baseProtocol = 'openai', definitions, env = {}, configOverrides = {} } = {}) {
  const seen = { route: [], other: [], base: [], vision: [], compact: [], logs: [] };
  const makeBackend = (name, backendProtocol) => listen(t, async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
    seen[name].push({ body, path: req.url, headers: req.headers });
    await delay(name === 'route' ? 5 : 1);
    if (req.url.endsWith('/count_tokens')) return json(res, { input_tokens: 23 });
    if (req.url.endsWith('/tokenize')) return json(res, { count: 23, tokens: [11, 22] });
    answer(res, backendProtocol, body, name.toUpperCase());
  });
  const urls = { route: await makeBackend('route', protocol), other: await makeBackend('other', protocol === 'anthropic' ? 'openai' : 'anthropic'), base: await makeBackend('base', baseProtocol) };
  const visionUrl = await listen(t, async (req, res) => {
    const parts = []; for await (const part of req) parts.push(part);
    const body = JSON.parse(Buffer.concat(parts));
    seen.vision.push({ body, headers: req.headers });
    json(res, { choices: [{ message: { content: JSON.stringify({ schema: 'visual_perception_v1', asset_id: 'visual-1', status: 'complete', answers: [{ question_id: 'q1', status: 'answered', answer: 'DEDICATED_VISION', evidence: [], uncertainty: '' }], follow_up_regions: [] }) } }] });
  });
  const compactUrl = await listen(t, async (_req, res) => { seen.compact.push(true); json(res, { error: 'Dedicated compact must not override an explicit route policy.' }); });
  const baseRoute = { url: urls.route, protocol, model: 'Org/DeepSeek-V4.1-Flash-1017', api_key: 'route-key' };
  const routes = definitions ? definitions({ baseRoute, urls }) : { 'ClAuDe-OpUs-*': baseRoute };
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'route-http85-'));
  t.after(() => fs.rm(cacheRoot, { recursive: true, force: true }));
  const config = { ...loadConfig({
    VLLM_BASE_URL: urls.base, VLLM_BASE_MODEL: 'Org/Base-Physical', VLLM_BASE_API_PROTOCOL: baseProtocol, VLLM_BASE_API_KEY: 'base-key',
    VLLM_MODEL_ROUTES: JSON.stringify(routes), VLLM_MODEL_ROUTING_UNKNOWN_MODEL: 'fallback',
    PROXY_RUNTIME_TIME_ENABLED: 'false', COMPLETION_PROBE_ENABLED: 'false', LANG_PROCESSOR_ENABLED: 'false', LOG_LEVEL: 'info',
    VISION_ORCHESTRATION_MODE: 'directed', VISION_NATIVE_PASSTHROUGH: 'true', VLLM_BASE_VISION_ENABLED: 'true',
    VLLM_VISION_URL: visionUrl, VLLM_VISION_MODEL: 'Org/Vision-Physical', VLLM_VISION_API_KEY: 'vision-key', ...env,
  }), usagePreflightEnabled: false, logSink: entry => seen.logs.push(entry),
    cache: { rootDir: cacheRoot, maxBytes: 0, retentionMs: 60000, pipelineVersion: 'media-v8', visualPromptVersion: 'visual-v18', evidenceContractVersion: 'evidence-v14' },
    contextCompact: { enabled: true, provider: 'vllm', url: compactUrl, model: 'Org/Dedicated-Compact', timeoutMs: 1000 },
    ...configOverrides,
  };
  const server = createProxyServer(config, { mediaAdapterDependencies: {
    normalizeImage: async buffer => ({ buffer, mediaType: 'image/png', width: 600, height: 180 }),
  } });
  const url = await listen(t, server);
  const post = (body, endpoint = '/v1/messages') => fetch(url + endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer client-only-key', 'x-api-key': 'client-only-key' },
    body: JSON.stringify({ model: 'CLAUDE-Opus-5-5', stream: false, max_tokens: 128, messages: [{ role: 'user', content: 'reply once' }], ...body }),
    signal: AbortSignal.timeout(10000),
  });
  return { post, seen, config, url };
}

function responseModel(wire, endpoint, stream) {
  if (!stream) return JSON.parse(wire).model;
  const parsed = frames(wire);
  if (endpoint === '/v1/messages') return parsed.find(frame => frame.type === 'message_start')?.message.model;
  const completions = parsed.filter(frame => frame.object === 'chat.completion.chunk');
  assert.ok(completions.length > 0, wire);
  assert.ok(completions.every(frame => frame.model === completions[0].model), wire);
  return completions[0].model;
}

for (const protocol of ['anthropic', 'openai']) for (const endpoint of ['/v1/messages', '/v1/chat/completions']) for (const stream of [false, true]) {
  test(`V0.29.85 wildcard HTTP ${protocol} ${endpoint} stream=${stream} preserves concrete client case`, async t => {
    const { post, seen } = await fixture(t, { protocol });
    const model = 'CLAUDE-Opus-5-5';
    const response = await post({ model, stream }, endpoint);
    const wire = await response.text();
    assert.equal(response.status, 200, wire);
    assert.equal(responseModel(wire, endpoint, stream), model);
    assert.match(wire, /physical model Org\/DeepSeek-V4\.1-Flash-1017 stays in text/);
    assert.equal(seen.route.length, 1);
    assert.equal(seen.route[0].body.model, 'Org/DeepSeek-V4.1-Flash-1017');
    assert.equal(seen.route[0].path, protocol === 'openai' ? '/v1/chat/completions' : '/v1/messages');
    assert.equal(seen.route[0].headers.authorization, 'Bearer route-key');
    assert.notEqual(seen.route[0].headers['x-api-key'], 'client-only-key');
    assert.equal(seen.base.length + seen.other.length + seen.compact.length, 0);
  });
}

for (const protocol of ['anthropic', 'openai']) test(`V0.29.85 case-insensitive exact route restores model through managed ${protocol}`, async t => {
  const { post, seen } = await fixture(t, { protocol, definitions: ({ baseRoute }) => ({ 'claude-opus-5-5': baseRoute }) });
  const model = 'ClAuDe-OpUs-5-5';
  const response = await post({ model, tools: [{ name: 'WebSearch', description: 'Search the web', input_schema: { type: 'object', properties: { query: { type: 'string' } } } }] });
  const wire = await response.text();
  assert.equal(response.status, 200, wire);
  assert.equal(JSON.parse(wire).model, model);
  assert.equal(seen.route.length, 1);
  assert.equal(seen.route[0].body.model, 'Org/DeepSeek-V4.1-Flash-1017');
  assert.equal(seen.base.length, 0);
});

test('V0.29.85 HTTP routing applies exact, specific wildcard and catch-all before fallback', async t => {
  const { post, seen } = await fixture(t, { definitions: ({ baseRoute }) => ({
    '*': { ...baseRoute, model: 'Org/Catch-All' },
    'Claude-Opus-*': { ...baseRoute, model: 'Org/Broad' },
    'Claude-Opus-5-*': { ...baseRoute, model: 'Org/Specific' },
    'claude-opus-5-5': { ...baseRoute, model: 'Org/Exact' },
  }) });
  const cases = [['CLAUDE-OPUS-5-5', 'Org/Exact'], ['claude-OPUS-5-6', 'Org/Specific'], ['ClAuDe-Opus-6', 'Org/Broad'], ['Another-Family', 'Org/Catch-All']];
  for (const [model, target] of cases) {
    const response = await post({ model });
    const wire = await response.text();
    assert.equal(response.status, 200, wire);
    assert.equal(JSON.parse(wire).model, model);
    assert.equal(seen.route.at(-1).body.model, target);
  }
  assert.equal(seen.base.length, 0);
});

test('V0.29.85 model catalog advertises concrete aliases and never wildcard patterns', async t => {
  const mixed = await fixture(t, { definitions: ({ baseRoute }) => ({
    'Claude-Opus-*': baseRoute,
    'Claude-Opus-5-5': baseRoute,
    '*': baseRoute,
    'Claude-Sonnet-5': baseRoute,
  }) });
  const response = await fetch(mixed.url + '/v1/models');
  assert.equal(response.status, 200);
  const catalog = await response.json();
  assert.deepEqual(catalog.data.map(model => model.id), ['Claude-Opus-5-5', 'Claude-Sonnet-5']);
  assert.doesNotMatch(JSON.stringify(catalog), /route-key|Org\/DeepSeek|127\.0\.0\.1/);
  assert.equal(mixed.seen.route.length + mixed.seen.base.length, 0);
  const wildcardOnly = await fixture(t);
  const onlyResponse = await fetch(wildcardOnly.url + '/v1/models');
  assert.equal(onlyResponse.status, 200);
  assert.deepEqual(await onlyResponse.json(), { object: 'list', data: [] });
  assert.equal(wildcardOnly.seen.route.length + wildcardOnly.seen.base.length, 0);
});

for (const protocol of ['anthropic', 'openai']) for (const stream of [false, true]) for (const compactUseRoute of [false, true]) {
  test(`V0.29.85 wildcard compact ${protocol} stream=${stream} compact_use_route=${compactUseRoute} keeps full backend policy`, async t => {
    const baseProtocol = protocol === 'anthropic' ? 'openai' : 'anthropic';
    const { post, seen } = await fixture(t, { protocol, baseProtocol,
      definitions: ({ baseRoute }) => ({ 'CLAUDE-OPUS-*': { ...baseRoute, compact_use_route: compactUseRoute } }),
    });
    const model = 'Claude-Opus-5-5';
    const response = await post({ model, stream, messages: [{ role: 'user', content: compactPrompt }], tools: [{ name: 'Read', input_schema: { type: 'object' } }] });
    const wire = await response.text();
    assert.equal(response.status, 200, wire);
    assert.equal(responseModel(wire, '/v1/messages', stream), model);
    const calls = seen[compactUseRoute ? 'route' : 'base'];
    assert.equal(calls.length, 1);
    assert.equal(seen[compactUseRoute ? 'base' : 'route'].length, 0);
    assert.equal(seen.compact.length, 0);
    assert.equal(calls[0].body.model, compactUseRoute ? 'Org/DeepSeek-V4.1-Flash-1017' : 'Org/Base-Physical');
    assert.equal(calls[0].headers.authorization, `Bearer ${compactUseRoute ? 'route' : 'base'}-key`);
    assert.notEqual(calls[0].headers['x-api-key'], 'client-only-key');
    assert.equal(calls[0].path, (compactUseRoute ? protocol : baseProtocol) === 'openai' ? '/v1/chat/completions' : '/v1/messages');
    assert.equal(calls[0].body.tools, undefined);
    assert.equal(calls[0].body.stream, stream);
  });
}

for (const protocol of ['anthropic', 'openai']) test(`V0.29.85 wildcard ${protocol} count_tokens and tokenize use the selected model and key`, async t => {
  const { post, seen } = await fixture(t, { protocol });
  const countResponse = await post({ model: 'clAUDE-oPUS-5-7' }, '/v1/messages/count_tokens');
  const count = await countResponse.json();
  assert.equal(countResponse.status, 200, JSON.stringify(count));
  assert.equal(count.input_tokens, 23);
  const tokenizeResponse = await post({ model: 'ClAuDe-OPUS-5-8', prompt: 'tokenizer input', add_special_tokens: false }, '/tokenize');
  const tokenized = await tokenizeResponse.json();
  assert.equal(tokenizeResponse.status, 200, JSON.stringify(tokenized));
  assert.deepEqual(tokenized, { count: 23, tokens: [11, 22] });
  assert.equal(seen.route.length, 2);
  assert.equal(seen.route[0].path, protocol === 'anthropic' ? '/v1/messages/count_tokens' : '/tokenize');
  assert.equal(seen.route[1].path, '/tokenize');
  assert.ok(seen.route.every(call => call.body.model === 'Org/DeepSeek-V4.1-Flash-1017' && call.headers.authorization === 'Bearer route-key'));
  assert.equal(seen.route[1].body.prompt, 'tokenizer input');
  assert.equal(seen.route[1].body.add_special_tokens, false);
  assert.equal(seen.base.length + seen.other.length + seen.vision.length + seen.compact.length, 0);
});

test('V0.29.85 wildcard native Vision capability is applied while unmatched fallback keeps Base capability', async t => {
  const { post, seen } = await fixture(t, { env: { VLLM_BASE_VISION_ENABLED: 'false' },
    definitions: ({ baseRoute }) => ({ 'VISION-*': { ...baseRoute, vision_enabled: true } }),
  });
  const native = await post({ model: 'Vision-QWEN4', messages: [{ role: 'user', content: [image()] }] });
  const nativeWire = await native.text();
  assert.equal(native.status, 200, nativeWire);
  assert.equal(JSON.parse(nativeWire).model, 'Vision-QWEN4');
  assert.equal(seen.route.length, 1);
  assert.ok(hasImages(seen.route[0].body));
  assert.equal(seen.vision.length, 0);
  assert.equal(seen.base.length, 0);
  const fallback = await post({ model: 'Unmatched-Model', messages: [{ role: 'user', content: [image()] }] });
  const fallbackWire = await fallback.text();
  assert.equal(fallback.status, 200, fallbackWire);
  assert.equal(seen.route.length, 1);
  assert.equal(seen.vision.length, 1);
  assert.ok(seen.base.length > 0);
  assert.ok(seen.base.every(call => call.body.model === 'Org/Base-Physical' && call.headers.authorization === 'Bearer base-key'));
  assert.equal(hasImages(seen.base.at(-1).body), false);
  assert.equal(seen.vision[0].body.model, 'Org/Vision-Physical');
});

test('V0.29.85 parallel mixed-case wildcard requests isolate aliases, upstream names and keys', async t => {
  const { post, seen, config } = await fixture(t, { definitions: ({ baseRoute, urls }) => ({
    'Claude-Opus-*': baseRoute,
    'Claude-Sonnet-*': { url: urls.other, protocol: 'openai', model: 'Org/Qwen4-35B-A3B', api_key: 'other-key' },
  }) });
  const before = JSON.stringify(config.modelRouting);
  const requests = [
    { model: 'CLAUDE-Opus-5-5', endpoint: '/v1/messages', stream: false },
    { model: 'claude-OPUS-5-6', endpoint: '/v1/messages', stream: true },
    { model: 'ClAuDe-Sonnet-5', endpoint: '/v1/messages', stream: false },
    { model: 'CLAUDE-SONNET-6', endpoint: '/v1/chat/completions', stream: true },
    { model: 'claude-opus-7', endpoint: '/v1/chat/completions', stream: false },
    { model: 'claude-sonnet-7', endpoint: '/v1/messages', stream: true },
  ];
  await Promise.all(requests.map(async ({ model, endpoint, stream }) => {
    const response = await post({ model, stream }, endpoint);
    const wire = await response.text();
    assert.equal(response.status, 200, wire);
    assert.equal(responseModel(wire, endpoint, stream), model);
    assert.ok(wire.includes(model.toLowerCase().includes('opus') ? 'Org/DeepSeek-V4.1-Flash-1017' : 'Org/Qwen4-35B-A3B'), wire);
  }));
  assert.equal(seen.route.length, 3);
  assert.equal(seen.other.length, 3);
  assert.ok(seen.route.every(call => call.body.model === 'Org/DeepSeek-V4.1-Flash-1017' && call.headers.authorization === 'Bearer route-key'));
  assert.ok(seen.other.every(call => call.body.model === 'Org/Qwen4-35B-A3B' && call.headers.authorization === 'Bearer other-key'));
  assert.equal(seen.base.length, 0);
  assert.equal(JSON.stringify(config.modelRouting), before);
});
