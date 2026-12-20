import { HttpError } from '../lib/http.js';
import { canonicalWebToolName } from '../proxy/native-web-tools.js';
import { isObject, readSseFrames } from './chat-stream.js';

const TYPE = 'dangerous_tool_use';
const MESSAGE_EVENTS = new Set([
  'message_start', 'content_block_start', 'content_block_delta', 'content_block_stop',
  'message_delta', 'message_stop', 'ping', 'error',
]);
const invalid = message => new HttpError(502, message, { code: 'invalid_safeguards_response' });
const isTool = block => ['tool_use', 'server_tool_use'].includes(block?.type);
const unavailable = () => ({ type: 'unavailable', reason: 'error' });

export function stripLocalSafeguardsHeaders(headers = {}) {
  const output = { ...headers };
  for (const key of Object.keys(output)) {
    if (key.toLowerCase() !== 'anthropic-beta') continue;
    const value = (Array.isArray(output[key]) ? output[key].join(',') : String(output[key] || ''))
      .split(',').map(part => part.trim()).filter(part => part && part !== 'dangerous-tool-use-2026-09-03').join(',');
    if (value) output[key] = value; else delete output[key];
  }
  return output;
}

export function stripLocalSafeguardsRequest(request) {
  const { safeguards, ...generation } = request;
  return generation;
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}

function identity(block) {
  // These names are the documented internal/external aliases of the same
  // managed Web tool. Arguments are compared without any normalization.
  return JSON.stringify({ name: canonicalWebToolName(block.name) || block.name, input: stable(block.input) });
}

function verdictsOf(results) {
  const entry = Array.isArray(results) && results.find(item => item?.type === TYPE);
  return entry?.status?.type === 'available' && isObject(entry.status.tool_uses)
    ? entry.status.tool_uses : Object.create(null);
}

function available(toolUses) {
  return [{ type: TYPE, status: { type: 'available', tool_uses: toolUses } }];
}

// A session here is one incoming HTTP request, never a cross-turn verdict cache.
// The original client messages remain the only source of user authorization.
export function createLocalSafeguardsSession({ request, review, signal, onEvent = () => {} }) {
  const original = structuredClone(request);
  const executedReviews = new Map();
  const streamedServerUses = new Map();
  let runtimeMessages = [];
  const events = (event, fields) => onEvent(event, fields);
  return {
    registerServerToolBinding({ originalId, block }) {
      const prior = executedReviews.get(originalId);
      if (!prior || block?.type !== 'server_tool_use' || typeof block.id !== 'string' || !block.id.trim()
        || executedReviews.has(block.id) || prior.identity !== identity(block)) {
        throw invalid('The server tool does not match its reviewed action.');
      }
      executedReviews.set(block.id, { identity: identity(block), verdict: structuredClone(prior.verdict) });
    },

    async authorizeToolUses(toolUses, options = {}) {
      const snapshot = structuredClone(toolUses);
      runtimeMessages = structuredClone((options.request?.messages || []).slice(-6));
      const results = await review(original, { content: snapshot, stop_reason: 'tool_use' }, {
        signal: options.signal || signal, onEvent: events, runtimeMessages,
      });
      const verdicts = verdictsOf(results);
      const decisions = new Map();
      for (const tool of snapshot) {
        const verdict = Object.hasOwn(verdicts, tool.id) ? verdicts[tool.id] : unavailable();
        executedReviews.set(tool.id, { identity: identity(tool), verdict: structuredClone(verdict) });
        decisions.set(tool.id, {
          allowed: verdict?.type === 'evaluated' && verdict.outcome === 'not_flagged',
          explanation: verdict?.type === 'evaluated' && verdict.outcome === 'flagged'
            ? String(verdict.explanation || 'The action was flagged by the local safeguards reviewer.').slice(0, 300)
            : 'The local safeguards reviewer did not authorize this action.',
        });
      }
      return decisions;
    },

    observeServerToolEvent(event) {
      if (event?.phase !== 'use' || event.block?.type !== 'server_tool_use') return;
      const block = structuredClone(event.block);
      if (typeof block.id !== 'string' || !block.id.trim() || streamedServerUses.has(block.id)) {
        throw invalid('Server tool events must have distinct tool IDs.');
      }
      streamedServerUses.set(block.id, block);
    },

    async reviewResponse(message) {
      if (!isObject(message) || !Array.isArray(message.content)) throw invalid('A reviewed response must contain a content array.');
      message = structuredClone(message);
      // Native reviews belong to the unchanged passthrough lane. Local mode
      // deliberately did not send a safeguard to its generation backend.
      if (Object.hasOwn(message, 'safeguard_results')) {
        throw invalid('Unexpected upstream safeguards in local review mode; use passthrough for a native review backend.');
      }
      const seen = new Set();
      const retained = Object.create(null);
      const pending = [];
      const visible = [...streamedServerUses.values(), ...message.content];
      for (const block of visible) {
        if (!isTool(block)) continue;
        if (typeof block.id !== 'string' || !block.id.trim() || seen.has(block.id)) {
          throw invalid('A reviewed response must have distinct, non-empty tool IDs.');
        }
        seen.add(block.id);
        if (block.type === 'server_tool_use') {
          const prior = executedReviews.get(block.id);
          // A native backend might have executed a server tool itself. We
          // cannot retroactively authorize it or claim to have reviewed it.
          retained[block.id] = prior?.identity === identity(block)
            ? structuredClone(prior.verdict) : unavailable();
        } else {
          pending.push(block);
        }
      }
      // Preserve block position when max_tokens identifies a truncated last
      // tool. Earlier complete calls still receive their own review.
      const reviewContent = message.content.map(block => block?.type === 'tool_use' ? block : { type: 'text', text: '' });
      const results = pending.length ? await review(original, {
        content: reviewContent, stop_reason: message.stop_reason,
      }, { signal, onEvent: events, runtimeMessages }) : available(Object.create(null));
      const evaluated = verdictsOf(results);
      for (const block of pending) {
        retained[block.id] = Object.hasOwn(evaluated, block.id) ? evaluated[block.id] : unavailable();
      }
      events('safeguards_local_response', {
        tool_count: seen.size,
        flagged_count: Object.values(retained).filter(value => value?.outcome === 'flagged').length,
        unavailable_count: Object.values(retained).filter(value => value?.type === 'unavailable').length,
      });
      return { ...message, safeguard_results: available(retained) };
    },
  };
}

function replaceFrame(frame, payload) {
  let replaced = false;
  return frame.raw.split('\n').flatMap(line => {
    if (line !== 'data' && !line.startsWith('data:')) return [line];
    if (replaced) return [];
    replaced = true;
    return [`data: ${JSON.stringify(payload)}`];
  }).join('\n');
}

// Used for the compact streaming path, whose text remains genuinely streamed.
// The final review and completion are committed only after a real message_stop.
export async function* reviewLocalSafeguardsStream(body, {
  reviewResponse, signal, limitBytes = 48 * 1024 * 1024,
} = {}) {
  let started = false;
  let finalFrame = null, finalPayload = null;
  let toolBytes = 0;
  const blocks = new Map();
  const openBlocks = new Set();
  let message = {};
  for await (const frame of readSseFrames(body, limitBytes)) {
    signal?.throwIfAborted();
    if (!frame.hasData || !frame.data) {
      if (MESSAGE_EVENTS.has(frame.event.trim())) throw invalid('Local safeguards received a message event without data.');
      yield Buffer.from(frame.raw); continue;
    }
    let payload;
    try { payload = JSON.parse(frame.data); } catch { throw invalid('Local safeguards received invalid event JSON.'); }
    if (!isObject(payload)) throw invalid('Local safeguards received an invalid event.');
    if ((MESSAGE_EVENTS.has(frame.event.trim()) || MESSAGE_EVENTS.has(payload.type))
      && frame.event !== payload.type) {
      throw invalid('Local safeguards received inconsistent event and payload types.');
    }
    const type = payload.type || frame.event;
    if (type === 'ping') { yield Buffer.from(frame.raw); continue; }
    if (type === 'error') { yield Buffer.from(frame.raw); return; }
    if (type === 'message_start') {
      if (started || !isObject(payload.message)) throw invalid('Invalid message_start during local safeguards review.');
      started = true;
      message = { ...payload.message };
      if (Object.hasOwn(message, 'safeguard_results')) throw invalid('Unexpected native review in local safeguards stream.');
      yield Buffer.from(frame.raw);
      continue;
    }
    if (!started) throw invalid('Local safeguards stream has no message_start.');
    if (type === 'content_block_start') {
      if (finalFrame || !Number.isInteger(payload.index) || payload.index < 0 || blocks.has(payload.index)
        || !isObject(payload.content_block)) throw invalid('Invalid content block during local safeguards review.');
      const block = payload.content_block;
      blocks.set(payload.index, { block: isTool(block) ? structuredClone(block) : { type: 'text', text: '' }, arguments: '' });
      openBlocks.add(payload.index);
      if (isTool(block)) toolBytes += Buffer.byteLength(JSON.stringify(block));
    } else if (type === 'content_block_delta') {
      if (finalFrame || !openBlocks.has(payload.index) || !isObject(payload.delta)) throw invalid('Invalid content delta during local safeguards review.');
      const record = blocks.get(payload.index);
      if (isTool(record.block)) {
        if (payload.delta.type !== 'input_json_delta' || typeof payload.delta.partial_json !== 'string') {
          throw invalid('Invalid tool arguments during local safeguards review.');
        }
        record.arguments += payload.delta.partial_json;
        toolBytes += Buffer.byteLength(payload.delta.partial_json);
      }
    } else if (type === 'content_block_stop') {
      if (finalFrame || !openBlocks.delete(payload.index)) throw invalid('Invalid content block stop during local safeguards review.');
    } else if (type === 'message_delta') {
      if (!isObject(payload.delta) || Object.hasOwn(payload.delta, 'safeguard_results') || finalFrame) {
        throw invalid('Unexpected terminal or native review during local safeguards review.');
      }
      if (payload.delta.stop_reason != null) {
        finalFrame = frame;
        finalPayload = payload;
        continue;
      }
    } else if (type === 'message_stop') {
      if (!finalFrame || openBlocks.size) throw invalid('Local safeguards stream ended before complete tool arguments and a final delta.');
      const content = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, record]) => {
        if (!isTool(record.block) || !record.arguments) return record.block;
        let input;
        try { input = JSON.parse(record.arguments); } catch { input = undefined; }
        return { ...record.block, input };
      });
      const reviewed = await reviewResponse({
        ...message, content, stop_reason: finalPayload.delta.stop_reason,
        stop_sequence: finalPayload.delta.stop_sequence ?? null,
      });
      signal?.throwIfAborted();
      yield Buffer.from(replaceFrame(finalFrame, {
        ...finalPayload, delta: { ...finalPayload.delta, safeguard_results: reviewed.safeguard_results },
      }));
      yield Buffer.from(frame.raw);
      return;
    }
    if (toolBytes > limitBytes) throw invalid('Local safeguards tool arguments exceed the stream resource limit.');
    yield Buffer.from(frame.raw);
  }
  throw invalid('Local safeguards stream closed without a complete message_stop.');
}
