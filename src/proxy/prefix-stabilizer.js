import { createHash } from 'node:crypto';
const hash = value => createHash('sha256').update(JSON.stringify(value) ?? 'undefined').digest('hex');
// Only standalone text blocks in user messages. Never interpret tool output,
// embedded XML, system policies, or whitespace inside the reminder as equivalent.
function envelope(block) {
  if (block?.type !== 'text' || typeof block.text !== 'string') return null;
  const m = /^([ \t\r\n]{0,64})(<system-reminder>[\s\S]*<\/system-reminder>)([ \t\r\n]{0,64})$/.exec(block.text);
  if (!m || /<\/?system-reminder>/.test(m[2].slice('<system-reminder>'.length, -'</system-reminder>'.length))) return null;
  return { before: m[1], core: m[2], after: m[3] };
}
function describe(message) {
  const edges = [];
  const canonical = message?.role === 'user' && Array.isArray(message.content) ? {
    ...message, content: message.content.map((block, index) => {
      const e = envelope(block);
      if (!e) return block;
      edges.push({ index, before: e.before, after: e.after });
      return { ...block, text: e.core };
    }),
  } : message;
  return { exact: hash(message), canonical: hash(canonical), edges };
}
export class PrefixStabilizer {
  constructor({ maxSessions = 128, maxMessages = 4096, ttlMs = 3600000, maxEdges = 4096 } = {}) {
    Object.assign(this, { maxSessions, maxMessages, ttlMs, maxEdges });
    this.sessions = new Map();
  }
  apply(request, { key, mode = 'audit', commit = true, compact = false, now = Date.now() } = {}) {
    const result = { request, changed: false, reason: 'no_baseline', first_changed_message: null, normalized_blocks: 0 };
    if (mode === 'off' || !key || !Array.isArray(request?.messages)) return result;
    if (compact) { if (commit) this.sessions.delete(key); return { ...result, reason: 'compact' }; }
    if (request.messages.length > this.maxMessages) { if (commit) this.sessions.delete(key); return { ...result, reason: 'history_limit' }; }
    for (const [k, v] of this.sessions) if (now - v.time > this.ttlMs) this.sessions.delete(k);
    const head = hash([request.system, request.tools]);
    const current = request.messages.map(describe);
    const old = this.sessions.get(key);
    let messages = request.messages;
    if (old) {
      result.reason = head === old.head ? 'append_or_identical' : 'system_or_tools_changed';
      if (head === old.head && current.length >= old.messages.length) {
        for (let i = 0; i < old.messages.length; i++) {
          const a = old.messages[i], b = current[i];
          if (a.exact === b.exact) continue;
          if (result.first_changed_message === null) result.first_changed_message = i;
          if (a.canonical !== b.canonical || i >= current.length - 1) { result.reason = 'history_changed'; break; }
          result.reason = 'reminder_outer_whitespace';
          if (mode !== 'safe') continue;
          const content = messages[i].content.slice();
          for (const edge of a.edges) {
            const block = content[edge.index], e = envelope(block);
            if (!e) continue;
            const text = edge.before + e.core + edge.after;
            if (text !== block.text) { content[edge.index] = { ...block, text }; result.normalized_blocks++; }
          }
          if (messages === request.messages) messages = messages.slice();
          messages[i] = { ...messages[i], content };
          current[i] = describe(messages[i]);
        }
      } else if (head === old.head) result.reason = 'history_shortened';
    }
    if (result.normalized_blocks) { result.request = { ...request, messages }; result.changed = true; }
    if (commit) {
      this.sessions.delete(key);
      if (current.reduce((n, m) => n + m.edges.length, 0) <= this.maxEdges) {
        this.sessions.set(key, { head, messages: current, time: now });
        while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
      }
    }
    return result;
  }
}
