import type { QueryClient } from '@tanstack/react-query';
import { WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { describeActionError } from '../../app/mutations.js';
import { downloadBytes } from '../../lib/download.js';
import { everyRecordQuery } from './api.js';
import { lowerFirst, sentence } from './book.js';

/*
 * The records as a workbook, handed to the browser as a file: blank, for a team to fill in, or
 * with everything on record. The writer is loaded with the first one that somebody asks for.
 */

const write = async (
  fileName: string,
  records: Partial<Record<BookKind, readonly BookRecord[]>>,
): Promise<void> => {
  const { bookWorkbook } = await import('./workbook.js');
  downloadBytes(fileName, bookWorkbook(records), WORKBOOK_MEDIA_TYPE);
};

/** One sheet for each kind of record, with its headings and nothing under them. */
export async function downloadBlank(): Promise<string> {
  const fileName = 'blank-workbook.xlsx';
  await write(fileName, {});
  return fileName;
}

/** Today by the clock of the person's own machine, as a file name has it: Swedish writes it so. */
const today = (): string => new Date().toLocaleDateString('sv-SE');

/**
 * Everything on record, asked for again when it is wanted. A workbook that is missing a kind would
 * look like all there is, so when one cannot be loaded none is made.
 */
export async function downloadEverything(
  queryClient: QueryClient,
): Promise<{ fileName: string; records: number }> {
  const kinds = await Promise.all(
    BOOK_KIND_ORDER.map(async (kind): Promise<[BookKind, BookRecord[]]> => {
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
  await write(fileName, Object.fromEntries(kinds));
  return { fileName, records: kinds.reduce((sum, [, records]) => sum + records.length, 0) };
}
