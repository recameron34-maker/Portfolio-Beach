/**
 * Offers bytes, or a text, as a file download with no server behind it: a Blob behind an object
 * URL on an anchor that carries the file's name and is clicked, then removed. The one place the
 * app starts a download; the URL is released once the click has been handed to the browser.
 *
 * The page cannot tell whether the browser kept the file: a frame sandboxed without
 * `allow-downloads` drops the click and says nothing (decision 0031, the reading for slice S8),
 * so a caller words its result as a download that was started, never as one that arrived.
 */
export function downloadBytes(
  fileName: string,
  content: Uint8Array | string,
  mediaType: string,
): void {
  // The bytes are handed over as they are; the cast is for the typed-array generics alone.
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type: mediaType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** "Download started: 2025-q2-gross-v1.xlsx": the page started it and cannot see whether the browser kept it. */
export function downloadStartedWords(fileName: string): string {
  return `Download started: ${fileName}`;
}
