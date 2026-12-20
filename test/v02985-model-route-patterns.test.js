import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { configureModelRoutes, resolveModelRoute, selectCompactRoute, mediaConfigForRoute } from '../src/proxy/model-router.js';

const base = Object.freeze({ vllmBaseUrl: 'http://base:8000/v1', vllmBaseApiProtocol: 'anthropic',
  vllmBaseModel: 'Base/Actual-Model', vllmBaseApiKey: 'BaseSecret' });
const route = (model, extra = {}) => ({ url: 'http://route:9000/v1', protocol: 'openai', model, ...extra });
const configFor = (routes, extra = {}) => ({ ...base, modelRouting: configureModelRoutes({
  VLLM_MODEL_ROUTES: JSON.stringify(routes), ...extra,
}) });

test('V0.29.85 exact names ignore case while preserving configured and concrete model identities', () => {
  const config = configFor({ 'Claude-Opus-5-5': route('Vendor/Actual-MixedCase', { api_key: 'Secret-AbC' }) });
  const same = resolveModelRoute('Claude-Opus-5-5', config);
  assert.equal(same, config.modelRouting.routes['Claude-Opus-5-5']);
  const selected = resolveModelRoute('CLAUDE-OPUS-5-5', config);
  assert.equal(selected.alias, 'Claude-Opus-5-5');
  assert.equal(selected.clientModelAlias, 'CLAUDE-OPUS-5-5');
  assert.equal(selected.model, 'Vendor/Actual-MixedCase');
  assert.equal(selected.apiKey, 'Secret-AbC');
  assert.ok(Object.isFrozen(selected));
  assert.equal(same.clientModelAlias, undefined);
});

test('V0.29.85 exact overrides wildcard regardless of declaration and input case', () => {
  const config = configFor({ '*': route('Global'), 'claude-opus-*': route('Family'),
    'claude-opus-5-*': route('Version'), 'Claude-Opus-5-5': route('Exact') });
  for (const [name, expected, pattern] of [
    ['CLAUDE-OPUS-5-5', 'Exact', 'Claude-Opus-5-5'],
    ['Claude-Opus-5-6', 'Version', 'claude-opus-5-*'],
    ['claude-opus-6-1', 'Family', 'claude-opus-*'],
    ['Unknown-Model', 'Global', '*'],
  ]) {
    const selected = resolveModelRoute(name, config);
    assert.equal(selected.model, expected);
    assert.equal(selected.alias, pattern);
    assert.equal(selected.clientModelAlias ?? selected.alias, name);
  }
});

test('V0.29.85 specificity uses literal length, wildcard groups, then stable declaration order', () => {
  const config = configFor({ '*abc*': route('TwoStars'), 'ab*c': route('OneStarFirst'),
    'a*bc': route('OneStarSecond'), 'a*b*c*d': route('MoreLiteral') });
  assert.equal(resolveModelRoute('abcd', config).model, 'MoreLiteral');
  assert.equal(resolveModelRoute('abc', config).model, 'OneStarFirst');
  const reversed = configFor({ 'a*bc': route('OneStarSecond'), 'ab*c': route('OneStarFirst') });
  assert.equal(resolveModelRoute('abc', reversed).model, 'OneStarSecond');
});

test('V0.29.85 wildcard is zero or more characters with full-string matching', () => {
  const config = configFor({ 'start*middle*end': route('Multi'), 'same*same': route('NoOverlap') });
  for (const name of ['startmiddleend', 'START--MIDDLE-end', 'start/middle/x/middle/end']) {
    assert.equal(resolveModelRoute(name, config).model, 'Multi');
  }
  assert.equal(resolveModelRoute('samesame', config).model, 'NoOverlap');
  for (const name of ['same', 'xstartmiddleend', 'startmiddleendx', 'startmidend', 'startendmiddleendx']) {
    assert.throws(() => resolveModelRoute(name, config), { code: 'unknown_model_alias' });
  }
});

test('V0.29.85 all punctuation except star is literal, never a regex or extended glob', () => {
  const literal = 'Vendor/[Model].+?(v1){2}^$|\\';
  const config = configFor({ [`${literal}*`]: route('Literal') });
  assert.equal(resolveModelRoute(`${literal.toUpperCase()}suffix`, config).model, 'Literal');
  for (const name of [literal.replace('[Model]', 'M'), literal.replace('.', 'x'), literal.replace('?', 'q'), literal.replace('\\', '/')]) {
    assert.throws(() => resolveModelRoute(`${name}suffix`, config), { code: 'unknown_model_alias' });
  }
});

test('V0.29.85 case-only or equivalent repeated-star definitions fail at configuration time', () => {
  for (const definitions of [
    { Opus: route('A'), opus: route('B') },
    { 'Claude-*': route('A'), 'CLAUDE-*': route('B') },
    { 'claude-**-*': route('A'), 'CLAUDE-*-**': route('B') },
    { '*': route('A'), '***': route('B') },
  ]) {
    assert.throws(() => configFor(definitions), /Duplicate model route alias\/pattern \(case-insensitive\).* conflicts with /);
  }
  const config = configFor({ 'CLAUDE-***': route('Collapsed') });
  assert.equal(resolveModelRoute('claude-opus-5-5', config).model, 'Collapsed');
  assert.equal(resolveModelRoute('claude-opus-5-5', config).alias, 'CLAUDE-***');
});

test('V0.29.85 missing models do not match catch-all; no implicit trimming occurs', () => {
  const reject = configFor({ '*': route('CatchAll') });
  const fallback = configFor({ '*': route('CatchAll') }, { VLLM_MODEL_ROUTING_UNKNOWN_MODEL: 'fallback' });
  for (const name of [undefined, null, '', false, 0]) {
    assert.throws(() => resolveModelRoute(name, reject), { status: 400, code: 'unknown_model_alias' });
    assert.equal(resolveModelRoute(name, fallback).alias, null);
    assert.equal(resolveModelRoute(name, fallback).model, base.vllmBaseModel);
  }
  const exact = configFor({ Model: route('Exact') });
  for (const name of [' Model', 'Model ', '\tModel']) {
    assert.throws(() => resolveModelRoute(name, exact), { code: 'unknown_model_alias' });
  }
  assert.equal(resolveModelRoute(' Model ', reject).clientModelAlias, ' Model ');
});

test('V0.29.85 unmatched names honor reject/fallback and disabled routing still uses full Base', () => {
  const config = configFor({ 'Known-*': route('Routed') }, { VLLM_MODEL_ROUTING_UNKNOWN_MODEL: 'fallback' });
  assert.deepEqual(resolveModelRoute('Unknown', config), { url: base.vllmBaseUrl, protocol: base.vllmBaseApiProtocol,
    model: base.vllmBaseModel, apiKey: base.vllmBaseApiKey, alias: null });
  const disabled = { ...base, modelRouting: configureModelRoutes({ VLLM_MODEL_ROUTING_ENABLED: 'false', VLLM_MODEL_ROUTES: 'invalid' }) };
  assert.deepEqual(resolveModelRoute('Known-5', disabled), resolveModelRoute('Unknown', config));
});

test('V0.29.85 wildcard policies are inherited; compact false uses complete Base without re-resolving', () => {
  const config = configFor({ 'claude-opus-*': route('Backend-MixedCase', { compact_use_route: false,
    visual_use_route: false, vision_enabled: true, thinking_budget_enabled: false,
    thinking_budget_format: 'tensorfold', tool_reference_mode: 'passthrough', media_history_max_total_images: 3 }),
  'Base/*': route('MustNotReResolve') });
  const selected = resolveModelRoute('Claude-Opus-5-5', config);
  assert.equal(selected.compactUseRoute, false);
  assert.equal(selected.visualUseRoute, false);
  assert.equal(selected.visionEnabled, true);
  assert.equal(selected.thinkingBudgetEnabled, false);
  assert.equal(selected.thinkingBudgetFormat, 'tensorfold');
  assert.equal(selected.toolReferenceMode, 'passthrough');
  assert.equal(selected.mediaHistoryMaxTotalImages, 3);
  assert.deepEqual(selectCompactRoute(selected, config), { url: base.vllmBaseUrl, protocol: base.vllmBaseApiProtocol,
    model: base.vllmBaseModel, apiKey: base.vllmBaseApiKey, alias: null });
  const media = mediaConfigForRoute(selected, { ...config, visionNativePassthrough: true });
  assert.equal(media.vllmBaseVisionEnabled, true);
  assert.equal(media.visionNativePassthrough, false);
  const native = resolveModelRoute('Base/Test', config);
  assert.equal(selectCompactRoute(native, config), native);
});

test('V0.29.85 parallel resolution cannot leak client spelling through shared route/config state', async () => {
  const config = configFor({ 'claude-*': route('Shared/Model'), Exact: route('Exact/Model') });
  const before = JSON.stringify(config);
  const names = Array.from({ length: 100 }, (_, i) => i % 2 ? `CLAUDE-Opus-${i}` : `claude-Sonnet-${i}`);
  const selected = await Promise.all(names.map(async name => {
    await Promise.resolve();
    const result = resolveModelRoute(name, config);
    await Promise.resolve();
    return result;
  }));
  assert.deepEqual(selected.map(x => x.clientModelAlias), names);
  assert.equal(new Set(selected).size, names.length);
  assert.equal(JSON.stringify(config), before);
  assert.ok(Object.isFrozen(config.modelRouting.routes));
  assert.ok(selected.every(Object.isFrozen));
  assert.equal(config.modelRouting.routes['claude-*'].clientModelAlias, undefined);
});

test('V0.29.85 manually built mutable and frozen route maps use the same matcher without stale caches', () => {
  const routes = { 'Alpha-*': { ...route('A'), apiKey: '', alias: 'Alpha-*' } };
  const config = { ...base, modelRouting: { enabled: true, unknownModel: 'reject', routes } };
  assert.equal(resolveModelRoute('ALPHA-5', config).model, 'A');
  routes['Alpha-5'] = { ...route('Exact'), apiKey: '', alias: 'Alpha-5' };
  assert.equal(resolveModelRoute('ALPHA-5', config).model, 'Exact');
  delete routes['Alpha-5'];
  assert.equal(resolveModelRoute('ALPHA-5', config).model, 'A');
  Object.freeze(routes);
  assert.equal(resolveModelRoute('alpha-6', config).model, 'A');
  config.modelRouting = { ...config.modelRouting, routes: { 'Alpha-*': { ...routes['Alpha-*'], model: 'B' } } };
  assert.equal(resolveModelRoute('ALPHA-5', config).model, 'B');
});

test('V0.29.85 route files validate case collisions and preserve model casing', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'route85-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'routes.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, routes: { 'Claude-*': route('Qwen/CaseSensitive') } }));
  const config = { ...base, modelRouting: configureModelRoutes({ VLLM_MODEL_ROUTING_FILE: file }) };
  assert.equal(resolveModelRoute('CLAUDE-OPUS-5-5', config).model, 'Qwen/CaseSensitive');
  await fs.writeFile(file, JSON.stringify({ version: 1, routes: { 'Claude-*': route('A'), 'claude-**': route('B') } }));
  assert.throws(() => configureModelRoutes({ VLLM_MODEL_ROUTING_FILE: file }), /Duplicate model route alias\/pattern/);
});

test('V0.29.85 many wildcards and long mismatches do not need recursion or regex backtracking', () => {
  const groups = 12000;
  const config = configFor({ [`${'a*'.repeat(groups)}z`]: route('Many'), [`prefix${'*'.repeat(groups)}suffix`]: route('Collapsed') });
  assert.equal(resolveModelRoute(`${'a'.repeat(groups)}z`, config).model, 'Many');
  assert.throws(() => resolveModelRoute(`${'a'.repeat(groups)}x`, config), { code: 'unknown_model_alias' });
  assert.equal(resolveModelRoute('prefixSUFFIX', config).model, 'Collapsed');
});

test('V0.29.85 prototype-like aliases resolve only own configured route keys', () => {
  const definitions = JSON.parse('{"__proto__":{},"constructor":{}}');
  definitions.__proto__ = route('Prototype');
  definitions.constructor = route('Constructor');
  const config = configFor(definitions);
  assert.equal(resolveModelRoute('__PROTO__', config).model, 'Prototype');
  assert.equal(resolveModelRoute('CONSTRUCTOR', config).model, 'Constructor');
  assert.throws(() => resolveModelRoute('toString', config), { code: 'unknown_model_alias' });
});

test('V0.29.85 Unicode casing is context-independent across wildcard boundaries', () => {
  const config = configFor({ 'ΟΣ*': route('ΣVendor/ΣCase'), 'Straße-*': route('ẞVendor/Case'),
    'Kelvin': route('KVendor/Case') });
  for (const name of ['ΟΣ', 'ΟΣA', 'οσ', 'ος', 'οςa', 'οσa']) {
    const selected = resolveModelRoute(name, config);
    assert.equal(selected.alias, 'ΟΣ*');
    assert.equal(selected.model, 'ΣVendor/ΣCase');
    assert.equal(selected.clientModelAlias, name);
  }
  for (const name of ['straße-5', 'STRASSE-5', 'STRAẞE-5']) {
    assert.equal(resolveModelRoute(name, config).model, 'ẞVendor/Case');
    assert.equal(resolveModelRoute(name, config).clientModelAlias, name);
  }
  assert.equal(resolveModelRoute('KELVIN', config).model, 'KVendor/Case');
});

test('V0.29.85 Unicode case-equivalent aliases collide but Unicode normalization is not applied', () => {
  for (const [first, second] of [['ΟΣ*', 'οσ*'], ['ος*', 'ΟΣ**'], ['Straße-*', 'STRASSE-*'], ['STRAẞE-*', 'STRASSE-*'], ['Kelvin', 'KELVIN']]) {
    assert.throws(() => configFor({ [first]: route('A'), [second]: route('B') }), /Duplicate model route alias\/pattern/);
  }
  const config = configFor({ 'É': route('Composed'), 'E\u0301': route('Decomposed') });
  assert.equal(resolveModelRoute('é', config).model, 'Composed');
  assert.equal(resolveModelRoute('e\u0301', config).model, 'Decomposed');
});
