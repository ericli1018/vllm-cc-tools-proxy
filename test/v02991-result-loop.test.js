import test from 'node:test';
import assert from 'node:assert/strict';
import { ToolResultLoopDetector } from '../src/proxy/tool-result-loop.js';
import { PrefixAttribution, PrefixCapture } from '../src/proxy/prefix-attribution.js';
import { mkdtemp, readdir, readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { loadConfig } from '../src/config.js';
import { createProxyServer } from '../src/services/proxy-server.js';

const cfg={enabled:true,mode:'advisory'};
const marker='[Proxy Detect Result Loop]';
const failure='Could not find test/groups.test.js';
const make = (n,{success=false,denial=false,alternating=false}={}) => ({
  model:'m', max_tokens:64, stream:false, system:'Complete all tests.',
  tools:[{name:'Bash',input_schema:{type:'object'}}],
  messages:[{role:'user',content:'Complete tests'},...Array.from({length:n},(_,i)=>[
    {role:'assistant',content:[{type:'thinking',thinking:'Remember cd'},{type:'tool_use',name:'Bash',id:'t'+i,input:{command:alternating?(i%2?'B':'A'):'node --test test/groups.test.js',description:'trial '+i}}]},
    {role:'user',content:[{type:'tool_result',tool_use_id:'t'+i,content:success&&i===n-1?'PASS':denial?'Permission denied':alternating?(i%2?'Error: B':'Error: A'):failure}]}]).flat()
  ]});
const notices=r=>r.messages.flatMap(m=>Array.isArray(m.content)?m.content.filter(b=>b.type==='text'&&b.text.includes(marker)).map(b=>b.text):[]);
test('streak count, actual arguments, retries, anchored history and progress',()=>{
 const d=new ToolResultLoopDetector(), a=n=>d.apply(make(n),{key:'s',config:cfg});
 assert.equal(a(2).changed,false);
 const preview=d.apply(make(3),{key:'s',config:cfg,countOnly:true});
 const r=a(3); assert.deepEqual(preview.request,r.request);
 assert.match(notices(r.request)[0],/Repeat Count: 3/);
 assert.match(notices(r.request)[0],/Recovery Attempt: 1/);
 assert.match(notices(r.request)[0],/continue until the original objective/);
 assert.deepEqual(a(3).request,r.request); assert.equal(a(3).events.length,0);
 const r4=a(4); assert.equal(notices(r4.request).length,2);
 assert.equal(notices(r4.request)[0],notices(r.request)[0]);
 assert.match(notices(r4.request)[1],/Recovery Attempt: 2/);
 assert.match(notices(a(5).request).at(-1),/Strategy Change/);
 assert.match(notices(a(8).request).at(-1),/Deep Recovery/); // jump isn't a new observed consecutive request
 const done=d.apply(make(9,{success:true}),{key:'s',config:cfg});
 assert.equal(notices(done.request).length,4);
 assert.equal(done.events[0].event,'tool_result_loop_progress_observed');
 assert.equal(d.apply(make(3),{key:'other',config:cfg}).events[0].recovery_attempt,1);
 assert.equal(d.apply(make(3),{config:cfg}).changed,false);
 assert.equal(d.apply(make(5,{denial:true}),{key:'deny',config:cfg}).changed,false);
 assert.equal(d.apply(make(6,{alternating:true}),{key:'alt',config:cfg}).events[0].loop_kind,'alternating_action_loop');
});
test('standalone Claude reminders and runtime metadata do not mask actual failure loop',()=>{
 const req=make(3);
 for(const m of req.messages.filter(m=>Array.isArray(m.content)&&m.role==='user')){
   m.content.push({type:'text',text:'<system-reminder>Keep task active.</system-reminder>'});
   m.content.push({type:'text',text:'[VCC_CONTEXT_META_V1 local_time=2026-12-23T15:00:00+08:00 timezone=Asia/Taipei]'});
 }
 const d=new ToolResultLoopDetector();
 assert.equal(d.apply(req,{key:'clock',config:cfg}).events[0].repeat_count,3);
 req.messages.at(-1).content.push({type:'text',text:'Stop now'});
 assert.equal(d.apply(req,{key:'new',config:cfg}).changed,false);
});
test('observe mode, compact, changed history and token probe do not advance generation',()=>{
 const d=new ToolResultLoopDetector();
 const options={key:'s',config:cfg};
 assert.equal(d.apply(make(3),{...options,config:{...cfg,mode:'observe'}}).changed,false);
 assert.equal(d.apply(make(3),options).changed,false);
 d.apply(make(3),{...options,compact:true});
 const r=d.apply(make(3),options);
 assert.equal(r.changed,true);
 d.apply(make(4),{...options,countOnly:true,compact:true});
 assert.equal(d.apply(make(4),options).events[0].recovery_attempt,2);
 const changed=make(3); changed.messages.at(-1).content[0].content='PASS';
 assert.equal(d.apply(changed,options).changed,false);
});
test('hash-only attribution reports nested changes, suppresses normal append and isolates count',()=>{
 const log=[]; const a=new PrefixAttribution({emit:(event,fields)=>log.push({event,...fields})});
 const obs=(r,opts={})=>a.observe('ingress',r,{key:'s',...opts});
 obs(make(2)); obs(make(3)); assert.equal(log.filter(e=>e.event.endsWith('_diff')).length,0);
 const modified=make(3); modified.messages[2].content[0].content=[{type:'text',text:'private'}]; obs(modified,{countOnly:true});
 obs(make(4)); assert.equal(log.filter(e=>e.event.endsWith('_diff')).length,0);
 obs(modified); const d=log.find(e=>e.event.endsWith('_diff'));
 assert.equal(d.first_changed_message,2); assert.equal(d.first_changed_block,0);
 assert.ok(!JSON.stringify(log).includes('private'));
});
test('opt-in capture excludes credentials, bounds files and sets permissions',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'prefix-91-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const capture=new PrefixCapture({dir,maxBytes:20000});
 const a=new PrefixAttribution({capture,enabled:false});
 a.observe('ingress',make(3),{headers:{authorization:'secret','x-api-key':'secret','anthropic-version':'x'}});
 await capture.tail;
 const files=await readdir(dir); assert.equal(files.length,1);
 const path=join(dir,files[0]); const data=JSON.parse(await readFile(path,'utf8'));
 assert.equal(data.headers['anthropic-version'],'x'); assert.ok(!JSON.stringify(data).includes('secret'));
 assert.equal((await stat(path)).mode&0o777,0o600); assert.equal((await stat(dir)).mode&0o777,0o700);
});
async function listen(t,s){s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>new Promise(resolve=>{s.closeAllConnections();s.close(resolve);}));return 'http://127.0.0.1:'+s.address().port;}
test('HTTP generation actually receives notices and stable historical prefix, logs wire hashes',async t=>{
 const seen=[],logs=[];
 const backend=await listen(t,http.createServer(async(req,res)=>{
   const a=[];for await(const b of req)a.push(b);const raw=Buffer.concat(a);const body=JSON.parse(raw);seen.push({body,raw});
   res.writeHead(200,{'content-type':'application/json'});
   res.end(JSON.stringify(req.url.includes('count_tokens')?{input_tokens:20}:{id:'m91',type:'message',role:'assistant',model:'m',content:[{type:'text',text:'OK'}],stop_reason:'end_turn',usage:{input_tokens:20,output_tokens:1,cache_read_input_tokens:12}}));
 }));
 const config=loadConfig({VLLM_BASE_URL:backend+'/v1',VLLM_BASE_MODEL:'m',PROXY_RUNTIME_TIME_ENABLED:'false',PROXY_AUTH_ENABLED:'false',COMPLETION_PROBE_ENABLED:'false',LANG_PROCESSOR_ENABLED:'false',LOG_LEVEL:'info',MODEL_RESPONSE_LANGUAGE:'en-US'});
 const proxy=await listen(t,createProxyServer({...config,usagePreflightEnabled:false,logSink:e=>logs.push(e)}));
 const send=async(n,path='/v1/messages')=>{const r=await fetch(proxy+path,{method:'POST',headers:{'content-type':'application/json','anthropic-version':'2023-06-01','x-claude-code-session-id':'s91'},body:JSON.stringify(make(n))});assert.equal(r.status,200,await r.text());};
 await send(2); await send(3,'/v1/messages/count_tokens'); await send(3); await send(4);
 const gen=seen.filter(s=>s.body.max_tokens===64);
 assert.equal(notices(seen.at(-2).body).length,1);
 assert.equal(notices(seen.at(-1).body).length,2);
 assert.equal(notices(seen.at(-2).body)[0],notices(seen.at(-1).body)[0]);
 assert.equal(logs.filter(e=>e.event==='tool_result_loop_detected').length,2);
 assert.ok(logs.some(e=>e.event==='prefix_attribution_wire'&&e.stage==='egress'));
 assert.ok(logs.some(e=>e.event==='prefix_attribution_usage'&&e.cache_read_input_tokens===12));
});
