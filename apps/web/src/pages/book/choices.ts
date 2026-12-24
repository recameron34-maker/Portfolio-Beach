import type {
  BookChoices,
  BookKind,
  BookParty,
  BookPointed,
  BookScale,
  BookSheet,
  BookSheetChoice,
} from '@pb/contracts';
import { bookField, fieldsFromPage } from '@pb/validation';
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

/** What was said of a sheet without what was pointed at for one of its fields. */
function withoutPointed({ pointed, ...said }: BookSheetChoice, field: string): BookSheetChoice {
  const others = (pointed ?? []).filter((one) => one.field !== field);
  return others.length === 0 ? said : { ...said, pointed: others };
}

export const saySheetUsed = (choices: BookChoices, sheet: SheetNow, use: boolean): BookChoices =>
  withSheet(choices, sheet, (said) => ({ ...said, use }));

/** Whether the person said that a sheet is read, or left out; undefined when they said neither. */
export const saidUse = (choices: BookChoices, sheet: string): boolean | undefined =>
  choices.sheets?.find((one) => one.sheet === sheet)?.use;

/** Says the same of several sheets: the accounts of a paper have its kind and its currency in common. */
export const sayOfEach = <T extends SheetNow>(
  choices: BookChoices,
  sheets: readonly T[],
  change: (choices: BookChoices, sheet: T) => BookChoices,
): BookChoices => sheets.reduce((now, sheet) => change(now, sheet), choices);

/** Takes back everything said about a sheet: it is read as the reader reads it itself. */
export const forgetSheet = (choices: BookChoices, sheet: string): BookChoices => ({
  ...choices,
  sheets: (choices.sheets ?? []).filter((one) => one.sheet !== sheet),
});

/**
 * What the rows of a sheet are. What was said about its columns was said of another kind, whose
 * fields are not this one's, so it goes; a fact that holds for both kinds stays, whether it was
 * typed or pointed at, and so does how the sheet is written and what its words mean.
 */
export const saySheetKind = (choices: BookChoices, sheet: SheetNow, kind: BookKind): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const { columns: _columns, fixed, pointed, ...rest } = said;
    const given = new Set(fieldsFromPage(kind).map(({ key }) => key));
    const onPage = (pointed ?? []).filter(({ field }) => given.has(field));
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
      ...(onPage.length === 0 ? {} : { pointed: onPage }),
    };
  });

export const sayHeaderRow = (choices: BookChoices, sheet: SheetNow, row: number): BookChoices =>
  withSheet(choices, sheet, (said) => ({ ...said, headerRow: row }));

export const sayScale = (choices: BookChoices, sheet: SheetNow, scale: BookScale): BookChoices =>
  withSheet(choices, sheet, (said) => ({ ...said, scale }));

/**
 * The field a column holds, or null to leave the column out. One field has one column: the column
 * that held the field until now is left out, and the page shows both changes. Only `together`
 * leaves it, for figures of a paper that are added up. What was pointed at for the field gives way.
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
    const own = field === null ? said : withoutPointed(said, field);
    return {
      ...own,
      columns: {
        ...own.columns,
        ...(before === undefined || before.pointed === true ? {} : { [before.letter]: null }),
        [letter]: field,
      },
    };
  });

/**
 * A fact that holds for every row of a sheet; null takes it back. Given, it stands in the place of
 * what was pointed at for its field.
 */
export const sayFact = (
  choices: BookChoices,
  sheet: SheetNow,
  field: string,
  value: string | null,
): BookChoices =>
  withSheet(choices, sheet, (said) => {
    const { fixed, ...rest } = value === null ? said : withoutPointed(said, field);
    const facts = Object.entries(fixed ?? {}).filter(([key]) => key !== field);
    if (value !== null) facts.push([field, value]);
    return facts.length === 0 ? rest : { ...rest, fixed: Object.fromEntries(facts) };
  });

/**
 * What a person gave a field from a page of the paper (decision 0041, D41): the place they pointed
 * at, or what they typed with that page in sight. It stands in the place of what was typed or
 * pointed at for the field before.
 */
export const sayPointed = (
  choices: BookChoices,
  sheet: SheetNow,
  pointed: BookPointed,
): BookChoices =>
  withSheet(sayFact(choices, sheet, pointed.field, null), sheet, (said) => {
    const others = withoutPointed(said, pointed.field);
    return { ...others, pointed: [...(others.pointed ?? []), pointed] };
  });

/** Takes back what was given a field from a page: what the reader found itself stands again. */
export const takePointedBack = (
  choices: BookChoices,
  sheet: SheetNow,
  field: string,
): BookChoices => withSheet(choices, sheet, (said) => withoutPointed(said, field));

/** Leaves out every figure of a paper that the reader has for a field: nothing goes to it. */
export const leaveFieldOut = (choices: BookChoices, sheet: SheetNow, field: string): BookChoices =>
  sheet.columns
    .filter((column) => column.field === field && column.pointed !== true)
    .reduce((said, { letter }) => sayColumn(said, sheet, letter, null), choices);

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

/** What was said about a fact of a sheet, or null when nothing was. */
export const saidFact = (choices: BookChoices, sheet: string, field: string): string | null =>
  choices.sheets?.find((one) => one.sheet === sheet)?.fixed?.[field] ?? null;

/** What the person gave a field from a page of the paper, or null when nothing was. */
export const saidPointed = (
  choices: BookChoices,
  sheet: string,
  field: string,
): BookPointed | null =>
  choices.sheets?.find((one) => one.sheet === sheet)?.pointed?.find((one) => one.field === field) ??
  null;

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
