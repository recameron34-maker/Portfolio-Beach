import type { QueryClient } from '@tanstack/react-query';
import { WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { BookFile, BookKind, BookRecord, MissingGap } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { describeActionError } from '../../app/mutations.js';
import { taxonomyQuery } from '../../app/queries.js';
import { today } from '../../lib/day.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { everyRecordQuery } from './api.js';
import { count, lowerFirst, sentence } from './book.js';
import { gapRows } from './gaps.js';
import type { TotalsNow } from './totals.js';

/*
 * The records as a workbook, handed to the browser as a file: blank, for a team to fill in, with
 * everything on record, or with a row for each that lacks something, and the control totals of a
 * file. The writer is loaded with the first one that somebody asks for.
 */

/** The workbook to fill in, with the lists as they stand on record (decision 0041, D23). */
export async function downloadBlank(queryClient: QueryClient): Promise<string> {
  const [taxonomy, { entryWorkbook }, { ENTRY_WORKBOOK_NAME }] = await Promise.all([
    queryClient.fetchQuery(taxonomyQuery),
    import('./entry-workbook.js'),
    import('./entry-words.js'),
  ]);
  downloadBytes(ENTRY_WORKBOOK_NAME, entryWorkbook(taxonomy), WORKBOOK_MEDIA_TYPE);
  return `${downloadStartedWords(ENTRY_WORKBOOK_NAME)}.`;
}

/** The page a team hands to its own assistant together with that workbook. */
export async function downloadInstructions(): Promise<string> {
  const { INSTRUCTIONS_NAME, instructions } = await import('./entry-words.js');
  downloadBytes(INSTRUCTIONS_NAME, instructions(), 'text/markdown;charset=utf-8');
  return `${downloadStartedWords(INSTRUCTIONS_NAME)}.`;
}

/**
 * Everything on record, asked for again when it is wanted. A workbook that is missing a kind would
 * look like all there is, so when one cannot be loaded none is made.
 */
export async function downloadEverything(queryClient: QueryClient): Promise<string> {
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
  const { bookWorkbook } = await import('./workbook.js');
  const records: Partial<Record<BookKind, BookRecord[]>> = Object.fromEntries(kinds);
  downloadBytes(fileName, bookWorkbook(records), WORKBOOK_MEDIA_TYPE);
  const all = kinds.reduce((sum, [, records]) => sum + records.length, 0);
  return `${downloadStartedWords(fileName)}, ${count(all)} ${all === 1 ? 'record' : 'records'}.`;
}

/** The records of a list, on the sheet of their kind: added under Add files, they read back in. */
export async function downloadRecords(
  kind: BookKind,
  records: readonly Pick<BookRecord, 'values'>[],
): Promise<string> {
  const { plural } = BOOK_KIND_SPECS[kind];
  const fileName = `${plural.toLowerCase().replaceAll(' ', '-')}-${today()}.xlsx`;
  const { kindWorkbook } = await import('./workbook.js');
  downloadBytes(fileName, kindWorkbook(kind, records), WORKBOOK_MEDIA_TYPE);
  return `${downloadStartedWords(fileName)}, ${count(records.length)} ${records.length === 1 ? 'row' : 'rows'}.`;
}

/** What is missing, a row for each record that closes a gap, to fill in and add under Add files. */
export async function downloadGaps(gaps: readonly MissingGap[]): Promise<string> {
  const fileName = `what-is-missing-${today()}.xlsx`;
  const rows = gapRows(gaps);
  const { gapWorkbook } = await import('./workbook.js');
  downloadBytes(fileName, gapWorkbook(rows), WORKBOOK_MEDIA_TYPE);
  return `${downloadStartedWords(fileName)}, ${count(rows.length)} ${rows.length === 1 ? 'row' : 'rows'} to fill in.`;
}

/** The control totals of a file taken in, and what they are held against (decision 0041, D23). */
export async function downloadTotals(
  { fileName }: Pick<BookFile, 'fileName'>,
  about: string,
  now: TotalsNow,
): Promise<string> {
  const { totalsWorkbook } = await import('./totals-workbook.js');
  // "control-totals-holdings.xlsx" of "holdings.csv", for they stand side by side in a folder.
  const own = `control-totals-${fileName.replace(/\.[^.]*$/, '')}.xlsx`;
  downloadBytes(own, totalsWorkbook(fileName, about, now), WORKBOOK_MEDIA_TYPE);
  return `${downloadStartedWords(own)}.`;
}
