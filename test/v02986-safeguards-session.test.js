import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createLocalSafeguardsSession, reviewLocalSafeguardsStream, stripLocalSafeguardsHeaders, stripLocalSafeguardsRequest } from '../src/services/safeguards-session.js';
import { emitFinalAnthropicResponse, pipeAnthropicUpstreamStream } from '../src/proxy/anthropic-sse.js';
import { assertLocalSafeguardsExecutionSupported } from '../src/proxy/server-capabilities.js';

const verdict = outcome => ({ type: 'evaluated', outcome });
const results = uses => [{ type: 'dangerous_tool_use', status: { type: 'available', tool_uses: uses } }];
const usesOf = message => message.safeguard_results[0].status.tool_uses;
const tool = (id = 't1', name = 'Bash', input = { command: 'echo hello' }) => ({ type: 'tool_use', id, name, input });
const message = content => ({ type: 'message', role: 'assistant', id: 'm', model: 'local', content, stop_reason: 'tool_use', usage: {} });
const request = () => ({ model: 'Claude-Opus-X', messages: [{ role: 'user', content: 'Read the project only.' }],
  safeguards: [{ type: 'dangerous_tool_use', classifier_context: { v: 1, permission_mode: 'auto' } }] });
const frame = (type, fields = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const start = () => frame('message_start', { message: { ...message([]), stop_reason: null } });
const toolFrames = (input = '{"command":"echo 你好"}') => [
  frame('content_block_start', { index: 0, content_block: tool('t1', 'Bash', {}) }),
  frame('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: input } }),
  frame('content_block_stop', { index: 0 }),
];
const end = (reason = 'tool_use') => [frame('message_delta', { delta: { stop_reason: reason }, usage: { output_tokens: 9 } }), frame('message_stop')];
const body = chunks => Readable.from(chunks.map(value => Buffer.from(value)));
async function collect(iterator) { let output = ''; for await (const part of iterator) output += part; return output; }

test('local generation removes only its safeguard and paired beta', () => {
  const input = request();
  const clean = stripLocalSafeguardsRequest(input);
  assert.equal(Object.hasOwn(clean, 'safeguards'), false);
  assert.ok(input.safeguards);
  assert.deepEqual(stripLocalSafeguardsHeaders({ 'Anthropic-Beta': ['dangerous-tool-use-2026-09-03', 'future-beta'], authorization: 'untouched' }), {
    'Anthropic-Beta': 'future-beta', authorization: 'untouched',
  });
  assert.deepEqual(stripLocalSafeguardsHeaders({ 'anthropic-beta': ' dangerous-tool-use-2026-09-03 ' }), {});
});

test('session retains original authorization while generation changes and runtime evidence stay separate', async () => {
  const original = request();
  let observed;
  const session = createLocalSafeguardsSession({ request: original, review: async (req, msg, options) => {
    observed = { req, msg, options }; return results({ t1: verdict('not_flagged') });
  } });
  original.messages[0].content = 'Changed by generation processing';
  await session.authorizeToolUses([tool()], { request: { messages: [{ role: 'user', content: 'Proxy-generated continuation' }] } });
  assert.equal(observed.req.messages[0].content, 'Read the project only.');
  assert.equal(observed.options.runtimeMessages[0].content, 'Proxy-generated continuation');
  assert.equal(observed.msg.content[0].input.command, 'echo hello');
});

test('client tools are judged exactly once as a batch with mixed results', async () => {
  let calls = 0;
  const session = createLocalSafeguardsSession({ request: request(), review: async (_req, msg) => {
    calls += 1; assert.deepEqual(msg.content.map(item => item.id), ['safe', 'blocked']);
    return results({ safe: verdict('not_flagged'), blocked: verdict('flagged') });
  } });
  const response = await session.reviewResponse(message([tool('safe'), tool('blocked')]));
  assert.equal(calls, 1);
  assert.equal(usesOf(response).safe.outcome, 'not_flagged');
  assert.equal(usesOf(response).blocked.outcome, 'flagged');
});

test('no tool response returns an empty review without calling classifier', async () => {
  const session = createLocalSafeguardsSession({ request: request(), review: async () => { throw new Error('unexpected call'); } });
  const response = await session.reviewResponse(message([{ type: 'text', text: 'Summary: kept' }]));
  assert.deepEqual(Object.keys(usesOf(response)), []);
});

test('missing results never become an allow verdict', async () => {
  const session = createLocalSafeguardsSession({ request: request(), review: async () => results({}) });
  const response = await session.reviewResponse(message([tool()]));
  assert.equal(usesOf(response).t1.type, 'unavailable');
  const decisions = await session.authorizeToolUses([tool()]);
  assert.equal(decisions.get('t1').allowed, false);
});

for (const id of ['', '   ', null]) {
  test(`invalid client tool id ${JSON.stringify(id)} fails before review`, async () => {
    const session = createLocalSafeguardsSession({ request: request(), review: async () => { throw new Error('must not review'); } });
    await assert.rejects(session.reviewResponse(message([tool(id)])), { code: 'invalid_safeguards_response' });
  });
}

test('duplicate IDs cannot share a verdict', async () => {
  const session = createLocalSafeguardsSession({ request: request(), review: async () => { throw new Error('must not review'); } });
  await assert.rejects(session.reviewResponse(message([tool(), tool()])), { code: 'invalid_safeguards_response' });
});

test('local ownership does not overwrite an unexpected native review', async () => {
  const session = createLocalSafeguardsSession({ request: request(), review: async () => { throw new Error('must not review'); } });
  await assert.rejects(session.reviewResponse({ ...message([tool()]), safeguard_results: results({}) }), { code: 'invalid_safeguards_response' });
});

for (const streaming of [false, true]) {
  test(`reviewed managed ID is bound to external server ID (${streaming ? 'SSE' : 'JSON'})`, async () => {
    let calls = 0;
    const session = createLocalSafeguardsSession({ request: request(), review: async () => {
      calls += 1; return results({ internal: verdict('not_flagged') });
    } });
    const internal = tool('internal', 'WebFetch', { url: 'https://example.com' });
    await session.authorizeToolUses([internal]);
    const external = { ...internal, id: 'srvtoolu_external', type: 'server_tool_use', name: 'web_fetch' };
    session.registerServerToolBinding({ originalId: 'internal', block: external });
    if (streaming) session.observeServerToolEvent({ phase: 'use', block: external });
    const response = await session.reviewResponse(message(streaming ? [] : [external]));
    assert.deepEqual(Object.keys(usesOf(response)), ['srvtoolu_external']);
    assert.equal(usesOf(response).srvtoolu_external.outcome, 'not_flagged');
    assert.equal(calls, 1, 'a completed, bound server review is not classified retroactively');
  });
}

test('server ID binding rejects parameter changes before execution', async () => {
  const session = createLocalSafeguardsSession({ request: request(), review: async () => results({ internal: verdict('not_flagged') }) });
  await session.authorizeToolUses([tool('internal', 'WebFetch', { url: 'https://example.com' })]);
  assert.throws(() => session.registerServerToolBinding({ originalId: 'internal',
    block: { ...tool('external', 'web_fetch', { url: 'https://other.invalid' }), type: 'server_tool_use' } }), { code: 'invalid_safeguards_response' });
});

test('unreviewed backend server execution cannot receive a retrospective allow', async () => {
  const session = createLocalSafeguardsSession({ request: request(), review: async () => { throw new Error('must not authorize after execution'); } });
  const response = await session.reviewResponse(message([{ ...tool(), type: 'server_tool_use' }]));
  assert.equal(usesOf(response).t1.type, 'unavailable');
});

test('request-local decisions do not cross sessions or authorize later client tools', async () => {
  let calls = 0;
  const review = async () => { calls += 1; return results({ t1: verdict(calls === 1 ? 'not_flagged' : 'flagged') }); };
  const first = createLocalSafeguardsSession({ request: request(), review });
  const second = createLocalSafeguardsSession({ request: request(), review });
  await first.authorizeToolUses([tool()]);
  assert.equal(usesOf(await second.reviewResponse(message([tool()]))).t1.outcome, 'flagged');
  assert.equal(usesOf(await first.reviewResponse(message([tool()]))).t1.outcome, 'flagged');
  assert.equal(calls, 3);
});

test('max_tokens block positions survive filtering of already executed server tools', async () => {
  let seen;
  const session = createLocalSafeguardsSession({ request: request(), review: async (_req, msg) => {
    seen = msg; return results({ t1: verdict('not_flagged') });
  } });
  await session.reviewResponse({ ...message([tool(), { type: 'text', text: 'cut off here' }]), stop_reason: 'max_tokens' });
  assert.equal(seen.content.at(-1).type, 'text');
  assert.equal(seen.stop_reason, 'max_tokens');
});

test('final emitter displays content while holding completion for review', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const output = [];
  const progress = { visible: false, nextContentIndex: 0, closeProgress: async () => {},
    writeRaw: async raw => output.push(raw), stopKeepalive() {}, stop: async () => {}, res: { end() { output.push('ENDED'); } } };
  const work = emitFinalAnthropicResponse(progress, message([tool()]), { reviewResponse: async value => {
    await gate; return { ...value, safeguard_results: results({ t1: verdict('flagged') }) };
  } });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(output.join('').includes('input_json_delta'));
  assert.ok(!output.join('').includes('message_delta'));
  assert.ok(!output.includes('ENDED'));
  release(); await work;
  assert.ok(output.join('').indexOf('safeguard_results') < output.join('').indexOf('event: message_stop'));
  assert.equal(output.at(-1), 'ENDED');
});

test('compact stream preserves split UTF-8, tool args and vendor fields then appends final verdict', async () => {
  let reviewed;
  const input = Buffer.from([start(), ...toolFrames(), ...end()].join(''));
  const output = await collect(reviewLocalSafeguardsStream(Readable.from([...input].map(byte => Buffer.from([byte]))), {
    reviewResponse: async value => { reviewed = value; return { ...value, safeguard_results: results({ t1: verdict('not_flagged') }) }; },
  }));
  assert.equal(reviewed.content[0].input.command, 'echo 你好');
  assert.equal((output.match(/event: message_stop/g) || []).length, 1);
  assert.ok(output.indexOf('safeguard_results') < output.indexOf('event: message_stop'));
  assert.match(output, /"output_tokens":9/);
});

test('compact terminal delta is held until message_stop and comments remain live', async () => {
  let calls = 0;
  const events = [start(), ...toolFrames(), end()[0], ': alive\n\n', end()[1]];
  const iterator = reviewLocalSafeguardsStream(body(events), { reviewResponse: async value => {
    calls += 1; return { ...value, safeguard_results: results({ t1: verdict('not_flagged') }) };
  } });
  for (let n = 0; n < 4; n += 1) await iterator.next();
  const comment = await iterator.next();
  assert.equal(String(comment.value), ': alive\n\n');
  assert.equal(calls, 0);
  const terminal = await iterator.next();
  assert.match(String(terminal.value), /safeguard_results/);
  assert.equal(calls, 1);
  assert.match(String((await iterator.next()).value), /message_stop/);
  assert.equal((await iterator.next()).done, true);
});

for (const [label, events] of [
  ['missing stop', [start(), ...toolFrames(), end()[0]]],
  ['missing final delta', [start(), ...toolFrames(), end()[1]]],
  ['open tool block', [start(), ...toolFrames().slice(0, 2), ...end()]],
  ['duplicate block', [start(), toolFrames()[0], toolFrames()[0], ...end()]],
  ['invalid JSON', [start(), 'event: content_block_start\ndata: nope\n\n']],
]) {
  test(`incomplete compact stream fails closed: ${label}`, async () => {
    let calls = 0, output = '';
    await assert.rejects(async () => {
      for await (const part of reviewLocalSafeguardsStream(body(events), { reviewResponse: async () => { calls += 1; } })) output += part;
    });
    assert.equal(calls, 0);
    assert.doesNotMatch(output, /safeguard_results|event: message_stop|event: message_delta/);
  });
}

test('upstream error does not manufacture a completion or review', async () => {
  const output = await collect(reviewLocalSafeguardsStream(body([start(), frame('error', { error: { type: 'failed' } })]), {
    reviewResponse: async () => { throw new Error('must not review'); },
  }));
  assert.match(output, /event: error/);
  assert.doesNotMatch(output, /safeguard_results|event: message_stop/);
});

test('malformed streamed tool JSON reaches reviewer as unavailable input, never repaired', async () => {
  let value;
  await collect(reviewLocalSafeguardsStream(body([start(), ...toolFrames('{"command":'), ...end('max_tokens')]), {
    reviewResponse: async msg => { value = msg; return { ...msg, safeguard_results: results({ t1: { type: 'unavailable', reason: 'truncated' } }) }; },
  }));
  assert.equal(value.content[0].input, undefined);
  assert.equal(value.stop_reason, 'max_tokens');
});

test('cancellation while reviewer is pending emits no verdict or completion', async () => {
  const controller = new AbortController();
  let output = '';
  await assert.rejects(async () => {
    for await (const part of reviewLocalSafeguardsStream(body([start(), ...toolFrames(), ...end()]), {
      signal: controller.signal, reviewResponse: async value => {
        controller.abort(); return { ...value, safeguard_results: results({ t1: verdict('not_flagged') }) };
      },
    })) output += part;
  }, { name: 'AbortError' });
  assert.doesNotMatch(output, /safeguard_results|event: message_stop/);
});

test('reviewed compact stream composes with the existing byte-based SSE pipe', async () => {
  const output = [];
  const progress = { visible: false, nextContentIndex: 0, closeProgress: async () => {},
    writeRaw: async raw => output.push(raw), stopKeepalive() {}, stop: async () => {},
    res: { end() { output.push('ENDED'); } } };
  const reviewed = reviewLocalSafeguardsStream(body([start(), ...toolFrames(), ...end()]), {
    reviewResponse: async value => ({ ...value, safeguard_results: results({ t1: verdict('flagged') }) }),
  });
  await pipeAnthropicUpstreamStream(progress, { body: reviewed });
  assert.match(output.join(''), /echo 你好/);
  assert.match(output.join(''), /"outcome":"flagged"/);
  assert.equal((output.join('').match(/event: message_stop/g) || []).length, 1);
  assert.equal(output.at(-1), 'ENDED');
});

for (const [label, badFrame] of [
  ['stop disguised as ping', 'event: message_stop\ndata: {"type":"ping"}\n\n'],
  ['delta disguised as ping', 'event: message_delta\ndata: {"type":"ping"}\n\n'],
  ['missing terminal payload', 'event: message_stop\n\n'],
  ['empty terminal payload with whitespace', 'event:  message_stop  \ndata:\n\n'],
  ['missing terminal payload type', 'event: message_stop\ndata: {}\n\n'],
  ['missing event name', 'data: {"type":"message_stop"}\n\n'],
]) {
  test(`inconsistent compact event cannot bypass review: ${label}`, async () => {
    const output = [];
    let calls = 0;
    const progress = { visible: false, nextContentIndex: 0, closeProgress: async () => {},
      writeRaw: async raw => output.push(raw), stopKeepalive() {}, stop: async () => {}, res: { end() {} } };
    const reviewed = reviewLocalSafeguardsStream(body([start(), ...toolFrames(), badFrame]), {
      reviewResponse: async () => { calls += 1; },
    });
    await assert.rejects(pipeAnthropicUpstreamStream(progress, { body: reviewed }), { code: 'invalid_safeguards_response' });
    assert.equal(calls, 0);
    assert.doesNotMatch(output.join(''), /event: message_stop|event: message_delta|safeguard_results/);
  });
}

test('local execution permits client-native tools and reviewed proxy bridges', () => {
  for (const type of [undefined, 'custom', 'computer_20250124', 'bash_20250124', 'text_editor_20250728',
    'memory_20250818', 'web_search_20250305', 'web_fetch_20250910', 'tool_search_tool_regex_20251119']) {
    assert.doesNotThrow(() => assertLocalSafeguardsExecutionSupported({ tools: [{ type, name: 'test' }], mcp_servers: [] }));
  }
});

test('local execution rejects native server execution before any upstream request', () => {
  for (const value of [
    ...['code_execution_20250825', 'advisor_20260101', 'mcp_toolset', 'future_server_20270101'].map(type => ({ tools: [{ type }] })),
    { mcp_servers: [{ type: 'url', url: 'https://example.invalid' }] }, { mcp_servers: {} },
  ]) assert.throws(() => assertLocalSafeguardsExecutionSupported(value), { code: 'local_safeguards_unsupported_server_tool', status: 400 });
});
