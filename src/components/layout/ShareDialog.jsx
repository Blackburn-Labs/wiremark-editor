// @ts-check
/** Share a snapshot. Generate before Copy is clicked to preserve user activation. */
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import { createShareUrl } from '../../utils/shareLinks.js';

export default function ShareDialog({ open, source, onClose }) {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [copyNotice, setCopyNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLink('');
    setError('');
    setCopyNotice('');
    createShareUrl(source, window.location.href).then(
      (url) => { if (!cancelled) setLink(url); },
      (err) => { if (!cancelled) setError(err.message || 'Could not create a share link.'); },
    );
    return () => { cancelled = true; };
  }, [open, source]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopyNotice('Link copied.');
    } catch {
      setCopyNotice('Select the link above and copy it with your browser or keyboard.');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="share-dialog-title">
      <DialogTitle id="share-dialog-title">Share wireframe</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>
            Anyone with this link can open and edit a copy. Later edits will not update the link.
          </Typography>
          {error ? <Alert severity="warning">{error}</Alert> : (
            <TextField
              label="Share link"
              value={link}
              fullWidth
              onFocus={(event) => event.target.select()}
              slotProps={{ htmlInput: { readOnly: true } }}
              helperText={link ? 'The link contains your wireframe. Share it only with people you choose.' : 'Creating link...'}
            />
          )}
          {copyNotice && <Typography role="status" variant="body2">{copyNotice}</Typography>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="inherit">Close</Button>
        <Button onClick={handleCopy} variant="contained" disabled={!link}>Copy link</Button>
      </DialogActions>
    </Dialog>
  );
}

ShareDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  source: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
};
