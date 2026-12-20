import crypto from 'node:crypto';

const OPEN = '<system-reminder>';
const CLOSE = '</system-reminder>';
const ELIGIBLE_ROLES = new Set(['user', 'system', 'developer']);
const MAX_REMINDER_CHARS = 65536;
const MAX_GAP_CHARS = 256;
const MAX_TAGS = 128;
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value) ?? 'undefined').digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const plainText = block => record(block) && block.type === 'text' && typeof block.text === 'string'
  && Object.keys(block).length === 2;

// Only complete, standalone, exactly spelled reminder tags are candidates.
// Newlines OUTSIDE the tags may drift. Inner bytes, nested system reminders,
// arbitrary prose, metadata/cache_control, tool inputs/results and images must
// never be normalized. No regex matching across conversation boundaries.
function reminderRun(text) {
  if (typeof text !== 'string' || text.length > MAX_REMINDER_CHARS || !text.includes(OPEN)) return null;
  const tags = [], gaps = [];
  let pos = 0;
  while (true) {
    const start = pos;
    while (text[pos] === '\n' || (text[pos] === '\r' && text[pos + 1] === '\n')) {
      pos += text[pos] === '\r' ? 2 : 1;
      if (pos - start > MAX_GAP_CHARS) return null;
    }
    gaps.push(text.slice(start, pos));
    if (pos === text.length) return tags.length ? { tags, gaps } : null;
    if (!text.startsWith(OPEN, pos) || tags.length >= MAX_TAGS) return null;
    const end = text.indexOf(CLOSE, pos + OPEN.length);
    if (end < 0) return null;
    const body = text.slice(pos + OPEN.length, end);
    if (/<\/?system-reminder\b/i.test(body)) return null;
    const next = end + CLOSE.length;
    tags.push(text.slice(pos, next));
    pos = next;
  }
}

// A semantic fingerprint proves the same role, exact reminder bytes/order,
// same message scope and same opaque anchors (including image/tool blocks).
// Layout retains only newline delimiters and counts, never prompt content.
function describe(message) {
  const wire = hash(message);
  const opaque = () => ({ wire, semantic: wire, layout: null });
  if (!record(message) || !ELIGIBLE_ROLES.has(message.role)) return opaque();
  const string = typeof message.content === 'string';
  const blocks = string ? [{ type: 'text', text: message.content }] : message.content;
  if (!Array.isArray(blocks) || !blocks.some(block => plainText(block) && block.text.includes(OPEN))) return opaque();
  const units = [], tokens = [], layout = [];
  let count = 0;
  for (const block of blocks) {
    const run = plainText(block) ? reminderRun(block.text) : null;
    if (!run) {
      units.push({ block });
      tokens.push(['opaque', hash(block)]);
      layout.push(null);
      continue;
    }
    count += run.tags.length;
    if (count > MAX_TAGS) return opaque();
    for (const tag of run.tags) {
      units.push({ tag });
      tokens.push(['reminder', hash(tag)]);
    }
    layout.push(run.gaps);
  }
  if (!count) return opaque();
  const { content, ...metadata } = message;
  // String/array representation is interchangeable ONLY for a pure reminder
  // message, because any opaque block keeps its exact wire representation.
  return { wire, semantic: hash(['reminder-layout-v1', metadata, tokens]),
    layout: { string, blocks: layout }, units, count };
}

function restore(message, current, previous) {
  if (!current.layout || !previous.layout || current.semantic !== previous.semantic) return null;
  const blocks = [];
  let offset = 0;
  for (const gaps of previous.layout.blocks) {
    if (gaps === null) {
      const unit = current.units[offset++];
      if (!unit || !Object.hasOwn(unit, 'block')) return null;
      blocks.push(unit.block);
      continue;
    }
    let text = gaps[0];
    for (let i = 1; i < gaps.length; i++) {
      const unit = current.units[offset++];
      if (!unit || !Object.hasOwn(unit, 'tag')) return null;
      text += unit.tag + gaps[i];
    }
    blocks.push({ type: 'text', text });
  }
  if (offset !== current.units.length || (previous.layout.string && blocks.length !== 1)) return null;
  const result = { ...message, content: previous.layout.string ? blocks[0].text : blocks };
  // Even a layout implementation error cannot commit a different old wire
  // value. The prior bytes are reconstructed exclusively from THIS request.
  return hash(result) === previous.wire ? result : null;
}

function entry(value) {
  return { wire: value.wire, semantic: value.semantic, layout: value.layout };
}

// Session + concrete agent scope (never use a bare model name or an inferred
// session). A parent-only subagent cannot establish a unique identity.
export function prefixSessionKey(headers, request, namespace = 'messages') {
  const header = name => typeof headers?.[name] === 'string' ? headers[name].trim() : '';
  let session = header('x-claude-code-session-id');
  if (!session && typeof request?.metadata?.user_id === 'string') {
    try {
      const parsed = JSON.parse(request.metadata.user_id);
      if (typeof parsed?.session_id === 'string') session = parsed.session_id.trim();
    } catch {}
  }
  const agent = header('x-claude-code-agent-id');
  const parent = header('x-claude-code-parent-agent-id');
  if (!session || session.length > 1024 || agent.length > 1024 || parent.length > 1024 || (parent && !agent)) return '';
  return hash([namespace, session, agent, parent]);
}

// Bounded RAM-only registry. No raw prompt/tool payload or reminder body is
// retained. Only a common historical prefix may be restored; any divergence
// stops restoration, so new or changed instructions always pass through.
export class PrefixStabilizer {
  constructor({ maxSessions = 512, maxBytes = 16 * 1024 * 1024,
    maxSessionBytes = 512 * 1024, maxMessages = 4096, ttlMs = 24 * 60 * 60 * 1000,
    clock = () => Date.now() } = {}) {
    Object.assign(this, { maxSessions, maxBytes, maxSessionBytes, maxMessages, ttlMs, clock });
    this.sessions = new Map();
    this.bytes = 0;
  }

  delete(key) {
    const old = this.sessions.get(key);
    if (old) { this.bytes -= old.bytes; this.sessions.delete(key); }
  }

  prune(now) {
    for (const [key, value] of this.sessions) if (value.touched + this.ttlMs <= now) this.delete(key);
    while (this.sessions.size > this.maxSessions || this.bytes > this.maxBytes) this.delete(this.sessions.keys().next().value);
  }

  stabilize(request, { key = '', enabled = true, mode = 'safe', compact = false, countOnly = false } = {}) {
    const unchanged = (reason, fields = {}) => ({ request, changed: false, event: { mode: enabled ? mode : 'off', reason, ...fields } });
    if (!enabled || mode === 'off') return unchanged('off');
    if (!key || !Array.isArray(request?.messages)) return unchanged('no_session');
    const now = this.clock();
    this.prune(now);
    if (compact) {
      if (!countOnly) this.delete(key);
      return unchanged(countOnly ? 'compact_preflight' : 'compact_reset');
    }
    const messages = request.messages;
    if (messages.length > this.maxMessages) { this.delete(key); return unchanged('history_limit'); }
    const systemMessage = { role: 'system', content: request.system };
    let system = describe(systemMessage);
    const previous = this.sessions.get(key);
    let comparable = previous?.system.semantic === system.semantic;
    let systemCandidate = false, systemRestored = false, outputSystem = request.system;
    if (comparable && previous.system.wire !== system.wire) {
      const replacement = restore(systemMessage, system, previous.system);
      if (replacement) {
        systemCandidate = true;
        if (mode === 'safe') {
          systemRestored = true;
          outputSystem = replacement.content;
          system = previous.system;
        }
      } else comparable = false;
    }
    // Stop at the first actual semantic divergence, including movement to a
    // different message/role, changed tool result, permission or reminder.
    let prefix = Boolean(comparable), matched = 0, candidates = 0, restored = 0;
    let output = messages;
    const entries = [];
    for (let i = 0; i < messages.length; i++) {
      let current = describe(messages[i]);
      const old = previous?.entries[i];
      if (prefix && old?.semantic === current.semantic) {
        matched++;
        if (old.wire !== current.wire) {
          const replacement = restore(messages[i], current, old);
          if (replacement) {
            candidates++;
            if (mode === 'safe') {
              if (output === messages) output = messages.slice();
              output[i] = replacement;
              current = old;
              restored++;
            }
          } else prefix = false;
        }
      } else prefix = false;
      entries.push(entry(current));
    }
    // A shorter count-only probe of an unchanged prefix must not erase the
    // longer inference baseline. Genuine changes and actual compact reset it.
    const retainTail = countOnly && comparable && matched === messages.length && previous.entries.length > entries.length;
    const saved = retainTail ? [...entries, ...previous.entries.slice(entries.length)] : entries;
    const systemEntry = entry(system);
    const bytes = Buffer.byteLength(JSON.stringify([systemEntry, saved])) + 128;
    this.delete(key);
    if (bytes <= this.maxSessionBytes && bytes <= this.maxBytes) {
      this.sessions.set(key, { system: systemEntry, entries: saved, bytes, touched: now });
      this.bytes += bytes;
      this.prune(now);
    }
    const reason = !previous ? 'baseline' : !comparable ? 'system_changed' : (candidates || systemCandidate) ? 'equivalent_layout' : matched < Math.min(messages.length, previous.entries.length) ? 'history_changed' : 'stable';
    const changed = systemRestored || restored > 0;
    const result = changed ? { ...request, messages: output, ...(systemRestored ? { system: outputSystem } : {}) } : request;
    return { request: result, changed,
      event: { mode, reason, matched_messages: matched, candidate_messages: candidates, restored_messages: restored,
        system_candidate: systemCandidate, system_restored: systemRestored,
        message_count: messages.length, baseline_retained: this.sessions.has(key) } };
  }
}
