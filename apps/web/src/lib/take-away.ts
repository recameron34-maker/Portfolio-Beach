import { LISTS, WORKBOOK_MEDIA_TYPE, exportRecord } from '@pb/contracts';
import type { ExportCommand, ExportRecord } from '@pb/contracts';
import type { FileFacts } from '@pb/report-engine';
import { post } from '../app/mutations.js';
import { dayOf } from './day.js';
import { downloadBytes, downloadStartedWords } from './download.js';
import { plural } from './format.js';
import type { TableFile, TableRows } from './table-file.js';

/** Says that a list is taken away, before it is (SEC-5.5), and is told what the first sheet says. */
export const recordExport = (command: ExportCommand): Promise<ExportRecord> =>
  post('/api/v1/exports', exportRecord, command);

/** The record whose page a table is on: its id, and what it is called there. */
export interface TableRecord {
  id: string;
  name: string;
}
/** Where a table stands: on the page of which record, and among amounts in which currency. */
export interface TablePlace {
  record: TableRecord | null;
  currency: string;
}

const WHAT = 'The rows of this list, as the person who made the file may see them.';
const LONGEST_FILE_NAME = 80;
const asFileName = (words: string): string =>
  words
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .slice(0, LONGEST_FILE_NAME)
    .replaceAll(/^-|-$/g, '');

/** "deals-2025-06-30.xlsx": what it is and the day it was made where the person is. */
export const fileNameOf = (words: string, { at }: Pick<ExportRecord, 'at'>): string =>
  `${asFileName(words)}-${dayOf(at)}.xlsx`;

/** Makes the file of a table from its rows, hands it to the browser and says so. */
export async function takeAway(
  file: TableFile,
  rows: TableRows,
  { record, currency }: TablePlace,
  reason: string | undefined,
): Promise<string> {
  const title = file.title ?? LISTS[file.list].title;
  const count = rows.lines.length;
  const of = 'of' in LISTS[file.list] ? record : null;
  const made = await recordExport({
    list: file.list,
    filters: file.filters,
    rows: count,
    ...(of === null ? {} : { record: of.id }),
    ...(reason === undefined ? {} : { reason }),
  });
  return handOver(
    {
      title,
      what: WHAT,
      record: of?.name,
      narrowed: file.narrowed,
      asOf: file.asOf,
      currency,
      rows: count,
      reason,
      made,
    },
    rows,
    of?.name,
  );
}

/** Writes a workbook, hands it to the browser and says so. A file of one record has its name too. */
export async function handOver(facts: FileFacts, rows: TableRows, of?: string): Promise<string> {
  const { tableWorkbook } = await import('./table-workbook.js');
  const fileName = fileNameOf(of === undefined ? facts.title : `${facts.title} ${of}`, facts.made);
  downloadBytes(fileName, tableWorkbook(facts, rows), WORKBOOK_MEDIA_TYPE);
  return `${downloadStartedWords(fileName)}, ${plural(facts.rows, 'row')}.`;
}
