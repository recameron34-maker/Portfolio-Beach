import type { BookKind, BookPlace, BookScale, BookSheetChoice } from '@pb/contracts';
import { bookField, inSentence, pageOfPlace, samePlace } from '@pb/validation';
import type { BookReadRow } from '@pb/validation';
import { openAs, papersOf, readEach } from './book.js';
import type { BookPaperInput, SheetInput } from './book.js';
import { labelsBeside, placesOfTyped } from './pointed.js';
import { labelWords, standsOn, wordsFor } from './remembered.js';
import type { RememberedLabel } from './remembered.js';
import { listed } from './say.js';
import { plainWords } from './words.js';

/*
 * Whether a label can be remembered, and what comes of it (decision 0041, D41). Both are asked of
 * papers whose figures a person has approved, and both are answered by reading those papers again,
 * the way they are read when they are added: nothing is remembered that would not have given the
 * figure that was pointed at, and nothing that would have given another figure than the approved one
 * on an older paper of the same manager.
 */

/** A row that was read from a paper and is in the book, as it was approved. */
export interface ApprovedRow {
  /** The sheet and the row of the file it was read as. */
  sheet: string;
  row: number;
  kind: BookKind;
  values: Readonly<Record<string, string>>;
  /** The page each value was read from; one that was typed without a page has none. */
  cells: Readonly<Record<string, string>>;
  /** Where on it each stands. */
  places: Readonly<Record<string, BookPlace>>;
  /** The unit the amounts of its paper were read in: the paper may not say it, and then a person did. */
  scale?: BookScale;
}

/** Why something a person gave by hand cannot be read by its label next time. */
export interface NotByLabel {
  why: string;
}

/**
 * The label a figure can be read by next time: the one beside it that, read as the words the lists
 * have for its field, gives this very figure and leaves every other approved figure as it was. Null
 * where the reader finds the figure by itself already.
 */
export function labelToRemember(
  input: BookPaperInput,
  row: ApprovedRow,
  field: string,
): RememberedLabel | NotByLabel | null {
  const [value, spec] = [row.values[field], bookField(row.kind, field)];
  const own = paperOfRow(input, row);
  const paperKind = own === null ? null : (openAs(own)?.reading.kind ?? null);
  if (value === undefined || spec === undefined || own === null || paperKind === null)
    return { why: READS_OTHERWISE };
  const before = rowOf(own, row);
  if (isSame(row.kind, field, before?.values[field], value) && !isAsked(before, field)) return null;
  const words = wordsFor(paperKind, field);
  if (words.length === 0)
    return { why: `No label is remembered for the ${inSentence(spec.label)}.` };
  const file = { file: input.paper, paperKind };
  const page = pageOfPlace(row.cells[field] ?? '');
  const place = row.places[field];
  const spots =
    page !== null && place !== undefined
      ? [{ page, place }]
      : placesOfTyped(file, { field: spec, value, page });
  if (spots.length === 0) return { why: NOT_ON_IT };
  const beside = spots.map((spot) => ({ ...spot, labels: labelsBeside(file, spot) }));
  const tries = beside.flatMap(({ labels, ...spot }) =>
    labels.flatMap((label) => words.map((readsAs) => ({ spot, label, readsAs }))),
  );
  if (tries.length === 0) return { why: NOTHING_BESIDE };
  for (const { spot, label, readsAs } of tries.slice(0, MOST_TRIES)) {
    const remembered = { paperKind, label, readsAs };
    const after = rowOf(withLabel(own, remembered), row);
    if (after !== null && isReadBy(after, before, { row, field, ...spot })) return remembered;
  }
  const said = listed([...new Set(tries.map(({ label }) => `"${label}"`))].slice(0, 2));
  return {
    why: `What stands beside it, ${said}, does not tell it from the other figures of the paper. It has to be given by hand again.`,
  };
}

/** A label is tried by reading its paper once more, and a long one takes its time. */
const MOST_TRIES = 12;
const NOT_ON_IT =
  'It does not stand on the paper as it was typed, so no words there say what it is.';
const NOTHING_BESIDE =
  'No words stand in its row, over its column or in front of it, so there is no label to remember.';
const READS_OTHERWISE = 'The paper is not read as the row that was approved any more.';

/** What a label would have done on a paper that is on record. */
export type Tried =
  /** It reads what a person had to give by hand, or changes nothing, or its words are not on it. */
  | { as: 'right' | 'same' | 'silent' }
  /** It would have given a figure where the row that was approved has none. */
  | { as: 'more'; field: string; page: number | null; read: string }
  /** It would have read another figure than the one that was approved, or none where it was read. */
  | { as: 'wrong'; field: string; page: number | null; approved: string; read: string | null };

/** A label tried on one file, by the rows of it that were approved. */
export function tryLabel(
  input: BookPaperInput,
  rows: readonly ApprovedRow[],
  label: RememberedLabel,
): Tried {
  if (!standsOn(input.paper, label)) return { as: 'silent' };
  let found: Tried = { as: 'same' };
  for (const row of rows) {
    const own = paperOfRow(input, row);
    if (own === null) continue;
    const [before, after] = [rowOf(own, row), rowOf(withLabel(own, label), row)];
    if (after === null) continue;
    for (const field of new Set([...Object.keys(row.values), ...Object.keys(after.values)])) {
      const [was, read] = [before?.values[field] ?? null, after.values[field] ?? null];
      const isSettled = isAsked(before, field) && !isAsked(after, field);
      if (read === was && !isSettled) continue;
      const approved = row.values[field];
      const page = pageOfPlace(after.cells[field] ?? row.cells[field] ?? '');
      if (approved === undefined) {
        if (read !== null && found.as === 'same') found = { as: 'more', field, page, read };
      } else if (isSame(row.kind, field, read, approved)) found = { as: 'right' };
      // What was read otherwise before, and is not read any more, was no figure to lose.
      else if (read !== null || isSame(row.kind, field, was, approved))
        return { as: 'wrong', field, page, approved, read };
    }
  }
  return found;
}

/* ---- One paper of a file, read again ---- */

/**
 * The paper a row was read from, asked for with what may have been said of it as a whole when it
 * was approved: its kind, whether it is a call or a distribution, and the unit of its amounts.
 */
function paperOfRow(input: BookPaperInput, row: ApprovedRow): SheetInput | null {
  const { sheet, kind, scale = '1' } = row;
  const { noticeType } = row.values;
  const said: Omit<BookSheetChoice, 'sheet' | 'use'> = {
    kind,
    ...(scale === '1' ? {} : { scale }),
    ...(noticeType === undefined ? {} : { fixed: { noticeType } }),
  };
  const papers = papersOf({ ...input, choices: { sheets: [{ sheet, use: true, ...said }] } });
  const named = papers.find(({ name }) => name === sheet);
  if (named !== undefined) return named;
  // The sheet of one of the accounts a paper gives: what is said of it is said of the paper too.
  const whole = papers.findLast(({ name }) => sheet.startsWith(`${name.slice(0, 90)}, `));
  return whole === undefined
    ? null
    : { ...whole, choice: { sheet: whole.name, use: false, ...said } };
}

/** The paper read again, for one row of it. */
const rowOf = (paper: SheetInput, { sheet, row }: ApprovedRow): BookReadRow | null =>
  readEach(paper)
    .papers.flatMap(({ rows }) => rows)
    .find((one) => one.sheet === sheet && one.row === row) ?? null;

/** The paper with one label more, in the place of what is remembered of the same words. */
function withLabel(paper: SheetInput, label: RememberedLabel): SheetInput {
  const key = labelWords(label.label);
  return {
    ...paper,
    remembered: (of) => [
      ...(paper.remembered?.(of) ?? []).filter(
        (one) => one.paperKind !== label.paperKind || labelWords(one.label) !== key,
      ),
      label,
    ],
  };
}

/** Whether a row that was read with a label has the figure a person gave, and no other changed for the worse. */
function isReadBy(
  after: BookReadRow,
  before: BookReadRow | null,
  {
    row: { kind, values },
    field,
    page,
    place,
  }: { row: ApprovedRow; field: string; page: number; place: BookPlace },
): boolean {
  const at = after.places?.[field];
  if (at === undefined || !samePlace(at, place)) return false;
  if (pageOfPlace(after.cells[field] ?? '') !== page) return false;
  if (!isSame(kind, field, after.values[field], values[field])) return false;
  const isKept = ([key, value]: [string, string]): boolean =>
    after.values[key] === before?.values[key] || isSame(kind, key, after.values[key], value);
  const others = Object.entries(values).filter(([key]) => key !== field);
  return others.every(isKept) && doubtsOf(after) <= doubtsOf(before);
}

/** Whether a person is asked about a field, though it has a value. */
const isAsked = (row: BookReadRow | null, field: string): boolean =>
  row?.findings.some((one) => one.field === field && one.severity !== 'note') === true;

/** How many questions a row waits for an answer to. */
const doubtsOf = (row: BookReadRow | null): number =>
  row?.findings.filter(({ severity }) => severity === 'error').length ?? Infinity;

/** Whether two values of a field are one: a name is, however it is written. */
function isSame(
  kind: BookKind,
  field: string,
  one: string | null | undefined,
  other: string | null | undefined,
): boolean {
  if (!one || !other) return false;
  if (one === other) return true;
  const isName = bookField(kind, field)?.type === 'name';
  return isName && plainWords(one).join(' ') === plainWords(other).join(' ');
}
