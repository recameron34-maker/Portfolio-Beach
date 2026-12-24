import type {
  BookChoices,
  BookKind,
  BookParty,
  BookRow,
  BookScale,
  BookSheet,
  BookSheetChoice,
} from '@pb/contracts';
import { bookField } from '@pb/validation';
import { answersTo, listAsked } from './answers.js';

/*
 * What a person says about a file, added to what they said before. Every function gives a new
 * answer and leaves the old one as it was, so the page knows when what it shows was read with
 * something older than what was said.
 */

type SheetNow = Pick<BookSheet, 'name' | 'use' | 'columns'>;

/** Adds to what was said about one sheet; the first thing said keeps the sheet read, or left out, as it is. */
function withSheet(
  choices: BookChoices,
  sheet: SheetNow,
  change: (said: BookSheetChoice) => BookSheetChoice,
): BookChoices {
  const said = choices.sheets?.find((one) => one.sheet === sheet.name);
  const next = change(said ?? { sheet: sheet.name, use: sheet.use });
  const others = (choices.sheets ?? []).filter((one) => one.sheet !== sheet.name);
  return { ...choices, sheets: [...others, next] };
}

export const saySheetUsed = (choices: BookChoices, sheet: SheetNow, use: boolean): BookChoices =>
  withSheet(choices, sheet, (said) => ({ ...said, use }));

/**
 * What the rows of a sheet are. What was said about its columns was said of another kind, whose
 * fields are not this one's, so it goes; a fact that holds for both kinds stays, and so does how
 * the sheet is written and what its words mean.
 */
export const saySheetKind = (choices: BookChoices, sheet: SheetNow, kind: BookKind): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const { columns: _columns, fixed, ...rest } = said;
    const kept = Object.entries(fixed ?? {}).filter(
      ([key]) =>
        bookField(kind, key) !== undefined ||
        answersTo(key) !== undefined ||
        listAsked(key) !== null,
    );
    return {
      ...rest,
      use: true,
      kind,
      ...(kept.length === 0 ? {} : { fixed: Object.fromEntries(kept) }),
    };
  });

export const sayHeaderRow = (choices: BookChoices, sheet: SheetNow, row: number): BookChoices =>
  withSheet(choices, sheet, (said) => ({ ...said, headerRow: row }));

export const sayScale = (choices: BookChoices, sheet: SheetNow, scale: BookScale): BookChoices =>
  withSheet(choices, sheet, (said) => ({ ...said, scale }));

/**
 * The field a column holds, or null to leave the column out. One field has one column: the column
 * that held the field until now is left out, and the page shows both changes. Only `together`
 * leaves it, for figures of a paper that are added up.
 */
export const sayColumn = (
  choices: BookChoices,
  sheet: SheetNow,
  letter: string,
  field: string | null,
  together = false,
): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const before =
      field === null || together
        ? undefined
        : sheet.columns.find((column) => column.field === field && column.letter !== letter);
    return {
      ...said,
      columns: {
        ...said.columns,
        ...(before === undefined ? {} : { [before.letter]: null }),
        [letter]: field,
      },
    };
  });

/** A fact that holds for every row of a sheet; null takes it back. */
export const sayFact = (
  choices: BookChoices,
  sheet: SheetNow,
  field: string,
  value: string | null,
): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const { fixed, ...rest } = said;
    const facts = Object.entries(fixed ?? {}).filter(([key]) => key !== field);
    if (value !== null) facts.push([field, value]);
    return facts.length === 0 ? rest : { ...rest, fixed: Object.fromEntries(facts) };
  });

export const sayRowLeftOut = (
  choices: BookChoices,
  sheet: SheetNow,
  row: number,
  leftOut: boolean,
): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const { leaveOut, ...rest } = said;
    const rows = (leaveOut ?? []).filter((one) => one !== row);
    if (leftOut) rows.push(row);
    return rows.length === 0 ? rest : { ...rest, leaveOut: rows };
  });

/** One row of the file, wherever it stands. */
export type Place = Pick<BookRow, 'sheet' | 'row'>;

/** Leaves many rows out at once, or takes them in again. */
export const sayRowsLeftOut = (
  choices: BookChoices,
  sheets: readonly SheetNow[],
  rows: readonly Place[],
  leftOut: boolean,
): BookChoices =>
  sheets.reduce((said, sheet) => {
    const own = new Set(rows.flatMap((one) => (one.sheet === sheet.name ? [one.row] : [])));
    if (own.size === 0) return said;
    return withSheet(said, sheet, ({ leaveOut, ...rest }) => {
      const now = (leaveOut ?? []).filter((row) => !own.has(row));
      if (leftOut) now.push(...own);
      return now.length === 0 ? rest : { ...rest, leaveOut: now };
    });
  }, choices);

/** The rows the person left out, over all sheets. */
export const rowsLeftOut = (choices: BookChoices): Place[] =>
  (choices.sheets ?? []).flatMap(({ sheet, leaveOut }) =>
    (leaveOut ?? []).map((row) => ({ sheet, row })),
  );

/** Takes the answer to a question back for one row of a sheet, or has it hold for that row again. */
export const sayExcept = (
  choices: BookChoices,
  sheet: SheetNow,
  question: string,
  row: number,
  isApart: boolean,
): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const { except, ...rest } = said;
    const { [question]: before = [], ...others } = except ?? {};
    const rows = before.filter((one) => one !== row);
    if (isApart) rows.push(row);
    const now = rows.length === 0 ? others : { ...others, [question]: rows };
    return Object.keys(now).length === 0 ? rest : { ...rest, except: now };
  });

/** The record a name means, or null for a new one. Said once, it holds for every row with the name. */
export function sayName(
  choices: BookChoices,
  party: BookParty,
  name: string,
  recordId: string | null,
): BookChoices {
  const others = (choices.names ?? []).filter((one) => one.party !== party || one.name !== name);
  return { ...choices, names: [...others, { party, name, recordId }] };
}

/** That a name is another name of the file, written in another way: what that one is, it is too. */
export function saySameAs(
  choices: BookChoices,
  party: BookParty,
  name: string,
  sameAs: string,
): BookChoices {
  const others = (choices.names ?? []).filter((one) => one.party !== party || one.name !== name);
  return { ...choices, names: [...others, { party, name, recordId: null, sameAs }] };
}

/** What was said about a fact of a sheet, or null when nothing was. */
export const saidFact = (choices: BookChoices, sheet: string, field: string): string | null =>
  choices.sheets?.find((one) => one.sheet === sheet)?.fixed?.[field] ?? null;

/** The column the person said holds a field, or null when they said none. */
export const saidColumn = (choices: BookChoices, sheet: string, field: string): string | null =>
  Object.entries(choices.sheets?.find((one) => one.sheet === sheet)?.columns ?? {}).find(
    ([, held]) => held === field,
  )?.[0] ?? null;

/** Whether the person said what a column holds, be it nothing. */
export const isColumnSaid = (choices: BookChoices, sheet: string, letter: string): boolean =>
  Object.hasOwn(choices.sheets?.find((one) => one.sheet === sheet)?.columns ?? {}, letter);

/** The kind of record the person said the rows of a sheet are. */
export const saidKind = (choices: BookChoices, sheet: string): BookKind | null =>
  choices.sheets?.find((one) => one.sheet === sheet)?.kind ?? null;

/** The other name of the file that a name was said to be, or null. */
export const saidSameAs = (choices: BookChoices, party: BookParty, name: string): string | null =>
  choices.names?.find((one) => one.party === party && one.name === name)?.sameAs ?? null;

/** What was said about a name: the record, null for a new one, or undefined when nothing was. */
export const saidName = (
  choices: BookChoices,
  party: BookParty,
  name: string,
): string | null | undefined =>
  choices.names?.find((one) => one.party === party && one.name === name)?.recordId;

/** Whether the answer to a question was taken back for one row of a sheet. */
export const isExcept = (
  choices: BookChoices,
  sheet: string,
  question: string,
  row: number,
): boolean =>
  choices.sheets?.find((one) => one.sheet === sheet)?.except?.[question]?.includes(row) === true;

export const isRowLeftOut = (choices: BookChoices, sheet: string, row: number): boolean =>
  choices.sheets?.find((one) => one.sheet === sheet)?.leaveOut?.includes(row) === true;
