// @ts-check
/**
 * Explicit PWA registration. Registration and reporting failures must never
 * reject into the editor. The caller opts into diagnostics only when monitoring
 * is enabled; otherwise a failure makes no additional network requests.
 *
 * The script probe is a SEPARATE page fetch after the failure, not the browser's
 * original service-worker request. It can identify a bad deployment/response,
 * but cannot expose Chromium's internal network error or prove a root cause.
 */
import { isStandalone } from './pwaInstall.js';

const SCRIPT = '/sw.js';
const SCOPE = '/';
const PROBE_TIMEOUT_MS = 3000;
const JAVASCRIPT_TYPES = new Set(['application/javascript', 'text/javascript', 'application/x-javascript']);

/**
 * Only inspect the fixed, same-origin worker URL. Never read the response body,
 * location, cookies, storage, document content or arbitrary response headers.
 * Redirects are observed without following them. Do not send credentials or a
 * referrer. Cancel the unused response body as soon as headers arrive.
 * @param {Window & typeof globalThis} win
 * @returns {Promise<Record<string, string | number | boolean>>}
 */
async function probeScript(win) {
  if (typeof win.fetch !== 'function' || typeof win.AbortController !== 'function') {
    return { probe_result: 'unavailable' };
  }
  const controller = new win.AbortController();
  const timer = win.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await win.fetch(SCRIPT, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'manual',
      signal: controller.signal,
    });
    const mime = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    // Classify instead of sending arbitrary header text or response URLs.
    const contentType = JAVASCRIPT_TYPES.has(mime) ? 'javascript'
      : mime === 'text/html' ? 'html' : mime ? 'other' : 'missing';
    // Cancellation is best-effort and must not delay the diagnostic.
    void response.body?.cancel().catch(() => {});
    return {
      probe_result: response.type === 'opaqueredirect' ? 'redirect' : 'response',
      probe_status: response.status,
      probe_content_type: contentType,
    };
  } catch {
    return { probe_result: controller.signal.aborted ? 'timeout' : 'failed' };
  } finally {
    win.clearTimeout(timer);
  }
}

/**
 * Register once at page load, including when the entrypoint runs after load.
 * Kept independent of Sentry/React so failure paths can be exercised without
 * sending telemetry. Call only in production; Vite dev/Storybook have no sw.js.
 * @param {{
 *   win?: Window & typeof globalThis,
 *   onError?: (error: unknown, context: Record<string, string | number | boolean>) => unknown
 * }} [options]
 */
export function registerServiceWorker({ win = window, onError } = {}) {
  if (!win.navigator || !('serviceWorker' in win.navigator)) return;

  async function register() {
    let controllerState = 'unavailable';
    try {
      // Even accessing this property can throw when storage access is denied.
      const serviceWorker = win.navigator.serviceWorker;
      controllerState = serviceWorker.controller?.state || 'none';
      await serviceWorker.register(SCRIPT, { scope: SCOPE });
    } catch (error) {
      try {
        if (!onError) return;
        // Snapshot browser state BEFORE the diagnostic fetch changes anything.
        const context = {
          script: SCRIPT,
          scope: SCOPE,
          online: win.navigator.onLine,
          secure_context: win.isSecureContext === true,
          visibility: win.document.visibilityState,
          top_level: win.top === win,
          standalone: isStandalone(win),
          claude_embedded: /\bClaude\//.test(win.navigator.userAgent),
          controller_state: controllerState,
        };
        await onError(error, { ...context, ...await probeScript(win) });
      } catch {
        // Diagnostics (including the reporter) must never break the editor.
      }
    }
  }

  if (win.document.readyState === 'complete') void register();
  else win.addEventListener('load', () => { void register(); }, { once: true });
}
