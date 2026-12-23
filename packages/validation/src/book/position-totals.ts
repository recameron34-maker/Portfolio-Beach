import type { D } from '@pb/calc';

/*
 * A total among the lines of one company (decision 0041, D51): a schedule with a line for each
 * tranche or each round writes "Total" where the tranche would be. Such a line is the company's
 * own, over the lines of its parts: it can say what they leave open, and it is never added to them.
 */

type Amount = ReturnType<typeof D>;

/** What is asked of the lines of a schedule. */
export interface Schedule {
  /** The company a line names itself; empty where it names none. */
  nameAt: (row: number) => string;
  /** The tranche, the round or the security a line says it is. */
  partAt: (row: number) => string;
  figuresAt: (row: number) => readonly (Amount | null)[];
  /** Whether some words are those of a total and name nothing else. */
  isTotal: (text: string) => boolean;
}

/** The lines right over a row that are of the last company named, the nearest first; none when none is. */
function linesOver(row: number, top: number, { nameAt, partAt, isTotal }: Schedule): number[] {
  const lines: number[] = [];
  for (let at = row - 1; at > top; at -= 1) {
    const part = partAt(at);
    if (part === '' || isTotal(part)) return [];
    lines.push(at);
    if (nameAt(at) !== '') return lines;
  }
  return [];
}

/**
 * Whether a line called "Total" in the column of the parts is the line of one company, and no total
 * of the list: it names the company, or it adds up the lines of the one named last.
 */
export function isOwnTotal(row: number, top: number, schedule: Schedule): boolean {
  if (!schedule.isTotal(schedule.partAt(row))) return false;
  const name = schedule.nameAt(row);
  if (name !== '') return !schedule.isTotal(name);
  const lines = linesOver(row, top, schedule).map((at) => schedule.figuresAt(at));
  let isCompared = false;
  for (const [column, stated] of schedule.figuresAt(row).entries()) {
    const [first, ...others] = lines.flatMap((figures) => figures[column] ?? []);
    if (stated === null || first === undefined) continue;
    if (!others.reduce((sum, one) => sum.plus(one), first).eq(stated)) return false;
    isCompared = true;
  }
  return isCompared;
}
