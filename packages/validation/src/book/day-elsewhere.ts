import { dateWords } from '@pb/calc';
import type { BookSheet } from '@pb/contracts';
import type { BookReadRow } from './reading.js';
import { listed } from './say.js';
import { DAY_OF } from './sections.js';
import { factsAround, trustOf } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * "Nothing in the file says which day the figures are of" is only true where no other sheet says one
 * (decision 0041, D51). The day of another sheet is that of its own figures, so it is not taken. The
 * question names it, because the sheets of one book are most often of one day.
 */

const NOWHERE = 'Nothing in the file says which';
const NOT_HERE = 'Nothing on this sheet says which';
/** So many sheets are named with their day. */
const SHOWN = 2;

/** The one day that the lines over a table give, for a sheet that is not read. */
export function dayOver(table: GridTable, fileName: string): string | undefined {
  const days = factsAround(table, 'holding', fileName).days.filter((fact) => trustOf(fact) === 0);
  const [first, ...others] = new Set(days.map(({ value }) => value));
  return others.length === 0 ? first : undefined;
}

/** The one day that all the figures of a sheet are of. */
function dayOf({ name, use, kind }: BookSheet, rows: readonly BookReadRow[]): string | undefined {
  if (!use || kind === null) return undefined;
  const key = DAY_OF[kind];
  if (key !== 'asOf' && key !== 'periodEnd') return undefined;
  const own = rows.filter(({ sheet }) => sheet === name).map(({ values }) => values[key] ?? null);
  const [first = null, ...others] = new Set(own);
  return others.length === 0 && typeof first === 'string' ? first : undefined;
}

/** The sheets of a file, where a question for the day names the one that other sheets give. */
export function withOtherDays(
  sheets: BookSheet[],
  rows: readonly BookReadRow[],
  {
    unread,
    today,
  }: {
    /** What the lines over the sheets that are not read say, by the name of each. */
    unread: ReadonlyMap<string, string>;
    today: string | undefined;
  },
): BookSheet[] {
  const isOpen = ({ needs }: BookSheet): boolean =>
    needs.some(({ reason }) => reason.startsWith(NOWHERE));
  if (!sheets.some(isOpen)) return sheets;
  const said = new Map<string, string[]>();
  for (const sheet of sheets) {
    const day = unread.get(sheet.name) ?? dayOf(sheet, rows);
    // The end of a year still to come is of a budget, and of no figures there are.
    if (day === undefined || (today !== undefined && day > today)) continue;
    said.set(day, [...(said.get(day) ?? []), sheet.name]);
  }
  const [only, another] = said;
  if (only === undefined) return sheets;
  const [day, names] = only;
  const shown = names.slice(0, SHOWN).map((name) => `"${name}"`);
  const words =
    another !== undefined
      ? `Other sheets say ${listed([...said.keys()].sort().map((one) => dateWords(one)))}.`
      : names.length > SHOWN
        ? `The other sheets that give one say ${dateWords(day)}.`
        : `${listed(shown)} ${shown.length === 1 ? 'says' : 'say'} ${dateWords(day)}.`;
  return sheets.map((sheet) => ({
    ...sheet,
    needs: sheet.needs.map((need) =>
      need.reason.startsWith(NOWHERE)
        ? { ...need, reason: `${need.reason.replace(NOWHERE, NOT_HERE)} ${words}` }
        : need,
    ),
  }));
}
