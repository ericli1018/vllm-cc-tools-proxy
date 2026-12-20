import test from 'node:test';
import assert from 'node:assert/strict';
import { isClassifierRequest, cacheUsage } from '../src/proxy/classifier-purpose.js';
import { toAnthropicMessage } from '../src/services/openai-upstream-adapter.js';
const body={model:'review',messages:[{role:'user',content:'evidence'}]};
test('explicit alias only; safeguards, tools, media and streaming excluded',()=>{
 assert.equal(isClassifierRequest(body,['review']),true);
 for(const x of [{...body,model:'sonnet'},{...body,stream:true},{...body,tools:[{}]},{...body,messages:[{role:'user',content:[{type:'image'}]}]}]) assert.equal(isClassifierRequest(x,['review']),false);
 assert.equal(isClassifierRequest(body,['review'],true),false);
});
test('cache accounting distinguishes missing and zero and avoids double count',()=>{
 assert.equal(cacheUsage({input_tokens:10},'anthropic').cached_input_tokens,null);
 assert.equal(cacheUsage({input_tokens:10,cache_read_input_tokens:0},'anthropic').cached_input_tokens,0);
 const u=toAnthropicMessage({usage:{prompt_tokens:100,completion_tokens:2,prompt_tokens_details:{cached_tokens:90}}}).usage;
 assert.deepEqual(cacheUsage(u,'anthropic'),{input_tokens:100,cached_input_tokens:90,uncached_input_tokens:10,cache_hit_ratio:.9});
});
