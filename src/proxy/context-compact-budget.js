import { HttpError } from '../lib/http.js';

// A route value of zero deliberately overrides a positive global setting.
// Base fallback has no alias or route-specific policy.
export function compactOutputPolicy(route, config) {
  return route?.compactMaxOutputTokens ?? config.contextCompact?.maxOutputTokens ?? 0;
}

export function resolveCompactMaxTokens(request, override = 0) {
  if (!Number.isSafeInteger(override) || override < 0) {
    throw new Error('Compact output override must be a nonnegative safe integer');
  }
  if (Object.hasOwn(request ?? {}, 'max_tokens')
      && (!Number.isSafeInteger(request.max_tokens) || request.max_tokens <= 0)) {
    throw new HttpError(400, 'Compact max_tokens must be a positive integer when supplied.', {
      code: 'invalid_request',
    });
  }
  // No invented default: an omitted client field remains absent. The backend
  // may apply its own default or reject the request according to its API.
  return override > 0 ? override : request?.max_tokens;
}

export function applyCompactOutputBudget(request, override = 0) {
  const maxTokens = resolveCompactMaxTokens(request, override);
  return maxTokens === undefined || maxTokens === request.max_tokens
    ? request : { ...request, max_tokens: maxTokens };
}

export function isCompactTokenLimit(reason) {
  return ['length', 'max_tokens', 'max_output_tokens', 'token_limit'].includes(reason);
}
