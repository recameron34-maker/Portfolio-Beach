import { PdfError } from '@pb/pdf';
import type { Inflate } from '@pb/pdf';
import { inflateThrough } from '../lib/inflate.js';

/**
 * The browser inflater for `readPdf` (@pb/pdf): a FlateDecode stream is zlib-wrapped deflate
 * (RFC 1950), which the platform's DecompressionStream('deflate') reads, with the cap the Node
 * inflater gets from zlib's maxOutputLength: output past `maxOutputBytes` is refused while the
 * stream is still being read (PdfError too_large), so a small bundled file cannot fill memory.
 * A stream the platform cannot decode is a corrupt one, as the Node inflater reports it.
 */
export const browserInflate: Inflate = async (data, maxOutputBytes) => {
  try {
    return await inflateThrough(
      'deflate',
      data,
      maxOutputBytes,
      () => new PdfError('a stream inflates past the limit', 'too_large'),
    );
  } catch (error) {
    if (error instanceof PdfError) throw error;
    throw new PdfError('a FlateDecode stream could not be inflated', 'corrupt', { cause: error });
  }
};

/** The bytes of a base64 text, as an upload body carries a workbook; throws on text that is not base64. */
export function bytesOfBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
