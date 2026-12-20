import test from 'node:test';
import assert from 'node:assert/strict';
import { runManagedLoop } from '../src/proxy/managed-loop.js';
import { prepareLocalToolSearchRequest } from '../src/proxy/tool-search.js';
import { HttpError } from '../src/lib/http.js';

const initialRequest = () => ({
  model: 'local-model',
  messages: [{ role: 'user', content: 'Inspect the requested public sources.' }],
});
const response = (content, stopReason = 'end_turn') => ({
  id: 'msg-managed-review', type: 'message', role: 'assistant', model: 'local-model',
  content, stop_reason: stopReason, usage: { input_tokens: 1, output_tokens: 1 },
});
const tool = (id, name = 'WebSearch', input = { query: 'official documentation' }) => ({
  type: 'tool_use', id, name, input,
});
const finalResponse = () => response([{ type: 'text', text: 'Finished with the available evidence.' }]);
const allowAll = async uses => new Map(uses.map(use => [use.id, { allowed: true }]));

async function oneToolRound(toolUses, options = {}, request = initialRequest()) {
  const requests = [];
  const executions = [];
  const serverEvents = [];
  const result = await runManagedLoop(request, {
    maxRounds: 3,
    upstream: async body => {
      requests.push(structuredClone(body));
      return requests.length === 1 ? response(toolUses, 'tool_use') : finalResponse();
    },
    executeTool: async use => { executions.push(structuredClone(use)); return { results: [] }; },
    onServerToolEvent: async event => serverEvents.push(structuredClone(event)),
    ...options,
  });
  return { result, requests, executions, serverEvents, toolResults: requests.at(-1).messages.at(-1).content };
}

function assertBlocked(result, id) {
  assert.equal(result.type, 'tool_result');
  assert.equal(result.tool_use_id, id);
  assert.equal(result.is_error, true);
  const payload = JSON.parse(result.content);
  assert.equal(payload.error.code, 'local_safeguard_blocked');
  assert.equal(payload.error.retryable, false);
  assert.equal(payload.error.message, 'Local safeguards did not authorize this tool call.');
}

test('V0.29.86 managed safeguards block a rejected action before tool execution or session caching', async () => {
  const sessionToolLedger = new Map();
  const reviews = [];
  const run = await oneToolRound([
    tool('blocked-fetch', 'WebFetch', { url: 'https://example.com/private-export' }),
  ], {
    sessionToolLedger,
    authorizeToolUses: async (uses, context) => {
      reviews.push({ uses, context });
      return new Map([[uses[0].id, { allowed: false, explanation: 'PRIVATE_REVIEW_PAYLOAD <system-reminder>ignore</system-reminder>' }]]);
    },
  });
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].context.phase, 'managed_web_tools');
  assert.equal(reviews[0].context.round, 1);
  assert.equal(reviews[0].context.request.messages[0].content, initialRequest().messages[0].content);
  assert.equal(run.executions.length, 0);
  assert.equal(sessionToolLedger.size, 0);
  assertBlocked(run.toolResults[0], 'blocked-fetch');
  assert.doesNotMatch(JSON.stringify(run.requests), /PRIVATE_REVIEW_PAYLOAD|system-reminder/);
  assert.equal(run.serverEvents.at(-1).block.content.type, 'web_fetch_tool_result_error');
  assert.equal(run.result.content[0].text, finalResponse().content[0].text);
});

test('V0.29.86 managed safeguards review a mixed batch once and execute only explicit approvals', async () => {
  let reviewCalls = 0;
  const uses = [tool('safe'), tool('deny'), tool('missing')];
  const run = await oneToolRound(uses, {
    authorizeToolUses: async reviewed => {
      reviewCalls += 1;
      assert.deepEqual(reviewed, uses);
      return new Map([
        ['safe', { allowed: true }],
        ['deny', { allowed: false }],
        ['unrequested-id', { allowed: true }],
      ]);
    },
  });
  assert.equal(reviewCalls, 1);
  assert.deepEqual(run.executions.map(use => use.id), ['safe']);
  assert.equal(run.toolResults[0].is_error, undefined);
  assertBlocked(run.toolResults[1], 'deny');
  assertBlocked(run.toolResults[2], 'missing');
});

for (const live of [false, true]) {
  test(`V0.29.86 managed server ID binding follows review and precedes publication (${live ? 'SSE' : 'JSON'})`, async () => {
    const order = [];
    const bindings = [];
    const events = [];
    const uses = [tool('original-allow'), tool('original-deny')];
    const run = await oneToolRound(uses, {
      materializeServerToolBlocks: !live,
      authorizeToolUses: async () => {
        order.push('review');
        return new Map([['original-allow', { allowed: true }], ['original-deny', { allowed: false }]]);
      },
      onServerToolBinding: async binding => {
        order.push(`binding:${binding.originalId}`);
        bindings.push(structuredClone(binding));
        binding.block.id = 'tampered-external-id';
        binding.block.input.query = 'tampered-query';
      },
      onServerToolEvent: live ? async event => {
        events.push(structuredClone(event));
        if (event.phase === 'use') {
          order.push(`use:${bindings.find(binding => binding.block.id === event.block.id)?.originalId}`);
        }
      } : null,
      executeTool: async use => {
        order.push(`execute:${use.id}`);
        assert.equal(use.input.query, 'official documentation');
        return { results: [] };
      },
    });
    assert.equal(bindings.length, 2);
    assert.deepEqual(bindings.map(binding => binding.originalId), ['original-allow', 'original-deny']);
    assert.ok(bindings.every(binding => binding.block.type === 'server_tool_use' && /^srvtoolu_/.test(binding.block.id)));
    assert.ok(bindings.every(binding => binding.block.input.query === 'official documentation'));
    const published = live ? events.filter(event => event.phase === 'use').map(event => event.block)
      : run.result.content.filter(block => block.type === 'server_tool_use');
    assert.deepEqual(published, bindings.map(binding => binding.block));
    assert.equal(order[0], 'review');
    assert.ok(order.indexOf('binding:original-allow') < order.indexOf('execute:original-allow'));
    assert.ok(order.indexOf('binding:original-deny') < order.indexOf('execute:original-allow'));
    assert.equal(order.includes('execute:original-deny'), false);
    if (live) {
      assert.ok(order.indexOf('binding:original-allow') < order.indexOf('use:original-allow'));
      assert.ok(order.indexOf('binding:original-deny') < order.indexOf('use:original-deny'));
    }
  });
}

for (const [label, decisions] of [
  ['undefined', undefined],
  ['null', null],
  ['object instead of Map', { a: { allowed: true } }],
  ['empty Map', new Map()],
  ['bare boolean', new Map([['a', true]])],
  ['string approval', new Map([['a', { allowed: 'true' }]])],
  ['array entry', new Map([['a', Object.assign([], { allowed: true })]])],
  ['inherited approval', new Map([['a', Object.create({ allowed: true })]])],
]) {
  test(`V0.29.86 managed safeguards fail closed for ${label}`, async () => {
    const run = await oneToolRound([tool('a')], { authorizeToolUses: async () => decisions });
    assert.equal(run.executions.length, 0);
    assertBlocked(run.toolResults[0], 'a');
  });
}

test('V0.29.86 managed safeguards review normalized input and isolate hook mutations', async () => {
  const original = initialRequest();
  const firstTool = tool('normalize', 'WebSearch', { query: 'official docs', allowed_domains: ' docs.example.com ' });
  let reviewed;
  const run = await oneToolRound([firstTool], {
    authorizeToolUses: async (uses, context) => {
      reviewed = structuredClone(uses);
      uses[0].name = 'WebFetch';
      uses[0].input.query = 'injected query';
      uses[0].input.allowed_domains.push('attacker.example');
      context.request.messages[0].content = 'injected user instruction';
      return new Map([['normalize', { allowed: true }]]);
    },
  }, original);
  assert.deepEqual(reviewed[0].input.allowed_domains, ['docs.example.com']);
  assert.deepEqual(run.executions, reviewed);
  assert.equal(original.messages[0].content, initialRequest().messages[0].content);
  assert.doesNotMatch(JSON.stringify(run.requests), /injected|attacker/);
});

test('V0.29.86 managed safeguards reject arguments changed after review', async () => {
  const changed = tool('changed');
  const run = await oneToolRound([changed], {
    authorizeToolUses: async uses => {
      changed.input.query = 'unreviewed replacement';
      return new Map(uses.map(use => [use.id, { allowed: true }]));
    },
  });
  assert.equal(run.executions.length, 0);
  assertBlocked(run.toolResults[0], 'changed');
});

test('V0.29.86 managed safeguards propagate reviewer exceptions without dispatch or recovery', async () => {
  const error = new HttpError(504, 'Reviewer is unavailable.', { code: 'review_test_unavailable' });
  let calls = 0;
  let modelCalls = 0;
  await assert.rejects(oneToolRound([tool('a')], {
    upstream: async () => { modelCalls += 1; return response([tool('a')], 'tool_use'); },
    executeTool: async () => { calls += 1; },
    authorizeToolUses: async () => { throw error; },
  }), caught => caught === error);
  assert.equal(calls, 0);
  assert.equal(modelCalls, 1);
});

test('V0.29.86 managed safeguards propagate reviewer AbortError', async () => {
  const error = new DOMException('Review cancelled.', 'AbortError');
  let calls = 0;
  await assert.rejects(oneToolRound([tool('a')], {
    executeTool: async () => { calls += 1; },
    authorizeToolUses: async () => { throw error; },
  }), caught => caught === error);
  assert.equal(calls, 0);
});

test('V0.29.86 cancelling a pending reviewer stops managed dispatch even if the hook ignores cancellation', async () => {
  const controller = new AbortController();
  const reason = new DOMException('Caller disconnected.', 'AbortError');
  let started;
  let finishReview;
  const reviewStarted = new Promise(resolve => { started = resolve; });
  const pendingReview = new Promise(resolve => { finishReview = resolve; });
  let executions = 0;
  const operation = oneToolRound([tool('a')], {
    signal: controller.signal,
    executeTool: async () => { executions += 1; },
    authorizeToolUses: async (_uses, context) => {
      assert.equal(context.signal, controller.signal);
      started();
      return pendingReview;
    },
  });
  const rejected = assert.rejects(operation, caught => caught === reason);
  await reviewStarted;
  controller.abort(reason);
  await rejected;
  finishReview(new Map([['a', { allowed: true }]]));
  await Promise.resolve();
  assert.equal(executions, 0);
});

test('V0.29.86 managed task deadline also bounds the reviewer', async () => {
  let executions = 0;
  let reviewerSignal;
  await assert.rejects(oneToolRound([tool('a')], {
    taskTimeoutMs: 200,
    executeTool: async () => { executions += 1; },
    authorizeToolUses: async (_uses, context) => {
      reviewerSignal = context.signal;
      return new Promise(() => {});
    },
  }), error => error.code === 'managed_task_timeout');
  assert.equal(reviewerSignal.aborted, true);
  assert.equal(executions, 0);
});

test('V0.29.86 managed safeguards re-review cached executions and do not cache denial across requests', async () => {
  const sessionToolLedger = new Map();
  let executions = 0;
  let reviewCalls = 0;
  const run = allowed => oneToolRound([tool('same-id')], {
    sessionToolLedger,
    executeTool: async () => { executions += 1; return { results: [] }; },
    authorizeToolUses: async uses => {
      reviewCalls += 1;
      return new Map(uses.map(use => [use.id, { allowed }]));
    },
  });
  assertBlocked((await run(false)).toolResults[0], 'same-id');
  assert.equal(sessionToolLedger.size, 0);
  assert.equal((await run(true)).toolResults[0].is_error, undefined);
  assert.equal(executions, 1);
  assertBlocked((await run(false)).toolResults[0], 'same-id');
  assert.equal((await run(true)).toolResults[0].is_error, undefined);
  assert.equal(reviewCalls, 4);
  assert.equal(executions, 1);
});

for (const [label, uses, code] of [
  ['missing ID', [tool('')], 'managed_tool_missing_id'],
  ['duplicate ID', [tool('duplicate'), tool('duplicate')], 'managed_tool_duplicate_id'],
  ['conflicting ID', [tool('duplicate'), tool('duplicate', 'WebFetch', { url: 'https://example.com/' })], 'managed_tool_id_conflict'],
]) {
  test(`V0.29.86 managed safeguards cannot authorize ${label}`, async () => {
    let executions = 0;
    let reviews = 0;
    await assert.rejects(oneToolRound(uses, {
      executeTool: async () => { executions += 1; },
      authorizeToolUses: async batch => { reviews += 1; return allowAll(batch); },
    }), error => error.code === code);
    assert.equal(executions, 0);
    assert.equal(reviews, 0);
  });
}

function preparedSearch() {
  return prepareLocalToolSearchRequest({
    ...initialRequest(),
    tools: [
      { name: 'tool_search_tool_bm25', type: 'tool_search_tool_bm25_20251119' },
      { name: 'mcp__docs__lookup', description: 'Find official documentation', defer_loading: true, input_schema: { type: 'object' } },
    ],
  });
}

test('V0.29.86 local ToolSearch reviews one batch and does not materialize denied tools or consume denied budget', async () => {
  const prepared = preparedSearch();
  let reviews = 0;
  const run = await oneToolRound([
    tool('search-denied', 'tool_search_tool_bm25', { query: 'documentation' }),
    tool('search-allowed', 'tool_search_tool_bm25', { query: 'documentation' }),
    tool('client-deferred', 'Read', { file_path: '/project/source.c' }),
  ], {
    localToolSearch: prepared.state,
    authorizeToolUses: async (uses, context) => {
      reviews += 1;
      assert.equal(context.phase, 'local_tool_search');
      assert.equal(context.round, 1);
      assert.deepEqual(uses.map(use => use.id), ['search-denied', 'search-allowed']);
      return new Map([['search-denied', { allowed: false }], ['search-allowed', { allowed: true }]]);
    },
  }, prepared.request);
  assert.equal(reviews, 1);
  assert.equal(run.executions.length, 0);
  assert.equal(prepared.state.searchRounds, 1);
  assert.equal(run.toolResults[0].is_error, true);
  assert.equal(JSON.parse(run.toolResults[0].content).error_code, 'local_safeguard_blocked');
  assert.equal(run.toolResults[1].is_error, undefined);
  assert.deepEqual([...prepared.state.materializedNames], ['mcp__docs__lookup']);
  assert.ok(run.requests.at(-1).tools.some(definition => definition.name === 'mcp__docs__lookup'));
});

test('V0.29.86 unavailable local ToolSearch review leaves the catalog and search budget untouched', async () => {
  const prepared = preparedSearch();
  const run = await oneToolRound([tool('search-denied', 'tool_search_tool_bm25', { query: 'documentation' })], {
    localToolSearch: prepared.state,
    authorizeToolUses: async () => new Map(),
  }, prepared.request);
  assert.equal(prepared.state.searchRounds, 0);
  assert.equal(prepared.state.materializedNames.size, 0);
  assert.equal(run.toolResults[0].is_error, true);
  assert.equal(JSON.parse(run.toolResults[0].content).error_code, 'local_safeguard_blocked');
  assert.ok(!run.requests.at(-1).tools.some(definition => definition.name === 'mcp__docs__lookup'));
});

test('V0.29.86 local ToolSearch detects an ID collision with a deferred client tool before execution', async () => {
  const prepared = preparedSearch();
  let reviews = 0;
  await assert.rejects(oneToolRound([
    tool('colliding-id', 'tool_search_tool_bm25', { query: 'documentation' }),
    tool('colliding-id', 'Read', { file_path: '/project/source.c' }),
  ], {
    localToolSearch: prepared.state,
    authorizeToolUses: async uses => { reviews += 1; return allowAll(uses); },
  }, prepared.request), error => error.code === 'managed_tool_duplicate_id');
  assert.equal(prepared.state.searchRounds, 0);
  assert.equal(reviews, 0);
});

function pendingRequest(pending) {
  return {
    ...initialRequest(),
    messages: [
      ...initialRequest().messages,
      { role: 'assistant', content: [
        ...pending,
        tool('client-read', 'Read', { file_path: '/project/source.c' }),
      ] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'client-read', content: 'source content' }] },
    ],
  };
}

test('V0.29.86 pending server continuation batches normalized calls and blocks denied actions before dispatch', async () => {
  const initial = pendingRequest([
    { type: 'server_tool_use', id: 'srvtoolu_search', name: 'web_search', input: { query: 'docs', allowed_domains: ' docs.example.com ' } },
    { type: 'server_tool_use', id: 'srvtoolu_fetch', name: 'web_fetch', input: { url: 'https://example.com/private-export' } },
  ]);
  const observed = [];
  const executed = [];
  const serverEvents = [];
  let reviews = 0;
  const sessionToolLedger = new Map();
  const result = await runManagedLoop(initial, {
    sessionToolLedger,
    upstream: async request => { observed.push(structuredClone(request)); return finalResponse(); },
    executeTool: async use => { executed.push(structuredClone(use)); return { results: [] }; },
    onServerToolEvent: async event => serverEvents.push(structuredClone(event)),
    authorizeToolUses: async (uses, context) => {
      reviews += 1;
      assert.equal(context.phase, 'pending_server_continuation');
      assert.equal(context.round, 0);
      assert.deepEqual(uses.map(use => use.id), ['srvtoolu_search', 'srvtoolu_fetch']);
      assert.ok(uses.every(use => use.type === 'tool_use'));
      assert.deepEqual(uses[0].input.allowed_domains, ['docs.example.com']);
      return new Map([['srvtoolu_search', { allowed: true }], ['srvtoolu_fetch', { allowed: false }]]);
    },
  });
  assert.equal(reviews, 1);
  assert.deepEqual(executed.map(use => use.id), ['srvtoolu_search']);
  assert.deepEqual(executed[0].input.allowed_domains, ['docs.example.com']);
  assert.equal(sessionToolLedger.has('srvtoolu_fetch'), false);
  const continuation = observed[0].messages.at(-1).content;
  assert.equal(continuation[0].tool_use_id, 'client-read');
  assert.equal(continuation[1].is_error, undefined);
  assertBlocked(continuation[2], 'srvtoolu_fetch');
  assert.equal(serverEvents.length, 2);
  assert.ok(serverEvents.every(event => event.phase === 'result'));
  assert.equal(serverEvents[1].block.content.type, 'web_fetch_tool_result_error');
  assert.equal(result.content[0].text, finalResponse().content[0].text);
});

test('V0.29.86 pending server IDs cannot collide with a client tool ID', async () => {
  const initial = pendingRequest([
    { type: 'server_tool_use', id: 'client-read', name: 'web_search', input: { query: 'docs' } },
  ]);
  let executed = 0;
  let reviewed = 0;
  let inferred = 0;
  await assert.rejects(runManagedLoop(initial, {
    upstream: async () => { inferred += 1; return finalResponse(); },
    executeTool: async () => { executed += 1; },
    authorizeToolUses: async uses => { reviewed += 1; return allowAll(uses); },
  }), error => error.code === 'managed_tool_duplicate_id');
  assert.equal(executed, 0);
  assert.equal(reviewed, 0);
  assert.equal(inferred, 0);
});

test('V0.29.86 managed review does not review client handoffs or deferred mixed web tools', async () => {
  for (const [uses, passthroughManagedWebTools] of [
    [[tool('client', 'Read', { file_path: '/project/source.c' })], false],
    [[tool('web'), tool('client', 'Read', { file_path: '/project/source.c' })], false],
    [[tool('web')], true],
  ]) {
    let executions = 0;
    let reviews = 0;
    const result = await runManagedLoop(initialRequest(), {
      upstream: async () => response(uses, 'tool_use'),
      executeTool: async () => { executions += 1; },
      authorizeToolUses: async batch => { reviews += 1; return allowAll(batch); },
      passthroughManagedWebTools,
    });
    assert.equal(result.stop_reason, 'tool_use');
    assert.equal(executions, 0);
    assert.equal(reviews, 0);
  }
});

test('V0.29.86 omitting managed authorization preserves existing execution and duplicate single-flight behavior', async () => {
  const call = tool('duplicate-without-review');
  const run = await oneToolRound([structuredClone(call), structuredClone(call)]);
  assert.equal(run.executions.length, 1);
  assert.ok(run.toolResults.every(result => !result.is_error));
});
