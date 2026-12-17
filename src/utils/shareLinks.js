// @ts-check
/**
 * Portable share format: UTF-8 -> gzip -> unpadded base64url, prefixed `v1.`.
 * Documents live in #wm=, never a request URL. No network or storage is used.
 * Keep v1 decoding stable: published docs/social links must keep working.
 */
const VERSION = 'v1.';
export const MAX_SOURCE_BYTES = 100_000;
/** An app limit, not a claim about every browser or social platform's limit. */
export const MAX_SHARE_URL_LENGTH = 8_000;
export const INVALID_SHARE_LINK = 'This share link is invalid or incomplete.';
export const SHARE_TOO_LARGE = 'This document is too large for a share link. Save and share the .wiremark file instead.';

/** @param {Uint8Array} bytes @returns {string} */
function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 4096) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @param {string} value @returns {Uint8Array} */
function fromBase64Url(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error(INVALID_SHARE_LINK);
  }
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  if (toBase64Url(bytes) !== value) throw new Error(INVALID_SHARE_LINK);
  return bytes;
}

/**
 * Bound output WHILE reading, including highly compressed hostile payloads.
 * @param {ReadableStream<Uint8Array>} stream
 * @param {number} limit
 * @returns {Promise<Uint8Array>}
 */
async function readLimited(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error(SHARE_TOO_LARGE);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** @param {string} source @returns {Promise<string>} */
export async function encodeShareSource(source) {
  // UTF-8 uses at least one byte per UTF-16 code unit, except surrogate pairs
  // (which still use two bytes per code unit). Reject huge inputs before copying.
  if (source.length > MAX_SOURCE_BYTES) throw new Error(SHARE_TOO_LARGE);
  const bytes = new TextEncoder().encode(source);
  if (bytes.byteLength > MAX_SOURCE_BYTES) throw new Error(SHARE_TOO_LARGE);
  if (typeof CompressionStream !== 'function') {
    throw new Error('Sharing links requires a browser with gzip compression support.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressed = await readLimited(stream, Math.floor(MAX_SHARE_URL_LENGTH * 3 / 4));
  const payload = VERSION + toBase64Url(compressed);
  if (payload.length > MAX_SHARE_URL_LENGTH) throw new Error(SHARE_TOO_LARGE);
  return payload;
}

/** @param {string} payload @returns {Promise<string>} */
export async function decodeShareSource(payload) {
  if (payload.length > MAX_SHARE_URL_LENGTH) throw new Error(SHARE_TOO_LARGE);
  if (!payload.startsWith(VERSION)) {
    throw new Error('This share link uses an unsupported format.');
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Opening share links requires a browser with gzip decompression support.');
  }
  try {
    const compressed = fromBase64Url(payload.slice(VERSION.length));
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const bytes = await readLimited(stream, MAX_SOURCE_BYTES);
    // Fatal UTF-8 decoding rejects damaged source; preserve a source BOM verbatim.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    if (error instanceof Error && error.message === SHARE_TOO_LARGE) throw error;
    // Native decompression errors must not echo any document or URL content.
    throw new Error(INVALID_SHARE_LINK);
  }
}

/**
 * Generate a snapshot link, preserving the deployment path but dropping old
 * query/fragment state (including tracking params and any previous document).
 * @param {string} source
 * @param {string} baseUrl absolute URL of the editor
 * @returns {Promise<string>}
 */
export async function createShareUrl(source, baseUrl) {
  const url = new URL(baseUrl);
  url.search = '';
  url.hash = new URLSearchParams({ wm: await encodeShareSource(source) }).toString();
  const result = url.href;
  if (result.length > MAX_SHARE_URL_LENGTH) throw new Error(SHARE_TOO_LARGE);
  return result;
}

/**
 * null = ordinary launch; '' = a shared empty document. Callers must protect
 * the current document before committing decoded source (see sharedDocument).
 * @param {string} url absolute URL
 * @returns {Promise<string|null>}
 */
export async function readShareUrl(url) {
  const params = new URLSearchParams(new URL(url).hash.slice(1));
  if (!params.has('wm')) return null;
  if (params.getAll('wm').length !== 1 || !params.get('wm')) throw new Error(INVALID_SHARE_LINK);
  return decodeShareSource(/** @type {string} */ (params.get('wm')));
}
