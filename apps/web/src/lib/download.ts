import { PDF_MEDIA_TYPE } from '@pb/contracts';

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

/**
 * A new tab for a file that still has to be fetched, saying which one it waits for. It is asked
 * for in the click itself: a browser refuses a tab that a page asks for once an answer has come.
 * Null when it was refused all the same (a blocker, or a frame that may not open one). The tab
 * itself is called Document: a browser keeps the names of its tabs, and a file's name says whose
 * file it is (decision 0041 D45).
 */
export function tabFor(fileName: string): Window | null {
  const tab = window.open('', '_blank');
  if (tab === null) return null;
  // What the tab shows cannot reach back into the portal.
  tab.opener = null;
  tab.document.title = 'Document';
  tab.document.body.textContent = `Opening ${fileName}`;
  return tab;
}

/**
 * Shows a PDF in a tab of `tabFor`, with the browser's own reader, at a page of it when one is
 * given. Only a PDF: any other kind in a tab could be a page that runs as part of the portal. The
 * address is the portal page's memory and is let go with that page, not before: the reader's own
 * save button reads it again.
 */
export function showPdf(tab: Window, bytes: Uint8Array, page: number | null = null): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: PDF_MEDIA_TYPE }));
  tab.location.replace(page === null ? url : `${url}#page=${page}`);
}
