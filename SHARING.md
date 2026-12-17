# Share links

Use **File > Share link... > Copy link** to share the current wireframe. Opening
that link loads an editable copy, with no account, backend, or upload. Later edits
do not change an existing link; create a new link to share the updated version.

Links use this format:

```text
https://editor.wiremark.dev/#wm=v1.<payload>
```

`v1` encodes the source verbatim as UTF-8, compresses it with **gzip**, then
encodes the compressed bytes as **Base64URL without padding** (`-` and `_`, not
`+` and `/`). Indentation, comments, Unicode, and line endings are preserved.
The prefix identifies the encoding version so published links can keep working
when new formats are introduced. A URL-encoded plain source or ordinary Base64
string is not a v1 payload.

The fragment is not sent in HTTP requests. On arrival, the app captures it in
memory and removes it from the address bar before analytics scripts load.
Share fragments arriving in an already-open tab are also consumed before
analytics/history listeners receive them; the app uses a content-free event.
Sentry error, span, and log scrubbers redact embedded share URLs as a backstop.
Refreshing the cleaned URL starts a new document (the browser warns about
unsaved changes where supported). Keep the original share link,
create a new one, or save a `.wiremark` file to return to the document. Anyone
with the link can read its contents; compression is not encryption.

## Generate links for docs and social posts

From this repository, with Node 22+:

```sh
node scripts/share-link.mjs path/to/example.wiremark
```

An optional second argument selects another editor deployment (including a
sub-path):

```sh
node scripts/share-link.mjs path/to/example.wiremark https://editor.wiremark.dev/
```

The script prints the full link. It uses the same codec as the editor, so docs,
social examples, and the Share dialog produce compatible links. In JavaScript,
`src/utils/shareLinks.js` exports `createShareUrl(source, editorUrl)`.

## Limits and failure behavior

The app caps the full generated URL at 8,000 characters and the uncompressed
source at 100,000 UTF-8 bytes. These are application limits; a particular social
platform or link service may accept less. For a large wireframe, share the
`.wiremark` file instead.

Decoding also enforces the uncompressed byte limit while reading the stream.
Invalid, truncated, oversized, and unsupported-version links show a dismissible
notice and leave the current document intact. Incomplete Wiremark source still
opens for editing, with the usual editor diagnostics. Browsers without native
`CompressionStream` / `DecompressionStream` support show a message instead of
crashing. No compression dependency is bundled.

A share link never overwrites unsaved work. If the current document is dirty, or
changes while decoding is in progress, the import is refused with a notice. Save
first, or open the link in a new tab to edit a separate copy. Links open directly
when the current document is clean. Superseded and unmounted loads cannot commit.
