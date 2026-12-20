import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeReasoning,reasoningMode} from '../src/proxy/reasoning-compat.js';
import {toOpenAIRequest} from '../src/services/openai-upstream-adapter.js';
import {toTokenizeRequest} from '../src/services/token-count.js';
const base={model:'m',messages:[{role:'user',content:'hello'}]};
const options={reasoningCompatMode:'deepseek_v41',thinkingBudgetFormat:'tensorfold'};
for(const [input,expected] of [['minimal','low'],['medium','high'],['low','low'],['high','high'],['xhigh','xhigh'],['max','max'],[1,1],[100,100]]) test(`compat ${input}`,()=>{
 const req={...base,output_config:{effort:input},thinking:{type:'enabled',budget_tokens:4096}};
 const out=toOpenAIRequest(req,options), count=toTokenizeRequest(req,options);
 assert.equal(out.reasoning_effort,expected);assert.equal(count.reasoning_effort,expected);assert.equal(out.thinking_budget,4096);assert.equal(req.output_config.effort,input);
});
test('disabled removes unsupported effort in both protocols',()=>{
 const req={...base,output_config:{effort:'none'},thinking:{type:'disabled'}};
 const out=toOpenAIRequest(req,options);assert.equal(out.reasoning_effort,undefined);assert.deepEqual(out.chat_template_kwargs,{enable_thinking:false});assert.deepEqual(normalizeReasoning(req,'deepseek_v41').thinking,{type:'disabled'});
});
test('explicit route wins and auto does not guess',()=>{assert.equal(reasoningMode({}, {reasoningCompatMode:'auto'}),'passthrough');assert.equal(reasoningMode({reasoningCompatMode:'passthrough'},{reasoningCompatMode:'deepseek_v41'}),'passthrough');assert.throws(()=>normalizeReasoning({...base,reasoning_effort:101},'deepseek_v41'));});
