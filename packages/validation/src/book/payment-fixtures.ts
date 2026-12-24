import type { BookSheetChoice } from '@pb/contracts';
import { drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';

/*
 * What the tests of the lists of payments share: a list written as lines, and what the reader
 * makes of it in as few words as a person would use.
 */

/** What stands on a record beside its figures: whose they are, and the currency of the book. */
const BESIDE = new Set(['company', 'fund', 'vehicle', 'client', 'currency', 'name', 'sponsor']);

export interface ListRead {
  /** What its rows are read as; null when nothing of it is read. */
  as: string | null;
  /** The figures and days of each record: "2026-03-20 contribution 27500000.00 fee 137500.00". */
  rows: string[];
  /** The same with the names, for lists where they matter. */
  names: string[];
  /** The fields that are asked once for the sheet. */
  asked: string[];
  /** The rows under the headings that are no record, each with its reason. */
  left: string[];
  /** All that is said of the sheet and its columns. */
  said: string;
  /** What of it is a warning, and no mere note. */
  warned: string;
}

/** Reads one sheet, by default one whose name and file say nothing and of which nobody chose anything. */
export function readList(
  lines: string,
  name = 'Sheet1',
  file = 'Book.xlsx',
  chosen?: Omit<BookSheetChoice, 'sheet'>,
): ListRead {
  const choices = chosen === undefined ? [] : [{ sheet: name, ...chosen }];
  const reading = readSheets(drawnSheet(name, `\n${lines.trim()}\n`), choices, file);
  const sheet = sheetOf(reading);
  const isTop = (line: string): boolean => /: It (?:stands over the table|is empty)/.test(line);
  return {
    as: sheet.use ? sheet.kind : null,
    rows: reading.rows.map(({ values }) =>
      Object.entries(values)
        .filter(([key, value]) => typeof value === 'string' && !BESIDE.has(key) && key !== 'note')
        .sort(([a], [b]) => Number(b === 'date') - Number(a === 'date'))
        .map(([key, value]) =>
          key === 'date' ? String(value) : `${key} ${String(value).replace(/^\w+_type\./, '')}`,
        )
        .join(' '),
    ),
    names: reading.rows.map(({ values }) =>
      ['company', 'fund', 'vehicle', 'client'].flatMap((key) => values[key] ?? []).join(' / '),
    ),
    asked: sheet.needs.map(({ field }) => field),
    left: skippedLines(sheet).filter((line) => !isTop(line)),
    said: sheet.findings.map(({ message }) => message).join('\n'),
    warned: sheet.findings
      .filter(({ severity }) => severity === 'warning')
      .map(({ message }) => message)
      .join('\n'),
  };
}
