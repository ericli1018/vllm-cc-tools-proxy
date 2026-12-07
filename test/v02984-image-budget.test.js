import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMediaHistory } from '../src/proxy/media-history-normalizer.js';
import { collectMediaProvenance } from '../src/proxy/media-provenance.js';
import { loadConfig } from '../src/config.js';
import { resolveModelRoute } from '../src/proxy/model-router.js';

const png = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
const image = label => ({type:'image',source:{type:'base64',media_type:'image/png',data:Buffer.concat([png,Buffer.from(label)]).toString('base64')}});
function pair(id, name, input, text, images = [image(id)], is_error = false) {
  return [{role:'assistant',content:[{type:'tool_use',id,name,input}]},{role:'user',content:[{type:'tool_result',tool_use_id:id,is_error,content:[{type:'text',text},...images]}]}];
}
const read = i => pair(`r${i}`,'Read',{file_path:`/work/${i}.png`},'Read image');
const comfy = (id, input={}, text='Saved to: /tmp/previews/output.png', images, error) => pair(id,'mcp__comfyui__get_image',{action:'get',filename:'output.png',save_dir:'/tmp/previews',type:'output',...input},text,images,error);
const opts = {enabled:true,maxPathImages:4,maxTotalImages:8};
function blocks(messages) { const out=[];const walk=x=>{if(Array.isArray(x)) x.forEach(walk);else if(x&&typeof x==='object'){if(x.type==='image')out.push(x);if(Array.isArray(x.content))walk(x.content);}};walk(messages);return out; }

function markers(messages) { const out=[];const walk=x=>{if(Array.isArray(x)) x.forEach(walk);else if(x&&typeof x==='object'){if(x.type==='text'&&x.text?.startsWith('[Image released:'))out.push(x.text);if(Array.isArray(x.content))walk(x.content);}};walk(messages);return out; }
const label = b => Buffer.from(b.source.data,'base64').subarray(8).toString();

test('V0.29.84 newest images share a total budget, with PATH cap as a sublimit',()=>{
  const messages=[{role:'user',content:Array.from({length:5},(_,i)=>image(`p${i}`))},...Array.from({length:10},(_,i)=>read(i)).flat()];
  const a=normalizeMediaHistory(messages,opts), b=normalizeMediaHistory(structuredClone(messages),opts);
  assert.equal(blocks(a.messages).length,8);assert.equal(a.summary.releasedPathImages,6);
  assert.equal(a.summary.releasedUnavailableImages,1);assert.equal(a.summary.retainedTotalImages,8);
  assert.deepEqual(blocks(a.messages).map(label),['p1','p2','p3','p4','r6','r7','r8','r9']);
  assert.deepEqual(a.messages,b.messages);assert.equal(blocks(messages).length,15);
  assert.match(markers(a.messages)[0],/^\[Image released: media_id=m_[0-9a-f]{32}; source=user_upload; original_image_unavailable\]$/);
});
test('V0.29.84 old pathless images become identifiable markers rather than exceeding the budget',()=>{
  const messages=[{role:'user',content:[{type:'text',text:'original caption'},...Array.from({length:9},(_,i)=>image(`p${i}`))]},...read(1)];
  const result=normalizeMediaHistory(messages,opts);
  assert.equal(blocks(result.messages).length,8);assert.equal(result.summary.releasedUnavailableImages,2);assert.equal(result.summary.releasedPathImages,0);
  assert.deepEqual(blocks(result.messages).map(label),['p2','p3','p4','p5','p6','p7','p8','r1']);
  assert.equal(result.messages[0].content[0].text,'original caption');
  assert.equal(markers(result.messages).length,2);
  assert.notEqual(markers(result.messages)[0],markers(result.messages)[1]);
  assert.equal(normalizeMediaHistory(result.messages,opts).changed,false);
  assert.deepEqual(normalizeMediaHistory(structuredClone(messages),opts).messages,result.messages);
});
test('V0.29.84 old MCP images without paths retain text and tool result correlation',()=>{
  const messages=[...pair('x','mcp__unknown__get_image',{},'The old image caption'),{role:'assistant',content:[{type:'text',text:'Earlier visible analysis'}]},{role:'user',content:[image('fresh')]}];
  const result=normalizeMediaHistory(messages,{...opts,maxTotalImages:1});
  const old=result.messages[1].content[0];assert.equal(old.tool_use_id,'x');assert.equal(old.content[0].text,'The old image caption');
  assert.match(old.content[1].text,/source=tool_result; original_image_unavailable/);
  assert.equal(result.messages[2].content[0].text,'Earlier visible analysis');
  assert.deepEqual(blocks(result.messages).map(label),['fresh']);
});
test('V0.29.84 URL and file-backed image blocks count even without media_type',()=>{
  const messages=[{role:'user',content:[{type:'image',source:{type:'url',url:'https://example.invalid/image?private=x'}},{type:'image',source:{type:'file',file_id:'file_private'}},...Array.from({length:5},(_,i)=>image(`p${i}`))]},...read(1),...read(2)];
  const result=normalizeMediaHistory(messages,{...opts,maxTotalImages:7});
  assert.equal(result.summary.totalImages,9);assert.equal(result.summary.releasedUnavailableImages,2);assert.equal(blocks(result.messages).length,7);
  assert.doesNotMatch(JSON.stringify(markers(result.messages)),/private|https:\/\//);
  assert.deepEqual(markers(result.messages),markers(normalizeMediaHistory(structuredClone(messages),{...opts,maxTotalImages:7}).messages));
});
test('V0.29.84 no PATH-less image is released below total limit, and total=0 releases all valid images',()=>{
  const messages=[{role:'user',content:[image('one'),image('two')]}];
  assert.equal(normalizeMediaHistory(messages,opts).changed,false);
  const all=normalizeMediaHistory(messages,{...opts,maxTotalImages:0});assert.equal(blocks(all.messages).length,0);assert.equal(markers(all.messages).length,2);
});
test('V0.29.84 invalid removed image content must not become a pretend historical image',()=>{
  const messages=[{role:'user',content:[{type:'image',source:{type:'base64',media_type:'image/png',data:'invalid'}}]}];
  assert.throws(()=>normalizeMediaHistory(messages,{...opts,maxTotalImages:0}),e=>e.code==='invalid_base64');
});
test('V0.29.84 verified ComfyUI saved image is a re-readable occurrence',()=>{
  const messages=comfy('c');const entry=collectMediaProvenance(messages)[0];assert.equal(entry.originalPath,'/tmp/previews/output.png');assert.equal(entry.releasable,true);
  const result=normalizeMediaHistory(messages,{...opts,maxPathImages:0});assert.equal(result.summary.releasedPathImages,1);assert.match(result.messages[1].content[0].content[1].text,/path=\/tmp\/previews\/output\.png\]$/);
});
for(const [label,make] of [
  ['wrong save path',()=>comfy('c',{},'Saved to: /tmp/other.png')],
  ['relative directory',()=>comfy('c',{save_dir:'relative'},'Saved to: relative/output.png')],
  ['path traversal filename',()=>comfy('c',{filename:'../output.png'},'Saved to: /tmp/output.png')],
  ['not get action',()=>comfy('c',{action:'list'})],
  ['only basename',()=>comfy('c',{save_dir:undefined})],
  ['multiple images',()=>comfy('c',{},undefined,[image('a'),image('b')])],
  ['error result',()=>comfy('c',{},undefined,undefined,true)],
  ['arbitrary MCP name',()=>pair('c','mcp__unknown__get_image',{action:'get',filename:'output.png',save_dir:'/tmp/previews'},'Saved to: /tmp/previews/output.png')],
  ['result precedes call',()=>comfy('c').reverse()],
  ['duplicate results',()=>{const m=comfy('c');return [...m,structuredClone(m[1])];}],
]) test(`V0.29.84 refuses ambiguous ComfyUI provenance: ${label}`,()=>{
  const messages=make();const result=normalizeMediaHistory(messages,{...opts,maxPathImages:0});assert.equal(result.summary.releasedPathImages,0);assert.deepEqual(result.messages,messages);
});
test('V0.29.84 global and route image limits have strict numeric configuration',()=>{
  const env={VLLM_BASE_URL:'http://localhost:8000',MEDIA_HISTORY_NORMALIZATION_ENABLED:'true',MEDIA_HISTORY_MAX_TOTAL_IMAGES:'8',VLLM_MODEL_ROUTES:JSON.stringify({a:{url:'http://localhost:8001',protocol:'anthropic',model:'a',media_history_max_total_images:3}})};
  const config=loadConfig(env);assert.equal(loadConfig({VLLM_BASE_URL:'http://localhost:8000'}).mediaHistoryMaxTotalImages,8);assert.equal(config.mediaHistoryMaxTotalImages,8);assert.equal(resolveModelRoute('a',config).mediaHistoryMaxTotalImages,3);
  for(const raw of ['8x','-1','1.5','257'])assert.throws(()=>loadConfig({...env,MEDIA_HISTORY_MAX_TOTAL_IMAGES:raw}),/MEDIA_HISTORY_MAX_TOTAL_IMAGES/);
  for(const val of ['4',null,-1,2.5,257])assert.throws(()=>loadConfig({...env,VLLM_MODEL_ROUTES:JSON.stringify({a:{url:'http://localhost:8001',protocol:'anthropic',model:'a',media_history_max_total_images:val}})}),/media_history_max_total_images/);
});

test('V0.29.84 unmatched saved path may be released under total pressure but cannot become a Read instruction',()=>{
  const original=comfy('c',{},'Saved to: /tmp/other.png');
  const result=normalizeMediaHistory(original,{...opts,maxTotalImages:0});
  assert.equal(result.summary.releasedPathImages,0);assert.equal(result.summary.releasedUnavailableImages,1);
  assert.match(markers(result.messages)[0],/source=tool_result; original_image_unavailable\]$/);
  assert.doesNotMatch(markers(result.messages)[0],/path=/);
});
