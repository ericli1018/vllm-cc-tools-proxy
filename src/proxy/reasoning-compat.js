import { HttpError } from '../lib/http.js';
export const REASONING_MODES = ['auto', 'passthrough', 'deepseek_v41'];
export function reasoningMode(route, config) {
  const mode = route?.reasoningCompatMode ?? config?.reasoningCompatMode ?? 'auto';
  return mode === 'auto' ? 'passthrough' : mode;
}
export function normalizeReasoning(request, mode) {
  if (mode !== 'deepseek_v41') return request;
  const raw = request.output_config?.effort ?? request.reasoning_effort ?? request.chat_template_kwargs?.reasoning_effort;
  const off = request.thinking?.type === 'disabled' || request.chat_template_kwargs?.enable_thinking === false || raw === 'none';
  const effort = raw === 'minimal' ? 'low' : raw === 'medium' ? 'high' : raw;
  if (!off && effort != null && !['low','high','xhigh','max'].includes(effort) && !(Number.isInteger(effort) && effort >= 1 && effort <= 100)) {
    throw new HttpError(400, 'Unsupported DeepSeek V4.1 reasoning effort.', {code:'invalid_reasoning_effort'});
  }
  const out = {...request};
  if (out.output_config) { out.output_config = {...out.output_config}; delete out.output_config.effort; }
  delete out.reasoning_effort;
  if (out.chat_template_kwargs) { out.chat_template_kwargs = {...out.chat_template_kwargs}; delete out.chat_template_kwargs.reasoning_effort; }
  if (off) out.thinking = {type:'disabled'};
  else if (effort != null) out.output_config = {...out.output_config, effort};
  if (out.output_config && !Object.keys(out.output_config).length) delete out.output_config;
  return out;
}
