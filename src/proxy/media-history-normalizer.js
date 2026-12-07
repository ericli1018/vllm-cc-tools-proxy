import crypto from 'node:crypto';
import { HttpError } from '../lib/http.js';
import { decodeBase64Media } from '../lib/media.js';
import { enterRequestStructure } from '../lib/structure-guard.js';
import { collectMediaProvenance } from './media-provenance.js';

const ID_VERSION = 'vcc-media-history-v1';

function stableMediaId({ originalPath, pageScope, mediaType, mediaSha256 }) {
  const input = [ID_VERSION, originalPath, pageScope || '', mediaType, mediaSha256].join('\0');
  return `m_${crypto.createHash('sha256').update(input).digest('hex').slice(0, 32)}`;
}

function marker(mediaId, originalPath) {
  return `[Image released: media_id=${mediaId}; path=${originalPath}]`;
}

function cloneWithReplacements(value, currentPath, replacements, ancestors, depth = 0) {
  if (!value || typeof value !== 'object') return value;
  const key = JSON.stringify(currentPath);
  if (replacements.has(key)) return { type: 'text', text: replacements.get(key) };
  const leave = enterRequestStructure(value, ancestors, depth);
  try {
    if (Array.isArray(value)) {
      return value.map((item, index) => cloneWithReplacements(item, [...currentPath, index], replacements, ancestors, depth + 1));
    }
    const output = {};
    for (const [name, item] of Object.entries(value)) {
      output[name] = cloneWithReplacements(item, [...currentPath, name], replacements, ancestors, depth + 1);
    }
    return output;
  } finally {
    leave();
  }
}

// Unavailable markers describe existence, never the image contents. Remote
// references are fingerprinted without resolving or exposing URLs/file IDs.
function releasedImage(entry, maxDecodedBytes) {
  const source = entry.block.source;
  let mediaSha256;
  let decodedBytes = 0;
  if (entry.sourceType === 'base64') {
    const buffer = decodeBase64Media(source.data, maxDecodedBytes, entry.mediaType);
    mediaSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    decodedBytes = buffer.length;
  } else if (entry.sourceType === 'url' && typeof source.url === 'string' && source.url) {
    mediaSha256 = crypto.createHash('sha256').update('url\0').update(source.url).digest('hex');
  } else if (entry.sourceType === 'file' && typeof source.file_id === 'string' && source.file_id) {
    mediaSha256 = crypto.createHash('sha256').update('file\0').update(source.file_id).digest('hex');
  } else {
    // Never silently hide an invalid or unknown image source behind a marker.
    throw new HttpError(422, 'Cannot normalize an unsupported image source.', { code: 'media_history_unsupported_image_source' });
  }
  if (entry.releasable) {
    return { text: marker(stableMediaId({ ...entry, mediaSha256 }), entry.originalPath), decodedBytes, pathReleased: true };
  }
  const origin = entry.parentType === 'tool_result' ? 'tool_result' : 'user_upload';
  const mediaId = stableMediaId({ originalPath: `unavailable:${origin}:${entry.sourceType}`, pageScope: '', mediaType: entry.mediaType, mediaSha256 });
  return { text: `[Image released: media_id=${mediaId}; source=${origin}; original_image_unavailable]`, decodedBytes, pathReleased: false };
}

export function normalizeMediaHistory(messages, {
  enabled = false,
  maxPathImages = 4,
  maxTotalImages,
  maxDecodedBytes = 64 * 1024 * 1024,
} = {}) {
  if (!enabled) {
    return {
      messages,
      changed: false,
      summary: { totalImages: 0, pathBackedImages: 0, pathlessImages: 0, retainedPathImages: 0, releasedPathImages: 0, releasedDecodedBytes: 0 },
    };
  }
  if (!Number.isSafeInteger(maxPathImages) || maxPathImages < 0) throw new TypeError('maxPathImages must be a nonnegative integer');
  if (maxTotalImages !== undefined && (!Number.isSafeInteger(maxTotalImages) || maxTotalImages < 0)) throw new TypeError('maxTotalImages must be a nonnegative integer');
  const occurrences = collectMediaProvenance(messages);
  const retained = new Set();
  let retainedReReadable = 0;
  const hasTotalLimit = maxTotalImages !== undefined;
  const totalLimit = maxTotalImages ?? Infinity;
  // Deterministic newest-first selection over every occurrence. PATH-backed
  // images have an additional sublimit; old unrepeatable images are released
  // only when the total cap requires it, never merely because PATH is absent.
  for (let i = occurrences.length - 1; i >= 0; i -= 1) {
    const entry = occurrences[i];
    if (retained.size >= totalLimit || (entry.releasable && retainedReReadable >= maxPathImages)) continue;
    retained.add(entry.pathKey);
    if (entry.releasable) retainedReReadable += 1;
  }
  const replacements = new Map();
  let releasedDecodedBytes = 0;
  let releasedPathImages = 0;
  let releasedUnavailableImages = 0;
  let releasedWithOriginalPath = 0;
  for (const entry of occurrences) {
    if (retained.has(entry.pathKey)) continue;
    const released = releasedImage(entry, maxDecodedBytes);
    replacements.set(entry.pathKey, released.text);
    releasedDecodedBytes += released.decodedBytes;
    if (released.pathReleased) releasedPathImages += 1;
    else releasedUnavailableImages += 1;
    if (entry.originalPath) releasedWithOriginalPath += 1;
  }
  const pathBackedImages = occurrences.filter(entry => Boolean(entry.originalPath)).length;
  const summary = {
    totalImages: occurrences.length,
    pathBackedImages,
    pathlessImages: occurrences.length - pathBackedImages,
    retainedPathImages: pathBackedImages - releasedWithOriginalPath,
    releasedPathImages,
    releasedDecodedBytes,
    // The legacy helper's PATH-only callers retain the original summary shape.
    ...(hasTotalLimit ? {
      retainedTotalImages: occurrences.length - replacements.size,
      releasedTotalImages: replacements.size,
      releasedUnavailableImages,
    } : {}),
  };
  if (!replacements.size) return { messages, changed: false, summary };
  return {
    messages: cloneWithReplacements(messages, ['messages'], replacements, new WeakSet()),
    changed: true,
    summary,
  };
}
