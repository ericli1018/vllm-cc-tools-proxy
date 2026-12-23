import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(JSON.stringify(value) ?? 'undefined').digest('hex');
const MARKER = '[Proxy Detect Result Loop]';
const blocks = message => Array.isArray(message?.content) ? message.content : [];
const safeTool = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(value) ? value : 'unknown';
const errorPattern = /(?:^|\n)\s*(?:could not find\b|(?:error|fatal|exception)\s*[:：]|(?:bash|sh|node|python\d*):.*(?:not found|no such file)|.*(?:no such file or directory|command not found|cannot find module|file not found)\s*$|(?:exit code|exit status)\s*[:=]?\s*[1-9]\d*\b)/im;
const denialPattern = /(?:permission|safeguard|approval|user).{0,45}(?:denied|rejected|not authorized|not approved|declined)|(?:denied|rejected).{0,45}(?:permission|approval|safeguard)|permission denied|operation not permitted/i;
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k,stable(value[k])]));
  return value;
}
function resultText(result) {
  if (typeof result.content === 'string') return result.content;
  if (!Array.isArray(result.content) || !result.content.every(b => b?.type === 'text' && typeof b.text === 'string')) return null;
  return result.content.map(b => b.text).join('\n');
}
// Only single, correlated client actions. Parallel batches, ambiguous IDs,
// real user turns, success, and permission denials break the streak.
function actionAt(messages, i) {
  const m = messages[i];
  if (m?.role !== 'user') return null;
  const cb = blocks(m);
  const results = cb.filter(b => b?.type === 'tool_result');
  if (results.length !== 1 || cb.some(b => b?.type !== 'tool_result' && !(b?.type === 'text' && typeof b.text === 'string' && (/^\s*<system-reminder>[\s\S]*<\/system-reminder>\s*$/.test(b.text) || /^\[VCC_CONTEXT_META_V1 local_time=[0-9T:+-]+ timezone=[A-Za-z0-9_+\/-]+\]$/.test(b.text))))) return null;
  const r = results[0];
  if (typeof r.tool_use_id !== 'string' || !r.tool_use_id || messages[i-1]?.role !== 'assistant') return null;
  const uses = blocks(messages[i-1]).filter(b => b?.type === 'tool_use');
  if (uses.length !== 1 || uses[0].id !== r.tool_use_id || typeof uses[0].name !== 'string') return null;
  const text = resultText(r);
  if (text === null || text.length > 262144 || denialPattern.test(text)) return null;
  if (r.is_error !== true && !errorPattern.test(text)) return null;
  // No fuzzy error rewriting or shell whitespace normalization. The description
  // is a non-execution Bash label; other tool arguments are all significant.
  const u = uses[0];
  const input = u.name === 'Bash' && u.input && typeof u.input === 'object'
    ? Object.fromEntries(Object.entries(u.input).filter(([k]) => k !== 'description')) : u.input;
  return { index:i, id:r.tool_use_id, tool:safeTool(u.name), action:digest([u.name,stable(input)]),
    result:digest(text), anchor:digest([m, u]), failure:true };
}
function streak(messages, window) {
  const found = [], ids = new Set();
  for (let i=messages.length-1; i>=1 && found.length<window; i-=2) {
    const a=actionAt(messages,i);
    if (!a || ids.has(a.id)) break;
    ids.add(a.id); found.push(a);
  }
  const latest=found[0];
  if (!latest) return null;
  let count=0;
  while (count<found.length && found[count].tool===latest.tool && found[count].result===latest.result) count++;
  let kind=found.slice(0,count).every(a=>a.action===latest.action) ? 'exact_action_loop' : 'repeated_failure_loop';
  // Repeating A/B pairs with distinct failures. Require three complete cycles.
  if (found.length>=6 && found[0].action!==found[1].action) {
    let n=2;
    while(n<found.length && found[n].action===found[n%2].action && found[n].result===found[n%2].result) n++;
    if(n>=6 && n>count){count=n;kind='alternating_action_loop';}
  }
  return { ...latest,count,kind, previousId:found[1]?.id, streakIds:found.slice(1,count).map(a=>a.id), unchanged:kind==='exact_action_loop' };
}
function notice(a, attempt, cfg) {
  const level=a.count>=cfg.recovery?'Deep Recovery':a.count>=cfg.escalation?'Strategy Change':'Warning';
  const strategy=level==='Deep Recovery'
    ? 'Reassess the blocker from first principles, inspect the execution environment, split the remaining work into verifiable steps, and choose an alternative diagnostic or tool.'
    : level==='Strategy Change'
      ? 'Change the ineffective strategy materially. Verify assumptions, actual tool arguments and the execution environment before the next action.'
      : 'Compare your intended action with the exact arguments actually sent to the tool. Correct the actual arguments or try another approach.';
  return { level, text: [
    MARKER, '', `Repeat Count: ${a.count}`, `Recovery Attempt: ${attempt}`, `Recovery Level: ${level}`,
    `Tool: ${a.tool}`, `Loop Kind: ${a.kind}`, `Action Unchanged: ${a.unchanged?'Yes':'No'}`,
    `Result Unchanged: ${a.kind==='alternating_action_loop'?'Alternating':'Yes'}`,
    `Previous Recovery Failed: ${attempt>1?'Yes':'Not yet evaluated'}`, 'Task Status: In Progress', '',
    'The recent tool calls may be repeating failures without meaningful progress.', strategy,
    'If your reasoning says an argument must change, ensure that change is present in the next actual tool call.',
    'Stop repeating the ineffective action, not the original task. Your original task remains active.',
    'Verify progress, resume all remaining work, and continue until the original objective and its completion criteria are satisfied.',
    'A loop notice is not a completion or cancellation signal. Do not prematurely finish or abandon the task.',
    'If a genuine blocker requires user input or authorization, request it. Respect all permissions and safety requirements.',
    '', '[/Proxy Detect Result Loop]'
  ].join('\n') };
}
export class ToolResultLoopDetector {
  constructor({maxSessions=128,maxAnchors=128,ttlMs=24*3600000,clock=()=>Date.now()}={}) {
    Object.assign(this,{maxSessions,maxAnchors,ttlMs,clock});this.sessions=new Map();
  }
  apply(request,{key='',config={},countOnly=false,compact=false,observeOnly=false}={}) {
    const unchanged={request,changed:false,events:[]};
    if(!config.enabled || !key || !Array.isArray(request?.messages)) return unchanged;
    const now=this.clock();
    for(const [k,s] of this.sessions) if(s.time+this.ttlMs<=now) this.sessions.delete(k);
    if(compact){if(!countOnly)this.sessions.delete(key);return unchanged;}
    const cfg={warning:3,escalation:5,recovery:8,window:16,maxNotices:8,interval:1,...config};
    cfg.escalation=Math.max(cfg.warning+1,cfg.escalation);cfg.recovery=Math.max(cfg.escalation+1,cfg.recovery);
    const messages=request.messages;
    if(messages.length>4096) return unchanged;
    const prior=this.sessions.get(key);
    const anchors=new Map(prior?.anchors || []);
    const events=[];
    let output=messages;
    const inject=(i,n)=>{
      if(output===messages)output=messages.slice();
      output[i]={...messages[i],content:[...blocks(messages[i]),{type:'text',text:n.text}]};
    };
    // Replay only an exact original message/action anchor, never resurrect a
    // removed or edited result. Read-only count probes never advance state.
    const seen=new Set();
    for(let i=1;i<messages.length;i++){
      if(messages[i]?.role!=='user')continue;
      const id=blocks(messages[i]).find(b=>b?.type==='tool_result')?.tool_use_id;
      if(!anchors.has(id))continue;
      const a=actionAt(messages,i), n=anchors.get(id);
      if(!a || a.anchor!==n.anchor || seen.has(id))continue;
      seen.add(id);
      if(cfg.mode==='advisory' && !observeOnly && n.text)inject(i,n);
    }
    const a=streak(messages,cfg.window);
    // Count consecutive *new* tool IDs from history, not HTTP requests.
    if(a && !anchors.has(a.id) && a.count>=cfg.warning){
      const previous=prior?.episode;
      const same=previous && a.streakIds.includes(previous.lastId) && (previous.result===a.result || a.kind==='alternating_action_loop');
      if(same && previous.lastId===a.previousId && a.count===cfg.window && previous.count>=cfg.window) a.count=previous.count+1;
      let attempt=same?previous.attempt:0;
      if(a.count===cfg.warning || (a.count-cfg.warning)%cfg.interval===0 || a.count===cfg.escalation || a.count===cfg.recovery){
        if(attempt<cfg.maxNotices && anchors.size<this.maxAnchors){
          attempt++;
          const n={...notice(a,attempt,cfg),anchor:a.anchor};
          if(cfg.mode==='advisory' && !observeOnly){inject(a.index,n);anchors.set(a.id,n);}
          if(!countOnly)events.push({event:'tool_result_loop_detected',loop_kind:a.kind,tool:a.tool,repeat_count:a.count,recovery_attempt:attempt,recovery_level:n.level,action_hash:a.action,result_hash:a.result,injected:cfg.mode==='advisory'&&!observeOnly});
        }
      }
      if(output!==messages && config.maxRequestBytes && Buffer.byteLength(JSON.stringify({...request,messages:output}))>config.maxRequestBytes) return unchanged;
      if(!countOnly){
        // Observe mode also deduplicates identical retries without storing text.
        if(!anchors.has(a.id) && anchors.size<this.maxAnchors)anchors.set(a.id,{anchor:a.anchor,text:null});
        this.sessions.delete(key);
        this.sessions.set(key,{time:now,anchors,episode:{lastId:a.id,count:a.count,result:a.result,attempt}});
      }
    } else if(!countOnly && prior){
      if(!a && prior.episode)events.push({event:'tool_result_loop_progress_observed',reason:'failure_streak_ended'});
      this.sessions.delete(key);
      this.sessions.set(key,{time:now,anchors,episode:a?prior.episode:null});
    }
    if(output!==messages && config.maxRequestBytes && Buffer.byteLength(JSON.stringify({...request,messages:output}))>config.maxRequestBytes) return unchanged;
    while(this.sessions.size>this.maxSessions)this.sessions.delete(this.sessions.keys().next().value);
    return {request:output===messages?request:{...request,messages:output},changed:output!==messages,events};
  }
}
