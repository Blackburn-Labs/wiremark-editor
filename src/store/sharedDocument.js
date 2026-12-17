// @ts-check
/** Shared documents use the existing loadDocument action after a safety check. */
import { readShareUrl } from '../utils/shareLinks.js';
import { clearHandle } from '../utils/fileIo.js';
import { loadDocument, selectIsDirty } from './documentSlice.js';
import { clearSelection, setHoveredElement } from './uiSlice.js';

export const SHARE_UNSAVED_CHANGES = 'Save your unsaved changes before opening this share link, or open it in a new tab.';
export const SHARE_DOCUMENT_CHANGED = 'The document changed while the share link was opening. Please open the link again.';

/**
 * @typedef {object} ShareStore
 * @property {(action: any) => any} dispatch
 * @property {() => import('./documentSlice.js').RootSlice} getState
 * @property {(listener: () => void) => (() => void)} subscribe
 */

/**
 * Decode before replacing anything. Even a clean document must not be replaced
 * if it changed while decoding (for example, another file was opened/saved).
 * Source is loaded verbatim, including incomplete Wiremark, for normal editing.
 * @param {string} url
 * @param {ShareStore} store
 * @param {() => boolean} [isCurrent] false when a later request superseded this one
 * @returns {Promise<{ shareError: string|null }>}
 */
export async function loadSharedDocument(url, store, isCurrent = () => true) {
  const originalDocument = store.getState().document;
  let source;
  try {
    source = await readShareUrl(url);
  } catch (error) {
    return { shareError: error instanceof Error ? error.message : 'This share link could not be opened.' };
  }
  if (source === null || !isCurrent()) return { shareError: null };
  if (selectIsDirty(store.getState())) return { shareError: SHARE_UNSAVED_CHANGES };
  if (store.getState().document !== originalDocument) return { shareError: SHARE_DOCUMENT_CHANGED };

  clearHandle();
  store.dispatch(loadDocument({ source }));
  store.dispatch(clearSelection());
  store.dispatch(setHoveredElement(null));
  return { shareError: null };
}

/**
 * Handle a share link pasted into an already-open tab. index.html cleans its
 * fragment before dispatching this content-free event. Attach the browser's
 * unload warning only while dirty, and read current state before every commit.
 * @param {Window & { __wmInitialShareUrl?: string }} target
 * @param {ShareStore} store
 * @param {(message: string|null) => void} onNotice
 * @returns {() => void}
 */
export function watchSharedDocuments(target, store, onNotice) {
  let generation = 0;
  let disposed = false;
  let guardingUnload = false;
  /** @param {BeforeUnloadEvent} event */
  const beforeUnload = (event) => {
    if (!selectIsDirty(store.getState())) return;
    event.preventDefault();
    event.returnValue = 'Unsaved changes';
  };
  const syncUnloadGuard = () => {
    const dirty = selectIsDirty(store.getState());
    if (dirty === guardingUnload) return;
    guardingUnload = dirty;
    if (dirty) target.addEventListener('beforeunload', beforeUnload);
    else target.removeEventListener('beforeunload', beforeUnload);
  };
  const receive = async () => {
    const url = target.__wmInitialShareUrl;
    if (!url) return;
    const current = ++generation;
    const isCurrent = () => !disposed && current === generation;
    const result = await loadSharedDocument(url, store, isCurrent);
    if (isCurrent()) {
      if (target.__wmInitialShareUrl === url) delete target.__wmInitialShareUrl;
      onNotice(result.shareError);
    }
  };
  const unsubscribe = store.subscribe(syncUnloadGuard);
  syncUnloadGuard();
  target.addEventListener('wiremark:share-link', receive);
  // Handles a link arriving between router initialization and screen mount.
  receive();
  return () => {
    disposed = true;
    unsubscribe();
    target.removeEventListener('beforeunload', beforeUnload);
    target.removeEventListener('wiremark:share-link', receive);
  };
}
