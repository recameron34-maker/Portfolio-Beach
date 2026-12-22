import { createHash } from 'node:crypto';
import { DOCUMENT_FILES } from '@pb/contracts';
import type { DocumentFileEnding } from '@pb/contracts';
import { ProblemError } from '../common/problem.js';

/*
 * A file a person adds, checked before anything of it is kept (SEC-10.3): its kind is on the list
 * by the ending of its name and by its first bytes. How large it may be is said by the body's
 * shape (fileBase64). What is refused says what to do instead, and never quotes the file.
 */

export interface ReceivedFile {
  /** The name as the person knows it, without a folder. */
  name: string;
  ending: DocumentFileEnding;
  bytes: Uint8Array;
  /** SHA-256 of the bytes, hex: the same content is the same document. */
  contentHash: string;
}

/** A PDF may have a little before its header (ISO 32000 section 7.5.2), and the reader allows it. */
const PDF_HEADER_WINDOW = 1024;
/** How much of a text file is looked at: a file that is no text shows it early. */
const TEXT_SAMPLE = 4096;

const ZIP = [0x50, 0x4b, 0x03, 0x04];
/** The container of the Office formats before 2007, which also holds a file locked by a password. */
const OLD_OFFICE = [0xd0, 0xcf, 0x11, 0xe0];
const UTF_16 = [
  [0xff, 0xfe],
  [0xfe, 0xff],
];

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  signature.every((byte, at) => bytes[at] === byte);

/** Whether the content is what the ending of the name says. */
const isWhatItSays: Record<DocumentFileEnding, (bytes: Uint8Array) => boolean> = {
  pdf: (bytes) => Buffer.from(bytes.subarray(0, PDF_HEADER_WINDOW)).includes('%PDF-', 0, 'latin1'),
  xlsx: (bytes) => startsWith(bytes, ZIP),
  docx: (bytes) => startsWith(bytes, ZIP),
  pptx: (bytes) => startsWith(bytes, ZIP),
  csv: (bytes) =>
    UTF_16.some((mark) => startsWith(bytes, mark)) || !bytes.subarray(0, TEXT_SAMPLE).includes(0),
};

/** The ending of a file's name in small letters, or null when files of that kind are not taken. */
export function fileEnding(name: string): DocumentFileEnding | null {
  const ending = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return Object.hasOwn(DOCUMENT_FILES, ending) ? (ending as DocumentFileEnding) : null;
}

const refused = (path: string, message: string): ProblemError =>
  new ProblemError(400, 'validation', message, [{ path, message }]);

export function receivedFile(sent: { fileName: string; contentBase64: string }): ReceivedFile {
  // A name that comes with its folders is the last part of them.
  const name = (sent.fileName.split(/[\\/]/).at(-1) ?? '').trim();
  const ending = fileEnding(name);
  if (ending === null)
    throw refused('fileName', 'Add a PDF, an Excel, Word or PowerPoint file, or a CSV file.');
  const bytes = new Uint8Array(Buffer.from(sent.contentBase64, 'base64'));
  if (!isWhatItSays[ending](bytes))
    throw refused(
      'contentBase64',
      startsWith(bytes, OLD_OFFICE)
        ? 'This file is locked with a password or saved in an older format. Save it without a password in the current format and add it again.'
        : `The name of this file ends in .${ending}, but its content is something else. Save it again as a .${ending} file and add it.`,
    );
  return {
    name,
    ending,
    bytes,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
  };
}
