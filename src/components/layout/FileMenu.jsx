// @ts-check
/**
 * FileMenu -- the AppBar "File" menu (SPEC mockup): New, Open, Save, and an
 * Export submenu (SVG / PNG / PDF).
 *
 * - New and Open guard unsaved changes (`selectIsDirty`) via a ConfirmDialog
 *   before discarding the current document.
 * - Open uses `fileIo.openWiremarkFile()` then `loadDocument`.
 * - Save uses `fileIo.saveWiremarkFile()` then `markSaved`. The label is "Save"
 *   when the File System Access API is supported or a handle exists, else
 *   "Download" (it degrades to a download).
 * - Save As uses `fileIo.saveWiremarkFileAs()` (always prompts for a new
 *   name/location) then `markSaved`. It is shown only when the File System
 *   Access API is supported; without it, plain "Download" already covers the
 *   only possible behavior, so a second download-everything item would be noise.
 * - Document properties... opens the modal that writes the document-level
 *   `Font` / `Flow` lines (DocumentPropertiesDialog).
 * - Export renders the document via `exportFonts.renderForExport` (which embeds
 *   the document's online font for SVG/PNG, downloading it from the chosen
 *   source) then calls the matching `exporters.export*`. If the font can't be
 *   embedded, the export still goes ahead and a short notice says so. PDF uses
 *   the plain render: svg2pdf can't use embedded fonts.
 * - Global keyboard shortcuts (captured on `window`): Cmd/Ctrl+S = Save,
 *   Cmd/Ctrl+Shift+S = Save As, Cmd/Ctrl+O = Open. Calling `preventDefault()` on
 *   these is the whole point -- it stops the browser (and the installed PWA)
 *   from running its native "Save page as HTML" / "Open file" instead. They
 *   reuse the same guarded handlers as the menu, so Open still prompts on
 *   unsaved changes. FileMenu is always mounted, which is why the listener lives
 *   here rather than in the menu's open/close lifecycle.
 *
 * Controlled via `anchorEl` + `open` + `onClose`.
 */
import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Divider from '@mui/material/Divider';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import SaveIcon from '@mui/icons-material/Save';
import SaveAsIcon from '@mui/icons-material/SaveAs';
import DownloadIcon from '@mui/icons-material/Download';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import TuneIcon from '@mui/icons-material/Tune';
import ShareIcon from '@mui/icons-material/Share';
import Snackbar from '@mui/material/Snackbar';

import {
  selectSource,
  selectFileName,
  selectIsDirty,
  selectHasHandle,
  loadDocument,
  markSaved,
  newDocument,
} from '../../store/documentSlice.js';
import {
  openWiremarkFile,
  saveWiremarkFile,
  saveWiremarkFileAs,
  isFileSystemAccessSupported,
} from '../../utils/fileIo.js';
import { safeRender } from '../../utils/wmRender.js';
import { exportSvg, exportPng, exportPdf } from '../../utils/exporters.js';
import { renderForExport } from '../../utils/exportFonts.js';
import { selectFontSource } from '../../store/uiSlice.js';
import DocumentPropertiesDialog from '../../features/document/DocumentPropertiesDialog.jsx';
import { EVENTS } from '../../utils/analytics.js';
import useTrack from '../../hooks/useTrack.js';
import ConfirmDialog from '../common/ConfirmDialog.jsx';
import ShareDialog from './ShareDialog.jsx';

export default function FileMenu({ anchorEl, open, onClose }) {
  const dispatch = useDispatch();
  const track = useTrack();
  const source = useSelector(selectSource);
  const fileName = useSelector(selectFileName);
  const isDirty = useSelector(selectIsDirty);
  const hasHandle = useSelector(selectHasHandle);
  const fontSource = useSelector(selectFontSource);
  const [docPropsOpen, setDocPropsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState(/** @type {string|null} */ (null));

  const [exportAnchor, setExportAnchor] = useState(null);
  /** @type {['new'|'open'|null, import('react').Dispatch<*>]} */
  const [pendingAction, setPendingAction] = useState(null);

  // The render theme passed to safeRender: split/text export still renders.
  const renderTheme = 'light';

  const canSaveInPlace = isFileSystemAccessSupported() || hasHandle;
  const saveLabel = canSaveInPlace ? 'Save' : 'Download';
  // "Save As" only makes sense when the platform can prompt for a location;
  // otherwise it would be identical to the "Download" item above.
  const canSaveAs = isFileSystemAccessSupported();

  const closeAll = () => {
    setExportAnchor(null);
    if (onClose) onClose();
  };

  const doNew = () => {
    dispatch(newDocument());
    track(EVENTS.FILE_NEW);
  };

  const doOpen = async () => {
    const result = await openWiremarkFile();
    if (result) {
      dispatch(loadDocument({ source: result.source, fileName: result.name }));
      track(EVENTS.FILE_OPEN);
    }
  };

  const handleNew = () => {
    if (isDirty) {
      setPendingAction('new');
      if (onClose) onClose();
    } else {
      closeAll();
      doNew();
    }
  };

  const handleOpen = () => {
    if (isDirty) {
      setPendingAction('open');
      if (onClose) onClose();
    } else {
      closeAll();
      doOpen();
    }
  };

  const confirmGuarded = () => {
    const action = pendingAction;
    setPendingAction(null);
    if (action === 'new') doNew();
    else if (action === 'open') doOpen();
  };

  const handleSave = async () => {
    closeAll();
    const result = await saveWiremarkFile({ source, name: fileName });
    if (result) {
      dispatch(markSaved({ fileName: result.name }));
      track(EVENTS.FILE_SAVE, { mode: canSaveInPlace ? 'save' : 'download' });
    }
  };

  const handleSaveAs = async () => {
    closeAll();
    const result = await saveWiremarkFileAs({ source, name: fileName });
    // Only commit on a real write -- a cancelled picker returns usedHandle:false
    // and must leave the document untouched (still dirty, same name/handle).
    if (result && result.usedHandle) {
      dispatch(markSaved({ fileName: result.name }));
      track(EVENTS.FILE_SAVE, { mode: 'save_as' });
    }
  };

  /** @param {'svg'|'png'|'pdf'} kind */
  const handleExport = async (kind) => {
    closeAll();
    let svg;
    if (kind === 'pdf') {
      ({ svg } = safeRender(source, renderTheme));
    } else {
      const result = await renderForExport(source, { fontSource, theme: renderTheme });
      svg = result.svg;
      if (result.notice) setExportNotice(result.notice);
    }
    if (!svg) return;
    const base = (fileName && fileName.replace(/\.wiremark$/i, '')) || 'wireframe';
    if (kind === 'svg') exportSvg(svg, `${base}.svg`);
    else if (kind === 'png') await exportPng(svg, `${base}.png`);
    else if (kind === 'pdf') await exportPdf(svg, `${base}.pdf`);
    track(EVENTS.EXPORT, { format: kind });
  };

  // Latest handlers, read by the once-attached window listener below. FileMenu
  // re-renders on every keystroke (it subscribes to the source), so stashing the
  // current handlers in a ref lets us subscribe once instead of re-binding the
  // listener on each render.
  const shortcutsRef = useRef(/** @type {*} */ (null));
  shortcutsRef.current = { handleSave, handleSaveAs, handleOpen, canSaveAs };

  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      // Platform's primary modifier: Cmd on macOS, Ctrl elsewhere. Ignore Alt
      // and auto-repeat (holding the chord) so one press = one action.
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.repeat) return;
      const key = e.key.toLowerCase();
      const h = shortcutsRef.current;
      if (key === 's') {
        // The reason this whole feature exists: suppress the browser/PWA's
        // native "Save page as HTML" so Cmd/Ctrl+S saves the wiremark instead.
        e.preventDefault();
        if (e.shiftKey) {
          if (h.canSaveAs) h.handleSaveAs();
        } else {
          h.handleSave();
        }
      } else if (key === 'o' && !e.shiftKey) {
        e.preventDefault();
        h.handleOpen();
      }
    };
    // Capture phase: intercept before the editor (CodeMirror) sees the chord.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <>
      <Menu anchorEl={anchorEl} open={open} onClose={onClose}>
        <MenuItem onClick={handleNew}>
          <ListItemIcon>
            <NoteAddIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>New</ListItemText>
        </MenuItem>
        <MenuItem onClick={handleOpen}>
          <ListItemIcon>
            <FolderOpenIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Open</ListItemText>
        </MenuItem>
        <MenuItem onClick={handleSave}>
          <ListItemIcon>
            {canSaveInPlace ? <SaveIcon fontSize="small" /> : <DownloadIcon fontSize="small" />}
          </ListItemIcon>
          <ListItemText>{saveLabel}</ListItemText>
        </MenuItem>
        {canSaveAs && (
          <MenuItem onClick={handleSaveAs}>
            <ListItemIcon>
              <SaveAsIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Save As...</ListItemText>
          </MenuItem>
        )}
        <MenuItem onClick={() => { closeAll(); setShareOpen(true); }}>
          <ListItemIcon>
            <ShareIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Share link...</ListItemText>
        </MenuItem>
        <Divider />
        <MenuItem
          onClick={() => {
            closeAll();
            setDocPropsOpen(true);
          }}
        >
          <ListItemIcon>
            <TuneIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Document properties...</ListItemText>
        </MenuItem>
        <MenuItem
          onClick={(e) => setExportAnchor(e.currentTarget)}
          aria-haspopup="true"
        >
          <ListItemIcon>
            <FileDownloadIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Export</ListItemText>
          <ChevronRightIcon fontSize="small" sx={{ ml: 2, color: 'text.secondary' }} />
        </MenuItem>
      </Menu>

      <Menu
        anchorEl={exportAnchor}
        open={Boolean(exportAnchor)}
        onClose={() => setExportAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      >
        <MenuItem onClick={() => handleExport('svg')}>SVG</MenuItem>
        <MenuItem onClick={() => handleExport('png')}>PNG</MenuItem>
        <MenuItem onClick={() => handleExport('pdf')}>PDF</MenuItem>
      </Menu>

      <DocumentPropertiesDialog open={docPropsOpen} onClose={() => setDocPropsOpen(false)} />
      <ShareDialog open={shareOpen} source={source} onClose={() => setShareOpen(false)} />

      <Snackbar
        open={exportNotice !== null}
        autoHideDuration={8000}
        onClose={() => setExportNotice(null)}
        message={exportNotice}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        title="Discard unsaved changes?"
        message="You have unsaved changes that will be lost. Do you want to continue?"
        confirmLabel="Discard"
        cancelLabel="Cancel"
        onConfirm={confirmGuarded}
        onCancel={() => setPendingAction(null)}
      />
    </>
  );
}

FileMenu.propTypes = {
  /** The element the menu anchors to. */
  anchorEl: PropTypes.any,
  /** Whether the menu is open. */
  open: PropTypes.bool.isRequired,
  /** Called when the menu requests close. */
  onClose: PropTypes.func.isRequired,
};
