import type { QueryClient } from '@tanstack/react-query';
import { LISTS, WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { BookFile, BookKind, BookRecord, ExportCommand, MissingData } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import type { FileFacts } from '@pb/report-engine';
import { describeActionError } from '../../app/mutations.js';
import { taxonomyQuery } from '../../app/queries.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { fileNameOf, recordExport } from '../../lib/take-away.js';
import { everyRecordQuery } from './api.js';
import { count, lowerFirst, sentence } from './book.js';
import type { MadeFile } from './DownloadButton.js';
import { gapRows } from './gaps.js';
import type { GapRow } from './gaps.js';
import type { TotalsNow } from './totals.js';

/*
 * The records as a workbook, handed to the browser as a file: blank, for a team to fill in, with
 * everything on record, or with a row for each that lacks something, and the control totals of a
 * file. The writer is loaded with the first one that somebody asks for. One that holds something of
 * the book goes on the audit trail before it is made and says on its first sheet what it is, as
 * every file of a list does (decision 0041, D31).
 */

/** A file that holds nothing of the book: there is nothing to read for it, and nothing to tell. */
const ofNoRecord = (make: () => Promise<string>): MadeFile<null> => ({
  read: () => Promise.resolve(null),
  make,
});

/** The workbook to fill in, with the lists as they stand on record (decision 0041, D23). */
export const blankWorkbook = (queryClient: QueryClient): MadeFile<null> =>
  ofNoRecord(async () => {
    const [taxonomy, { entryWorkbook }, { ENTRY_WORKBOOK_NAME }] = await Promise.all([
      queryClient.fetchQuery(taxonomyQuery),
      import('./entry-workbook.js'),
      import('./entry-words.js'),
    ]);
    downloadBytes(ENTRY_WORKBOOK_NAME, entryWorkbook(taxonomy), WORKBOOK_MEDIA_TYPE);
    return `${downloadStartedWords(ENTRY_WORKBOOK_NAME)}.`;
  });

/** The page a team hands to its own assistant together with that workbook. */
export const entryInstructions = ofNoRecord(async () => {
  const { INSTRUCTIONS_NAME, instructions } = await import('./entry-words.js');
  downloadBytes(INSTRUCTIONS_NAME, instructions(), 'text/markdown;charset=utf-8');
  return `${downloadStartedWords(INSTRUCTIONS_NAME)}.`;
});

/** Says that the rows are taken away, and answers what the first sheet says of them. */
async function facts(
  taken: ExportCommand & { list: 'book' | 'gaps' | 'file.totals' },
  about: Pick<FileFacts, 'what' | 'asOf' | 'record'>,
): Promise<FileFacts> {
  const { list, rows, reason } = taken;
  const made = await recordExport({
    ...taken,
    ...(reason === undefined ? {} : { reason }),
  });
  return { title: LISTS[list].title, ...about, rows, reason, made };
}

type Everything = readonly (readonly [BookKind, readonly BookRecord[]])[];

/**
 * Everything on record of the kinds the person reads, asked for again when it is wanted. A workbook
 * that is missing a kind would look like all there is, so when one cannot be loaded none is made;
 * a kind they do not read has no sheet, which an empty one would say is empty.
 */
export const everythingOnRecord = (
  queryClient: QueryClient,
  read: readonly BookKind[],
): MadeFile<Everything> => ({
  read: () =>
    Promise.all(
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
    ),
  make: async (kinds, reason) => {
    const rows = kinds.reduce((sum, [, records]) => sum + records.length, 0);
    const about = await facts(
      { list: 'book', rows, reason },
      {
        what: 'Every record you may see, a sheet for each kind. Changed or added to, it reads back in under Add files.',
      },
    );
    const fileName = fileNameOf('all records', about.made);
    const { bookWorkbook } = await import('./workbook.js');
    downloadBytes(
      fileName,
      bookWorkbook(Object.fromEntries(kinds), about, read),
      WORKBOOK_MEDIA_TYPE,
    );
    return `${downloadStartedWords(fileName)}, ${count(rows)} ${rows === 1 ? 'record' : 'records'}.`;
  },
});

/** What is missing, a row for each record that closes a gap, to fill in and add under Add files. */
export const whatIsMissing = ({
  asOf,
  gaps,
}: Pick<MissingData, 'asOf' | 'gaps'>): MadeFile<GapRow[]> => ({
  read: () => Promise.resolve(gapRows(gaps)),
  make: async (rows, reason) => {
    const about = await facts(
      { list: 'gaps', rows: rows.length, reason },
      {
        what: 'A row for each record that lacks something. Fill in the empty cells, then add the file under Add files.',
        asOf,
      },
    );
    const fileName = fileNameOf(LISTS.gaps.title, about.made);
    const { gapWorkbook } = await import('./workbook.js');
    downloadBytes(fileName, gapWorkbook(rows, about), WORKBOOK_MEDIA_TYPE);
    return `${downloadStartedWords(fileName)}, ${count(rows.length)} ${rows.length === 1 ? 'row' : 'rows'} to fill in.`;
  },
});

/** The control totals of a file taken in, and what they are held against (decision 0041, D23). */
export const controlTotals = (
  { id, fileName }: Pick<BookFile, 'id' | 'fileName'>,
  about: string,
  now: TotalsNow,
): MadeFile<null> => ({
  read: () => Promise.resolve(null),
  make: async (_nothing, reason) => {
    const { totalLines, totalsWorkbook } = await import('./totals-workbook.js');
    const told = await facts(
      { list: 'file.totals', record: id, rows: totalLines(now), reason },
      {
        what: `Each amount of the file added up, and what it was held against. ${about}`,
        record: fileName,
      },
    );
    // "control-totals-holdings.xlsx" of "holdings.csv", for they stand side by side in a folder.
    const own = `control-totals-${fileName.replace(/\.[^.]*$/, '')}.xlsx`;
    downloadBytes(own, totalsWorkbook(fileName, now, told), WORKBOOK_MEDIA_TYPE);
    return `${downloadStartedWords(own)}.`;
  },
});
