// Explicit operator designation only. Sonnet, message count and stream mode
// are not proof of a classifier. Never bypass safeguards or tool execution.
export function isClassifierRequest(request, aliases, hasSafeguards = false) {
  return !hasSafeguards && request?.stream !== true && Array.isArray(request?.messages)
    && request.messages.length > 0 && (!request.tools || (Array.isArray(request.tools) && !request.tools.length))
    && !request.tool_choice && request.messages.every(m => ['user','assistant','system','developer'].includes(m?.role)
      && (typeof m.content === 'string' || (Array.isArray(m.content) && m.content.every(b => b?.type === 'text' && typeof b.text === 'string'))))
    && typeof request.model === 'string' && aliases.includes(request.model);
}
export function cacheUsage(usage, protocol) {
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const read = protocol === 'openai' ? usage?.prompt_tokens_details?.cached_tokens : usage?.cache_read_input_tokens;
  const input = protocol === 'openai' ? usage?.prompt_tokens : usage?.input_tokens;
  const write = protocol === 'openai' ? 0 : (usage?.cache_creation_input_tokens ?? 0);
  const total = valid(input) && valid(write) ? input + (protocol === 'openai' ? 0 : (valid(read) ? read : 0) + write) : null;
  const known = valid(read) && valid(total) && read <= total;
  return { input_tokens: valid(total) ? total : null, cached_input_tokens: known ? read : null,
    uncached_input_tokens: known ? total-read : null, cache_hit_ratio: known && total > 0 ? read/total : null };
}
