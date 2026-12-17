// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gzipSync, gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import {
  createShareUrl, readShareUrl, encodeShareSource, decodeShareSource,
  MAX_SOURCE_BYTES, MAX_SHARE_URL_LENGTH, INVALID_SHARE_LINK, SHARE_TOO_LARGE,
} from './shareLinks.js';

const source = 'Wireframe #login mobile\r\n  // Keep indentation and comments\r\n  Typography "Hello, world"\r\n';
const externalPayload = (text) => `v1.${gzipSync(Buffer.from(text)).toString('base64url')}`;
afterEach(() => vi.unstubAllGlobals());

describe('share source codec', () => {
  it.each([source, '', '\uFEFFWireframe\n', 'Wireframe\n  Typography "Café 日本語 🎉 & + / # ? ="\n', 'partially typed "'])('round-trips source verbatim: %j', async (text) => {
    expect(await decodeShareSource(await encodeShareSource(text))).toBe(text);
  });

  it('uses interoperable gzip + unpadded base64url, with a version prefix', async () => {
    const payload = await encodeShareSource(source);
    expect(payload).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(gunzipSync(Buffer.from(payload.slice(3), 'base64url')).toString('utf8')).toBe(source);
    expect(await decodeShareSource(externalPayload(source))).toBe(source);
  });

  it('compresses typical repetitive Wiremark below plain base64 length', async () => {
    const text = source.repeat(20);
    expect((await encodeShareSource(text)).length).toBeLessThan(Buffer.from(text).toString('base64url').length);
  });

  it('accepts the exact source byte limit', async () => {
    const text = 'é'.repeat(MAX_SOURCE_BYTES / 2);
    expect(await decodeShareSource(await encodeShareSource(text))).toBe(text);
  });

  it('bounds source by UTF-8 bytes, including multibyte text', async () => {
    await expect(encodeShareSource('x'.repeat(MAX_SOURCE_BYTES + 1))).rejects.toThrow(SHARE_TOO_LARGE);
    await expect(encodeShareSource('é'.repeat(MAX_SOURCE_BYTES / 2 + 1))).rejects.toThrow(SHARE_TOO_LARGE);
  });

  it('bounds compressed payloads and the full generated URL', async () => {
    await expect(encodeShareSource(randomBytes(10_000).toString('hex'))).rejects.toThrow(SHARE_TOO_LARGE);
    await expect(createShareUrl('', `https://editor.example/${'a'.repeat(MAX_SHARE_URL_LENGTH)}`)).rejects.toThrow(SHARE_TOO_LARGE);
    await expect(decodeShareSource(`v1.${'a'.repeat(MAX_SHARE_URL_LENGTH)}`)).rejects.toThrow(SHARE_TOO_LARGE);
  });

  it('rejects a small compressed payload that expands beyond the byte limit', async () => {
    const payload = externalPayload('x'.repeat(MAX_SOURCE_BYTES + 1));
    expect(payload.length).toBeLessThan(1000);
    await expect(decodeShareSource(payload)).rejects.toThrow(SHARE_TOO_LARGE);
  });

  it.each(['v1.', 'v1.a', 'v1.!!!', 'v1.AB', 'v1.AA==', 'v1.a+b/c', 'v1.AAAA'])('rejects invalid encoding/compression: %s', async (payload) => {
    await expect(decodeShareSource(payload)).rejects.toThrow(INVALID_SHARE_LINK);
  });

  it('rejects truncated or corrupt gzip and invalid UTF-8', async () => {
    const zipped = gzipSync(source);
    await expect(decodeShareSource(`v1.${zipped.subarray(0, -4).toString('base64url')}`)).rejects.toThrow(INVALID_SHARE_LINK);
    zipped[zipped.length - 8] ^= 1; // Damage the CRC without changing base64 validity.
    await expect(decodeShareSource(`v1.${zipped.toString('base64url')}`)).rejects.toThrow(INVALID_SHARE_LINK);
    const invalidUtf8 = gzipSync(Buffer.from([0xff])).toString('base64url');
    await expect(decodeShareSource(`v1.${invalidUtf8}`)).rejects.toThrow(INVALID_SHARE_LINK);
  });

  it('reports unsupported versions without echoing the payload', async () => {
    await expect(decodeShareSource('v2.private-document')).rejects.toThrow('This share link uses an unsupported format.');
  });

  it('reports unavailable native compression without an unhandled failure', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    await expect(encodeShareSource(source)).rejects.toThrow('requires a browser with gzip compression support');
    vi.stubGlobal('DecompressionStream', undefined);
    await expect(decodeShareSource(externalPayload(source))).rejects.toThrow('requires a browser with gzip decompression support');
  });
});

describe('share URLs', () => {
  it('generates a fragment snapshot at the same deployment path, with no stale state', async () => {
    const link = await createShareUrl(source, 'https://editor.example/tools/editor/?utm_source=test&wm=old#wm=old');
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe('https://editor.example/tools/editor/');
    expect(url.search).toBe('');
    expect(url.hash).toMatch(/^#wm=v1\.[A-Za-z0-9_-]+$/);
    expect(await readShareUrl(link)).toBe(source);
  });

  it('loads externally generated links, including URL-encoded payloads', async () => {
    const payload = externalPayload(source).replace('.', '%2E');
    expect(await readShareUrl(`https://editor.example/#wm=${payload}`)).toBe(source);
  });

  it('distinguishes an empty shared document from an ordinary launch', async () => {
    expect(await readShareUrl(await createShareUrl('', 'https://editor.example/'))).toBe('');
    expect(await readShareUrl('https://editor.example/')).toBeNull();
    expect(await readShareUrl('https://editor.example/?utm_source=docs#section')).toBeNull();
  });

  it.each(['#wm=', '#wm', '#wm=v1.AAAA&wm=v1.AAAA'])('rejects empty and ambiguous payloads: %s', async (hash) => {
    await expect(readShareUrl(`https://editor.example/${hash}`)).rejects.toThrow(INVALID_SHARE_LINK);
  });
});
