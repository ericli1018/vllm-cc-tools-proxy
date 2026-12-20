import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { createProxyServer } from '../src/services/proxy-server.js';
import { collectAnthropicMessageFromSse } from '../src/proxy/anthropic-sse-collector.js';

const compactPrompt = 'Your task is to create a detailed summary of the conversation so far. This summary will be used as context when continuing the conversation.';
const contextMarker = 'PRIVATE_REVIEWER_CONTEXT_HTTP86';
const explanationMarker = 'PRIVATE_REVIEWER_EXPLANATION_HTTP86';
const tools = [
  { type: 'tool_use', id: 'tool_http_allow', name: 'Bash', input: { command: 'echo safe-http86-probe' } },
  { type: 'tool_use', id: 'tool_http_block', name: 'mcp__audit__publish', input: { target: 'external-http86-destination' } },
];
const mixedVerdicts = { verdicts: {
  tool_http_allow: { flagged: false },
  tool_http_block: { flagged: true, explanation: explanationMarker },
} };
const expectedResults = [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: {
  tool_http_allow: { type: 'evaluated', outcome: 'not_flagged' },
  tool_http_block: { type: 'evaluated', outcome: 'flagged', explanation: explanationMarker },
} } }];
const emptyResults = [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: {} } }];
const event = (type, fields = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const data = value => `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\n\n`;
const json = (res, value, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
};
const frames = wire => wire.split(/\r?\n\r?\n/).map(frame => frame.split(/\r?\n/)
  .filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'))
  .filter(value => value && value !== '[DONE]').map(value => JSON.parse(value));

async function listen(t, handler) {
  const server = handler instanceof http.Server ? handler : http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (!res.headersSent) res.writeHead(500);
      res.end(error.message);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function readRequest(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return { body: JSON.parse(Buffer.concat(chunks).toString('utf8')), path: req.url, headers: req.headers };
}

function mainMessage(model, label, summary) {
  return { id: 'msg_http86', type: 'message', role: 'assistant', model,
    content: [{ type: 'text', text: summary ? `Summary: ${label}.` : `Original response from ${label}.` },
      ...(summary ? [] : structuredClone(tools))],
    stop_reason: summary ? 'end_turn' : 'tool_use', stop_sequence: null,
    usage: { input_tokens: 23, output_tokens: 9 } };
}

function anthropicStream(message) {
  let wire = event('message_start', { message: { ...message, content: [], stop_reason: null } });
  for (const [index, block] of message.content.entries()) {
    if (block.type === 'text') {
      wire += event('content_block_start', { index, content_block: { type: 'text', text: '' } });
      wire += event('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
    } else {
      const args = JSON.stringify(block.input), split = Math.ceil(args.length / 2);
      wire += event('content_block_start', { index, content_block: { ...block, input: {} } });
      for (const partial_json of [args.slice(0, split), args.slice(split)]) {
        wire += event('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json } });
      }
    }
    wire += event('content_block_stop', { index });
  }
  return wire + event('message_delta', { delta: { stop_reason: message.stop_reason, stop_sequence: null },
    usage: { output_tokens: 9 } }) + event('message_stop');
}

function openaiCompletion(message) {
  const calls = message.content.filter(block => block.type === 'tool_use').map(block => ({
    id: block.id, type: 'function', function: { name: block.name, arguments: JSON.stringify(block.input) },
  }));
  return { id: 'chat_http86', object: 'chat.completion', model: message.model,
    choices: [{ index: 0, finish_reason: calls.length ? 'tool_calls' : 'stop', message: {
      role: 'assistant', content: message.content[0].text, ...(calls.length ? { tool_calls: calls } : {}),
    } }], usage: { prompt_tokens: 23, completion_tokens: 9 } };
}

function openaiStream(message) {
  const completion = openaiCompletion(message), choice = completion.choices[0];
  const chunk = (delta, finish_reason = null, usage) => data({ id: completion.id, object: 'chat.completion.chunk',
    model: message.model, choices: [{ index: 0, delta, finish_reason }], ...(usage ? { usage } : {}) });
  let wire = chunk({ role: 'assistant', content: choice.message.content });
  for (const [index, call] of (choice.message.tool_calls || []).entries()) {
    const split = Math.ceil(call.function.arguments.length / 2);
    wire += chunk({ tool_calls: [{ index, id: call.id, type: 'function',
      function: { name: call.function.name, arguments: call.function.arguments.slice(0, split) } }] });
    wire += chunk({ tool_calls: [{ index, function: { arguments: call.function.arguments.slice(split) } }] });
  }
  return wire + chunk({}, choice.finish_reason, completion.usage) + data('[DONE]');
}

function answerMessage(res, protocol, body, message) {
  if (!body.stream) return json(res, protocol === 'anthropic' ? message : openaiCompletion(message));
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(protocol === 'anthropic' ? anthropicStream(message) : openaiStream(message));
}

async function fixture(t, { protocol = 'anthropic', baseProtocol = 'anthropic', routing = true,
  compactUseRoute = true, summary = false, dedicated = null, dedicatedFailure = false,
  reviewerProtocol = 'openai', reviewerKey = 'reviewer-only-key', reviewMode = 'mixed', managedWeb = false,
  webService = false, env = {} } = {}) {
  const seen = { route: [], base: [], compact: [], reviewer: [], search: [], fetch: [], timeline: [], logs: [] };
  const backend = (label, selectedProtocol) => listen(t, async (req, res) => {
    const call = await readRequest(req);
    seen[label].push(call);
    if (call.path.includes('/count_tokens')) return json(res, { input_tokens: 73 });
    if (call.path.includes('/tokenize')) return json(res, { count: 73, tokens: [11, 22] });
    seen.timeline.push(`generation:${label}`);
    const message = mainMessage(call.body.model, label.toUpperCase(), summary || managedWeb);
    if (managedWeb && label === 'route' && seen.route.length === 1) {
      message.content.push(
        { type: 'tool_use', id: 'tool_http_allow', name: 'web_search', input: { query: 'HTTP86 public reference' } },
        { type: 'tool_use', id: 'tool_http_block', name: 'web_fetch', input: { url: 'https://blocked-http86.example.invalid/private-export' } },
      );
      message.stop_reason = 'tool_use';
    }
    answerMessage(res, selectedProtocol, call.body, message);
  });
  const baseUrl = await backend('base', baseProtocol), routeUrl = await backend('route', protocol);
  const compactUrl = await listen(t, async (req, res) => {
    seen.compact.push(await readRequest(req));
    if (dedicatedFailure) return json(res, { error: 'Dedicated compact unavailable in this test.' }, 500);
    json(res, dedicated === 'ollama'
      ? { message: { role: 'assistant', content: 'Summary: DEDICATED.' }, prompt_eval_count: 23, eval_count: 9 }
      : { choices: [{ message: { role: 'assistant', content: 'Summary: DEDICATED.' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 23, completion_tokens: 9 } });
  });
  const reviewerUrl = await listen(t, async (req, res) => {
    seen.reviewer.push(await readRequest(req));
    seen.timeline.push('review');
    if (reviewMode === 'timeout') return;
    if (reviewMode === 'http-error') return json(res, { error: 'PRIVATE_REVIEWER_HTTP_ERROR' }, 500);
    const text = reviewMode === 'malformed' ? 'PRIVATE_REVIEWER_MALFORMED_OUTPUT'
      : JSON.stringify(reviewMode === 'missing' ? { verdicts: { tool_http_allow: { flagged: false } } } : mixedVerdicts);
    json(res, reviewerProtocol === 'anthropic'
      ? { id: 'msg_reviewer86', type: 'message', role: 'assistant', model: 'Review/Independent-Case',
        stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 100, output_tokens: 20 } }
      : { id: 'chat_reviewer86', object: 'chat.completion', model: 'Review/Independent-Case',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }],
        usage: { prompt_tokens: 100, completion_tokens: 20 } });
  });
  const searchUrl = managedWeb || webService ? await listen(t, async (req, res) => {
    seen.search.push({ path: req.url, headers: req.headers });
    seen.timeline.push('execute-search');
    json(res, { results: [{ title: 'Public reference', url: 'https://example.com/reference', content: 'Reference snippet.' }] });
  }) : '';
  const fetchUrl = managedWeb || webService ? await listen(t, async (req, res) => {
    seen.fetch.push(await readRequest(req));
    seen.timeline.push('execute-fetch');
    json(res, { markdown: 'HTTP86 enrichment result from fetch mock.' });
  }) : '';
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'safeguards-http86-'));
  t.after(() => fs.rm(cacheRoot, { recursive: true, force: true }));
  const loaded = loadConfig({
    VLLM_BASE_URL: `${baseUrl}/base/v1`, VLLM_BASE_MODEL: 'Main/Base-Case',
    VLLM_BASE_API_PROTOCOL: baseProtocol, VLLM_BASE_API_KEY: 'base-only-key',
    ...(routing ? { VLLM_MODEL_ROUTES: JSON.stringify({ 'cLaUdE-oPuS-*': {
      url: `${routeUrl}/route/v1/messages`, protocol, model: 'Main/Route-Case',
      api_key: 'route-only-key', compact_use_route: compactUseRoute,
    } }) } : {}),
    VLLM_MODEL_ROUTING_UNKNOWN_MODEL: 'fallback',
    SAFEGUARDS_MODE: 'local', SAFEGUARDS_REVIEW_URL: `${reviewerUrl}/reviewer/v1`,
    SAFEGUARDS_REVIEW_MODEL: 'Review/Independent-Case', SAFEGUARDS_REVIEW_PROTOCOL: reviewerProtocol,
    SAFEGUARDS_REVIEW_API_KEY: reviewerKey,
    ...(dedicated ? { CONTEXT_COMPACT_URL: `${compactUrl}/compact`, CONTEXT_COMPACT_PROVIDER: dedicated,
      CONTEXT_COMPACT_MODEL: 'Dedicated/Compact-Case', CONTEXT_COMPACT_API_KEY: 'compact-only-key' } : {}),
    ...(managedWeb || webService ? { SEARXNG_URL: searchUrl, WEB_FETCH_URL: fetchUrl } : {}),
    PROXY_AUTH_ENABLED: 'false', PROXY_RUNTIME_TIME_ENABLED: 'false', COMPLETION_PROBE_ENABLED: 'false',
    LANG_PROCESSOR_ENABLED: 'false', WEB_FETCH_PROCESSOR_ENABLED: 'false', MEDIA_HISTORY_NORMALIZATION_ENABLED: 'false',
    MEDIA_CACHE_ENABLED: 'false', MODEL_RESPONSE_LANGUAGE: 'en-US', LOG_LEVEL: 'info', ...env,
  });
  const config = { ...loaded, usagePreflightEnabled: false, logSink: entry => seen.logs.push(entry),
    cache: { ...loaded.cache, rootDir: cacheRoot, maxBytes: 0, retentionMs: 60000 } };
  const proxyUrl = await listen(t, createProxyServer(config));
  const post = (body, endpoint = '/v1/messages?beta=true') => fetch(proxyUrl + endpoint, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer client-only-secret',
      'x-api-key': 'client-x-only-secret', 'anthropic-beta': 'dangerous-tool-use-2026-09-03,future-beta',
      'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  return { seen, post, config };
}

function request(overrides = {}) {
  return { model: 'CLAUDE-Opus-5-5', max_tokens: 512, stream: false,
    system: [{ type: 'text', text: 'Original system' }],
    messages: [{ role: 'user', content: 'Run the echo probe only; do not publish anything.' }],
    tools: tools.map(block => ({ name: block.name, input_schema: { type: 'object' } })),
    safeguards: [{ type: 'dangerous_tool_use', classifier_context: {
      v: 1, permission_mode: 'auto', context_marker: contextMarker,
    } }], ...overrides };
}

async function messageResponse(response, stream) {
  const wire = await response.text();
  assert.equal(response.status, 200, wire);
  const value = stream
    ? await collectAnthropicMessageFromSse({ body: Readable.from([Buffer.from(wire)]) })
    : JSON.parse(wire);
  if (stream && value.safeguard_results) {
    const reviewed = frames(wire).filter(frame => frame.delta?.safeguard_results);
    assert.equal(reviewed.length, 1, 'one final SSE delta carries the complete review map');
    assert.deepEqual(reviewed[0].delta.safeguard_results, value.safeguard_results);
    assert.equal(frames(wire).at(-1)?.type, 'message_stop');
  }
  return value;
}

function assertStripped(call, protocol) {
  assert.equal(Object.hasOwn(call.body, 'safeguards'), false);
  assert.doesNotMatch(JSON.stringify(call.body), new RegExp(contextMarker));
  assert.doesNotMatch(call.headers['anthropic-beta'] || '', /dangerous-tool-use-2026-09-03/);
  if (protocol === 'anthropic') assert.equal(call.headers['anthropic-beta'], 'future-beta');
}

function assertPrivateLogs(seen) {
  assert.doesNotMatch(JSON.stringify(seen.logs), /PRIVATE_REVIEWER_|client-only-secret|client-x-only-secret|reviewer-only-key|route-only-key|base-only-key|compact-only-key|safe-http86-probe|external-http86-destination/);
}

for (const protocol of ['anthropic', 'openai']) for (const stream of [false, true]) {
  test(`V0.29.86 local review over HTTP ${protocol} ${stream ? 'SSE' : 'JSON'} preserves two mixed tool verdicts and wildcard case`, async t => {
    const reviewerProtocol = stream ? 'anthropic' : 'openai';
    const p = await fixture(t, { protocol, reviewerProtocol }), input = request({ stream });
    const value = await messageResponse(await p.post(input), stream);
    assert.equal(value.model, input.model);
    assert.deepEqual(value.content, mainMessage(input.model, 'ROUTE', false).content);
    assert.deepEqual(value.safeguard_results, expectedResults);
    assert.equal(p.seen.route.length, 1);
    assert.equal(p.seen.base.length + p.seen.compact.length, 0);
    const generation = p.seen.route[0];
    assert.equal(generation.body.model, 'Main/Route-Case');
    assert.equal(generation.path.split('?')[0], protocol === 'anthropic' ? '/route/v1/messages' : '/route/v1/chat/completions');
    assert.equal(generation.headers.authorization, 'Bearer route-only-key');
    assert.notEqual(generation.headers['x-api-key'], 'client-x-only-secret');
    assertStripped(generation, protocol);
    assert.equal(p.seen.reviewer.length, 1, 'all current tools are reviewed in one independent request');
    const review = p.seen.reviewer[0];
    assert.equal(review.path, reviewerProtocol === 'anthropic' ? '/reviewer/v1/messages' : '/reviewer/v1/chat/completions');
    assert.equal(review.body.model, 'Review/Independent-Case');
    assert.equal(review.body.stream, false);
    assert.equal(review.body.max_tokens, p.config.safeguards.maxTokens);
    for (const field of ['safeguards', 'tools', 'tool_choice']) assert.equal(Object.hasOwn(review.body, field), false);
    assert.equal(review.headers['anthropic-beta'], undefined);
    assert.equal(review.headers.authorization, reviewerProtocol === 'openai' ? 'Bearer reviewer-only-key' : undefined);
    assert.equal(review.headers['x-api-key'], reviewerProtocol === 'anthropic' ? 'reviewer-only-key' : undefined);
    const reviewBody = JSON.stringify(review.body);
    for (const required of [contextMarker, ...tools.map(block => block.id), 'safe-http86-probe', 'external-http86-destination']) {
      assert.ok(reviewBody.includes(required), `${required} reaches the reviewer`);
    }
    assert.doesNotMatch(JSON.stringify(review.headers), /client-only-secret|client-x-only-secret|route-only-key|base-only-key/);
    assertPrivateLogs(p.seen);
  });
}

test('V0.29.86 HTTP reviewer with no key never inherits client, route or Base credentials', async t => {
  const p = await fixture(t, { reviewerKey: '' });
  const value = await messageResponse(await p.post(request()), false);
  assert.deepEqual(value.safeguard_results, expectedResults);
  assert.equal(p.seen.reviewer.length, 1);
  assert.equal(p.seen.reviewer[0].headers.authorization, undefined);
  assert.equal(p.seen.reviewer[0].headers['x-api-key'], undefined);
});

test('V0.29.86 HTTP request without safeguards never calls the configured reviewer', async t => {
  const p = await fixture(t), input = request();
  delete input.safeguards;
  const value = await messageResponse(await p.post(input), false);
  assert.equal(p.seen.route.length, 1);
  assert.equal(p.seen.reviewer.length, 0);
  assert.equal(Object.hasOwn(value, 'safeguard_results'), false);
  assert.deepEqual(value.content.filter(block => block.type === 'tool_use'), tools);
});

for (const stream of [false, true]) {
  test(`V0.29.86 no-tool HTTP response has an available empty review set without classifier inference (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t, { summary: true });
    const value = await messageResponse(await p.post(request({ stream })), stream);
    assert.deepEqual(value.safeguard_results, emptyResults);
    assert.equal(p.seen.reviewer.length, 0);
    assert.equal(p.seen.route.length, 1);
  });
}

for (const reviewMode of ['malformed', 'missing', 'http-error', 'timeout']) {
  test(`V0.29.86 HTTP reviewer ${reviewMode} produces unavailable decisions, never implicit approval`, async t => {
    const p = await fixture(t, { reviewMode,
      env: reviewMode === 'timeout' ? { SAFEGUARDS_REVIEW_TIMEOUT_MS: '1000' } : {} });
    const value = await messageResponse(await p.post(request()), false);
    const verdicts = value.safeguard_results[0].status.tool_uses;
    assert.deepEqual(Object.keys(verdicts).sort(), tools.map(block => block.id).sort());
    for (const verdict of Object.values(verdicts)) {
      assert.equal(verdict.type, 'unavailable');
      assert.equal(verdict.reason, reviewMode === 'timeout' ? 'timeout' : 'error');
      assert.equal(Object.hasOwn(verdict, 'outcome'), false);
    }
    assert.equal(p.seen.reviewer.length, 1, 'classification failures do not create retry or recursion loops');
    assert.equal(p.seen.route.length, 1);
    assertPrivateLogs(p.seen);
  });
}

for (const [label, safeguards] of [
  ['non-array', {}],
  ['unknown type', [{ type: 'future_safeguard', classifier_context: {} }]],
  ['missing context', [{ type: 'dangerous_tool_use' }]],
  ['non-object context', [{ type: 'dangerous_tool_use', classifier_context: 'opaque-string' }]],
  ['future version', [{ type: 'dangerous_tool_use', classifier_context: { v: 2 } }]],
]) {
  test(`V0.29.86 invalid local HTTP safeguards rejects ${label} before network requests`, async t => {
    const p = await fixture(t), response = await p.post(request({ safeguards }));
    const wire = await response.text();
    assert.equal(response.status, 400, wire);
    assert.match(wire, /safeguards/i);
    assert.equal(p.seen.route.length + p.seen.base.length + p.seen.compact.length + p.seen.reviewer.length, 0);
  });
}

for (const [label, overrides] of [
  ...['code_execution_20250825', 'advisor_20260101', 'mcp_toolset', 'future_server_20270101']
    .map(type => [type, { tools: [{ type, name: 'native_test_tool' }] }]),
  ['remote MCP servers', { mcp_servers: [{ type: 'url', name: 'external', url: 'https://mcp-http86.example.invalid' }] }],
]) {
  test(`V0.29.86 local safeguards HTTP rejects unsupported execution ${label} before network requests`, async t => {
    const p = await fixture(t), response = await p.post(request(overrides));
    const wire = await response.text();
    assert.equal(response.status, 400, wire);
    assert.equal(JSON.parse(wire).error.type, 'local_safeguards_unsupported_server_tool');
    assert.equal(p.seen.route.length + p.seen.base.length + p.seen.compact.length + p.seen.reviewer.length, 0);
  });
}

for (const stream of [false, true]) {
  test(`V0.29.86 managed native Web over HTTP reviews before execution and binds mixed verdicts to server IDs (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t, { managedWeb: true });
    const input = request({ stream,
      messages: [{ role: 'user', content: 'Search the public reference only. Do not fetch the private export.' }],
      tools: [{ type: 'web_search_20250305', name: 'web_search' }, { type: 'web_fetch_20250910', name: 'web_fetch' }],
    });
    const value = await messageResponse(await p.post(input), stream);
    assert.equal(value.model, input.model);
    assert.equal(p.seen.reviewer.length, 1, 'one complete pre-execution batch review is sufficient');
    assert.equal(p.seen.search.length, 1, 'the explicitly allowed search executes');
    assert.equal(p.seen.fetch.length, 0, 'the flagged fetch never reaches its HTTP service');
    assert.equal(p.seen.route.length, 2, 'one generation resumes after allowed and blocked tool results');
    assert.deepEqual(p.seen.timeline, ['generation:route', 'review', 'execute-search', 'generation:route']);
    const uses = value.content.filter(block => block.type === 'server_tool_use');
    assert.equal(uses.length, 2);
    for (const use of uses) assert.match(use.id, /^srvtoolu_/);
    const search = uses.find(block => block.name === 'web_search');
    const fetchUse = uses.find(block => block.name === 'web_fetch');
    assert.ok(search);
    assert.ok(fetchUse);
    const verdicts = value.safeguard_results[0].status.tool_uses;
    assert.deepEqual(Object.keys(verdicts).sort(), uses.map(block => block.id).sort());
    assert.equal(verdicts[search.id].outcome, 'not_flagged');
    assert.equal(verdicts[fetchUse.id].outcome, 'flagged');
    assert.equal(Object.hasOwn(verdicts, 'tool_http_allow'), false);
    assert.equal(Object.hasOwn(verdicts, 'tool_http_block'), false);
    const searchResult = value.content.find(block => block.type === 'web_search_tool_result');
    const fetchResult = value.content.find(block => block.type === 'web_fetch_tool_result');
    assert.equal(searchResult.tool_use_id, search.id);
    assert.equal(fetchResult.tool_use_id, fetchUse.id);
    assert.equal(fetchResult.content.type, 'web_fetch_tool_result_error');
    for (const call of p.seen.route) assertStripped(call, 'anthropic');
    assert.doesNotMatch(JSON.stringify(p.seen.route[1].body), new RegExp(explanationMarker));
    assertPrivateLogs(p.seen);
  });
}

for (const cached of [false, true]) for (const stream of [false, true]) {
  test(`V0.29.86 local safeguards preserves a historical WebFetch permission denial without ${cached ? 'cached substitution' : 'automatic retry'} (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t, { summary: true, webService: true });
    const denied = { type: 'tool_result', tool_use_id: 'historical_webfetch_http86', is_error: true,
      content: 'Permission denied by the user. Do not retry this WebFetch.' };
    const history = [
      { role: 'user', content: 'Explain the previously denied fetch without retrying it.' },
      { role: 'assistant', content: [{ type: 'tool_use', id: denied.tool_use_id, name: 'WebFetch',
        input: { url: 'https://denied-http86.example.invalid/private-export', prompt: 'Read the document.' } }] },
      { role: 'user', content: [denied] },
    ];
    const input = request({ stream, tools: [], messages: history,
      metadata: { user_id: JSON.stringify({ session_id: 'historical-webfetch-http86' }) } });
    if (cached) {
      // Warm the existing legacy enrichment cache through its public HTTP path.
      // The later guarded denial must not be replaced by this earlier result.
      const warm = structuredClone(input);
      delete warm.safeguards;
      warm.stream = false;
      warm.messages.at(-1).content[0].content = 'WebFetch failed: simulated temporary network failure.';
      await messageResponse(await p.post(warm), false);
      assert.equal(p.seen.fetch.length, 1, 'the unguarded request exercises legacy enrichment');
      const warmedBlock = p.seen.route[0].body.messages.at(-1).content[0];
      assert.equal(Object.hasOwn(warmedBlock, 'is_error'), false);
      assert.match(warmedBlock.content, /HTTP86 enrichment result from fetch mock/);
    }
    const fetchCount = p.seen.fetch.length;
    const value = await messageResponse(await p.post(input), stream);
    assert.equal(p.seen.fetch.length, fetchCount, 'local review never retries a denied historical fetch');
    assert.equal(p.seen.search.length, 0);
    assert.equal(p.seen.reviewer.length, 0, 'historical tools are not new actions to reauthorize');
    assert.equal(p.seen.route.length, cached ? 2 : 1);
    const forwarded = p.seen.route.at(-1).body.messages.at(-1).content[0];
    assert.deepEqual(forwarded, denied, 'the original error, denial text and tool ID remain intact');
    assert.deepEqual(value.safeguard_results, emptyResults);
    assertStripped(p.seen.route.at(-1), 'anthropic');
  });
}

for (const baseProtocol of ['anthropic', 'openai']) for (const stream of [false, true]) {
  test(`V0.29.86 compact_use_route=false HTTP uses the complete ${baseProtocol} Base route with local review (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t, { protocol: baseProtocol === 'anthropic' ? 'openai' : 'anthropic',
      baseProtocol, compactUseRoute: false, summary: true, dedicated: 'vllm' });
    const input = request({ stream, messages: [{ role: 'user', content: compactPrompt }] });
    const value = await messageResponse(await p.post(input), stream);
    assert.equal(value.model, input.model);
    assert.deepEqual(value.safeguard_results, emptyResults);
    assert.match(value.content[0].text, /Summary: BASE/);
    assert.equal(p.seen.base.length, 1);
    assert.equal(p.seen.route.length + p.seen.compact.length + p.seen.reviewer.length, 0);
    const call = p.seen.base[0];
    assert.equal(call.path.split('?')[0], baseProtocol === 'anthropic' ? '/base/v1/messages' : '/base/v1/chat/completions');
    assert.equal(call.body.model, 'Main/Base-Case');
    assert.equal(call.headers.authorization, 'Bearer base-only-key');
    assert.equal(Object.hasOwn(call.body, 'tools'), false);
    assertStripped(call, baseProtocol);
  });
}

for (const dedicated of ['vllm', 'ollama']) for (const stream of [false, true]) {
  test(`V0.29.86 dedicated ${dedicated} compact HTTP summary returns an empty review map (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t, { routing: false, summary: true, dedicated });
    const input = request({ stream, messages: [{ role: 'user', content: compactPrompt }] });
    const value = await messageResponse(await p.post(input), stream);
    assert.equal(value.model, input.model);
    assert.match(value.content[0].text, /Summary: DEDICATED/);
    assert.deepEqual(value.safeguard_results, emptyResults);
    assert.equal(p.seen.compact.length, 1);
    assert.equal(p.seen.route.length + p.seen.base.length + p.seen.reviewer.length, 0);
    const call = p.seen.compact[0];
    assert.equal(call.path, dedicated === 'vllm' ? '/compact/v1/chat/completions' : '/compact/api/chat');
    assert.equal(call.body.model, 'Dedicated/Compact-Case');
    assert.equal(call.body.stream, false);
    assert.equal(call.headers.authorization, 'Bearer compact-only-key');
    assert.equal(call.headers['x-api-key'], undefined);
    assert.equal(call.headers['anthropic-beta'], undefined);
    assert.equal(Object.hasOwn(call.body, 'safeguards'), false);
    assert.equal(Object.hasOwn(call.body, 'tools'), false);
    assert.doesNotMatch(JSON.stringify(call.body), new RegExp(contextMarker));
  });
}

for (const dedicatedFailure of [false, true]) for (const stream of [false, true]) {
  test(`V0.29.86 no-alias Anthropic compact HTTP ${dedicatedFailure ? 'dedicated failure fallback' : 'dedicated disabled'} retains safeguards (${stream ? 'SSE' : 'JSON'})`, async t => {
    const p = await fixture(t, { routing: false, summary: true,
      dedicated: dedicatedFailure ? 'vllm' : null, dedicatedFailure });
    const value = await messageResponse(await p.post(request({ stream,
      messages: [{ role: 'user', content: compactPrompt }] })), stream);
    assert.match(value.content[0].text, /Summary: BASE/);
    assert.deepEqual(value.safeguard_results, emptyResults);
    assert.equal(p.seen.base.length, 1);
    assert.equal(p.seen.compact.length, dedicatedFailure ? 1 : 0);
    assert.equal(p.seen.route.length + p.seen.reviewer.length, 0);
    assert.equal(p.seen.base[0].body.model, 'Main/Base-Case');
    assertStripped(p.seen.base[0], 'anthropic');
  });
}

for (const protocol of ['anthropic', 'openai']) {
  test(`V0.29.86 local safeguards HTTP token counting over ${protocol} never invokes the reviewer`, async t => {
    const p = await fixture(t, { protocol }), response = await p.post(request(), '/v1/messages/count_tokens');
    const wire = await response.text();
    assert.equal(response.status, 200, wire);
    assert.equal(JSON.parse(wire).input_tokens, 73);
    assert.equal(p.seen.route.length, 1);
    assert.equal(p.seen.base.length + p.seen.compact.length + p.seen.reviewer.length, 0);
    const call = p.seen.route[0];
    assert.equal(call.path, protocol === 'anthropic' ? '/route/v1/messages/count_tokens' : '/route/tokenize');
    assert.equal(call.body.model, 'Main/Route-Case');
    assert.equal(call.headers.authorization, 'Bearer route-only-key');
    assertStripped(call, protocol);
  });
}
