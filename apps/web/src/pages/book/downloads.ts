import type { QueryClient } from '@tanstack/react-query';
import { WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { BookKind, BookRecord, MissingGap } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { describeActionError } from '../../app/mutations.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { everyRecordQuery } from './api.js';
import { count, lowerFirst, sentence } from './book.js';
import { gapRows } from './gaps.js';

/*
 * The records as a workbook, handed to the browser as a file: blank, for a team to fill in, with
 * everything on record, or with a row for each that lacks something. The writer is loaded with the
 * first one that somebody asks for.
 */

const write = async (
  fileName: string,
  records: Partial<Record<BookKind, readonly BookRecord[]>>,
  kinds?: readonly BookKind[],
): Promise<void> => {
  const { bookWorkbook } = await import('./workbook.js');
  downloadBytes(fileName, bookWorkbook(records, kinds), WORKBOOK_MEDIA_TYPE);
};

/** One sheet for each kind of record, with its headings and nothing under them. */
export async function downloadBlank(): Promise<string> {
  const fileName = 'blank-workbook.xlsx';
  await write(fileName, {});
  return `${downloadStartedWords(fileName)}.`;
}

/** Today by the clock of the person's own machine, as a file name has it: Swedish writes it so. */
const today = (): string => new Date().toLocaleDateString('sv-SE');

/**
 * Everything on record of the kinds the person reads, asked for again when it is wanted. A workbook
 * that is missing a kind would look like all there is, so when one cannot be loaded none is made;
 * a kind they do not read has no sheet, which an empty one would say is empty.
 */
export async function downloadEverything(
  queryClient: QueryClient,
  read: readonly BookKind[],
): Promise<string> {
  const kinds = await Promise.all(
    read.map(async (kind): Promise<[BookKind, BookRecord[]]> => {
      try {
        return [kind, await queryClient.fetchQuery(everyRecordQuery(kind))];
      } catch (error) {
        const which = lowerFirst(BOOK_KIND_SPECS[kind].plural);
        throw new Error(
          `the ${which} could not be loaded. ${sentence(describeActionError(error))}`,
          { cause: error },
        );
      }
    }),
  );
  const fileName = `all-records-${today()}.xlsx`;
  await write(fileName, Object.fromEntries(kinds), read);
  const all = kinds.reduce((sum, [, records]) => sum + records.length, 0);
  return `${downloadStartedWords(fileName)}, ${count(all)} ${all === 1 ? 'record' : 'records'}.`;
}

/** What is missing, a row for each record that closes a gap, to fill in and add under Add files. */
export async function downloadGaps(gaps: readonly MissingGap[]): Promise<string> {
  const fileName = `what-is-missing-${today()}.xlsx`;
  const rows = gapRows(gaps);
  const { gapWorkbook } = await import('./workbook.js');
  downloadBytes(fileName, gapWorkbook(rows), WORKBOOK_MEDIA_TYPE);
  return `${downloadStartedWords(fileName)}, ${count(rows.length)} ${rows.length === 1 ? 'row' : 'rows'} to fill in.`;
}
