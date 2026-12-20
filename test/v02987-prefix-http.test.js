import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { loadConfig } from '../src/config.js';
import { createProxyServer } from '../src/services/proxy-server.js';
import { RuntimeClockRegistry } from '../src/proxy/runtime-clock.js';

const tagA = '<system-reminder>PRIVATE_87 authorization remains limited.</system-reminder>';
const tagB = '<system-reminder>Existing plan is unchanged.</system-reminder>';
const text = text => ({ type: 'text', text });
const user = content => ({ role: 'user', content });
const system = content => ({ role: 'system', content });
const historical = [user([text('Keep this local'), text(tagA), text(tagB)]),
  { role: 'assistant', content: [text('Understood.')] }, system('Keep system scope here.'),
  user([text('Continue')])];
const drifted = () => [user([text('Keep this local'), text('\n'+tagA+'\r\n'+tagB+'\n')]), ...historical.slice(1)];
const request = messages => ({ model: 'm', system: 'Initial system.', max_tokens: 64, stream: false, messages });
const safeguard = [{ type: 'dangerous_tool_use', classifier_context: { v: 1, permission_mode: 'auto' } }];
const action = { type: 'tool_use', id: 'tool_87', name: 'Bash', input: { command: 'printf test' } };
const verdict = [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: {
  tool_87: { type: 'evaluated', outcome: 'not_flagged' },
} } }];
const noActions = [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: {} } }];
const toolDefs = [{ name: 'Bash', input_schema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } }];
const compactPrompt = 'Your task is to create a detailed summary of the conversation so far. This summary will be used as context when continuing the conversation.';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return 'http://127.0.0.1:'+server.address().port;
}
const json = (res, value) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
async function fixture(t, { protocol = 'anthropic', runtime = false, env = {}, native = false, local = false, dedicated = false } = {}) {
  const seen = [], logs = [], reviewed = [], compact = [];
  const backend = await listen(t, http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    seen.push({ path: req.url, body, headers: req.headers });
    if (req.url.includes('count_tokens')) return json(res, { input_tokens: 31 });
    if (req.url.includes('tokenize')) return json(res, { count: 31 });
    if (protocol === 'openai') return json(res, { id: 'c87', model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 31, completion_tokens: 1 } });
    return json(res, { id: 'm87', type: 'message', role: 'assistant', model: body.model,
      content: local ? [action] : [text('OK')], stop_reason: local ? 'tool_use' : 'end_turn',
      usage: { input_tokens: 31, output_tokens: 1 }, ...(native ? { safeguard_results: noActions } : {}) });
  }));
  const compactUrl = dedicated && await listen(t, http.createServer(async (req,res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    compact.push(JSON.parse(raw));
    json(res, { choices: [{ message: { role: 'assistant', content: 'Summary: OK.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 31, completion_tokens: 2 } });
  }));
  let nowMs = Date.parse('2026-12-20T00:00:00Z');
  const loaded = loadConfig({ VLLM_BASE_URL: backend+'/v1', VLLM_BASE_API_PROTOCOL: protocol, VLLM_BASE_MODEL: 'physical',
    PROXY_RUNTIME_TIME_ENABLED: String(runtime), PROXY_RUNTIME_TIMEZONE: 'Asia/Taipei',
    PROXY_AUTH_ENABLED: 'false', COMPLETION_PROBE_ENABLED: 'false', MEDIA_HISTORY_NORMALIZATION_ENABLED: 'false',
    MEDIA_CACHE_ENABLED: 'false', LANG_PROCESSOR_ENABLED: 'false', MODEL_RESPONSE_LANGUAGE: 'en-US', LOG_LEVEL: 'info',
    ...(local ? { SAFEGUARDS_MODE: 'local', SAFEGUARDS_REVIEW_URL: backend+'/v1', SAFEGUARDS_REVIEW_MODEL: 'review' } : {}),
    ...(dedicated ? { CONTEXT_COMPACT_URL: compactUrl+'/v1', CONTEXT_COMPACT_MODEL: 'compact' } : {}), ...env });
  const proxy = await listen(t, createProxyServer({ ...loaded, usagePreflightEnabled: false, logSink: entry => logs.push(entry) }, {
    runtimeClockRegistry: new RuntimeClockRegistry({ clock: () => nowMs }),
    ...(local ? { safeguardsReviewer: async (original, answer) => { reviewed.push({ original, answer }); return verdict; } } : {}),
  }));
  async function post(body, path = '/v1/messages', session = 'session-87') {
    const headers = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', ...(session ? { 'x-claude-code-session-id': session } : {}),
      ...(native || local ? { 'anthropic-beta': 'dangerous-tool-use-2026-09-03' } : {}) };
    const r = await fetch(proxy+path, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    const raw = await r.text(); assert.equal(r.status, 200, raw); return JSON.parse(raw);
  }
  return { seen, logs, post, compact, reviewed, advance: () => { nowMs += 360000; } };
}
const count = '/v1/messages/count_tokens';

for (const protocol of ['anthropic','openai']) {
  test('V0.29.87 '+protocol+' count and inference share stable history and runtime clock', async t => {
    const f = await fixture(t, { protocol, runtime: true });
    await f.post(request(historical),count);
    f.advance();
    await f.post(request(drifted()),count);
    f.advance();
    await f.post(request(drifted()));
    assert.equal(f.seen.length,3);
    for (const call of f.seen.slice(1)) assert.deepEqual(call.body.messages, f.seen[0].body.messages);
    const roles = f.seen[2].body.messages.map(m => m.role);
    assert.deepEqual(roles, protocol === 'openai' ? ['system','user','assistant','system','user'] : ['user','assistant','system','user']);
    assert.ok(JSON.stringify(f.seen[2].body).includes('VCC_CONTEXT_META_V1'));
    assert.ok(JSON.stringify(f.seen[2].body).includes('2026-12-20T08:00:00+08:00'));
    assert.equal(f.logs.filter(e => e.event === 'prefix_stabilization' && e.restored_messages === 1).length,2);
    assert.ok(!JSON.stringify(f.logs.filter(e => e.event === 'prefix_stabilization')).includes('PRIVATE_87'));
  });
}

for (const [label,env] of [['audit',{ PREFIX_STABILIZATION_MODE:'audit' }], ['off',{PREFIX_STABILIZATION_MODE:'off'}], ['disabled',{PREFIX_STABILIZATION_ENABLED:'false'}]]) {
  test('V0.29.87 HTTP '+label+' leaves reminder layout unchanged', async t => {
    const f = await fixture(t, { env });
    await f.post(request(historical),count); await f.post(request(drifted()));
    assert.deepEqual(f.seen[1].body.messages,drifted());
    const candidates = f.logs.filter(e => e.event === 'prefix_stabilization' && e.candidate_messages === 1);
    assert.equal(candidates.length,label === 'audit' ? 1 : 0);
  });
}

test('V0.29.87 native safeguards transport keeps opaque context/results and stable messages', async t => {
  const f = await fixture(t, { native:true });
  await f.post({ ...request(historical), safeguards:safeguard },count);
  const out = await f.post({ ...request(drifted()), safeguards:safeguard });
  assert.deepEqual(f.seen[1].body.messages,historical);
  assert.deepEqual(f.seen[1].body.safeguards,safeguard);
  assert.equal(f.seen[1].headers['anthropic-beta'],'dangerous-tool-use-2026-09-03');
  assert.deepEqual(out.safeguard_results,noActions);
});

test('V0.29.87 local reviewer sees normalized original but exact action and context', async t => {
  const f = await fixture(t, { local:true });
  await f.post({ ...request(historical), safeguards:safeguard, tools:toolDefs },count);
  const out = await f.post({ ...request(drifted()), safeguards:safeguard, tools:toolDefs });
  assert.deepEqual(f.seen[1].body.messages,historical);
  assert.equal(f.seen[1].body.safeguards,undefined);
  assert.equal(f.reviewed.length,1);
  assert.deepEqual(f.reviewed[0].original.messages,historical);
  assert.deepEqual(f.reviewed[0].original.safeguards,safeguard);
  assert.deepEqual(f.reviewed[0].answer.content,[action]);
  assert.deepEqual(out.safeguard_results,verdict);
  assert.deepEqual(out.content,[action]);
});

test('V0.29.87 dedicated compact keeps historical system order and resets prior baseline', async t => {
  const f = await fixture(t, { dedicated:true });
  await f.post(request(historical),count);
  await f.post(request([...drifted(),user([text(compactPrompt)])]),count);
  await f.post(request(drifted()));
  assert.deepEqual(f.seen[2].body.messages,historical);
  await f.post(request([...drifted(),user([text(compactPrompt)])]));
  assert.equal(f.compact.length,1);
  assert.deepEqual(f.compact[0].messages.map(m=>m.role),['system','user','assistant','system','user','user']);
  assert.equal(f.compact[0].messages[3].content,'Keep system scope here.');
  await f.post(request(drifted()));
  assert.deepEqual(f.seen.at(-1).body.messages,drifted());
});

test('V0.29.87 unknown/different HTTP session never borrows another session baseline', async t => {
  const f = await fixture(t);
  await f.post(request(historical),count);
  await f.post(request(drifted()),'/v1/messages','other');
  await f.post(request(drifted()),'/v1/messages','');
  assert.deepEqual(f.seen[1].body.messages,drifted());
  assert.deepEqual(f.seen[2].body.messages,drifted());
});

test('V0.29.87 request size guard skips expanded historical layout and resets baseline', async t => {
  const f = await fixture(t, { env: { MAX_REQUEST_BYTES: '1024' } });
  const old = request([user([text('\n'.repeat(200)+tagA)])]);
  const current = request([user([text(tagA)]), { role: 'assistant', content: 'OK' }, user([text('x'.repeat(650))])]);
  assert.ok(Buffer.byteLength(JSON.stringify(old)) < 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(current)) < 1024);
  assert.ok(Buffer.byteLength(JSON.stringify({ ...current, messages: [old.messages[0], ...current.messages.slice(1)] })) > 1024);
  await f.post(old,count);
  await f.post(current);
  assert.deepEqual(f.seen[1].body.messages,current.messages);
  assert.ok(f.logs.some(e => e.event === 'prefix_stabilization' && e.reason === 'request_limit'));
  await f.post(request([user([text(tagA)])]));
  assert.deepEqual(f.seen[2].body.messages,[user([text(tagA)])]);
});

test('V0.29.88 explicit classifier preserves native cache blocks and skips clock', async t => {
  const f = await fixture(t, { runtime: true, env: { CLASSIFIER_MODEL_ALIASES: 'review' } });
  const body = { ...request([user([{type:'text',text:'evidence',cache_control:{type:'ephemeral'}}])]), model:'review', system:[{type:'text',text:'policy',cache_control:{type:'ephemeral'}}] };
  await f.post(body);
  assert.deepEqual(f.seen[0].body, {...body,model:'physical'});
  assert.ok(f.logs.some(x=>x.event==='classifier_cache_usage' && x.cached_input_tokens===null));
});
