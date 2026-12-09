import type { InflateRaw } from '@pb/xlsx';

/*
 * Inflating in the browser, through the platform's DecompressionStream: what the workbook reader
 * (@pb/xlsx) needs wherever the app reads a workbook's bytes on the page. The static preview's
 * PDF inflater is built on the same helper (preview/inflate.ts).
 */

/** The bytes of a view as a plain ArrayBuffer-backed chunk, which a stream accepts (a view over a shared buffer is copied first). */
function chunkOf(data: Uint8Array): BufferSource {
  return data.buffer instanceof ArrayBuffer
    ? (data as Uint8Array<ArrayBuffer>)
    : new Uint8Array(data);
}

/** Inflates one chunk through the platform's DecompressionStream of the format given, refusing output past the cap through `onCap`. */
export async function inflateThrough(
  format: CompressionFormat,
  data: Uint8Array,
  maxOutputBytes: number,
  onCap: () => Error,
): Promise<Uint8Array> {
  const chunk = chunkOf(data);
  const source = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(chunk);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream(format)).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxOutputBytes) {
      await reader.cancel();
      throw onCap();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const piece of chunks) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}

/**
 * The browser inflater for `readWorkbook` (@pb/xlsx): raw deflate through the platform's
 * DecompressionStream('deflate-raw'), as the package README shows, with the one guard the Node
 * inflater gets from zlib's maxOutputLength: an entry that inflates past the size the archive
 * declares is refused while it is still being read, so a small upload cannot fill memory.
 */
export const browserInflateRaw: InflateRaw = (data, uncompressedSize) =>
  inflateThrough(
    'deflate-raw',
    data,
    uncompressedSize,
    () => new Error('The entry inflates past the size the archive declares'),
  );
