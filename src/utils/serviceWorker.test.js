// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './serviceWorker.js';
import { scrubEvent } from './monitoring.js';

function environment() {
  const cancel = vi.fn().mockResolvedValue(undefined);
  const response = {
    status: 200,
    type: 'basic',
    headers: new Headers({ 'Content-Type': 'application/javascript; charset=UTF-8' }),
    body: { cancel },
    text: vi.fn(),
    json: vi.fn(),
  };
  /** @type {any} */
  const win = Object.assign(new EventTarget(), {
    document: { readyState: 'loading', visibilityState: 'visible' },
    navigator: {
      serviceWorker: { controller: null, register: vi.fn().mockResolvedValue({}) },
      onLine: true,
      userAgent: 'Mozilla/5.0 Claude/19.9903.1 Chrome/156.0.8078.129',
    },
    isSecureContext: true,
    matchMedia: () => ({ matches: false }),
    fetch: vi.fn().mockResolvedValue(response),
    AbortController,
    setTimeout,
    clearTimeout,
  });
  win.top = win;
  return { win, response, register: win.navigator.serviceWorker.register };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('registerServiceWorker', () => {
  it('registers only once after load, with the existing script and scope', async () => {
    const { win, register } = environment();
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    expect(register).not.toHaveBeenCalled();
    win.dispatchEvent(new Event('load'));
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js', { scope: '/' }));
    expect(onError).not.toHaveBeenCalled();
    expect(win.fetch).not.toHaveBeenCalled();
  });

  it('also registers when the entrypoint runs after page load', () => {
    const { win, register } = environment();
    win.document.readyState = 'complete';
    registerServiceWorker({ win });
    expect(register).toHaveBeenCalledOnce();
  });

  it('does nothing when the service-worker API is unavailable', () => {
    const { win, register } = environment();
    delete win.navigator.serviceWorker;
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    expect(register).not.toHaveBeenCalled();
    expect(win.fetch).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('handles a rejection quietly without a diagnostic request when monitoring is disabled', async () => {
    const { win, register } = environment();
    register.mockRejectedValue(new TypeError('fetch failed'));
    registerServiceWorker({ win });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(register).toHaveBeenCalledOnce());
    expect(win.fetch).not.toHaveBeenCalled();
  });

  it('reports the original rejection once with browser state and a separate script probe', async () => {
    const { win, response, register } = environment();
    const error = new TypeError('An unknown error occurred when fetching the script.');
    register.mockRejectedValue(error);
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onError).toHaveBeenCalledWith(error, {
      script: '/sw.js', scope: '/', online: true, secure_context: true,
      visibility: 'visible', top_level: true, standalone: false,
      claude_embedded: true, controller_state: 'none',
      probe_result: 'response', probe_status: 200, probe_content_type: 'javascript',
    });
    expect(win.fetch).toHaveBeenCalledExactlyOnceWith('/sw.js', {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'manual', signal: expect.any(AbortSignal),
    });
    expect(response.body.cancel).toHaveBeenCalledOnce();
    expect(response.text).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });

  it.each(['throw', 'reject'])('contains a reporter failure (%s)', async (mode) => {
    const { win, register } = environment();
    register.mockRejectedValue(new TypeError('registration failed'));
    const onError = vi.fn(() => {
      if (mode === 'throw') throw new Error('reporting failed');
      return Promise.reject(new Error('reporting failed'));
    });
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    // Vitest fails the run if either failure escapes as an unhandled rejection.
  });

  it('handles a synchronous registration exception', async () => {
    const { win, register } = environment();
    const error = new DOMException('Registration denied', 'SecurityError');
    register.mockImplementation(() => { throw error; });
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(error, expect.any(Object)));
  });

  it('still reports when accessing the service-worker container throws', async () => {
    const { win } = environment();
    const error = new DOMException('Storage access denied', 'SecurityError');
    Object.defineProperty(win.navigator, 'serviceWorker', { get() { throw error; } });
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(error, expect.objectContaining({
      controller_state: 'unavailable',
    })));
  });

  it('records offline/embedded/installed state at failure, before probing', async () => {
    const { win, register } = environment();
    win.navigator.onLine = false;
    win.navigator.userAgent = 'Firefox/150';
    win.navigator.serviceWorker.controller = { state: 'activated' };
    win.navigator.standalone = true;
    win.document.visibilityState = 'hidden';
    win.isSecureContext = false;
    win.top = {};
    register.mockRejectedValue(new TypeError('registration failed'));
    win.fetch.mockImplementation(() => {
      win.navigator.onLine = true;
      return Promise.reject(new TypeError('offline'));
    });
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      online: false, secure_context: false, top_level: false, standalone: true,
      visibility: 'hidden', claude_embedded: false, controller_state: 'activated',
      probe_result: 'failed',
    })));
  });

  it.each([
    [404, 'text/html', 'basic', 'response', 'html'],
    [200, 'text/javascript', 'basic', 'response', 'javascript'],
    [200, 'application/octet-stream', 'basic', 'response', 'other'],
    [0, '', 'opaqueredirect', 'redirect', 'missing'],
  ])('classifies script responses without collecting arbitrary headers (%s, %s)', async (status, mime, type, result, contentType) => {
    const { win, response, register } = environment();
    register.mockRejectedValue(new TypeError('registration failed'));
    response.status = Number(status);
    response.type = String(type);
    response.headers = new Headers(mime ? { 'Content-Type': String(mime) } : {});
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      probe_status: status, probe_content_type: contentType, probe_result: result,
    })));
  });

  it('reports without probing when fetch is unavailable', async () => {
    const { win, register } = environment();
    register.mockRejectedValue(new TypeError('registration failed'));
    delete win.fetch;
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      probe_result: 'unavailable',
    })));
  });

  it('aborts a stalled diagnostic fetch after three seconds and still reports', async () => {
    vi.useFakeTimers();
    const { win, register } = environment();
    register.mockRejectedValue(new TypeError('registration failed'));
    win.fetch.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ probe_result: 'timeout' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('only emits technical context, which survives the existing Sentry privacy scrubber', async () => {
    const { win, register } = environment();
    register.mockRejectedValue(new TypeError('registration failed'));
    Object.defineProperty(win, 'location', { get() { throw new Error('Do not read document URL'); } });
    Object.defineProperty(win.document, 'cookie', { get() { throw new Error('Do not read cookies'); } });
    Object.defineProperty(win.document, 'body', { get() { throw new Error('Do not read document content'); } });
    const onError = vi.fn();
    registerServiceWorker({ win, onError });
    win.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    const context = onError.mock.calls[0][1];
    expect(Object.keys(context).sort()).toEqual([
      'claude_embedded', 'controller_state', 'online', 'probe_content_type', 'probe_result',
      'probe_status', 'scope', 'script', 'secure_context', 'standalone', 'top_level', 'visibility',
    ].sort());
    expect(scrubEvent({ contexts: { service_worker: context } })).toEqual({ contexts: { service_worker: context } });
  });
});
