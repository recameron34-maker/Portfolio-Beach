import type { BookReading, BookRow } from '@pb/contracts';
import { isLaidOut } from '@pb/validation';
import { addable, count, isPaper, isWaiting } from './book.js';

/*
 * The papers of one file, each checked by itself (decision 0041, D41). A person holds the figures
 * of a paper against its pages and ticks it, and only what is ticked is added. A tick is for what
 * was seen: a paper that is read otherwise since has to be looked at again.
 */

type FileOfPapers = Pick<BookReading, 'fileName' | 'sheets' | 'rows'>;

/**
 * The papers of a file, each with its rows, when it has more than one: those of a PDF, or the
 * sheets of a workbook when several of them are laid out as papers. Null for any other file.
 */
export function papersApart(file: FileOfPapers): ReadonlyMap<string, readonly BookRow[]> | null {
  const papers = new Map<string, BookRow[]>();
  for (const row of file.rows) papers.set(row.sheet, [...(papers.get(row.sheet) ?? []), row]);
  const laidOut = file.sheets.filter((sheet) => isLaidOut(sheet) && papers.has(sheet.name));
  return (isPaper(file) ? papers.size : laidOut.length) > 1 ? papers : null;
}

/** What a tick holds: the paper with every figure as it was seen, and what adding it would do. */
export const tickOf = (sheet: string, rows: readonly BookRow[]): string =>
  JSON.stringify([
    sheet,
    rows.map(({ row, effect, values, changes }) => [
      row,
      effect,
      Object.entries(values).toSorted(([a], [b]) => (a < b ? -1 : 1)),
      changes.map(({ field, before, after }) => [field, before, after]),
    ]),
  ]);

/** The ticks of a file, as its rows and its commands use them. */
export interface Checks {
  /** What is ticked: the papers of a PDF, or the sheets of a workbook. */
  of: 'paper' | 'sheet';
  /** Whether a paper is ticked as it is shown now. */
  isChecked: (sheet: string) => boolean;
  /** Whether a paper has something to add: what is on record or waits for an answer is not ticked. */
  mayCheck: (sheet: string) => boolean;
  onCheck: (sheet: string, isChecked: boolean) => void;
}

/** The ticks as they stand over the papers a file has now; null for a file that has no such papers. */
export function checksOf(
  file: FileOfPapers,
  ticks: readonly string[],
  onTicks: (ticks: readonly string[]) => void,
  roles: readonly string[],
): Checks | null {
  const papers = papersApart(file);
  if (papers === null) return null;
  const held = new Set(ticks);
  const rowsOf = (sheet: string): readonly BookRow[] => papers.get(sheet) ?? [];
  return {
    of: isPaper(file) ? 'paper' : 'sheet',
    isChecked: (sheet) => held.has(tickOf(sheet, rowsOf(sheet))),
    mayCheck: (sheet) => addable(rowsOf(sheet).filter(isWaiting), roles).rows.length > 0,
    onCheck: (sheet, isChecked) => {
      const tick = tickOf(sheet, rowsOf(sheet));
      onTicks(isChecked ? [...held, tick] : ticks.filter((one) => one !== tick));
    },
  };
}

/** What a button adds of a file with several papers in it, and what it leaves waiting. */
export interface CheckedNow {
  rows: BookRow[];
  /** How many papers those rows are of. */
  papers: number;
  /** How many papers could be added and are not ticked. */
  open: number;
}

export function checkedNow(rows: readonly BookRow[], { isChecked }: Checks): CheckedNow {
  const ticked = rows.filter(({ sheet }) => isChecked(sheet));
  const papersOf = (some: readonly BookRow[]): number =>
    new Set(some.map(({ sheet }) => sheet)).size;
  return { rows: ticked, papers: papersOf(ticked), open: papersOf(rows) - papersOf(ticked) };
}

/** Why nothing is added while no paper is ticked. */
export const checkFirst = ({ of }: Pick<Checks, 'of'>): string =>
  of === 'paper'
    ? 'Check the figures of each paper against its page, then tick it.'
    : 'Check the figures of each sheet against the workbook, then tick it.';

/** "Add the 2 you checked": what the button does with the papers that are ticked. */
export const addCheckedWords = (papers: number): string =>
  papers === 1 ? 'Add the one you checked' : `Add the ${count(papers)} you checked`;

/** Which papers it leaves, said beside the button; null when it leaves none. */
export function leftUnchecked(open: number, { of }: Pick<Checks, 'of'>): string | null {
  if (open === 0) return null;
  return open === 1
    ? `1 ${of} is not checked yet and stays waiting.`
    : `${count(open)} ${of}s are not checked yet and stay waiting.`;
}
