import { expect } from 'vitest';
import { everything } from '@pb/contracts';
import type { Everything } from '@pb/contracts';
import { RECORDS } from '../exports/everything.js';
import type { Harness } from './harness.js';

/*
 * "Everything, for your own models" (decision 0041, D31) as the tests take it: the answer the page
 * writes its file from, sheet by sheet, each value under the name of its column.
 */

/** The file of a person as of a day. */
export const takeEverything = async (h: Harness, who: string, asOf: string): Promise<Everything> =>
  everything.parse(
    (
      await h
        .http()
        .post('/api/v1/exports/everything')
        .set('authorization', h.as(who))
        .send({ asOf, reason: 'The model of the quarter' })
        .expect(201)
    ).body,
  );

export type SheetRow = Readonly<Record<string, string | null>>;
/** The rows of a sheet, each value under the name of its column. */
export function rowsOf(file: Everything, name: string): SheetRow[] {
  const sheet = file.sheets.find((s) => s.name === name);
  if (sheet === undefined) throw new Error(`no sheet ${name}`);
  return sheet.lines.map((line) => {
    expect(line).toHaveLength(sheet.columns.length);
    return Object.fromEntries(sheet.columns.map((column, i) => [column.name, line[i] ?? null]));
  });
}

/** The names of the sheets that are worked out, which stand before those of the records. */
export const workedOutIn = (file: Everything): string[] =>
  file.sheets.slice(0, -RECORDS.length).map(({ name }) => name);
