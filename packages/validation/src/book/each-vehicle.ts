import type { BookFinding } from '@pb/contracts';
import { isClientLike } from './client-names.js';
import { contentsOf, isOurs, mostAre } from './contents.js';
import { isHowMany } from './cuts.js';
import type { FileNames } from './names.js';
import { OF_OUR_OWN } from './own-totals.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { say } from './say.js';
import { factsAround, trustOf } from './sheet-facts.js';
import type { SheetFacts } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * How much each of our vehicles still has to invest (decision 0041, D51): its commitments, what is
 * invested, what is held back and what is left. The commitments are those of all its clients
 * together, and the rest is worked out from them. Read as client commitments, such a table asks
 * for one client, and there is none.
 */

/** So many figures beside the commitments say how a vehicle stands, and not who committed to it. */
const ENOUGH = 2;
/** One is enough where it is of the investments of a vehicle: what they cost, or what is left. */
const OF_INVESTMENTS =
  /\b(?:costs?|moic|multiples?|irr|tvpi|dpi|rvpi|gains?|dry powder|invested|undrawn|uncalled|unfunded|uncommitted|available|headroom|fair value|market value|valuation|nav|(?:un)?reali[sz]ed|proceeds|called|drawn|distribut(?:ed|ions?)|paid in|deployed|reserves?|reserved)\b/i;

/** Whether the sheet says which client it is about, or could: a name in a title nobody else has. */
function namesClient(
  { names: said, labelled }: SheetFacts,
  names: FileNames,
  isOwn: (name: string) => boolean,
): boolean {
  if (labelled.has('client')) return true;
  return said.some((fact) => {
    if (isClientLike(fact.value) || names.has('client', fact.value)) return true;
    const isOther =
      isOwn(fact.value) ||
      (['company', 'fund', 'sponsor'] as const).some((party) => names.has(party, fact.value));
    // A name on the tab or in the name of the file is any word: "Front".
    return trustOf(fact) === 0 && !isOther;
  });
}

/** Why a table of our vehicles with their figures holds no commitment of a client, or null. */
export function ofEachVehicle(
  table: GridTable,
  { kind, use, or, columns }: Recognition,
  { fileName }: SheetContext,
  names: FileNames,
): BookFinding | null {
  // Where it could be a list of our vehicles as well, there is still no client to name.
  const could = use ? [kind] : or === undefined ? [] : [kind, or];
  if (!could.includes('client_commitment')) return null;
  if (!use && !could.includes('vehicle')) return null;
  const read = new Set(columns.flatMap(({ field }) => field ?? []));
  // A client signs on a day, and what a vehicle has left is of the day the table is of.
  if (read.has('client') || read.has('commitmentDate')) return null;
  const contents = contentsOf(table);
  const vehicles = columns.find(({ field }) => field === 'vehicle');
  const texts = [...(contents.get(vehicles?.column.index ?? -1)?.texts ?? [])];
  const isOwn = (name: string): boolean => names.has('vehicle', name) || isOurs(name);
  if (texts.length < 2 || !mostAre(texts, isOwn)) return null;
  if (namesClient(factsAround(table, 'client_commitment', fileName), names, isOwn)) return null;
  const figures = columns.filter(({ field, column }) => {
    const { numbers = 0, filled = 0 } = contents.get(column.index) ?? {};
    return field === null && numbers * 2 > filled;
  });
  const isOfInvestments = ({ column: { heading, index } }: ColumnUse): boolean =>
    OF_INVESTMENTS.test(heading.text) || isHowMany(heading, contents.get(index));
  if (figures.length < ENOUGH && !figures.some(isOfInvestments)) return null;
  const [first] = figures;
  return say(
    OF_OUR_OWN,
    'warning',
    'It gives figures of our own vehicles and names no client they are of. What all the clients of a vehicle committed together, and what is left of it, the portal adds up itself, so nothing on it is read. If they are what one client committed, say what the rows are and give the client.',
    null,
    first?.column.cell ?? null,
  );
}
