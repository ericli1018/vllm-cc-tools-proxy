import test from 'node:test';
import assert from 'node:assert/strict';
import { PrefixStabilizer, prefixSessionKey } from '../src/proxy/prefix-stabilizer.js';
import { loadConfig } from '../src/config.js';
import { toOpenAIRequest } from '../src/services/openai-upstream-adapter.js';
import { toTokenizeRequest } from '../src/services/token-count.js';
import { buildContextCompactRequest } from '../src/services/context-compact-client.js';

const tag = text => `<system-reminder>${text}</system-reminder>`;
const a = tag('Stable private instruction: PLAN MODE remains active.');
const b = tag('Other stable context');
const text = text => ({ type: 'text', text });
const user = content => ({ role: 'user', content });
const system = content => ({ role: 'system', content });
const assistant = content => ({ role: 'assistant', content });
const req = messages => ({ model: 'm', system: 'base system', messages });
const stable = () => req([user([text('Keep existing project'), text(a), text(b)]), assistant('Ready')]);
const drift = () => req([user([text('Keep existing project'), text(`\n${a}\r\n\n${b}\n`)]), assistant('Ready')]);
const key = 'session-a';
function seeded(options = {}) {
  const reg = new PrefixStabilizer(options);
  reg.stabilize(stable(), { key });
  return reg;
}

test('defaults are explicitly safe, enabled and both options validate', () => {
  const cfg = overrides => loadConfig({ VLLM_BASE_URL: 'http://localhost:8000/v1', VLLM_BASE_MODEL: 'm', ...overrides });
  const defaults = cfg({});
  assert.equal(defaults.prefixStabilizationEnabled, true);
  assert.equal(defaults.prefixStabilizationMode, 'safe');
  assert.equal(cfg({ PREFIX_STABILIZATION_MODE: ' AUDIT ' }).prefixStabilizationMode, 'audit');
  assert.equal(cfg({ PREFIX_STABILIZATION_ENABLED: 'false' }).prefixStabilizationEnabled, false);
  assert.equal(cfg({ PREFIX_STABILIZATION_MODE: 'off' }).prefixStabilizationMode, 'off');
  assert.throws(() => cfg({ PREFIX_STABILIZATION_MODE: 'aggressive' }), /PREFIX_STABILIZATION_MODE/);
  assert.throws(() => cfg({ PREFIX_STABILIZATION_ENABLED: 'yes' }), /PREFIX_STABILIZATION_ENABLED/);
});

test('first observation establishes a baseline without rewriting even complete reminders', () => {
  const input = drift(), reg = new PrefixStabilizer();
  const result = reg.stabilize(input, { key });
  assert.equal(result.request, input);
  assert.equal(result.changed, false);
  assert.equal(result.event.reason, 'baseline');
});

test('restore exactly equivalent split/merge and outer newlines from current bytes', () => {
  const reg = seeded();
  const input = drift();
  const snapshot = structuredClone(input);
  const result = reg.stabilize(input, { key });
  assert.equal(result.changed, true);
  assert.deepEqual(result.request, stable());
  assert.deepEqual(input, snapshot);
  assert.equal(result.event.candidate_messages, 1);
  assert.equal(result.event.restored_messages, 1);
  assert.equal(reg.stabilize(drift(), { key }).changed, true);
});

test('restores old merged layout when the client re-splits a contiguous reminder run', () => {
  const reg = new PrefixStabilizer();
  reg.stabilize(drift(), { key });
  assert.deepEqual(reg.stabilize(stable(), { key }).request, drift());
});

test('tags moved within the same uninterrupted run are restored, retaining exact opaque anchors', () => {
  const reg = new PrefixStabilizer();
  const before = req([user([text(a), text(`${b}\n${a}`), text('literal user text')])]);
  const after = req([user([text(`${a}\n${b}`), text(a), text('literal user text')])]);
  reg.stabilize(before, { key });
  assert.deepEqual(reg.stabilize(after, { key }).request, before);
});

test('top-level system reminder-only layout and inline system role position are stable', () => {
  const reg = new PrefixStabilizer();
  const before = { ...req([user('do work'), system([text(a), text(b)]), assistant('ready')]), system: [text(a), text(b)] };
  const after = { ...req([user('do work'), system(`\n${a}\n${b}\n`), assistant('ready')]), system: `\n${a}\n${b}\n` };
  reg.stabilize(before, { key });
  const normalized = reg.stabilize(after, { key });
  assert.deepEqual(normalized.request, before);
  assert.equal(normalized.event.system_restored, true);
});

for (const [label, mutate] of [
  ['changed reminder body/permission', r => { r.messages[0].content[1].text = tag('PLAN MODE disabled'); }],
  ['changed inner whitespace', r => { r.messages[0].content[1].text = a.replace('Stable private', 'Stable  private') + '\n' + b; }],
  ['added reminder', r => { r.messages[0].content.push(text(tag('New safety instruction'))); }],
  ['removed reminder', r => { r.messages[0].content[1].text = a; }],
  ['reordered reminders', r => { r.messages[0].content[1].text = b + '\n' + a; }],
  ['moved across user text anchor', r => { r.messages[0].content.reverse(); }],
  ['changed role', r => { r.messages[0].role = 'system'; }],
  ['moved to another message', r => { r.messages.splice(1, 0, system(r.messages[0].content.pop().text)); }],
  ['changed ordinary user text', r => { r.messages[0].content[0].text = 'New instruction'; }],
  ['changed top-level policy', r => { r.system = 'Different system policy'; }],
  ['per-block cache control', r => { r.messages[0].content[1].cache_control = { type: 'ephemeral' }; }],
  ['changed message metadata', r => { r.messages[0].name = 'different-speaker'; }],
]) {
  test(`preserve ${label}`, () => {
    const input = drift(); mutate(input);
    const result = seeded().stabilize(input, { key });
    assert.equal(result.changed, false);
    assert.equal(result.request, input);
  });
}

for (const [label, value] of [
  ['mixed prose', `literal documentation\n${a}`],
  ['fenced example', '```xml\n'+a+'\n```'],
  ['unclosed tag', '<system-reminder>unclosed'],
  ['nested tag', tag(tag('nested'))],
  ['unknown attributes', '<system-reminder x="1">body</system-reminder>'],
  ['spaces outside the tag', ' '+a+' '],
  ['oversized delimiter', '\n'.repeat(257)+a],
]) {
  test(`uncertain ${label} is never rewritten`, () => {
    const reg = new PrefixStabilizer();
    reg.stabilize(req([user(value)]), { key });
    const after = req([user('\n'+value+'\n')]);
    assert.equal(reg.stabilize(after, { key }).request, after);
  });
}

test('assistant, tool results, images and tool inputs are opaque even when they contain tags', () => {
  const reg = new PrefixStabilizer();
  const before = req([assistant([text(a), { type: 'tool_use', id: 't', name: 'Bash', input: { command: a } }]),
    user([{ type: 'tool_result', tool_use_id: 't', content: a }, { type: 'image', source: { type: 'base64', data: 'AA==' } }, text(b)])]);
  reg.stabilize(before, { key });
  const after = structuredClone(before);
  after.messages[0].content[0].text = '\n'+a;
  after.messages[0].content[1].input.command += '\n';
  after.messages[1].content[0].content += '\n';
  after.messages[1].content[2].text += '\n';
  assert.equal(reg.stabilize(after, { key }).request, after);
});

test('a changed anchor prevents any later historical rewrite, but the proven prefix survives new tail messages', () => {
  const reg = seeded();
  const next = drift(); next.messages.push(user('New turn'));
  const result = reg.stabilize(next, { key });
  assert.deepEqual(result.request.messages.slice(0, 2), stable().messages);
  assert.deepEqual(result.request.messages.at(-1), user('New turn'));
  const changed = drift(); changed.messages.unshift(system('New preceding policy'));
  assert.equal(reg.stabilize(changed, { key }).request, changed);
});

test('audit reports candidates without modification; off/disabled do not seed state', () => {
  const reg = seeded();
  const input = drift();
  const audit = reg.stabilize(input, { key, mode: 'audit' });
  assert.equal(audit.request, input);
  assert.equal(audit.event.candidate_messages, 1);
  assert.equal(audit.event.restored_messages, 0);
  const off = new PrefixStabilizer();
  off.stabilize(stable(), { key, mode: 'off' });
  off.stabilize(stable(), { key, enabled: false });
  assert.equal(off.sessions.size, 0);
  assert.equal(off.stabilize(input, { key }).request, input);
});

test('shorter token preflight does not discard an existing longer baseline', () => {
  const reg = seeded();
  const shorter = req(drift().messages.slice(0, 1));
  const count = reg.stabilize(shorter, { key, countOnly: true });
  assert.deepEqual(count.request.messages, stable().messages.slice(0,1));
  assert.equal(reg.sessions.get(key).entries.length, 2);
  assert.deepEqual(reg.stabilize(drift(), { key }).request, stable());
});

test('compact preflight skips rewrites; actual compact resets; next request rebuilds', () => {
  const reg = seeded();
  const input = drift();
  assert.equal(reg.stabilize(input, { key, compact: true, countOnly: true }).request, input);
  assert.equal(reg.sessions.size, 1);
  assert.equal(reg.stabilize(input, { key, compact: true }).event.reason, 'compact_reset');
  assert.equal(reg.sessions.size, 0);
  assert.equal(reg.stabilize(input, { key }).request, input);
});

test('unknown, distinct, expired and restarted sessions cannot restore old layout', () => {
  let now = 0;
  const reg = seeded({ ttlMs: 10, clock: () => now });
  const input = drift();
  assert.equal(reg.stabilize(input, {}).request, input);
  assert.equal(reg.stabilize(input, { key: 'different' }).request, input);
  now = 11;
  assert.equal(reg.stabilize(input, { key }).request, input);
  assert.equal(new PrefixStabilizer().stabilize(input, { key }).request, input);
});

test('bounded registry stores hashes/newline layouts only and evicts by capacity', () => {
  const reg = seeded({ maxSessions: 1 });
  assert.doesNotMatch(JSON.stringify([...reg.sessions]), /Stable private|Keep existing project|Other stable context/);
  reg.stabilize(stable(), { key: 'second' });
  assert.equal(reg.sessions.size, 1);
  assert.equal(reg.sessions.has(key), false);
  const tiny = new PrefixStabilizer({ maxBytes: 128 });
  tiny.stabilize(stable(), { key });
  assert.equal(tiny.sessions.size, 0);
  assert.equal(tiny.bytes, 0);
});

test('session identity supports metadata but separates parent and individual agents', () => {
  const headers = { 'x-claude-code-session-id': 'stable-session' };
  const key = prefixSessionKey(headers, {});
  assert.ok(key);
  assert.equal(prefixSessionKey({}, { metadata: { user_id: '{"session_id":"stable-session"}' } }), key);
  assert.notEqual(prefixSessionKey({ ...headers, 'x-claude-code-agent-id': 'A' }, {}), key);
  assert.notEqual(prefixSessionKey({ ...headers, 'x-claude-code-agent-id': 'A' }, {}), prefixSessionKey({ ...headers, 'x-claude-code-agent-id': 'B' }, {}));
  assert.equal(prefixSessionKey({ ...headers, 'x-claude-code-parent-agent-id': 'parent' }, {}), '');
  assert.equal(prefixSessionKey({}, {}), '');
});

test('OpenAI generation, tokenizer and both compact providers preserve historical roles and exact instruction text', () => {
  const input = req([user('question'), system('\npolicy A\n'), assistant('answer'), { role:'developer', content:'later developer guidance' }, system([text('policy B'),text('policy C')]), user('continue')]);
  const generated = toOpenAIRequest(input), counted = toTokenizeRequest(input);
  assert.deepEqual(generated.messages, counted.messages);
  const roles = ['system','user','system','assistant','developer','system','user'];
  assert.deepEqual(generated.messages.map(m=>m.role), roles);
  assert.equal(generated.messages[2].content, '\npolicy A\n');
  for (const provider of ['vllm', 'ollama']) {
    const compact = buildContextCompactRequest(input, { provider, model:'compact' });
    assert.deepEqual(compact.messages.map(m=>m.role), roles);
    for (const i of [0,2,4,5]) assert.deepEqual(compact.messages[i], generated.messages[i]);
  }
});

test('OpenAI retains tool IDs, arguments and adjacent inline system scope', () => {
  const input = req([user('inspect'), assistant([{type:'tool_use',id:'t',name:'Read',input:{file_path:'a'}}]),
    user([{type:'tool_result',tool_use_id:'t',content:'text'}]), system('after result'), user('continue')]);
  const gen = toOpenAIRequest(input);
  assert.deepEqual(gen.messages.map(m=>m.role), ['system','user','assistant','tool','system','user']);
  assert.equal(gen.messages[2].tool_calls[0].function.arguments, '{"file_path":"a"}');
  assert.equal(gen.messages[3].tool_call_id, 't');
  assert.deepEqual(toTokenizeRequest(input).messages, gen.messages);
});
