// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const bootstrap = /<script>([\s\S]*?)<\/script>/.exec(html)[1];

function runBootstrap(href) {
  const window = Object.assign(new EventTarget(), {
    location: new URL(href),
    history: {
      state: { existing: true },
      replaceState(state, _unused, url) {
        this.state = state;
        window.location = new URL(url);
      },
    },
  });
  runInNewContext(bootstrap, { window, URL, URLSearchParams, Event });
  return window;
}

function hashChange(window, href) {
  window.location = new URL(href);
  const event = new Event('hashchange');
  Object.defineProperty(event, 'newURL', { value: href });
  window.dispatchEvent(event);
}

describe('share launch before analytics', () => {
  it('captures the share link in memory and cleans the URL before any third-party script', () => {
    const href = 'https://editor.example/subpath/?utm_source=docs#wm=v1.private-payload';
    const window = runBootstrap(href);
    expect(window.__wmInitialShareUrl).toBe(href);
    expect(window.location.href).toBe('https://editor.example/subpath/?utm_source=docs');
    expect(window.history.state).toEqual({ existing: true });
    expect(html.indexOf(bootstrap)).toBeLessThan(html.indexOf('www.googletagmanager.com'));
    expect(html.indexOf(bootstrap)).toBeLessThan(html.indexOf('/src/main.jsx'));
  });

  it.each(['https://editor.example/', 'https://editor.example/#about'])('preserves unrelated navigation: %s', (href) => {
    const window = runBootstrap(href);
    expect(window.location.href).toBe(href);
    expect(window.__wmInitialShareUrl).toBeUndefined();
  });

  it('also removes malformed and empty share fragments before analytics', () => {
    for (const hash of ['#wm=', '#wm=v1.bad&wm=v1.other']) {
      const window = runBootstrap(`https://editor.example/${hash}`);
      expect(window.location.hash).toBe('');
      expect(window.__wmInitialShareUrl).toBe(`https://editor.example/${hash}`);
    }
  });

  it('cleans links arriving in an existing tab before later history listeners see them', () => {
    const window = runBootstrap('https://editor.example/');
    const historyObserver = vi.fn();
    const received = vi.fn((event) => {
      expect(event.detail).toBeUndefined();
      expect(window.location.hash).toBe('');
      expect(window.__wmInitialShareUrl).toBe('https://editor.example/#wm=v1.private-payload');
    });
    window.addEventListener('hashchange', historyObserver);
    window.addEventListener('popstate', historyObserver);
    window.addEventListener('wiremark:share-link', received);
    hashChange(window, 'https://editor.example/#wm=v1.private-payload');
    expect(received).toHaveBeenCalledTimes(1);
    expect(historyObserver).not.toHaveBeenCalled();
  });

  it('suppresses the original raw hashchange following a consumed popstate', () => {
    const window = runBootstrap('https://editor.example/');
    const received = vi.fn();
    const observer = vi.fn();
    window.addEventListener('wiremark:share-link', received);
    window.addEventListener('popstate', observer);
    window.addEventListener('hashchange', observer);
    const href = 'https://editor.example/#wm=v1.private-payload';
    window.location = new URL(href);
    window.dispatchEvent(new Event('popstate'));
    const hashEvent = new Event('hashchange');
    Object.defineProperty(hashEvent, 'newURL', { value: href });
    window.dispatchEvent(hashEvent);
    expect(window.location.hash).toBe('');
    expect(received).toHaveBeenCalledTimes(1);
    expect(observer).not.toHaveBeenCalled();
  });

  it('leaves unrelated hash navigation available to other listeners', () => {
    const window = runBootstrap('https://editor.example/');
    const observer = vi.fn();
    window.addEventListener('hashchange', observer);
    hashChange(window, 'https://editor.example/#about');
    expect(observer).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('#about');
  });
});
