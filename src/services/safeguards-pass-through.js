import { reasoningMode, normalizeReasoning } from '../proxy/reasoning-compat.js';
import { HttpError, sendJson, writeChunk } from '../lib/http.js';
import { buildUpstreamUrl } from '../proxy/bypass.js';
import { rewriteBaseRequest } from '../proxy/base-model.js';
import { requestBaseUpstream } from './base-upstream.js';
import { isObject, invalidUpstream, readSseFrames, readUpstreamJson } from './chat-stream.js';

// This module transports a provider's review. It does not classify actions,
// execute tools, manufacture verdicts, or retry a rejected safety request.
export function hasSafeguardsRequest(request) {
  if (!isObject(request) || !Object.hasOwn(request, 'safeguards')) return false;
  const safeguards = request.safeguards;
  if (!Array.isArray(safeguards) || safeguards.some(entry => !isObject(entry)
      || typeof entry.type !== 'string' || !entry.type.trim())) {
    throw new HttpError(400, 'safeguards must be an array of objects with a non-empty type.', {
      code: 'invalid_safeguards', details: { param: 'safeguards' },
    });
  }
  return safeguards.length > 0;
}

function backendHeaders(incoming = {}, route, config) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'accept-encoding': 'identity',
  };
  // Anthropic beta values form an open list. Preserve their complete value,
  // including future capabilities, instead of rebuilding a known-beta list.
  for (const [key, value] of Object.entries(incoming)) {
    const name = key.toLowerCase();
    if ((name.startsWith('anthropic-') || name.startsWith('x-stainless-')
        || ['user-agent', 'x-request-id', 'x-client-request-id'].includes(name)) && value !== undefined) {
      headers[name] = Array.isArray(value) ? value.join(', ') : String(value);
    }
  }
  if (!config.modelRouting?.enabled && !config.proxyAuthEnabled && !route.apiKey) {
    for (const name of ['authorization', 'x-api-key']) {
      const value = incoming[name];
      if (typeof value === 'string' && value) headers[name] = value;
    }
  }
  if (route.apiKey) {
    headers.authorization = `Bearer ${route.apiKey}`;
    headers['x-api-key'] = route.apiKey;
  }
  return headers;
}

function responseHeaders(response) {
  const headers = {};
  for (const name of [
    'request-id', 'x-request-id', 'retry-after', 'retry-after-ms', 'x-should-retry',
    'anthropic-organization-id', 'anthropic-ratelimit-requests-limit',
    'anthropic-ratelimit-requests-remaining', 'anthropic-ratelimit-requests-reset',
    'anthropic-ratelimit-tokens-limit', 'anthropic-ratelimit-tokens-remaining',
    'anthropic-ratelimit-tokens-reset', 'anthropic-ratelimit-input-tokens-limit',
    'anthropic-ratelimit-input-tokens-remaining', 'anthropic-ratelimit-input-tokens-reset',
    'anthropic-ratelimit-output-tokens-limit', 'anthropic-ratelimit-output-tokens-remaining',
    'anthropic-ratelimit-output-tokens-reset',
  ]) {
    const value = response.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  return headers;
}

function resultMetadata(value) {
  const present = isObject(value) && Object.hasOwn(value, 'safeguard_results');
  return {
    results_present: present,
    results_count: present && Array.isArray(value.safeguard_results) ? value.safeguard_results.length : null,
  };
}

async function boundedBytes(body, limitBytes) {
  const parts = [];
  let size = 0;
  for await (const part of body) {
    const bytes = Buffer.from(part);
    size += bytes.length;
    if (size > limitBytes) throw invalidUpstream('Safeguards upstream response exceeds the configured resource limit.');
    parts.push(bytes);
  }
  return Buffer.concat(parts, size);
}

// Keep SSE id/retry/comment/extension lines when the one allowed model-field
// rewrite requires reserializing message_start's JSON data.
function replaceFrameData(frame, payload) {
  let replaced = false;
  return frame.raw.split('\n').flatMap(line => {
    if (line !== 'data' && !line.startsWith('data:')) return [line];
    if (replaced) return [];
    replaced = true;
    return [`data: ${JSON.stringify(payload)}`];
  }).join('\n');
}

const MESSAGE_EVENTS = new Set([
  'message_start', 'content_block_start', 'content_block_delta', 'content_block_stop',
  'message_delta', 'message_stop', 'ping', 'error',
]);

async function relaySafeguardedStream(body, res, { clientModelAlias, limitBytes, drainTimeoutMs, onEvent }) {
  let started = false, terminalDelta = false;
  let trailer = [], trailerBytes = 0;
  let results = { results_present: false, results_count: null };
  const write = raw => writeChunk(res, raw, { drainTimeoutMs });
  const defer = raw => {
    trailerBytes += Buffer.byteLength(raw);
    if (trailerBytes > limitBytes) throw invalidUpstream('Safeguards upstream trailer exceeds the configured resource limit.');
    trailer.push(raw);
  };
  for await (const frame of readSseFrames(body, limitBytes)) {
    if (!frame.hasData || !frame.data) {
      if (MESSAGE_EVENTS.has(frame.event.trim())) {
        throw invalidUpstream('Safeguards upstream returned a message event without JSON data.');
      }
      // Comments are transport liveness, including while a provider's final
      // review is still pending. Do not hold them behind a completion marker.
      await write(frame.raw);
      continue;
    }
    let payload;
    try { payload = JSON.parse(frame.data); } catch {
      if (MESSAGE_EVENTS.has(frame.event.trim())) throw invalidUpstream('Safeguards upstream returned invalid event JSON.');
    }
    if (MESSAGE_EVENTS.has(frame.event.trim()) && !isObject(payload)) {
      throw invalidUpstream('Safeguards upstream returned an invalid message event.');
    }
    const payloadType = isObject(payload) && typeof payload.type === 'string' ? payload.type : '';
    // Consumers may dispatch on either the SSE event name or JSON type. They
    // must agree before a known event can cross the completion barrier. Keep
    // genuinely unknown provider events opaque, including their raw data.
    if ((MESSAGE_EVENTS.has(frame.event.trim()) || MESSAGE_EVENTS.has(payloadType))
      && frame.event !== payloadType) {
      throw invalidUpstream('Safeguards upstream event name and JSON type do not match.');
    }
    const type = payloadType || frame.event;
    let raw = frame.raw;
    if (type === 'error') {
      // The provider's error is the result. Do not flush any held completion
      // marker or review, and do not replace the provider's error details.
      await write(raw);
      onEvent('safeguards_upstream_stream_error', { results_present: results.results_present });
      return false;
    }
    if (type === 'message_start') {
      if (started || !isObject(payload?.message)) throw invalidUpstream('Safeguards upstream returned an invalid message_start.');
      started = true;
      if (Object.hasOwn(payload.message, 'safeguard_results')) results = resultMetadata(payload.message);
      if (clientModelAlias) raw = replaceFrameData(frame, {
        ...payload, message: { ...payload.message, model: clientModelAlias },
      });
    } else if (type === 'message_delta') {
      if (!started || !isObject(payload?.delta)) throw invalidUpstream('Safeguards upstream returned an invalid message_delta.');
      if (Object.hasOwn(payload.delta, 'safeguard_results')) results = resultMetadata(payload.delta);
      if (typeof payload.delta.stop_reason === 'string' && payload.delta.stop_reason) terminalDelta = true;
      // Incremental usage updates need no completion barrier. Hold a verdict or
      // a terminal marker until message_stop, without delaying ordinary deltas.
      if (terminalDelta || Object.hasOwn(payload.delta, 'safeguard_results') || trailer.length) defer(raw);
      else await write(raw);
      continue;
    } else if (type === 'message_stop') {
      if (!started || !terminalDelta) throw invalidUpstream('Safeguards upstream ended without a final message_delta.');
      for (const pending of trailer) await write(pending);
      await write(raw);
      onEvent('safeguards_response_observed', { response_mode: 'streaming', ...results });
      return true;
    }
    if (type === 'ping') { await write(raw); continue; }
    if (trailer.length) defer(raw); else await write(raw);
  }
  throw invalidUpstream('Safeguards upstream stream ended before its final message_delta and message_stop.');
}

export async function forwardSafeguardedMessages(req, res, config, {
  request, route, signal, path = '/v1/messages', clientModelAlias = '', onEvent = () => {}, onWire = null, onUsage = null,
} = {}) {
  if (!hasSafeguardsRequest(request)) {
    throw new HttpError(400, 'A non-empty safeguards request is required for this forwarding path.', { code: 'invalid_safeguards' });
  }
  if (route?.protocol !== 'anthropic') {
    throw new HttpError(400, 'safeguards requires an Anthropic upstream that performs server-side review; this OpenAI route cannot pass that review through.', {
      code: 'safeguards_unsupported_protocol', details: { param: 'safeguards' },
    });
  }
  const incoming = new URL(req.url || path, 'http://proxy.local');
  const target = buildUpstreamUrl(route.url, path + incoming.search);
  const countOnly = path === '/v1/messages/count_tokens';
  const limitBytes = config.limits?.maxRequestBytes ?? 48 * 1024 * 1024;
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
  let streaming = false;
  try {
    onEvent('safeguards_request_forwarded', {
      safeguard_count: request.safeguards.length, stream: request.stream === true, count_tokens: countOnly,
    });
    const wireRequest = normalizeReasoning(rewriteBaseRequest(request, route.model), reasoningMode(route, config));
    const wireBody = JSON.stringify(wireRequest);
    const wireHeaders = backendHeaders(req.headers, route, config);
    try { onWire?.(wireRequest, wireBody, wireHeaders); } catch {}
    const response = await requestBaseUpstream(target, {
      method: 'POST', headers: wireHeaders,
      body: wireBody, signal: controller.signal,
    }, config.vllmBaseTimeouts);
    const headers = responseHeaders(response);
    onEvent('safeguards_upstream_status', { http_status: response.status });
    if (!response.ok) {
      const bytes = await boundedBytes(response.body, limitBytes);
      res.writeHead(response.status, {
        ...headers, 'content-type': response.headers.get('content-type') || 'application/json',
        'content-length': bytes.length, 'cache-control': 'no-store',
      });
      res.end(bytes);
      return { ok: false, status: response.status };
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/event-stream')) {
      streaming = true;
      res.writeHead(response.status, {
        ...headers, 'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no',
      });
      res.flushHeaders?.();
      const ok = await relaySafeguardedStream(response.body, res, {
        clientModelAlias, limitBytes, drainTimeoutMs: config.sseDrainTimeoutMs, onEvent,
      });
      res.end();
      return { ok, status: response.status };
    }
    const payload = await readUpstreamJson(response.body, limitBytes);
    if (!countOnly) { try { onUsage?.(payload, headers['request-id'] || headers['x-request-id']); } catch {} }
    if (!countOnly) onEvent('safeguards_response_observed', { response_mode: 'buffered', ...resultMetadata(payload) });
    const result = !countOnly && clientModelAlias && (payload.type === 'message' || Object.hasOwn(payload, 'model'))
      ? { ...payload, model: clientModelAlias } : payload;
    sendJson(res, response.status, result, headers);
    return { ok: !payload.error, status: response.status };
  } catch (error) {
    onEvent('safeguards_forward_failed', { stream_started: streaming && res.headersSent });
    if (!streaming || !res.headersSent) throw error;
    if (!res.destroyed && !res.writableEnded) {
      const normalized = error instanceof HttpError ? error : invalidUpstream('Safeguards upstream stream failed.');
      try {
        await writeChunk(res, `event: error\ndata: ${JSON.stringify({ type: 'error', error: {
          type: normalized.code, message: normalized.message,
        } })}\n\n`, { drainTimeoutMs: config.sseDrainTimeoutMs });
        res.end();
      } catch { res.destroy(); }
    }
    return { ok: false, status: error instanceof HttpError ? error.status : 502 };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    // Stop a partially consumed/error response and free the upstream lane.
    if (!controller.signal.aborted) controller.abort();
  }
}
