import ShareDialog from './ShareDialog.jsx';
import { STARTER_SOURCE } from '../../store/documentSlice.js';

export default {
  title: 'Layout/ShareDialog',
  component: ShareDialog,
  args: { open: true, source: STARTER_SOURCE, onClose: () => {} },
};

export const Default = {};
export const EmptyDocument = { args: { source: '' } };
export const TooLarge = { args: { source: 'x'.repeat(100_001) } };
