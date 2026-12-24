import { dateWords } from '@pb/calc';
import type { BookFinding, BookKind, BookParty } from '@pb/contracts';
import { datesIn } from './beside-name.js';
import { isNumbered, isOneVehicle, isOurs, isVehicleLike } from './contents.js';
import { oneDay } from './headings.js';
import { bookField } from './kinds.js';
import { isInitialsOf, isSameVehicle } from './names.js';
import { isNoName } from './no-name.js';
import { isCover, namesOn, ofWorkbook } from './of-workbook.js';
import type { BookGrid } from './reading.js';
import { inSentence, say, upper } from './say.js';
import { namesInTitle, trustOf } from './sheet-facts.js';
import type { Fact } from './sheet-facts.js';
import { filledIn } from './table.js';

/*
 * Whose the rows of a sheet are, where only the cover, the tab or the file says it (decision 0041,
 * D51). What is taken from there is said with its place, because nobody sees it beside the figures.
 * A file is named in a hurry and is often a copy of another, so a name that stands there alone is
 * offered in the question and goes on no row, unless a list of the file has it. A payment and a
 * value go on record without a vehicle, and the next step then takes the one that holds the
 * company: where a tab or a file is called like a vehicle of ours, it is asked first.
 */

/** Says of every name that no column, no title and no label of the sheet gives where it is from. */
export const sayWhence = (
  kind: BookKind,
  taken: ReadonlyMap<string, Fact>,
  ofWhole: ReadonlyMap<BookParty, Fact> | undefined,
): BookFinding[] =>
  [...taken].flatMap(([key, fact]) => {
    const { party, label = key } = bookField(kind, key) ?? {};
    if (party === undefined) return [];
    if (trustOf(fact) === 0 && ofWhole?.get(party) !== fact) return [];
    const none = `No column and no title gives the ${inSentence(label)}.`;
    return [
      say('named_by', 'note', `${none} "${fact.value}" is taken, as ${fact.from} says.`, key),
    ];
  });

/** What is not with the rest can be of somebody else as well: "Other positions". */
const OF_OTHERS =
  /^(?:(?:the|all|our) )?(?:others?|remaining|rest|residual|legacy|misc(?:ellaneous)?)\b/i;
/** "Funds held by our other vehicles" is of more than the one vehicle a cover names. */
const OF_SEVERAL = /\bvehicles\b/i;
export const isOfOthers = (names: readonly string[]): boolean =>
  names.some((name) => OF_OTHERS.test(name.trim()) || OF_SEVERAL.test(name));

/* ---- What a question offers ---- */

/** The records that are of one vehicle of ours, and go on record without it. */
export const OF_A_VEHICLE: ReadonlySet<BookKind> = new Set([
  'cash_flow',
  'mark',
  'statement',
  'notice',
] as const);
/** The first letters of a vehicle with its number: "SBCI II", "SB CV I". Over funds it is one of them. */
const BY_LETTERS = /^(?:fund|\p{Lu}{2,6}(?: \p{Lu}{2,6})?) [IVX]{1,5}$/u;
/** Whether a tab or a file can mean a vehicle of ours by a name. */
export const couldBeOurs = (name: string, areCompanies: boolean): boolean =>
  isVehicleLike(name) ||
  (isOurs(name) && isOneVehicle(name)) ||
  (areCompanies && isNumbered(name) && BY_LETTERS.test(name.replace(/^fund\b/i, 'fund')));

/**
 * The names a question offers, the nearest first. What the titles of the other sheets say comes
 * before the name of the file, which can be the same in fewer letters: "SBCI II call 7 pack.xlsx".
 */
export function offered(around: readonly Fact[], elsewhere: Fact | undefined): readonly Fact[] {
  if (elsewhere === undefined || around.some((fact) => trustOf(fact) < 2)) return around;
  const { value: name } = elsewhere;
  const others = around.filter(
    ({ value }) => !isSameVehicle(value, name) && !isInitialsOf(value, name),
  );
  return [elsewhere, ...others];
}

/** How many lines over the table of a sheet are looked at for the name of a vehicle. */
const LINES = 4;
function linesOver(grid: BookGrid): number {
  const table = grid.rows.findIndex((_, row) => filledIn(grid, row).length > 2);
  return table < 0 ? LINES : Math.min(table, LINES);
}
/** The one vehicle of ours that the titles of the sheets name; undefined where they name two. */
function vehicleInTitles(grids: readonly BookGrid[]): Fact | undefined {
  const named = grids.flatMap((grid) =>
    namesOn(grid, new Set(), linesOver(grid)).flatMap(([party, fact]) =>
      party === 'vehicle' ? [fact] : [],
    ),
  );
  const [first] = named;
  return first !== undefined && named.every(({ value }) => isSameVehicle(value, first.value))
    ? first
    : undefined;
}

/** Who made a workbook can stand on its cover as well, and is no company of its figures. */
const OF_A_FIRM =
  /\b(?:capital|partners|advis[eo]rs?|(?:asset |investment )?management|investors?|investments?)\b/i;
/** The one name a cover begins with. It can be of a company that has no form of one. */
function firstOnCover(grids: readonly BookGrid[]): Fact | undefined {
  for (const grid of grids.filter(({ name }) => isCover(name))) {
    const row = grid.rows.findIndex((_, at) => filledIn(grid, at).length > 0);
    const [first, ...more] = row < 0 ? [] : filledIn(grid, row);
    if (first?.cell.kind !== 'text' || more.length > 0) continue;
    const [value, ...others] = namesInTitle(first.cell.text);
    if (value === undefined || others.length > 0 || isNoName(value) || OF_A_FIRM.test(value))
      continue;
    return { value, from: `the title in ${first.at} of "${grid.name}"` };
  }
  return undefined;
}

/** What the other sheets say whose the workbook is, to be offered where a sheet does not say it. */
export function namedElsewhere(grids: readonly BookGrid[]): ReadonlyMap<BookParty, Fact> {
  const found = new Map<BookParty, Fact>();
  const seen = grids.filter(({ hidden }) => hidden?.sheet !== true);
  if (seen.length < 2) return found;
  const vehicle = vehicleInTitles(seen);
  if (vehicle !== undefined) found.set('vehicle', vehicle);
  // A cover that names a vehicle or a fund is of that one, and of no company.
  const company = ofWorkbook(seen).size > 0 ? undefined : firstOnCover(seen);
  if (company !== undefined) found.set('company', company);
  return found;
}

/* ---- A day in the name of a tab or a file ---- */

/** A day up to which something runs, or of which the figures are, is not when each was paid. */
const LEADS_TO_A_DAY =
  /\b(?:to|until|till|thru|through|as of|as at|at|per|ended|ending|since|from)$/i;
/** The one full day that a tab or a file is called after: "Wires 15 October 2026". */
export function dayInName(names: readonly { text: string; from: string }[]): Fact | undefined {
  for (const { text, from } of names) {
    const { dates, words } = datesIn(text);
    const days = dates.flatMap(({ at, parts }) => {
      const day = parts.period === null ? oneDay(parts) : null;
      return day === null || LEADS_TO_A_DAY.test(words.slice(0, at).join(' ')) ? [] : [day];
    });
    const [value, another] = days;
    if (value !== undefined && another === undefined) return { value, from };
  }
  return undefined;
}
/** Offers that day where nothing on a sheet says when its payments were made. */
export function paidOnThat(names: readonly { text: string; from: string }[]): string {
  const day = dayInName(names);
  if (day === undefined) return '';
  const said = `${upper(day.from)} says ${dateWords(day.value)}`;
  return ` ${said}: if all of it was paid on that day, give that one.`;
}
