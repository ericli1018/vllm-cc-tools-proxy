import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { loadConfig } from '../src/config.js';
import { createProxyServer } from '../src/services/proxy-server.js';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function read(req) { let body = ''; for await (const chunk of req) body += chunk; return JSON.parse(body); }
function message(model, text) {
  return {
    id: 'msg-no-card', type: 'message', role: 'assistant', model,
    content: [{ type: 'text', text }], stop_reason: 'end_turn',
    usage: { input_tokens: 9, output_tokens: 3 },
  };
}
function request(extra = {}) {
  return {
    model: 'client-alias', max_tokens: 64, stream: true,
    messages: [{ role: 'user', content: '請完成這個操作' }],
    ...extra,
  };
}
async function setup(t, { delayMs = 0 } = {}) {
  const upstreamBodies = [];
  const backend = await listen(t, http.createServer(async (req, res) => {
    const body = await read(req);
    upstreamBodies.push(body);
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(message(body.model, '操作完成')));
  }));
  const logs = [];
  const cfg = {
    ...loadConfig({
      VLLM_BASE_URL: `${backend}/v1`, VLLM_BASE_MODEL: 'physical-model',
      VLLM_BASE_API_PROTOCOL: 'anthropic', LOG_LEVEL: 'info',
      COMPLETION_PROBE_ENABLED: 'false', PROXY_RUNTIME_TIME_ENABLED: 'false',
      PROGRESS_VISIBLE_AFTER_MS: '15',
    }),
    usagePreflightEnabled: false,
    logSink: (entry) => logs.push(entry),
  };
  const proxy = await listen(t, createProxyServer(cfg));
  const post = async (body) => {
    const response = await fetch(`${proxy}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-claude-code-session-id': 's-no-banner' },
      body: JSON.stringify(body),
    });
    return { status: response.status, text: await response.text() };
  };
  return { backend, proxy, post, upstreamBodies, logs };
}
function assertNoBanner(wire, logs) {
  assert.doesNotMatch(wire, /CC TOOL PROXY|VERSION\s+|UPTIME\s+|╭─◆/);
  assert.equal(logs.filter((entry) => String(entry.event || '').startsWith('startup_banner_')).length, 0);
}

test('V0.29.83 plain SSE still emits ordinary progress and model output without initial banner', async (t) => {
  const f = await setup(t, { delayMs: 100 });
  const response = await f.post(request());
  assert.equal(response.status, 200);
  assertNoBanner(response.text, f.logs);
  assert.match(response.text, /event: ping/);
  assert.match(response.text, /Processing|處理中/);
  assert.match(response.text, /操作完成/);
  assert.match(response.text, /event: message_stop/);
  assert.equal(f.upstreamBodies.length, 1);
});

test('V0.29.83 managed Tool Search SSE keeps tool schemas and reply but omits startup banner', async (t) => {
  const f = await setup(t);
  const response = await f.post(request({
    tools: [
      { name: 'tool_search_tool_bm25', type: 'tool_search_tool_bm25_20251119' },
      { name: 'mcp__figma__get_nodes', description: 'Inspect Figma nodes', defer_loading: true,
        input_schema: { type: 'object', properties: { node_id: { type: 'string' } } } },
    ],
  }));
  assert.equal(response.status, 200, response.text);
  assertNoBanner(response.text, f.logs);
  assert.match(response.text, /操作完成/);
  assert.match(response.text, /event: message_stop/);
  assert.equal(f.upstreamBodies.length, 1);
  assert.ok(f.upstreamBodies[0].tools.some((tool) => tool.name === 'tool_search_tool_bm25'));
});
