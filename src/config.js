import { resolveResponseLanguage } from './i18n/response-language.js';
import os from 'node:os';
import path from 'node:path';
import { configureModelRoutes } from './proxy/model-router.js';
import { validateProxyApiKey } from './proxy/api-auth.js';

const MiB = 1024 * 1024;

const PROFILE_LIMITS = Object.freeze({
  small: { maxRequestBytes: 16 * MiB, maxDecodedBytes: 12 * MiB, maxPdfPages: 40, maxImagePixels: 20_000_000, maxOutputChars: 120_000, processTimeoutMs: 60_000 },
  default: { maxRequestBytes: 48 * MiB, maxDecodedBytes: 32 * MiB, maxPdfPages: 100, maxImagePixels: 40_000_000, maxOutputChars: 300_000, processTimeoutMs: 120_000 },
  large: { maxRequestBytes: 128 * MiB, maxDecodedBytes: 96 * MiB, maxPdfPages: 300, maxImagePixels: 80_000_000, maxOutputChars: 900_000, processTimeoutMs: 300_000 },
});

const CACHE_PROFILES = Object.freeze({
  small: { maxMb: 512, retentionDays: 3 },
  default: { maxMb: 2048, retentionDays: 7 },
  large: { maxMb: 10240, retentionDays: 30 },
});

function intValue(value, fallback, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return parsed;
}

function strictIntValue(value, fallback, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined || value === '') return fallback;
  const text = String(value).trim();
  if (!/^-?\d+$/.test(text)) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return parsed;
}

// Review limits must never silently recover from an explicitly invalid value.
// In particular, an empty environment value is different from an unset one.
function safeguardsIntValue(value, fallback, name, max) {
  if (value === undefined) return fallback;
  const text = String(value).trim();
  const parsed = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return parsed;
}

function safeguardsReviewUrl(value, required) {
  const name = 'SAFEGUARDS_REVIEW_URL';
  const candidate = String(value ?? '').trim();
  if (!candidate) {
    if (required) throw new Error(`${name} is required when SAFEGUARDS_MODE=local`);
    return '';
  }
  // URL() accepts some whitespace and backslash forms by repairing them. A
  // reviewer destination must instead be explicit and free of embedded keys.
  if (!/^https?:\/\/[^/?#]/i.test(candidate) || /[\s\u0000-\u001f\u007f\\]/u.test(candidate)) {
    throw new Error(`${name} must be a valid absolute http(s) URL`);
  }
  let url;
  try { url = new URL(candidate); } catch { throw new Error(`${name} must be a valid absolute http(s) URL`); }
  const authority = candidate.slice(candidate.indexOf('://') + 3).split('/')[0];
  if (url.username || url.password || authority.includes('@') || candidate.includes('?') || candidate.includes('#')) {
    throw new Error(`${name} must not contain userinfo, a query, or a fragment; use SAFEGUARDS_REVIEW_API_KEY for authentication`);
  }
  // Keep the configured service root, /v1, or full endpoint. The reviewer uses
  // buildUpstreamUrl to select the endpoint for its explicitly chosen protocol.
  return candidate;
}

function loadSafeguardsSettings(env) {
  const mode = enumValue(env.SAFEGUARDS_MODE, 'passthrough', 'SAFEGUARDS_MODE', ['passthrough', 'local']);
  const protocol = enumValue(env.SAFEGUARDS_REVIEW_PROTOCOL, 'openai', 'SAFEGUARDS_REVIEW_PROTOCOL', ['openai', 'anthropic']);
  const url = safeguardsReviewUrl(env.SAFEGUARDS_REVIEW_URL, mode === 'local');
  const model = String(env.SAFEGUARDS_REVIEW_MODEL ?? '').trim();
  if (mode === 'local' && !model) throw new Error('SAFEGUARDS_REVIEW_MODEL is required when SAFEGUARDS_MODE=local');
  return Object.freeze({
    mode,
    url,
    model,
    protocol,
    // The reviewer is a separate credential boundary, even on the same host.
    apiKey: env.SAFEGUARDS_REVIEW_API_KEY ?? '',
    timeoutMs: safeguardsIntValue(env.SAFEGUARDS_REVIEW_TIMEOUT_MS, 30000, 'SAFEGUARDS_REVIEW_TIMEOUT_MS', 300000),
    maxTokens: safeguardsIntValue(env.SAFEGUARDS_REVIEW_MAX_TOKENS, 2048, 'SAFEGUARDS_REVIEW_MAX_TOKENS', 32768),
    maxConcurrent: safeguardsIntValue(env.SAFEGUARDS_REVIEW_MAX_CONCURRENT, 2, 'SAFEGUARDS_REVIEW_MAX_CONCURRENT', 64),
    maxQueue: safeguardsIntValue(env.SAFEGUARDS_REVIEW_MAX_QUEUE, 32, 'SAFEGUARDS_REVIEW_MAX_QUEUE', 1024),
    queueTimeoutMs: safeguardsIntValue(env.SAFEGUARDS_REVIEW_QUEUE_TIMEOUT_MS, 10000, 'SAFEGUARDS_REVIEW_QUEUE_TIMEOUT_MS', 300000),
    maxInputChars: safeguardsIntValue(env.SAFEGUARDS_REVIEW_MAX_INPUT_CHARS, 131072, 'SAFEGUARDS_REVIEW_MAX_INPUT_CHARS', 1048576),
    maxResponseBytes: safeguardsIntValue(env.SAFEGUARDS_REVIEW_MAX_RESPONSE_BYTES, 65536, 'SAFEGUARDS_REVIEW_MAX_RESPONSE_BYTES', 1048576),
    transcriptCharBudget: safeguardsIntValue(env.SAFEGUARDS_REVIEW_TRANSCRIPT_CHAR_BUDGET, 24000, 'SAFEGUARDS_REVIEW_TRANSCRIPT_CHAR_BUDGET', 262144),
    transcriptEntryCharLimit: safeguardsIntValue(env.SAFEGUARDS_REVIEW_TRANSCRIPT_ENTRY_CHAR_LIMIT, 2000, 'SAFEGUARDS_REVIEW_TRANSCRIPT_ENTRY_CHAR_LIMIT', 65536),
    toolResultCharLimit: safeguardsIntValue(env.SAFEGUARDS_REVIEW_TOOL_RESULT_CHAR_LIMIT, 500, 'SAFEGUARDS_REVIEW_TOOL_RESULT_CHAR_LIMIT', 65536),
  });
}

function optionalTimeoutValue(value, name, { min = 60000, max = 3600000 } = {}) {
  if (value === undefined || value === '' || String(value).trim() === '0') return 0;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be 0 (disabled) or an integer between ${min} and ${max}`);
  }
  return parsed;
}

function enumValue(value, fallback, name, allowed) {
  const candidate = String(value ?? fallback).trim().toLowerCase();
  if (!allowed.includes(candidate)) throw new Error(`${name} must be one of: ${allowed.join(', ')}`);
  return candidate;
}

function booleanValue(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const candidate = String(value).trim().toLowerCase();
  if (candidate === 'true') return true;
  if (candidate === 'false') return false;
  throw new Error(`${name} must be true or false`);
}

function timeZoneValue(value, fallback, name) {
  const candidate = String(value ?? fallback).trim();
  try { new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date(0)); }
  catch { throw new Error(`${name} must be a valid IANA time zone`); }
  return candidate;
}

// An invalid *display* timezone must not prevent the gateway from starting.
// Empty means: preserve the Node.js process-local clock used before v0.29.71.
function optionalProgressTimeZone(value) {
  const candidate = String(value ?? '').trim();
  if (!candidate) return { timeZone: '', invalid: false };
  try {
    return { timeZone: timeZoneValue(candidate, '', 'MODEL_RESPONSE_TIMEZONE'), invalid: false };
  } catch {
    return { timeZone: '', invalid: true };
  }
}


function derivedChatCompletionsUrl(baseValue) {
  const url = new URL(baseValue);
  const clean = url.pathname.replace(/\/+$/, '');
  if (clean.endsWith('/v1/messages')) url.pathname = `${clean.slice(0, -'/messages'.length)}/chat/completions`;
  else if (clean.endsWith('/v1')) url.pathname = `${clean}/chat/completions`;
  else url.pathname = `${clean}/v1/chat/completions`.replace(/\/{2,}/g, '/');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function normalizedUrl(value, fallback, name, { required = false } = {}) {
  const candidate = value || fallback;
  if (!candidate) {
    if (required) throw new Error(`${name} is required`);
    return '';
  }
  let url;
  try { url = new URL(candidate); } catch { throw new Error(`${name} must be a valid http(s) URL`); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`${name} must use http or https`);
  return candidate.replace(/\/$/, '');
}


function normalizedProviderChatUrl(value, name, provider) {
  const candidate = normalizedUrl(value, '', name);
  if (!candidate) return '';
  const url = new URL(candidate);
  const clean = url.pathname.replace(/\/+$/, '');
  if (provider === 'ollama') {
    if (clean.endsWith('/api/chat')) url.pathname = clean;
    else if (clean.endsWith('/api')) url.pathname = `${clean}/chat`;
    else if (!clean) url.pathname = '/api/chat';
    else url.pathname = `${clean}/api/chat`.replace(/\/{2,}/g, '/');
  } else {
    if (clean.endsWith('/v1/chat/completions')) url.pathname = clean;
    else if (clean.endsWith('/v1')) url.pathname = `${clean}/chat/completions`;
    else if (!clean) url.pathname = '/v1/chat/completions';
    else url.pathname = `${clean}/v1/chat/completions`.replace(/\/{2,}/g, '/');
  }
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function normalizedChatCompletionsUrl(value, fallback, name) {
  const candidate = normalizedUrl(value, fallback, name);
  if (!candidate) return '';
  const url = new URL(candidate);
  const clean = url.pathname.replace(/\/+$/, '');
  if (clean.endsWith('/v1/chat/completions')) url.pathname = clean;
  else if (clean.endsWith('/v1/messages')) url.pathname = `${clean.slice(0, -'/messages'.length)}/chat/completions`;
  else if (clean.endsWith('/v1')) url.pathname = `${clean}/chat/completions`;
  else if (!clean) url.pathname = '/v1/chat/completions';
  else return candidate.replace(/\/$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function loadConfig(env = process.env) {
  const profileName = env.RESOURCE_PROFILE || 'default';
  const profile = PROFILE_LIMITS[profileName];
  if (!profile) throw new Error(`Unsupported RESOURCE_PROFILE: ${profileName}`);

  const vllmBaseUrl = normalizedUrl(env.VLLM_BASE_URL, '', 'VLLM_BASE_URL', { required: true });
  const vllmBaseApiKey = env.VLLM_BASE_API_KEY || '';
  const vllmBaseApiProtocol = enumValue(env.VLLM_BASE_API_PROTOCOL, 'anthropic', 'VLLM_BASE_API_PROTOCOL', ['anthropic', 'openai']);
  const vllmBaseModel = String(env.VLLM_BASE_MODEL || '').trim();
  const vllmBaseResponseMode = enumValue(env.VLLM_BASE_RESPONSE_MODE, 'auto', 'VLLM_BASE_RESPONSE_MODE', ['auto', 'streaming', 'buffered']);
  const safeguards = loadSafeguardsSettings(env);
  const vllmBaseVisionEnabled = booleanValue(env.VLLM_BASE_VISION_ENABLED, false, 'VLLM_BASE_VISION_ENABLED');
  const visionNativePassthrough = booleanValue(env.VISION_NATIVE_PASSTHROUGH, false, 'VISION_NATIVE_PASSTHROUGH');
  const visionOrchestrationMode = enumValue(env.VISION_ORCHESTRATION_MODE, 'legacy', 'VISION_ORCHESTRATION_MODE', ['legacy', 'directed']);
  const hasExplicitWebFetchProcessorUrl = Boolean(env.WEB_FETCH_PROCESSOR_URL);
  const webToolDiagnostic = Object.freeze({
    enabled: booleanValue(env.DIAGNOSTIC_WEB_TOOL_PASSTHROUGH, false, 'DIAGNOSTIC_WEB_TOOL_PASSTHROUGH'),
    trace: booleanValue(env.DIAGNOSTIC_WEB_TOOL_TRACE, false, 'DIAGNOSTIC_WEB_TOOL_TRACE'),
    searchPassthroughCount: intValue(env.DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT, 1, 'DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT', { min: 0, max: 100 }),
    fetchPassthroughCount: intValue(env.DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT, 1, 'DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT', { min: 0, max: 100 }),
    traceDir: path.resolve(env.DIAGNOSTIC_WEB_TOOL_TRACE_DIR || '/var/lib/vllm-cc-tools-proxy/diagnostics/web-tool-trace'),
  });

  const webFetchProcessor = Object.freeze({
    enabled: booleanValue(env.WEB_FETCH_PROCESSOR_ENABLED, true, 'WEB_FETCH_PROCESSOR_ENABLED'),
    provider: enumValue(env.WEB_FETCH_PROCESSOR_PROVIDER, 'vllm', 'WEB_FETCH_PROCESSOR_PROVIDER', ['vllm', 'ollama']),
    url: normalizedChatCompletionsUrl(
      env.WEB_FETCH_PROCESSOR_URL,
      derivedChatCompletionsUrl(vllmBaseUrl),
      'WEB_FETCH_PROCESSOR_URL',
    ),
    model: env.WEB_FETCH_PROCESSOR_MODEL || (hasExplicitWebFetchProcessorUrl ? '' : vllmBaseModel),
    apiKey: env.WEB_FETCH_PROCESSOR_API_KEY || (hasExplicitWebFetchProcessorUrl ? '' : vllmBaseApiKey),
    think: booleanValue(env.WEB_FETCH_PROCESSOR_THINK, false, 'WEB_FETCH_PROCESSOR_THINK'),
    concurrency: intValue(env.WEB_FETCH_PROCESSOR_CONCURRENCY, 3, 'WEB_FETCH_PROCESSOR_CONCURRENCY', { min: 1, max: 3 }),
    timeoutMs: intValue(env.WEB_FETCH_PROCESSOR_TIMEOUT_MS, 300000, 'WEB_FETCH_PROCESSOR_TIMEOUT_MS', { min: 1000, max: 3600000 }),
  });

  const langProcessorEnabled = booleanValue(env.LANG_PROCESSOR_ENABLED, false, 'LANG_PROCESSOR_ENABLED');
  const langProcessorProvider = enumValue(env.LANG_PROCESSOR_PROVIDER, 'vllm', 'LANG_PROCESSOR_PROVIDER', ['vllm', 'ollama']);
  const langProcessorUrl = normalizedProviderChatUrl(env.LANG_PROCESSOR_URL, 'LANG_PROCESSOR_URL', langProcessorProvider);
  const langProcessorModel = env.LANG_PROCESSOR_MODEL || '';
  const langProcessor = Object.freeze({
    enabled: langProcessorEnabled,
    provider: langProcessorProvider,
    url: langProcessorUrl,
    model: langProcessorModel,
    apiKey: env.LANG_PROCESSOR_API_KEY || '',
    think: booleanValue(env.LANG_PROCESSOR_THINK, false, 'LANG_PROCESSOR_THINK'),
    timeoutMs: 300000,
  });
  if ((langProcessorEnabled || langProcessorUrl) && !langProcessorModel) {
    throw new Error('LANG_PROCESSOR_MODEL is required when LANG_PROCESSOR_ENABLED=true or LANG_PROCESSOR_URL is set');
  }
  if ((langProcessorEnabled || langProcessorModel) && !langProcessorUrl) {
    throw new Error('LANG_PROCESSOR_URL is required when LANG_PROCESSOR_ENABLED=true or LANG_PROCESSOR_MODEL is set');
  }

  const contextCompactUrl = normalizedUrl(env.CONTEXT_COMPACT_URL, '', 'CONTEXT_COMPACT_URL');
  const contextCompactModel = env.CONTEXT_COMPACT_MODEL || '';
  const contextCompact = Object.freeze({
    enabled: Boolean(contextCompactUrl && contextCompactModel),
    provider: enumValue(env.CONTEXT_COMPACT_PROVIDER, 'vllm', 'CONTEXT_COMPACT_PROVIDER', ['vllm', 'ollama']),
    url: contextCompactUrl,
    model: contextCompactModel,
    apiKey: env.CONTEXT_COMPACT_API_KEY || '',
    think: booleanValue(env.CONTEXT_COMPACT_THINK, false, 'CONTEXT_COMPACT_THINK'),
    maxOutputTokens: strictIntValue(env.COMPACT_MAX_OUTPUT_TOKENS, 0, 'COMPACT_MAX_OUTPUT_TOKENS'),
  });
  if (contextCompactUrl && !contextCompactModel) throw new Error('CONTEXT_COMPACT_MODEL is required when CONTEXT_COMPACT_URL is set');
  if (contextCompactModel && !contextCompactUrl) throw new Error('CONTEXT_COMPACT_URL is required when CONTEXT_COMPACT_MODEL is set');

  const vllmVisionUrl = normalizedUrl(env.VLLM_VISION_URL, '', 'VLLM_VISION_URL');
  const vllmVisionModel = env.VLLM_VISION_MODEL || '';
  const vllmVisionProvider = enumValue(env.VLLM_VISION_PROVIDER, 'vllm', 'VLLM_VISION_PROVIDER', ['vllm', 'ollama']);
  const vllmVisionThink = booleanValue(env.VLLM_VISION_THINK, false, 'VLLM_VISION_THINK');
  const vllmVisionTimeoutMs = intValue(env.VLLM_VISION_TIMEOUT_MS, 120000, 'VLLM_VISION_TIMEOUT_MS', { min: 1000, max: 3_600_000 });
  const vllmVisionApiProtocol = vllmVisionProvider === 'ollama' ? 'ollama-native' : 'openai-chat';
  if (vllmVisionUrl && !vllmVisionModel) throw new Error('VLLM_VISION_MODEL is required when VLLM_VISION_URL is set');
  if (vllmVisionModel && !vllmVisionUrl) throw new Error('VLLM_VISION_URL is required when VLLM_VISION_MODEL is set');

  const configuredMaxPdfPages = intValue(env.MAX_PDF_PAGES, profile.maxPdfPages, 'MAX_PDF_PAGES', { min: 1, max: 5000 });
  const limits = Object.freeze({
    ...profile,
    maxRequestBytes: intValue(env.MAX_REQUEST_BYTES, profile.maxRequestBytes, 'MAX_REQUEST_BYTES', { min: 1024 }),
    maxDecodedBytes: intValue(env.MAX_DECODED_BYTES, profile.maxDecodedBytes, 'MAX_DECODED_BYTES', { min: 1024 }),
    maxPdfPages: configuredMaxPdfPages,
    documentMapPageThreshold: Math.min(20, configuredMaxPdfPages),
    maxImagePixels: intValue(env.MAX_IMAGE_PIXELS, profile.maxImagePixels, 'MAX_IMAGE_PIXELS', { min: 1 }),
    maxOutputChars: intValue(env.MAX_OUTPUT_CHARS, profile.maxOutputChars, 'MAX_OUTPUT_CHARS', { min: 1024 }),
    processTimeoutMs: intValue(env.PROCESS_TIMEOUT_MS, profile.processTimeoutMs, 'PROCESS_TIMEOUT_MS', { min: 1000 }),
    nativeTextMinCharsPerPage: intValue(env.NATIVE_TEXT_MIN_CHARS_PER_PAGE, 80, 'NATIVE_TEXT_MIN_CHARS_PER_PAGE', { min: 0 }),
    maxVisualPagesPerBatch: intValue(env.MAX_VISUAL_PAGES_PER_BATCH, 4, 'MAX_VISUAL_PAGES_PER_BATCH', { min: 1, max: 8 }),
  });

  const defaultVisionLimit = profileName === 'large' ? 2 : 1;
  const concurrency = Object.freeze({
    visionLimit: intValue(env.VISION_MAX_CONCURRENCY, defaultVisionLimit, 'VISION_MAX_CONCURRENCY', { min: 1, max: 64 }),
  });

  const cacheProfile = CACHE_PROFILES[profileName];
  const explicitCacheMb = env.MEDIA_CACHE_MAX_MB === undefined || env.MEDIA_CACHE_MAX_MB === ''
    ? cacheProfile.maxMb
    : intValue(env.MEDIA_CACHE_MAX_MB, cacheProfile.maxMb, 'MEDIA_CACHE_MAX_MB', { min: 0, max: 1024 * 1024 });
  const cache = Object.freeze({
    rootDir: env.MEDIA_CACHE_DIR || '/var/lib/vllm-cc-tools-proxy/media-cache',
    maxBytes: explicitCacheMb * MiB,
    retentionMs: cacheProfile.retentionDays * 24 * 60 * 60 * 1000,
    limitMode: explicitCacheMb === 0 ? 'filesystem' : 'bounded',
    pipelineVersion: 'media-v8',
    visualPromptVersion: 'visual-v18',
    evidenceContractVersion: 'evidence-v14',
  });

  const proxyApiKey = env.PROXY_API_KEY ?? '';
  const proxyAuthEnabled = booleanValue(env.PROXY_AUTH_ENABLED, Boolean(proxyApiKey), 'PROXY_AUTH_ENABLED');
  validateProxyApiKey(proxyApiKey, { required: proxyAuthEnabled });
  const progressTimeZone = optionalProgressTimeZone(env.MODEL_RESPONSE_TIMEZONE);
  return Object.freeze({
    port: intValue(env.PORT || env.PROXY_PORT, 8080, 'PORT', { min: 1, max: 65535 }),
    host: env.HOST || '0.0.0.0',
    proxyAuthEnabled,
    proxyApiKey,
    toolReferenceMode: enumValue(env.TOOL_REFERENCE_MODE, 'compat', 'TOOL_REFERENCE_MODE', ['compat', 'passthrough']),
    mediaHistoryNormalizationEnabled: booleanValue(env.MEDIA_HISTORY_NORMALIZATION_ENABLED, false, 'MEDIA_HISTORY_NORMALIZATION_ENABLED'),
    mediaHistoryMaxPathImages: strictIntValue(env.MEDIA_HISTORY_MAX_PATH_IMAGES, 4, 'MEDIA_HISTORY_MAX_PATH_IMAGES', { min: 0, max: 256 }),
    mediaHistoryMaxTotalImages: strictIntValue(env.MEDIA_HISTORY_MAX_TOTAL_IMAGES, 8, 'MEDIA_HISTORY_MAX_TOTAL_IMAGES', { min: 0, max: 256 }),
    resourceProfile: profileName,
    responseLanguage: resolveResponseLanguage(env.MODEL_RESPONSE_LANGUAGE),
    modelResponseTimezone: progressTimeZone.timeZone,
    modelResponseTimezoneInvalid: progressTimeZone.invalid,
    limits,
    concurrency,
    cache,
    modelRouting: configureModelRoutes(env),
    vllmBaseUrl,
    vllmBaseApiProtocol,
    vllmOpenaiThinkingBudgetEnabled: booleanValue(env.VLLM_OPENAI_THINKING_BUDGET_ENABLED, false, 'VLLM_OPENAI_THINKING_BUDGET_ENABLED'),
    vllmBaseModel,
    vllmBaseResponseMode,
    vllmBaseApiKey,
    vllmBaseVisionEnabled,
    visionNativePassthrough,
    visionOrchestrationMode,
    reasoningCompatMode: enumValue(env.REASONING_COMPAT_MODE, 'auto', 'REASONING_COMPAT_MODE', ['auto', 'passthrough', 'deepseek_v41']),
    classifierAliases: String(env.CLASSIFIER_MODEL_ALIASES || '').split(',').map(x => x.trim()).filter(Boolean),
    prefixStabilizationEnabled: booleanValue(env.PREFIX_STABILIZATION_ENABLED, true, 'PREFIX_STABILIZATION_ENABLED'),
    prefixStabilizationMode: enumValue(env.PREFIX_STABILIZATION_MODE, 'safe', 'PREFIX_STABILIZATION_MODE', ['off', 'audit', 'safe']),
    toolResultLoop: Object.freeze({
      enabled: booleanValue(env.TOOL_RESULT_LOOP_ENABLED, true, 'TOOL_RESULT_LOOP_ENABLED'),
      mode: enumValue(env.TOOL_RESULT_LOOP_MODE, 'advisory', 'TOOL_RESULT_LOOP_MODE', ['observe', 'advisory']),
      warning: strictIntValue(env.TOOL_RESULT_LOOP_WARNING_COUNT, 3, 'TOOL_RESULT_LOOP_WARNING_COUNT', { min: 2, max: 16 }),
      escalation: 5, recovery: 8, window: 16,
      maxNotices: strictIntValue(env.TOOL_RESULT_LOOP_MAX_NOTICES, 8, 'TOOL_RESULT_LOOP_MAX_NOTICES', { min: 1, max: 32 }),
      interval: 1,
    }),
    prefixDiagnostics: Object.freeze({
      enabled: booleanValue(env.PREFIX_DIAGNOSTICS_ENABLED, true, 'PREFIX_DIAGNOSTICS_ENABLED'),
      ignoreAppendOnly: booleanValue(env.PREFIX_DIAGNOSTICS_IGNORE_APPEND_ONLY, true, 'PREFIX_DIAGNOSTICS_IGNORE_APPEND_ONLY'),
      captureEnabled: booleanValue(env.PREFIX_CAPTURE_ENABLED, false, 'PREFIX_CAPTURE_ENABLED'),
      captureDir: env.PREFIX_CAPTURE_DIR || '/var/lib/vllm-cc-tools-proxy/diagnostics/prefix-capture',
      captureMaxBytes: strictIntValue(env.PREFIX_CAPTURE_MAX_MB, 256, 'PREFIX_CAPTURE_MAX_MB', { min: 1, max: 4096 }) * MiB,
      retentionMs: strictIntValue(env.PREFIX_CAPTURE_RETENTION_DAYS, 7, 'PREFIX_CAPTURE_RETENTION_DAYS', { min: 1, max: 30 }) * 86400000,
    }),
    runtimeClockEnabled: booleanValue(env.PROXY_RUNTIME_TIME_ENABLED, true, 'PROXY_RUNTIME_TIME_ENABLED'),
    runtimeClockTimezone: timeZoneValue(env.PROXY_RUNTIME_TIMEZONE, 'Asia/Taipei', 'PROXY_RUNTIME_TIMEZONE'),
    vllmBaseTimeouts: Object.freeze({
      connectTimeoutMs: intValue(env.VLLM_BASE_CONNECT_TIMEOUT_MS, 10000, 'VLLM_BASE_CONNECT_TIMEOUT_MS', { min: 1000, max: 3_600_000 }),
      headersTimeoutMs: intValue(env.VLLM_BASE_HEADERS_TIMEOUT_MS, 900000, 'VLLM_BASE_HEADERS_TIMEOUT_MS', { min: 1000, max: 3_600_000 }),
      bodyTimeoutMs: intValue(env.VLLM_BASE_BODY_TIMEOUT_MS, 900000, 'VLLM_BASE_BODY_TIMEOUT_MS', { min: 1000, max: 3_600_000 }),
    }),
    vllmBusyRetryIntervalMs: 15_000,
    vllmVisionUrl,
    vllmVisionModel,
    vllmVisionApiKey: env.VLLM_VISION_API_KEY || '',
    vllmVisionProvider,
    vllmVisionThink,
    vllmVisionTimeoutMs,
    vllmVisionApiProtocol,
    searxngUrl: normalizedUrl(env.SEARXNG_URL, '', 'SEARXNG_URL'),
    webFetchUrl: normalizedUrl(env.WEB_FETCH_URL, '', 'WEB_FETCH_URL'),
    webFetchApiKey: env.WEB_FETCH_API_KEY || '',
    webFetchProcessor,
    langProcessor,
    contextCompact,
    safeguards,
    webToolDiagnostic,
    logLevel: env.LOG_LEVEL || 'info',
    logProtocolSnippets: booleanValue(env.LOG_PROTOCOL_SNIPPETS, false, 'LOG_PROTOCOL_SNIPPETS'),
    protocolDiagnosticsDir: path.join(os.tmpdir(), 'vllm-cc-tools-proxy', 'protocol-snippets'),
    usagePreflightEnabled: true,
    maxToolRounds: intValue(env.MAX_TOOL_ROUNDS, 6, 'MAX_TOOL_ROUNDS', { min: 1, max: 12 }),
    completionProbeEnabled: booleanValue(env.COMPLETION_PROBE_ENABLED, true, 'COMPLETION_PROBE_ENABLED'),
    completionProbeMaxRetries: intValue(env.COMPLETION_PROBE_MAX_RETRIES, 1, 'COMPLETION_PROBE_MAX_RETRIES', { min: 0, max: 2 }),
    completionProbeTimeoutMs: intValue(env.COMPLETION_PROBE_TIMEOUT_MS, 30000, 'COMPLETION_PROBE_TIMEOUT_MS', { min: 1000, max: 120000 }),
    completionProbeMaxPerCandidate: intValue(env.COMPLETION_PROBE_MAX_PER_CANDIDATE, 2, 'COMPLETION_PROBE_MAX_PER_CANDIDATE', { min: 1, max: 10 }),
    managedTaskTimeoutMs: optionalTimeoutValue(env.MANAGED_TASK_TIMEOUT_MS, 'MANAGED_TASK_TIMEOUT_MS'),
    managedModelRoundTimeoutMs: intValue(env.MANAGED_MODEL_ROUND_TIMEOUT_MS, 360000, 'MANAGED_MODEL_ROUND_TIMEOUT_MS', { min: 60000, max: 3600000 }),
    managedModelStallTimeoutMs: optionalTimeoutValue(env.MANAGED_MODEL_STALL_TIMEOUT_MS === undefined ? '90000' : env.MANAGED_MODEL_STALL_TIMEOUT_MS, 'MANAGED_MODEL_STALL_TIMEOUT_MS', { min: 1000, max: 3600000 }),
    progressVisibleAfterMs: intValue(env.PROGRESS_VISIBLE_AFTER_MS, 30000, 'PROGRESS_VISIBLE_AFTER_MS', { min: 0 }),
    progressPingIntervalMs: intValue(env.PROGRESS_PING_INTERVAL_MS, 5000, 'PROGRESS_PING_INTERVAL_MS', { min: 1000 }),
    progressHeartbeatMs: intValue(env.PROGRESS_HEARTBEAT_MS, 30000, 'PROGRESS_HEARTBEAT_MS', { min: 5000 }),
    sseDrainTimeoutMs: intValue(env.SSE_DRAIN_TIMEOUT_MS, 10000, 'SSE_DRAIN_TIMEOUT_MS', { min: 1000, max: 300000 }),
    gitRevision: env.GIT_REVISION || 'unknown',
  });
}
