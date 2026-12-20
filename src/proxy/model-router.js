import fs from 'node:fs';
import { HttpError } from '../lib/http.js';

// Keep matcher state outside the public config. Production route maps are frozen;
// callers supplying a mutable map are re-indexed rather than receiving stale hits.
const matcherCache = new WeakMap();

function canonicalModelAlias(value) {
  // Locale-independent casing: map each Unicode code point through upper then
  // lower case twice. Per-code-point conversion avoids context-sensitive final
  // sigma at wildcard boundaries. The second pass folds capital ẞ via ß to ss,
  // so both forms also compare equal to SS.
  // This is the routing comparison rule, not Unicode normalization or locale-
  // specific collation. Never apply it to the client spelling or upstream ID.
  return Array.from(value, character => character.toUpperCase().toLowerCase().toUpperCase().toLowerCase()).join('');
}

function compileRouteMatchers(routes) {
  const exact = new Map();
  const patterns = [];
  const seen = new Map();
  let order = 0;
  for (const [alias, route] of Object.entries(routes)) {
    const canonical = canonicalModelAlias(alias).replace(/\*+/g, '*');
    if (seen.has(canonical)) {
      throw new Error(`Duplicate model route alias/pattern (case-insensitive): ${alias} conflicts with ${seen.get(canonical)}`);
    }
    seen.set(canonical, alias);
    if (!canonical.includes('*')) exact.set(canonical, route);
    else {
      const parts = canonical.split('*');
      patterns.push({ route, parts, literalLength: parts.reduce((total, part) => total + part.length, 0),
        wildcardCount: parts.length - 1, order });
    }
    order += 1;
  }
  // Exact names win before this list. Specificity means more literal characters,
  // then fewer wildcard groups, then declaration order. A bare '*' is last.
  patterns.sort((a, b) => b.literalLength - a.literalLength
    || a.wildcardCount - b.wildcardCount || a.order - b.order);
  return { exact, patterns };
}

function matchersForRoutes(routes) {
  const cached = matcherCache.get(routes);
  if (cached) return cached;
  const matchers = compileRouteMatchers(routes);
  if (Object.isFrozen(routes)) matcherCache.set(routes, matchers);
  return matchers;
}

function matchesWildcard(name, parts) {
  // Only '*' is special. Literal string searches avoid regex escaping problems
  // and recursive/backtracking glob expansion even with many wildcard groups.
  const prefix = parts[0];
  const suffix = parts.at(-1);
  if (!name.startsWith(prefix) || !name.endsWith(suffix)) return false;
  let cursor = prefix.length;
  const end = name.length - suffix.length;
  if (cursor > end) return false;
  for (let i = 1; i < parts.length - 1; i += 1) {
    const index = name.indexOf(parts[i], cursor);
    if (index < 0 || index + parts[i].length > end) return false;
    cursor = index + parts[i].length;
  }
  return true;
}

function bindClientModel(route, clientModelAlias) {
  // Preserve configured aliases/patterns for policy and diagnostics. Case-variant
  // and wildcard matches need their own concrete client identity, never shared
  // mutable state on the configured route. Same-spelling exact matches keep the
  // existing return shape for callers which retain the immutable route object.
  return route.alias === clientModelAlias
    ? route
    : Object.freeze({ ...route, clientModelAlias });
}

function readRoutes(value, label) {
  let parsed;
  try { parsed = JSON.parse(value); } catch { throw new Error(`${label} must contain valid JSON`); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${label} must contain a JSON object`);
  if (parsed.routes && parsed.version !== undefined && parsed.version !== 1) throw new Error(`${label} unsupported version`);
  return parsed.routes || parsed;
}

export function configureModelRoutes(env) {
  const enabledRaw = String(env.VLLM_MODEL_ROUTING_ENABLED ?? '').trim().toLowerCase();
  if (enabledRaw && !['true','false'].includes(enabledRaw)) throw new Error('VLLM_MODEL_ROUTING_ENABLED must be true or false');
  const enabled = enabledRaw ? enabledRaw === 'true' : Boolean(env.VLLM_MODEL_ROUTES || env.VLLM_MODEL_ROUTING_FILE);
  const unknownModel = String(env.VLLM_MODEL_ROUTING_UNKNOWN_MODEL || 'reject').trim().toLowerCase();
  if (!['reject','fallback'].includes(unknownModel)) throw new Error('VLLM_MODEL_ROUTING_UNKNOWN_MODEL must be reject or fallback');
  if (!enabled) return Object.freeze({ enabled: false, unknownModel, routes: Object.freeze({}) });
  const routeFile = String(env.VLLM_MODEL_ROUTING_FILE || '').trim();
  const raw = env.VLLM_MODEL_ROUTES ? String(env.VLLM_MODEL_ROUTES) : routeFile ? fs.readFileSync(routeFile, 'utf8') : '';
  if (!raw) throw new Error('Model routing enabled but no routes configured');
  const definitions = readRoutes(raw, env.VLLM_MODEL_ROUTES ? 'VLLM_MODEL_ROUTES' : 'VLLM_MODEL_ROUTING_FILE');
  if (!definitions || typeof definitions !== 'object' || Array.isArray(definitions)) throw new Error('Model routes must be an object');
  const routes = Object.create(null);
  for (const [alias, entry] of Object.entries(definitions)) {
    if (!alias.trim() || !entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`Invalid model route: ${alias}`);
    const url = String(entry.url || '').trim();
    let uri;
    try { uri = new URL(url); } catch { throw new Error(`Invalid URL for model route ${alias}`); }
    if (!['http:', 'https:'].includes(uri.protocol) || uri.username || uri.password) throw new Error(`Invalid URL for model route ${alias}`);
    const protocol = String(entry.protocol || '').trim().toLowerCase();
    if (!['openai', 'anthropic'].includes(protocol)) throw new Error(`Invalid protocol for model route ${alias}`);
    const model = String(entry.upstream_model || entry.model || '').trim();
    if (!model) throw new Error(`Missing upstream model for route ${alias}`);
    const keyEnv = entry.api_key_env === undefined ? '' : String(entry.api_key_env).trim();
    if (keyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) throw new Error(`Invalid api_key_env for route ${alias}`);
    const apiKey = keyEnv ? String(env[keyEnv] || '') : String(entry.api_key || '');
    for (const field of ['compact_use_route', 'visual_use_route', 'vision_enabled', 'thinking_budget_enabled']) {
      if (Object.hasOwn(entry, field) && typeof entry[field] !== 'boolean') {
        throw new Error(`Model route ${alias}: ${field} must be a JSON boolean`);
      }
    }
    if (Object.hasOwn(entry, 'thinking_budget_format')
        && !['none', 'vllm', 'tensorfold'].includes(entry.thinking_budget_format)) {
      throw new Error(`Model route ${alias}: thinking_budget_format must be none, vllm or tensorfold`);
    }
    if (Object.hasOwn(entry, 'tool_reference_mode')
        && !['compat', 'passthrough'].includes(entry.tool_reference_mode)) {
      throw new Error(`Model route ${alias}: tool_reference_mode must be compat or passthrough`);
    }
    if (Object.hasOwn(entry, 'media_history_max_total_images')
        && (!Number.isSafeInteger(entry.media_history_max_total_images) || entry.media_history_max_total_images < 0 || entry.media_history_max_total_images > 256)) {
      throw new Error(`Model route ${alias}: media_history_max_total_images must be an integer between 0 and 256`);
    }
    if (Object.hasOwn(entry, 'compact_max_output_tokens')
        && (!Number.isSafeInteger(entry.compact_max_output_tokens) || entry.compact_max_output_tokens < 0)) {
      throw new Error(`Model route ${alias}: compact_max_output_tokens must be a nonnegative JSON integer`);
    }
    if (entry.reasoning_compat_mode !== undefined && !['auto','passthrough','deepseek_v41'].includes(entry.reasoning_compat_mode)) throw new Error(`Model route ${alias}: invalid reasoning_compat_mode`);
    routes[alias] = Object.freeze({
      ...(entry.reasoning_compat_mode === undefined ? {} : { reasoningCompatMode: entry.reasoning_compat_mode }),
      url, protocol, model, apiKey, alias,
      compactUseRoute: entry.compact_use_route ?? true,
      ...(entry.compact_max_output_tokens === undefined ? {} : { compactMaxOutputTokens: entry.compact_max_output_tokens }),
      visualUseRoute: entry.visual_use_route ?? true,
      ...(entry.vision_enabled === undefined ? {} : { visionEnabled: entry.vision_enabled }),
      ...(entry.thinking_budget_enabled === undefined ? {} : { thinkingBudgetEnabled: entry.thinking_budget_enabled }),
      ...(entry.thinking_budget_format === undefined ? {} : { thinkingBudgetFormat: entry.thinking_budget_format }),
      ...(entry.tool_reference_mode === undefined ? {} : { toolReferenceMode: entry.tool_reference_mode }),
      ...(entry.media_history_max_total_images === undefined ? {} : { mediaHistoryMaxTotalImages: entry.media_history_max_total_images }),
    });
  }
  if (!Object.keys(routes).length) throw new Error('Model routes cannot be empty');
  Object.freeze(routes);
  matchersForRoutes(routes); // Validate case/pattern collisions during startup.
  return Object.freeze({ enabled: true, unknownModel, routes });
}

export function resolveModelRoute(clientModel, config) {
  const routing = config.modelRouting;
  if (!routing?.enabled) return Object.freeze({ url: config.vllmBaseUrl, protocol: config.vllmBaseApiProtocol, model: config.vllmBaseModel, apiKey: config.vllmBaseApiKey, alias: null });
  const alias = String(clientModel || '');
  const matchers = matchersForRoutes(routing.routes);
  // A catch-all may handle any nonempty model name, but cannot supply a missing
  // model. Do not trim the request or rewrite its original spelling.
  if (alias) {
    const name = canonicalModelAlias(alias);
    const exact = matchers.exact.get(name);
    if (exact) return bindClientModel(exact, alias);
    for (const pattern of matchers.patterns) {
      if (matchesWildcard(name, pattern.parts)) return bindClientModel(pattern.route, alias);
    }
  }
  if (routing.unknownModel === 'fallback') return Object.freeze({ url: config.vllmBaseUrl, protocol: config.vllmBaseApiProtocol, model: config.vllmBaseModel, apiKey: config.vllmBaseApiKey, alias: null });
  throw new HttpError(400, `Unknown model alias: ${alias || '(missing)'}`, { code: 'unknown_model_alias' });
}

// A deliberate compact fallback must not resolve the Base model as another alias.
export function selectCompactRoute(route, config) {
  if (!route?.alias || route.compactUseRoute !== false) return route;
  return Object.freeze({ url: config.vllmBaseUrl, protocol: config.vllmBaseApiProtocol,
    model: config.vllmBaseModel, apiKey: config.vllmBaseApiKey, alias: null });
}

export function mediaConfigForRoute(route, config, { countOnly = false } = {}) {
  // Keep the pre-existing token-count placeholder contract: no native rendering
  // and no new mediaCountOnly flag for Router-disabled single-model requests.
  if (!route?.alias && countOnly) return config.modelRouting?.enabled
    ? { ...config, mediaCountOnly: true }
    : config;
  // Base fallback and explicit model aliases follow the same native-media policy.
  // Only an explicit route override may disable native visual handling.
  const capability = route?.visionEnabled ?? config.vllmBaseVisionEnabled;
  const passthrough = route?.visualUseRoute !== false && config.visionNativePassthrough === true;
  return { ...config, vllmBaseVisionEnabled: capability === true,
    visionNativePassthrough: passthrough,
    nativePdfPassthrough: capability === true && passthrough,
    mediaCountOnly: countOnly,
  };
}
