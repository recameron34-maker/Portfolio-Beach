import type { QueryClient } from '@tanstack/react-query';
import { LISTS, WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { BookKind, BookRecord, MissingData } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import type { FileFacts } from '@pb/report-engine';
import { describeActionError } from '../../app/mutations.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { fileNameOf, recordExport } from '../../lib/take-away.js';
import { everyRecordQuery } from './api.js';
import { count, lowerFirst, sentence } from './book.js';
import { gapRows } from './gaps.js';
import type { GapRow } from './gaps.js';

/*
 * The records as a workbook, handed to the browser as a file: blank, for a team to fill in, with
 * everything on record, or with a row for each that lacks something. The writer is loaded with the
 * first one that somebody asks for. One that holds records goes on the audit trail before it is
 * made and says on its first sheet what it is, as every file of a list does (decision 0041, D31).
 */

/** One sheet for each kind of record, with its headings and nothing under them. */
export const blankWorkbook = {
  read: (): Promise<null> => Promise.resolve(null),
  make: async (): Promise<string> => {
    const fileName = 'blank-workbook.xlsx';
    const { bookWorkbook } = await import('./workbook.js');
    downloadBytes(fileName, bookWorkbook({}), WORKBOOK_MEDIA_TYPE);
    return `${downloadStartedWords(fileName)}.`;
  },
};

/** Says that the rows are taken away, and answers what the first sheet says of them. */
async function facts(
  list: 'book' | 'gaps',
  about: Pick<FileFacts, 'what' | 'asOf'>,
  rows: number,
  reason: string | undefined,
): Promise<FileFacts> {
  const made = await recordExport({ list, rows, ...(reason === undefined ? {} : { reason }) });
  return { title: LISTS[list].title, ...about, rows, reason, made };
}

type Everything = readonly (readonly [BookKind, readonly BookRecord[]])[];

/**
 * Everything on record, asked for again when it is wanted. A workbook that is missing a kind would
 * look like all there is, so when one cannot be loaded none is made.
 */
export const everythingOnRecord = (
  queryClient: QueryClient,
): {
  read: () => Promise<Everything>;
  make: (kinds: Everything, reason: string | undefined) => Promise<string>;
} => ({
  read: () =>
    Promise.all(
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
    ),
  make: async (kinds, reason) => {
    const all = kinds.reduce((sum, [, records]) => sum + records.length, 0);
    const about = await facts(
      'book',
      {
        what: 'Every record you may see, a sheet for each kind. Changed or added to, it reads back in under Add files.',
      },
      all,
      reason,
    );
    const fileName = fileNameOf('all records', about.made);
    const { bookWorkbook } = await import('./workbook.js');
    downloadBytes(fileName, bookWorkbook(Object.fromEntries(kinds), about), WORKBOOK_MEDIA_TYPE);
    return `${downloadStartedWords(fileName)}, ${count(all)} ${all === 1 ? 'record' : 'records'}.`;
  },
});

/** What is missing, a row for each record that closes a gap, to fill in and add under Add files. */
export const whatIsMissing = ({
  asOf,
  gaps,
}: Pick<MissingData, 'asOf' | 'gaps'>): {
  read: () => Promise<GapRow[]>;
  make: (rows: GapRow[], reason: string | undefined) => Promise<string>;
} => ({
  read: () => Promise.resolve(gapRows(gaps)),
  make: async (rows, reason) => {
    const about = await facts(
      'gaps',
      {
        what: 'A row for each record that lacks something. Fill in the empty cells, then add the file under Add files.',
        asOf,
      },
      rows.length,
      reason,
    );
    const fileName = fileNameOf(LISTS.gaps.title, about.made);
    const { gapWorkbook } = await import('./workbook.js');
    downloadBytes(fileName, gapWorkbook(rows, about), WORKBOOK_MEDIA_TYPE);
    return `${downloadStartedWords(fileName)}, ${count(rows.length)} ${rows.length === 1 ? 'row' : 'rows'} to fill in.`;
  },
});
