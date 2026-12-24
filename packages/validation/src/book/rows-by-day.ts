import { isTotal } from './across-parts.js';
import { isOurs, mostAre } from './contents.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { FileNames } from './names.js';
import { factsAround } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';
import { valueNamed } from './terms.js';
import type { TermWords } from './terms.js';
import { dateParts } from './values.js';
import { CALLED, partiesSaid, partyOfNames } from './whose.js';

/*
 * What the rows are of where payments have a column for each day (decision 0041, D51). The cell
 * over them is often empty, or it names the line of the days: "Date paid" stands over our own
 * vehicles. So the vehicles were taken for companies, or were lost, and each payment was left
 * without the one that made it. The names tell whose they are, and so does a title that parts the
 * payments "by vehicle". Whom they are with is in the title then: a company or a fund has its
 * calls listed by vehicle.
 */

/** What a type of payment is called over some days. */
const OVER_DAYS: Readonly<Record<string, string>> = {
  'flow_type.contribution': 'Capital calls',
  'flow_type.distribution': 'Distributions',
};

/**
 * What the words over a day come to: "Call 1" and "Call 2" over two of them are both capital
 * calls, and no names of two funds or of two figures.
 */
export function wordsOverDay(groups: readonly string[], types: TermWords): string {
  const [one = '', another] = groups;
  const code = another === undefined ? valueNamed(one, types)?.code : undefined;
  return (code === undefined ? undefined : OVER_DAYS[code]) ?? groups.join('\n');
}

/** The names beside the days: of each row with an amount under one of them that is no sum. */
function namesBeside(
  { grid, header, end, repeats }: GridTable,
  column: TableColumn,
  days: readonly TableColumn[],
): string[] {
  const names: string[] = [];
  for (let row = header + 1; row < end; row += 1) {
    if (repeats.has(row)) continue;
    const cells = grid.rows[row] ?? [];
    const name = cells[column.index]?.text.trim() ?? '';
    const hasAmount = days.some(
      ({ index }) => cells[index]?.percent !== true && amountIn(cells[index]) !== null,
    );
    if (name !== '' && hasAmount && !isTotal(name)) names.push(name);
  }
  return names;
}

/** What the rows beside some days go by where the cell over them says nothing of them; null where it does. */
export function headingBesideDays(
  table: GridTable,
  column: TableColumn,
  days: readonly TableColumn[],
  { said, file }: { said: readonly string[]; file: FileNames },
): Heading | null {
  const { heading } = column;
  const isOfDays = fieldsOfHeading('cash_flow', heading).some(({ field }) => field === 'date');
  if (heading.text !== '' && !isOfDays) return null;
  const names = namesBeside(table, column, days);
  // Days on both sides are of something else.
  if (names.length === 0 || names.some((name) => dateParts(name) !== null)) return null;
  const areVehicles =
    partyOfNames(names, file) === 'vehicle' ||
    mostAre(names, isOurs) ||
    said.some((text) => partiesSaid(text).includes('vehicle'));
  return readHeading(areVehicles ? CALLED.vehicle.heading : '');
}

/** Whether something around a table of our vehicles names the investment that all of it is with. */
export const isWithOne = (table: GridTable, fileName: string, file: FileNames): boolean =>
  factsAround(table, 'cash_flow', fileName).names.some(
    ({ value }) => !isOurs(value) && !file.has('vehicle', value),
  );
