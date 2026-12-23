import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
const hashBytes = v => createHash('sha256').update(v).digest('hex');
const hash = v => hashBytes(JSON.stringify(v) ?? 'undefined');
const type = v => typeof v?.type === 'string' && /^[a-z_]{1,32}$/.test(v.type) ? v.type : 'unknown';
const role = v => ['user','assistant','system','developer','tool'].includes(v) ? v : 'unknown';
const headerKeys=['anthropic-version','anthropic-beta'];
function snapshot(body, headers={}) {
  const messages=Array.isArray(body?.messages)?body.messages:[];
  if(messages.length>4096)return null;
  let blockCount=0;
  const rows=messages.map(m=>{
    const content=Array.isArray(m?.content)?m.content:[{type:'text',text:m?.content}];
    blockCount+=content.length;
    if(blockCount>16384) return null;
    return {hash:hash(m),role:role(m?.role),blocks:content.map(b=>({type:type(b),hash:hash(b),...(b?.type==='tool_result' && Array.isArray(b.content)?{children:b.content.slice(0,128).map(c=>({type:type(c),hash:hash(c)}))}:{})}))};
  });
  if(rows.includes(null))return null;
  const {messages:ignored,system,tools,stream,metadata,...rest}=body;
  const systemRows=(Array.isArray(system)?system:[system]).map(hash);
  const toolRows=(Array.isArray(tools)?tools:[]).slice(0,4096).map(hash);
  return {rows,systemRows,toolRows,system:hash(system),tools:hash(tools),params:hash(rest),settings:Object.fromEntries(Object.keys(rest).filter(k=>['model','max_tokens','max_completion_tokens','thinking','output_config','reasoning_effort','temperature','top_p','top_k','tool_choice','speed','chat_template_kwargs','stop_sequences','stop','safeguards'].includes(k)).map(k=>[k,hash(rest[k])])),headers:hash(headerKeys.map(k=>headers[k]??null))};
}
export function prefixDiff(old,cur){
  const changes=['system','tools','params','headers'].filter(k=>old[k]!==cur[k]);
  let i=0;
  while(i<Math.min(old.rows.length,cur.rows.length)&&old.rows[i].hash===cur.rows[i].hash)i++;
  const a=old.rows[i],b=cur.rows[i];
  const mutation=!!(a&&b);
  const append=!mutation&&cur.rows.length>old.rows.length;
  const shrink=!mutation&&cur.rows.length<old.rows.length;
  let detail={};
  for(const [field,rows] of [['system','systemRows'],['tools','toolRows']]) { if(!changes.includes(field))continue; let k=0; const x=old[rows]||[],y=cur[rows]||[]; while(k<Math.min(x.length,y.length)&&x[k]===y[k])k++; if(k<x.length||k<y.length)detail[field==='system'?'first_changed_system_block':'first_changed_tool']=k; }
  if(mutation){
    let j=0;
    while(j<Math.min(a.blocks.length,b.blocks.length)&&a.blocks[j].hash===b.blocks[j].hash)j++;
    const x=a.blocks[j],y=b.blocks[j];
    let child=null;
    if(x?.children&&y?.children){let k=0;while(k<Math.min(x.children.length,y.children.length)&&x.children[k].hash===y.children[k].hash)k++;if(k<x.children.length||k<y.children.length)child={first_changed_child:k,old_child_type:x.children[k]?.type??null,new_child_type:y.children[k]?.type??null};}
    detail={...detail,first_changed_message:i,old_role:a.role,new_role:b.role,first_changed_block:j,old_block_type:x?.type??null,new_block_type:y?.type??null,...child};
  }
  return {kind:changes.length||mutation||shrink?'changed':append?'append_only':'stable',matched_messages:i,old_count:old.rows.length,new_count:cur.rows.length,changed_fields:changes,changed_settings:[...new Set([...Object.keys(old.settings),...Object.keys(cur.settings)])].filter(k=>old.settings[k]!==cur.settings[k]),...detail};
}
export class PrefixAttribution {
  constructor({enabled=true,ignoreAppendOnly=true,maxSessions=128,maxBytes=32*1024*1024,ttlMs=24*3600000,clock=()=>Date.now(),emit=()=>{},capture=null}={}){
    Object.assign(this,{enabled,ignoreAppendOnly,maxSessions,maxBytes,ttlMs,clock,emit,capture});this.baselines=new Map();this.bytes=0;
  }
  observe(stage,body,{key='',requestId='',headers={},raw=null,lane='',ordinal=0,countOnly=false}={}){
    if(!this.enabled&&!this.capture)return;
    try{
      const wire=raw??JSON.stringify(body);
      const wireSha=hashBytes(wire);
      if(this.capture)this.capture.enqueue({kind:stage,request_id:requestId,lane,ordinal,sha256:wireSha,body:typeof wire==='string'?wire:wire.toString('utf8'),headers:Object.fromEntries(headerKeys.filter(k=>typeof headers[k]==='string').map(k=>[k,headers[k]]))});
      if(!this.enabled)return;
      this.emit('prefix_attribution_wire',{requestId,stage,lane,ordinal,sha256:wireSha,bytes:Buffer.byteLength(wire),count_only:countOnly});
      if(!key || countOnly)return;
      const current=snapshot(body,headers);if(!current)return;
      const size=Buffer.byteLength(JSON.stringify(current));if(size>this.maxBytes)return;
      const now=this.clock();
      const id=hash([stage,key,lane]);
      for(const [k,v] of this.baselines)if(v.time+this.ttlMs<=now){this.bytes-=v.size;this.baselines.delete(k);}
      const prev=this.baselines.get(id);
      if(prev){
        const diff=prefixDiff(prev.current,current);
        if(diff.kind==='changed'||(!this.ignoreAppendOnly&&diff.kind==='append_only'))this.emit('prefix_attribution_diff',{requestId,stage,lane,ordinal,prior_request_id:prev.requestId,...diff});
        this.bytes-=prev.size;this.baselines.delete(id);
      }
      this.baselines.set(id,{current,size,time:now,requestId});this.bytes+=size;
      while(this.baselines.size>this.maxSessions||this.bytes>this.maxBytes){const k=this.baselines.keys().next().value;this.bytes-=this.baselines.get(k).size;this.baselines.delete(k);}
    }catch{this.emit('prefix_attribution_error',{requestId,stage});}
  }
  outcome(payload,{requestId='',lane='',ordinal=0,upstreamRequestId=null,elapsedMs=null}={}){
    if(!this.enabled&&!this.capture)return;
    const u=payload?.usage;if(!u)return;
    const fields={requestId,lane,ordinal,upstream_request_id:typeof upstreamRequestId==='string'?upstreamRequestId:null,elapsed_ms:elapsedMs,
      ...Object.fromEntries(['input_tokens','output_tokens','cache_creation_input_tokens','cache_read_input_tokens','prompt_tokens','completion_tokens'].filter(k=>Number.isFinite(u[k])).map(k=>[k,u[k]]))};
    this.emit('prefix_attribution_usage',fields);this.capture?.enqueue({kind:'outcome',...fields});
  }
}
// Explicit opt-in only. One file per record, bounded queue and retained size.
// No authentication headers or arbitrary environment values recorded.
export class PrefixCapture {
  constructor({dir,maxBytes=256*1024*1024,retentionMs=7*86400000,emit=()=>{}}){Object.assign(this,{dir,maxBytes,retentionMs,emit});this.pending=0;this.tail=Promise.resolve();}
  enqueue(record){
    if(this.pending>=2){this.emit('prefix_capture_dropped',{reason:'queue_full'});return;}
    this.pending++;
    this.tail=this.tail.then(async()=>{
      const content=JSON.stringify({time:new Date().toISOString(),...record})+'\n';
      const bytes=Buffer.byteLength(content);if(bytes>this.maxBytes)return;
      await fs.mkdir(this.dir,{recursive:true,mode:0o700});if (!(await fs.lstat(this.dir)).isDirectory()) throw new Error("invalid capture directory"); await fs.chmod(this.dir,0o700);
      const names=await fs.readdir(this.dir);const files=[];
      for(const name of names.filter(n=>/^prefix-[\d-]+-[a-f0-9-]+\.jsonl$/.test(n))){
        const p=path.join(this.dir,name);const st=await fs.lstat(p);if(!st.isFile())continue;
        if(st.mtimeMs+this.retentionMs<Date.now())await fs.unlink(p);else files.push({p,size:st.size,time:st.mtimeMs});
      }
      let total=files.reduce((n,f)=>n+f.size,0);
      for(const f of files.sort((a,b)=>a.time-b.time)){if(total+bytes<=this.maxBytes)break;await fs.unlink(f.p);total-=f.size;}
      const dest=path.join(this.dir,`prefix-${Date.now()}-${randomUUID()}.jsonl`);
      await fs.writeFile(dest,content,{mode:0o600,flag:'wx'});
    }).catch(()=>this.emit('prefix_capture_error',{})).finally(()=>{this.pending--;});
  }
}
