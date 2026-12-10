/** The browser inflater for `readPdf`, where the app keeps it: the preview reads its bundled documents with it. */
export { browserInflate } from '../lib/inflate.js';

/** The bytes of a base64 text, as an upload body carries a workbook; throws on text that is not base64. */
export function bytesOfBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
