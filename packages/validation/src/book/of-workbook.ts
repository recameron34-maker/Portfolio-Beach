import type { BookKind, BookParty } from '@pb/contracts';
import { isCompanyLike, isFundLike, isOneVehicle, isOurs } from './contents.js';
import { headingKey, knownHeading, readHeading } from './headings.js';
import { fieldOfLabel, isLabel, pairInside } from './labels.js';
import { isSameVehicle } from './names.js';
import type { BookGrid } from './reading.js';
import { isOfSheet } from './sheet-words.js';
import { namesInTitle } from './sheet-facts.js';
import type { Fact } from './sheet-facts.js';
import { filledIn } from './table.js';

/*
 * Whose figures a workbook holds, as its own cover or summary says it (decision 0041, D51): "Sample
 * Harbor Fund of Funds IV" over the contents, or "Vehicle: Sample Beach Co-Invest II" on the
 * summary. It holds for the sheets that do not say so themselves, before the name of the file,
 * which is written in a hurry: "FoF IV Q3 report backup.xlsx".
 */

const COVER =
  /^(?:(?:deal |fund )?(?:cover|front|title|summary|overview)(?:[ -]?(?:page|sheet))?|contents?|table of contents|index|toc|read ?me|about|intro(?:duction)?|deckblatt|inhalt|ubersicht|übersicht|sommaire)$/i;
/** What a workbook says of itself stands at the top of the page; further down it lists what it holds. */
const LINES = 15;
/** The records whose labels name a party, in the order they are asked. */
const LABELS: readonly BookKind[] = ['holding', 'statement', 'client_commitment'];
const PARTIES: ReadonlySet<BookParty> = new Set(['vehicle', 'fund', 'company'] as const);

/** What a name is of by its form alone; null when it has none. */
function partyByForm(name: string): BookParty | null {
  if (isOurs(name)) return isOneVehicle(name) ? 'vehicle' : null;
  if (isFundLike(name)) return 'fund';
  return isCompanyLike(name) ? 'company' : null;
}
/** What a label says the name beside it is of. "Fund" can stand beside a vehicle of ours. */
function partyByLabel(label: string, name: string): BookParty | null {
  const heading = readHeading(label);
  for (const kind of LABELS) {
    const party = fieldOfLabel(kind, heading, name)?.party;
    if (party === undefined || !PARTIES.has(party)) continue;
    return party === 'fund' && isOurs(name) ? 'vehicle' : party;
  }
  return null;
}

/** Whether what stands beside a label is a name, and not the heading of a second column. */
const isName = (value: string): boolean =>
  value !== '' && !isOfSheet(value) && knownHeading(readHeading(value)) === null;

/** The names a cover gives, each with what it is of. */
function namesOn(grid: BookGrid, sheets: ReadonlySet<string>): [party: BookParty, fact: Fact][] {
  const found: [BookParty, Fact][] = [];
  for (let row = 0; row < Math.min(LINES, grid.rows.length); row += 1) {
    const [first, second, more] = filledIn(grid, row);
    if (first === undefined || more !== undefined || first.cell.kind !== 'text') continue;
    const { text } = first.cell;
    const inside = pairInside(text);
    const label = inside?.label ?? (second !== undefined && isLabel(text) ? text : null);
    if (label !== null) {
      // "Positions" on a list of the sheets says what that sheet holds.
      if (sheets.has(headingKey(label))) continue;
      const value = (inside?.value ?? second?.cell.text ?? '').trim();
      const party = isName(value) ? partyByLabel(label.replace(/:\s*$/, ''), value) : null;
      const at = inside === null ? (second?.at ?? first.at) : first.at;
      const from = `${at} of "${grid.name}", beside "${label.replace(/:\s*$/, '')}"`;
      if (party !== null) found.push([party, { value, from }]);
    } else if (second === undefined)
      for (const value of namesInTitle(text)) {
        const party = partyByForm(value);
        if (party !== null)
          found.push([party, { value, from: `the title in ${first.at} of "${grid.name}"` }]);
      }
  }
  return found;
}

/** What the cover or the summary of a workbook says it is of, by party; none where it names two. */
export function ofWorkbook(grids: readonly BookGrid[]): ReadonlyMap<BookParty, Fact> {
  const names = new Map<BookParty, Fact | null>();
  if (grids.length < 2) return new Map();
  const sheets = new Set(grids.map(({ name }) => headingKey(name)));
  for (const grid of grids) {
    if (!COVER.test(grid.name.trim())) continue;
    for (const [party, fact] of namesOn(grid, sheets)) {
      const known = names.get(party);
      if (known === undefined) names.set(party, fact);
      else if (known !== null && !isSameVehicle(known.value, fact.value)) names.set(party, null);
    }
  }
  return new Map([...names].flatMap(([party, fact]) => (fact === null ? [] : [[party, fact]])));
}

/**
 * Whether a sheet says that it is of several of our vehicles, and so not of the one the cover names:
 * "Funds held by our other vehicles".
 */
export const isOfSeveral = (titles: readonly string[]): boolean =>
  titles.some((title) => /\bvehicles\b/i.test(title));
