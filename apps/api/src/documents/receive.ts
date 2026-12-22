import { createHash } from 'node:crypto';
import { documentFileEnding } from '@pb/contracts';
import type { DocumentFileEnding } from '@pb/contracts';
import { WorkbookError } from '@pb/xlsx';
import { ProblemError } from '../common/problem.js';
import { officeFileOf } from './office.js';
import type { OfficeKind } from './office.js';

/*
 * A file a person adds, checked before anything of it is kept (SEC-10.3): its kind is on the list
 * by the ending of its name and by what it holds, and a file with a macro is not kept. How large
 * it may be is said by the body's shape (fileBase64). What is refused says what to do instead, and
 * never quotes the file.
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

/** Whether a file is a PDF by what it holds. */
export const looksLikePdf = (bytes: Uint8Array): boolean =>
  Buffer.from(bytes.subarray(0, PDF_HEADER_WINDOW)).includes('%PDF-', 0, 'latin1');

const isText = (bytes: Uint8Array): boolean =>
  UTF_16.some((mark) => startsWith(bytes, mark)) || !bytes.subarray(0, TEXT_SAMPLE).includes(0);

const LOCKED =
  'This file is locked with a password or saved in an older format. Save it without a password in the current format and add it again.';
const DAMAGED =
  'This file is damaged and cannot be opened. Ask the sender for it again, or save it again and add it.';
const SAVE_AS: Readonly<Record<OfficeKind, string>> = {
  docx: 'a Word document (.docx)',
  pptx: 'a PowerPoint presentation (.pptx)',
  xlsx: 'an Excel workbook (.xlsx)',
};

/** Why the content of a file is not kept under a name that ends so, or null when it is. */
async function problemWith(ending: DocumentFileEnding, bytes: Uint8Array): Promise<string | null> {
  const isOther = `The name of this file ends in .${ending}, but its content is something else. Save it again as a .${ending} file and add it.`;
  if (startsWith(bytes, OLD_OFFICE)) return LOCKED;
  if (ending === 'pdf') return looksLikePdf(bytes) ? null : isOther;
  if (ending === 'csv') return isText(bytes) ? null : isOther;
  if (!startsWith(bytes, ZIP)) return isOther;
  try {
    const { kind, macros } = await officeFileOf(bytes);
    if (macros)
      return `This file holds macros, and a file with macros is not kept. Save it as ${SAVE_AS[ending]} without them and add it again.`;
    return kind === ending ? null : isOther;
  } catch (error) {
    if (!(error instanceof WorkbookError)) throw error;
    return error.code === 'encrypted' ? LOCKED : DAMAGED;
  }
}

const refused = (path: string, message: string): ProblemError =>
  new ProblemError(400, 'validation', message, [{ path, message }]);

export async function receivedFile(sent: {
  fileName: string;
  contentBase64: string;
}): Promise<ReceivedFile> {
  // A name that comes with its folders is the last part of them.
  const name = (sent.fileName.split(/[\\/]/).at(-1) ?? '').trim();
  const ending = documentFileEnding(name);
  if (ending === null)
    throw refused('fileName', 'Add a PDF, an Excel, Word or PowerPoint file, or a CSV file.');
  const bytes = new Uint8Array(Buffer.from(sent.contentBase64, 'base64'));
  const problem = await problemWith(ending, bytes);
  if (problem !== null) throw refused('contentBase64', problem);
  return {
    name,
    ending,
    bytes,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
  };
}
