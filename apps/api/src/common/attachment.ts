import { StreamableFile } from '@nestjs/common';

/** A file as a route sends it. */
export interface KeptFile {
  fileName: string;
  mediaType: string;
  bytes: Uint8Array;
}

/** What encodeURIComponent leaves as it is although a header may not carry it (RFC 8187). */
const encoded = (name: string): string =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * The name a browser saves the file under (RFC 6266). A name of plain letters is sent as it is;
 * any other is sent in full beside a plain one, so nothing in it can end the header early.
 */
function disposition(fileName: string): string {
  const plain = fileName.replace(/[^ -~]|["%\\]/g, '_');
  const named = `attachment; filename="${plain}"`;
  return plain === fileName ? named : `${named}; filename*=UTF-8''${encoded(fileName)}`;
}

/** The bytes of a file as an attachment, under the name the file carries. */
export function attachment(file: KeptFile): StreamableFile {
  return new StreamableFile(file.bytes, {
    type: file.mediaType,
    disposition: disposition(file.fileName),
    length: file.bytes.length,
  });
}
