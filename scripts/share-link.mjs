#!/usr/bin/env node
// Generate links for docs/social posts without opening the editor (Node 22+).
import { readFile } from 'node:fs/promises';
import { createShareUrl } from '../src/utils/shareLinks.js';

const [file, baseUrl = 'https://editor.wiremark.dev/', ...extra] = process.argv.slice(2);
if (!file || extra.length) {
  console.error('Usage: node scripts/share-link.mjs <example.wiremark> [editor-url]');
  process.exitCode = 1;
} else {
  try {
    console.log(await createShareUrl(await readFile(file, 'utf8'), baseUrl));
  } catch {
    console.error('Could not create a share link. Check the file, editor URL, and document size.');
    process.exitCode = 1;
  }
}
