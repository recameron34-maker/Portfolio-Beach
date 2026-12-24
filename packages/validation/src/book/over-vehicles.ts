import { namedAt } from './columns.js';
import { isNumbered, isOurs } from './contents.js';
import type { FileNames } from './names.js';
import type { ColumnUse, SheetContext } from './recognize.js';
import { factsAround } from './sheet-facts.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { isGap } from './values.js';

/*
 * What a client has with us over several vehicles (decision 0041, D51). A list of our clients says
 * beside each in which vehicles it is and what it committed in all. That total was offered as a
 * commitment to one vehicle, which was asked once for the whole sheet, and no answer was right. Such
 * a list gives the clients, and its totals are left out: a commitment is kept for one vehicle.
 */

const COUNTS_THEM =
  /^(?:number of|no\.? of|# ?(?:of)?|count of|how many) ?(?:our |different )?(?:vehicles|funds|accounts|products)$|^(?:vehicles|funds|accounts|products) ?(?:\(?(?:#|no\.?|number|count)\)?)$/i;
const OF_VEHICLES =
  /\b(?:vehicles?|funds?|products?|accounts?|invested in|programs?|programmes?)\b/i;
const OVER_ALL =
  /\b(?:all|across|over|several|every) (?:of )?(?:our |the |its |their )?(?:vehicles|funds|products|accounts|strategies)\b/i;
/** Of the vehicles a client is in besides the one the list is of. */
const BESIDES = /\b(?:also|other|previous(?:ly)?|prior|former(?:ly)?|existing|past|earlier)\b/i;
const BETWEEN = /[,;/+\n\u2022]|\s(?:and|&)\s/;

const textsIn = (table: GridTable, { index }: TableColumn): string[] =>
  rowsUnder(table).flatMap((row) => {
    const text = row > table.header ? (table.grid.rows[row]?.[index]?.text.trim() ?? '') : '';
    return text === '' ? [] : [text];
  });

/** Whether a cell lists several of our vehicles, by their names or as a team shortens them. */
function listsVehicles(text: string, isOfVehicles: boolean, file: FileNames | undefined): boolean {
  const parts = text
    .split(BETWEEN)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const isOne = (part: string): boolean =>
    isOurs(part) || file?.has('vehicle', part) === true || (isOfVehicles && isNumbered(part));
  return parts.length > 1 && parts.every(isOne);
}

/** What says that the amounts of a list of clients are over several vehicles, to follow "as"; null where nothing does. */
export function overVehicles(
  table: GridTable,
  uses: readonly ColumnUse[],
  { titles, fileName, known: file }: Pick<SheetContext, 'titles' | 'fileName' | 'known'>,
): string | null {
  // A vehicle in a column of its own or over the list says of which one each amount is.
  const own = uses.find(({ field }) => field === 'vehicle')?.column;
  if (own !== undefined) {
    const names = textsIn(table, own).filter((text) => !isGap(text));
    const isListed = names.length > 0 && names.every((text) => listsVehicles(text, true, file));
    return isListed ? namedAt(own) : null;
  }
  const isVehicle = ({ value }: { value: string }): boolean =>
    isOurs(value) || file?.has('vehicle', value) === true;
  if (factsAround(table, 'client_commitment', fileName).names.some(isVehicle)) return null;
  for (const { field, column } of uses) {
    const heading = column.heading.text.trim();
    if (field !== null || BESIDES.test(heading)) continue;
    const texts = textsIn(table, column);
    const isSeveral = COUNTS_THEM.test(heading)
      ? (text: string) => /^\d+$/.test(text) && Number(text) > 1
      : (text: string) => listsVehicles(text, OF_VEHICLES.test(heading), file);
    if (texts.filter(isSeveral).length * 3 >= Math.max(texts.length, 1)) return namedAt(column);
  }
  return titles.some((title) => OVER_ALL.test(title)) ? 'the title over it' : null;
}

/** Leaves the totals of the clients out of their list, with the reason. */
export function leaveTotals(
  clients: readonly ColumnUse[],
  promises: readonly ColumnUse[],
  where: string,
): void {
  const amounts = new Set(
    promises.flatMap(({ field, column }) => (field === 'committed' ? [column] : [])),
  );
  for (const use of clients) {
    if (use.field !== null || !amounts.has(use.column)) continue;
    use.reason = `it is what a client has in all, over several vehicles, as ${where} says, and a commitment is kept for one`;
    use.unknown = true;
  }
}
