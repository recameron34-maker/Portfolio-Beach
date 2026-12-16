/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript run by node with no build; the types are in sign-in-library.d.mts */
/**
 * The bundle checks for Microsoft's sign-in library (decision 0034, slice A4; CLAUDE.md rule 13).
 * The library is loaded with import() by the live page alone (src/app/signin-microsoft.ts), so no
 * file of the preview's bundle may hold it, and in any other build it may not sit in the first
 * chunk: the entry and the chunks the entry imports statically, which load before anything else.
 * build-preview.mjs runs both checks on what the bundler made; src/app/signin-microsoft.bundle.test.ts
 * proves that the markers are the library's own and that the first chunk is read right.
 */

/**
 * Text the library's code carries at run time and nothing of this app's own code does: the name
 * the library gives itself on its requests to Microsoft, and the names of its two packages, which
 * its logger is built with.
 */
export const SIGN_IN_LIBRARY_MARKERS = [
  'msal.js.browser',
  '@azure/msal-browser',
  '@azure/msal-common',
];

/** Whether a file's text holds the library. */
export function holdsSignInLibrary(text) {
  return SIGN_IN_LIBRARY_MARKERS.some((marker) => text.includes(marker));
}

/**
 * The files of a build's first chunk, by Vite's manifest: each entry's file and the files of the
 * chunks it imports statically, followed through their own static imports. A chunk imported with
 * import() is not followed: it loads when the code asks for it, not before.
 */
export function firstChunkFiles(manifest) {
  const files = new Set();
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (chunk === undefined) throw new Error(`the manifest names a chunk it does not hold: ${key}`);
    files.add(chunk.file);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  for (const [key, chunk] of Object.entries(manifest)) if (chunk.isEntry === true) visit(key);
  return [...files].sort();
}
