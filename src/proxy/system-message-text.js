import { HttpError } from '../lib/http.js';

// One text representation shared by generation, tokenizer and compact worker.
// Preserve exact content inside each role; never silently discard unsupported
// system content or join historical system messages across user/assistant turns.
export function systemMessageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content) && content.every(block => block?.type === 'text' && typeof block.text === 'string')) {
    return content.map(block => block.text).join('\n');
  }
  throw new HttpError(400, 'System/developer messages require text-only content.', { code: 'unsupported_content' });
}
