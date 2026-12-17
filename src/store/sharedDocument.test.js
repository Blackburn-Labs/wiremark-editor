// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import document, { applyEdit, loadDocument, markSaved, STARTER_SOURCE } from './documentSlice.js';
import ui, { selectElement, setHoveredElement } from './uiSlice.js';
import { loadSharedDocument, watchSharedDocuments, SHARE_UNSAVED_CHANGES, SHARE_DOCUMENT_CHANGED } from './sharedDocument.js';
import { createShareUrl } from '../utils/shareLinks.js';
import { clearHandle, hasActiveHandle, openWiremarkFile } from '../utils/fileIo.js';

let store;
beforeEach(() => {
  clearHandle();
  store = configureStore({ reducer: { document, ui } });
});
afterEach(() => {
  clearHandle();
  vi.unstubAllGlobals();
});

describe('loadSharedDocument', () => {
  it('loads a clean untitled copy and clears history and stale selection', async () => {
    store.dispatch(loadDocument({ source: 'old', fileName: 'old.wiremark' }));
    store.dispatch(applyEdit('temporary edit'));
    store.dispatch(applyEdit('old')); // Clean again, with history to clear.
    store.dispatch(selectElement('0.1'));
    store.dispatch(setHoveredElement('0.2'));
    const text = 'Wireframe\n  Typography "Shared"\n';
    const result = await loadSharedDocument(await createShareUrl(text, 'https://editor.example/'), store);
    expect(result.shareError).toBeNull();
    expect(store.getState().document).toMatchObject({
      source: text, savedSource: text, fileName: null, hasHandle: false, past: [], future: [],
    });
    expect(store.getState().ui.selectedElementId).toBeNull();
    expect(store.getState().ui.hoveredElementId).toBeNull();
  });

  it('does not retain a file handle for the imported copy', async () => {
    vi.stubGlobal('showSaveFilePicker', vi.fn());
    vi.stubGlobal('showOpenFilePicker', async () => [{
      name: 'private.wiremark',
      getFile: async () => ({ name: 'private.wiremark', text: async () => 'old' }),
    }]);
    await openWiremarkFile();
    expect(hasActiveHandle()).toBe(true);
    await loadSharedDocument(await createShareUrl('shared', 'https://editor.example/'), store);
    expect(hasActiveHandle()).toBe(false);
    expect(store.getState().document.hasHandle).toBe(false);
  });

  it('imports empty and syntactically incomplete source for editing', async () => {
    for (const text of ['', 'Wireframe\n  Typography "unfinished']) {
      expect(await loadSharedDocument(await createShareUrl(text, 'https://editor.example/'), store)).toEqual({ shareError: null });
      expect(store.getState().document.source).toBe(text);
    }
  });

  it('leaves an ordinary launch untouched', async () => {
    const before = store.getState();
    expect(await loadSharedDocument('https://editor.example/#about', store)).toEqual({ shareError: null });
    expect(store.getState()).toBe(before);
    expect(store.getState().document.source).toBe(STARTER_SOURCE);
  });

  it('keeps the current document intact on bad input and returns a safe visible error', async () => {
    const before = store.getState();
    const result = await loadSharedDocument('https://editor.example/#wm=v1.private-content', store);
    expect(result.shareError).toBe('This share link is invalid or incomplete.');
    expect(store.getState()).toBe(before);
  });
});


describe('protecting the current document', () => {
  it('never replaces unsaved edits, history, selection or the active file handle', async () => {
    vi.stubGlobal('showSaveFilePicker', vi.fn());
    vi.stubGlobal('showOpenFilePicker', async () => [{
      getFile: async () => ({ name: 'original.wiremark', text: async () => 'original' }),
    }]);
    await openWiremarkFile();
    store.dispatch(loadDocument({ source: 'original', fileName: 'original.wiremark' }));
    store.dispatch(applyEdit('unsaved work'));
    store.dispatch(selectElement('0.1'));
    const before = store.getState();
    const url = await createShareUrl('shared', 'https://editor.example/');
    expect(await loadSharedDocument(url, store)).toEqual({ shareError: SHARE_UNSAVED_CHANGES });
    expect(store.getState()).toBe(before);
    expect(hasActiveHandle()).toBe(true);
  });

  it('checks for unsaved edits made while decompression is pending', async () => {
    const url = await createShareUrl('shared', 'https://editor.example/');
    const pending = loadSharedDocument(url, store);
    store.dispatch(applyEdit('new typing'));
    const before = store.getState();
    expect(await pending).toEqual({ shareError: SHARE_UNSAVED_CHANGES });
    expect(store.getState()).toBe(before);
  });

  it('also preserves a different clean document opened while decoding', async () => {
    const url = await createShareUrl('shared', 'https://editor.example/');
    const pending = loadSharedDocument(url, store);
    store.dispatch(loadDocument({ source: 'newly opened', fileName: 'new.wiremark' }));
    const before = store.getState();
    expect(await pending).toEqual({ shareError: SHARE_DOCUMENT_CHANGED });
    expect(store.getState()).toBe(before);
  });

  it('does not commit an obsolete or disposed request', async () => {
    const url = await createShareUrl('shared', 'https://editor.example/');
    const before = store.getState();
    expect(await loadSharedDocument(url, store, () => false)).toEqual({ shareError: null });
    expect(store.getState()).toBe(before);
  });
});

function makeTarget() {
  return Object.assign(new EventTarget(), { __wmInitialShareUrl: undefined });
}

function sendLink(target, url) {
  target.__wmInitialShareUrl = url;
  target.dispatchEvent(new Event('wiremark:share-link'));
}

describe('links arriving in an existing tab', () => {
  it('loads a clean tab and clears the temporary URL after consumption', async () => {
    const target = makeTarget();
    const url = await createShareUrl('shared', 'https://editor.example/');
    let dispose;
    const notice = new Promise((resolve) => { dispose = watchSharedDocuments(target, store, resolve); });
    sendLink(target, url);
    expect(await notice).toBeNull();
    expect(store.getState().document.source).toBe('shared');
    expect(target.__wmInitialShareUrl).toBeUndefined();
    dispose();
  });

  it('shows a notice and keeps unsaved work when a link arrives', async () => {
    const target = makeTarget();
    store.dispatch(applyEdit('unsaved work'));
    const before = store.getState();
    const url = await createShareUrl('shared', 'https://editor.example/');
    let dispose;
    const notice = new Promise((resolve) => { dispose = watchSharedDocuments(target, store, resolve); });
    sendLink(target, url);
    expect(await notice).toBe(SHARE_UNSAVED_CHANGES);
    expect(store.getState()).toBe(before);
    dispose();
  });

  it('only commits the newest of two consecutive links', async () => {
    const target = makeTarget();
    const first = await createShareUrl('first', 'https://editor.example/');
    const second = await createShareUrl('second', 'https://editor.example/');
    const onNotice = vi.fn();
    let finish;
    const notice = new Promise((resolve) => { finish = resolve; });
    const dispose = watchSharedDocuments(target, store, (message) => { onNotice(message); finish(); });
    sendLink(target, first);
    sendLink(target, second);
    await notice;
    expect(store.getState().document.source).toBe('second');
    expect(onNotice).toHaveBeenCalledExactlyOnceWith(null);
    dispose();
  });

  it('preserves a queued link across effect cleanup/remount without a stale commit', async () => {
    const target = makeTarget();
    target.__wmInitialShareUrl = await createShareUrl('queued', 'https://editor.example/');
    const staleNotice = vi.fn();
    const before = store.getState();
    watchSharedDocuments(target, store, staleNotice)();
    expect(store.getState()).toBe(before);
    let dispose;
    const notice = new Promise((resolve) => { dispose = watchSharedDocuments(target, store, resolve); });
    expect(await notice).toBeNull();
    expect(store.getState().document.source).toBe('queued');
    expect(staleNotice).not.toHaveBeenCalled();
    dispose();
  });

  it('warns before leaving only while there are unsaved changes and cleans up', () => {
    const target = makeTarget();
    const dispose = watchSharedDocuments(target, store, vi.fn());
    const wouldLeave = () => target.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(wouldLeave()).toBe(true);
    store.dispatch(applyEdit('unsaved'));
    expect(wouldLeave()).toBe(false);
    store.dispatch(markSaved({ fileName: 'saved.wiremark' }));
    expect(wouldLeave()).toBe(true);
    store.dispatch(applyEdit('more edits'));
    expect(wouldLeave()).toBe(false);
    dispose();
    expect(wouldLeave()).toBe(true);
  });
});
