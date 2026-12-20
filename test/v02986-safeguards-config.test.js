import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { buildUpstreamUrl } from '../src/proxy/bypass.js';

const baseEnv = {
  VLLM_BASE_URL: 'http://main-model:8000',
  VLLM_BASE_MODEL: 'Main/Model-Cased',
  VLLM_BASE_API_KEY: 'main-only-secret',
};
const localEnv = {
  ...baseEnv,
  SAFEGUARDS_MODE: 'local',
  SAFEGUARDS_REVIEW_URL: 'http://reviewer:8001/v1',
  SAFEGUARDS_REVIEW_MODEL: 'Review/Model-Cased',
};

test('v0.29.86 safeguards defaults preserve passthrough without inheriting main credentials or model', () => {
  const config = loadConfig(baseEnv);
  assert.deepEqual(config.safeguards, {
    mode: 'passthrough',
    url: '',
    model: '',
    protocol: 'openai',
    apiKey: '',
    timeoutMs: 30000,
    maxTokens: 2048,
    maxConcurrent: 2,
    maxQueue: 32,
    queueTimeoutMs: 10000,
    maxInputChars: 131072,
    maxResponseBytes: 65536,
    transcriptCharBudget: 24000,
    transcriptEntryCharLimit: 2000,
    toolResultCharLimit: 500,
  });
  assert.ok(Object.isFrozen(config.safeguards));
  assert.throws(() => { config.safeguards.mode = 'local'; }, TypeError);
});

test('v0.29.86 local review requires its own explicit URL and model', () => {
  for (const empty of [undefined, '', '   ']) {
    assert.throws(() => loadConfig({ ...localEnv, SAFEGUARDS_REVIEW_URL: empty }), /SAFEGUARDS_REVIEW_URL is required/);
    assert.throws(() => loadConfig({ ...localEnv, SAFEGUARDS_REVIEW_MODEL: empty }), /SAFEGUARDS_REVIEW_MODEL is required/);
  }
  const config = loadConfig({ ...localEnv, SAFEGUARDS_REVIEW_URL: baseEnv.VLLM_BASE_URL });
  assert.equal(config.safeguards.apiKey, '');
  assert.equal(config.safeguards.model, 'Review/Model-Cased');
  assert.ok(Object.isFrozen(config.safeguards));
});

test('v0.29.86 review enums reject unknown or empty values in both modes', () => {
  for (const [name, values] of [
    ['SAFEGUARDS_MODE', ['', ' ', 'auto', 'off', 'disabled', 'local,passthrough']],
    ['SAFEGUARDS_REVIEW_PROTOCOL', ['', ' ', 'ollama', 'openai-chat', 'automatic']],
  ]) {
    for (const value of values) {
      assert.throws(() => loadConfig({ ...baseEnv, [name]: value }), new RegExp(`${name} must be one of:`));
      assert.throws(() => loadConfig({ ...localEnv, [name]: value }), new RegExp(`${name} must be one of:`));
    }
  }
  const config = loadConfig({ ...localEnv, SAFEGUARDS_MODE: ' LOCAL ', SAFEGUARDS_REVIEW_PROTOCOL: ' Anthropic ' });
  assert.equal(config.safeguards.mode, 'local');
  assert.equal(config.safeguards.protocol, 'anthropic');
});

test('v0.29.86 reviewer accepts root, v1 and complete endpoints with the shared URL builder', () => {
  for (const [protocol, endpoint] of [['openai', '/v1/chat/completions'], ['anthropic', '/v1/messages']]) {
    for (const suffix of ['', '/', '/v1', '/v1/', endpoint, `${endpoint}/`]) {
      const url = `https://reviewer.internal:9443/tenant${suffix}`;
      const config = loadConfig({ ...localEnv, SAFEGUARDS_REVIEW_PROTOCOL: protocol, SAFEGUARDS_REVIEW_URL: url });
      assert.equal(config.safeguards.url, url);
      assert.equal(buildUpstreamUrl(config.safeguards.url, endpoint), `https://reviewer.internal:9443/tenant${endpoint}`);
    }
  }
  for (const url of ['http://127.0.0.1:8001', 'http://192.168.100.98:8001/v1', 'https://[::1]:9443/v1/messages']) {
    assert.equal(loadConfig({ ...localEnv, SAFEGUARDS_REVIEW_URL: url }).safeguards.url, url);
  }
  const config = loadConfig({ ...localEnv, SAFEGUARDS_REVIEW_URL: ' http://reviewer:8001/v1 ', SAFEGUARDS_REVIEW_MODEL: ' Review/Case-Sensitive ' });
  assert.equal(config.safeguards.url, 'http://reviewer:8001/v1');
  assert.equal(config.safeguards.model, 'Review/Case-Sensitive');
});

test('v0.29.86 reviewer rejects malformed destinations and URL-embedded credentials without disclosing input', () => {
  const invalidUrls = [
    '/v1/chat/completions', 'reviewer:8001', 'ftp://reviewer/model', 'http:reviewer',
    'http:///reviewer', 'http://', 'http://reviewer:65536', 'http://reviewer bad/v1',
    'http://reviewer\n.internal/v1', 'http://reviewer\\other/v1',
    'http://user:review-only-secret@reviewer/v1', 'http://review-only-secret@reviewer/v1',
    'http://@reviewer/v1', 'http://reviewer/v1?api_key=review-only-secret',
    'http://reviewer/v1?', 'http://reviewer/v1#review-only-secret', 'http://reviewer/v1#',
  ];
  for (const url of invalidUrls) {
    for (const mode of ['local', 'passthrough']) {
      assert.throws(() => loadConfig({ ...localEnv, SAFEGUARDS_MODE: mode, SAFEGUARDS_REVIEW_URL: url }), error => {
        assert.match(error.message, /SAFEGUARDS_REVIEW_URL/);
        assert.doesNotMatch(error.message, /review-only-secret|main-only-secret/);
        return true;
      });
    }
  }
});

test('v0.29.86 review API key stays separate from every other configured key', () => {
  const env = { ...localEnv, PROXY_API_KEY: 'inbound-only-secret', WEB_FETCH_PROCESSOR_API_KEY: 'processor-only-secret' };
  assert.equal(loadConfig(env).safeguards.apiKey, '');
  assert.equal(loadConfig({ ...env, SAFEGUARDS_REVIEW_API_KEY: '' }).safeguards.apiKey, '');
  assert.equal(loadConfig({ ...env, SAFEGUARDS_REVIEW_API_KEY: 'review-only-secret' }).safeguards.apiKey, 'review-only-secret');
});

const numericSettings = [
  ['TIMEOUT_MS', 'timeoutMs', 300000],
  ['MAX_TOKENS', 'maxTokens', 32768],
  ['MAX_CONCURRENT', 'maxConcurrent', 64],
  ['MAX_QUEUE', 'maxQueue', 1024],
  ['QUEUE_TIMEOUT_MS', 'queueTimeoutMs', 300000],
  ['MAX_INPUT_CHARS', 'maxInputChars', 1048576],
  ['MAX_RESPONSE_BYTES', 'maxResponseBytes', 1048576],
  ['TRANSCRIPT_CHAR_BUDGET', 'transcriptCharBudget', 262144],
  ['TRANSCRIPT_ENTRY_CHAR_LIMIT', 'transcriptEntryCharLimit', 65536],
  ['TOOL_RESULT_CHAR_LIMIT', 'toolResultCharLimit', 65536],
];

for (const [suffix, property, maximum] of numericSettings) {
  const name = `SAFEGUARDS_REVIEW_${suffix}`;
  test(`v0.29.86 ${name} enforces positive integer limits without fallback`, () => {
    assert.equal(loadConfig({ ...localEnv, [name]: '1' }).safeguards[property], 1);
    assert.equal(loadConfig({ ...localEnv, [name]: String(maximum) }).safeguards[property], maximum);
    assert.equal(loadConfig({ ...localEnv, [name]: ' 2 ' }).safeguards[property], 2);
    for (const value of ['', ' ', '0', '-1', '1.5', '12ms', '1e3', '0x10', '+2', 'Infinity', 'NaN', '9007199254740993', String(maximum + 1)]) {
      assert.throws(() => loadConfig({ ...localEnv, [name]: value }), new RegExp(`${name} must be an integer`));
      assert.throws(() => loadConfig({ ...baseEnv, [name]: value }), new RegExp(`${name} must be an integer`));
    }
  });
}
