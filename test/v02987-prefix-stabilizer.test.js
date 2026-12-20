import test from 'node:test';
import assert from 'node:assert/strict';
import { PrefixStabilizer } from '../src/proxy/prefix-stabilizer.js';
import { normalizeCompactMessages } from '../src/services/context-compact-client.js';
import { toOpenAIRequest } from '../src/services/openai-upstream-adapter.js';
import { toTokenizeRequest } from '../src/services/token-count.js';
const msg = text => ({ role:'user', content:[{type:'text',text}] });
const core = '<system-reminder>policy</system-reminder>';
const req = (text, tail = []) => ({model:'m', messages:[msg(text), ...tail]});
const tail = [{role:'assistant',content:'ok'},msg('next')];
const run = (s,r,o={}) => s.apply(r,{key:'a',mode:'safe',...o});
test('historical outer whitespace restored, count read-only and inference equal',()=>{
 const s=new PrefixStabilizer(); run(s,req(core+'\n'));
 const r=req('\n'+core,tail); const count=run(s,r,{commit:false}); const gen=run(s,r);
 assert.equal(count.changed,true); assert.deepEqual(count.request,gen.request); assert.equal(gen.request.messages[0].content[0].text,core+'\n'); assert.equal(r.messages[0].content[0].text,'\n'+core);
});
for(const [name, text] of [['policy update',core.replace('policy','deny')],['internal whitespace',core.replace('policy',' policy')],['embedded','x'+core],['merged',core+core]]) test(name+' preserved',()=>{
 const s=new PrefixStabilizer();run(s,req(core));assert.equal(run(s,req(text,tail)).changed,false);
});
test('latest, session isolation, audit, compact reset',()=>{
 const s=new PrefixStabilizer();run(s,req(core));assert.equal(run(s,req('\n'+core)).changed,false);
 run(s,req(core));assert.equal(run(s,req('\n'+core,tail),{key:'b'}).changed,false);
 assert.equal(run(s,req('\n'+core,tail),{mode:'audit',commit:false}).changed,false);
 run(s,req(core),{compact:true});assert.equal(run(s,req('\n'+core,tail)).changed,false);
});
test('tool result never normalized',()=>{
 const s=new PrefixStabilizer(); const r=t=>({messages:[{role:'user',content:[{type:'tool_result',tool_use_id:'x',content:[{type:'text',text:t}]}]},...tail]});run(s,r(core));assert.equal(run(s,r('\n'+core)).changed,false);
});
test('system order matches inference and count and compact',()=>{
 const r={system:'head',messages:[msg('q'),{role:'system',content:'new policy'},msg('next')]};
 assert.deepEqual(toOpenAIRequest(r).messages,toTokenizeRequest(r).messages);assert.deepEqual(toOpenAIRequest(r).messages.map(m=>m.role),['system','user','system','user']);assert.deepEqual(normalizeCompactMessages(r).map(m=>m.role),['system','user','system','user']);
});
for(const n of [128,256,512]) test(`${n} KiB synthetic history preserves exact JSON prefix`,()=>{
 const s=new PrefixStabilizer(); const a=req(core+'\n',[msg('x'.repeat(n*1024))]);run(s,a);const b=req('\n'+core,[...a.messages.slice(1),...tail]);const c=run(s,b);assert.deepEqual(c.request.messages.slice(0,a.messages.length),a.messages);
});
