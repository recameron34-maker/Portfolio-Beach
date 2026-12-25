import { dateWords } from '@pb/calc';
import { listed, upper } from './say.js';
import { titlesOf, trustOf } from './sheet-facts.js';
import type { Fact, SheetFacts } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * The day of the figures of a sheet that says none, where another page of the workbook gives one
 * (decision 0041, D51): "Quarter ended | 2026-09-30" on the cover. What the sheet says itself goes
 * first; the page comes before what the file is called. A sheet named for another time, "Before" or
 * "Prior quarter", is asked about, and so is one with a day beside its title that is said of nothing.
 */

/** Words in a tab or a title that its figures are of another time than those of the workbook. */
const OF_ANOTHER_TIME =
  /\b(?:before|prior|previous|earlier|opening|comparatives?|last (?:quarter|year|month|period|report|valuation)|(?:one|a) (?:quarter|year) ago|old|py|ly|vorquartal|vorjahr)\b/i;

export interface DayElsewhere {
  /** The day to take; null when there is none, or when it is asked. */
  day: Fact | null;
  question: string | null;
}
const NONE: DayElsewhere = { day: null, question: null };
const says = ({ from, value }: Fact): string => `${from} says ${dateWords(value)}`;

/** What the pages of the workbook give for the day of a sheet, `own` being the days it says itself. */
export function dayElsewhere(
  table: GridTable,
  facts: SheetFacts,
  own: readonly Fact[],
): DayElsewhere {
  const [first, other] = facts.elsewhere?.days ?? [];
  // What a file is called can be left from another quarter; a tab and a title are the sheet's own.
  if (first === undefined || own.some((day) => trustOf(day) < 2) || facts.open.length > 0)
    return NONE;
  const ask = (question: string): DayElsewhere => ({ day: null, question });
  if (other !== undefined)
    return ask(`${upper(says(first))}, and ${says(other)}. Which of them are the figures of?`);
  const none = `Nothing on the sheet says which day the figures are of. ${upper(says(first))}, and`;
  const named = OF_ANOTHER_TIME.test(table.grid.name)
    ? { value: table.grid.name, from: 'the name of the sheet' }
    : titlesOf(table)
        .filter((title) => OF_ANOTHER_TIME.test(title))
        .map((value) => ({ value, from: 'the title over the table' }))[0];
  if (named !== undefined)
    return ask(`${none} ${named.from} says "${named.value}": is it that day all the same?`);
  const { day: unread } = facts.unread;
  if (unread !== undefined)
    return ask(
      `${upper(unread.from)} says "${unread.value}" and gives no full date, and ${says(first)}. Which day are the figures of?`,
    );
  const beside = facts.otherDays.filter((day) => trustOf(day) < 2);
  if (beside.length > 0)
    return ask(
      `${upper(listed([...beside.slice(0, 1), first].map(says)))}. Which of them are the figures of?`,
    );
  return { day: first, question: null };
}
