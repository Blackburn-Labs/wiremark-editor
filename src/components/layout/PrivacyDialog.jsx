// @ts-check
/**
 * PrivacyDialog -- "Privacy & Data". A plain-language summary of how the app
 * handles user data: wireframe content stays on the user's device (it lives only
 * in memory while editing and in the .wiremark files they choose to save), the
 * app is an open-source, backend-less, offline PWA, exports are generated
 * locally, the only analytics is privacy-first Aptabase (no cookies, no IP,
 * no personal data, never any wireframe content), and crash reports go to Sentry
 * with identity/IP collection off and document content scrubbed (see
 * utils/monitoring.js -- keep this copy in sync with it), and online fonts are
 * downloaded only from the font service the user picks (utils/fontLoader.js). A
 * footer button links out to
 * `ISSUES_URL` for reporting an issue or privacy concern. Fully controlled via
 * `open` + `onClose`.
 */
import PropTypes from 'prop-types';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Stack from '@mui/material/Stack';
import SecurityIcon from '@mui/icons-material/Security';
import BugReportIcon from '@mui/icons-material/BugReport';

import ExternalLink from '../common/ExternalLink.jsx';
import {
  SOURCE_URL,
  APTABASE_PRIVACY_URL,
  SENTRY_PRIVACY_URL,
  ISSUES_URL,
} from '../../config/externalLinks.js';

export default function PrivacyDialog({ open, onClose }) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" aria-labelledby="privacy-dialog-title">
      <DialogTitle id="privacy-dialog-title">
        <Stack direction="row" spacing={1.5} alignItems="center">
          <SecurityIcon color="primary" />
          <span>Privacy &amp; Data</span>
        </Stack>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography>
            <strong>Your documents stay on your device.</strong> While you are
            editing, your document lives only in this app&apos;s memory. It is
            not uploaded or written to your browser&apos;s storage. You can save a{' '}
            <code>.wiremark</code> file to your own machine
            (or wherever you keep your files).
          </Typography>

          <Typography>
            Share links contain a compressed copy of your document. Anyone with
            the link can read and edit that copy. The document is kept in the URL
            fragment, which is not sent in the request to our server. Incoming
            share links are removed from the address bar before analytics loads;
            links opened in this tab are also kept out of analytics/history events.
            Refreshing afterwards starts a new document; save a file or keep the
            share link if you want to return to it.
          </Typography>

          <Typography>
            Wiremark Editor is a fully open-source, client-side app with no
            backend and no account -- there is no server to send your work to. It
            works offline and can be installed as a Progressive Web App. You can{' '}
            <ExternalLink href={SOURCE_URL}>view the source on GitHub</ExternalLink>.
          </Typography>

          <Typography>
            Exports (SVG, PNG, and PDF) are generated entirely in your browser.
            Your wireframe is never uploaded to any third-party service. (If you
            choose to use online fonts, they are downloaded from the font service
            you pick. That service sees your IP address and follows its own privacy
            policy, not this one.)
          </Typography>

          <Typography>
            We use{' '}
            <ExternalLink href={APTABASE_PRIVACY_URL}>Aptabase</ExternalLink>, a
            privacy-first analytics service, to collect anonymous usage metadata
            (such as which features are used and how often). Aptabase uses no cookies,
            collects no IP address, and stores no personal data -- and we never send
            any of your document's content.
          </Typography>

          <Typography>
            If the editor hits an unexpected error, it sends a crash report to{' '}
            <ExternalLink href={SENTRY_PRIVACY_URL}>Sentry</ExternalLink> so we can
            fix it. Reports contain only technical details: the error type, where in
            the app&apos;s code it happened, your browser and operating system, and
            the app version. If offline support fails to start, reports also include
            basic browser state (such as online status and whether the app is embedded)
            and the status and content type from a separate check of the app&apos;s
            service-worker script. That check sends no cookies or referrer and does
            not read the response body. Reports never include your document&apos;s content or file
            names, and reporting is configured not to collect your IP address or any
            information that identifies you.
          </Typography>

          <Typography>
            The only things kept in your browser between sessions are your
            light/dark theme preference and, if you use online fonts, your chosen
            font service and the fonts you downloaded.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between' }}>
        <Button
          component="a"
          href={ISSUES_URL}
          target="_blank"
          rel="noopener noreferrer"
          startIcon={<BugReportIcon />}
        >
          Report an Issue or Privacy Concern
        </Button>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

PrivacyDialog.propTypes = {
  /** Whether the dialog is open. */
  open: PropTypes.bool.isRequired,
  /** Called when the dialog requests close. */
  onClose: PropTypes.func.isRequired,
};
