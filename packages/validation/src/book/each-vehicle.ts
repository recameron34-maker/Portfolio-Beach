import type { BookFinding } from '@pb/contracts';
import { isClientLike } from './client-names.js';
import { contentsOf, isOurs, mostAre } from './contents.js';
import type { FileNames } from './names.js';
import { OF_OUR_OWN } from './own-totals.js';
import type { Recognition, SheetContext } from './recognize.js';
import { say } from './say.js';
import { factsAround } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * How much each of our vehicles still has to invest (decision 0041, D51): its commitments, what is
 * invested, what is held back and what is left. The commitments are those of all its clients
 * together, and the rest is worked out from them. Read as client commitments, such a table asks
 * for one client, and there is none.
 */

/** So many figures beside the commitments say how a vehicle stands, and not who committed to it. */
const ENOUGH = 2;

/** Why a table of our vehicles with their figures holds no commitment of a client, or null. */
export function ofEachVehicle(
  table: GridTable,
  { kind, use, columns }: Recognition,
  { fileName }: SheetContext,
  names: FileNames,
): BookFinding | null {
  if (!use || kind !== 'client_commitment') return null;
  const read = new Set(columns.flatMap(({ field }) => field ?? []));
  // A client signs on a day, and what a vehicle has left is of the day the table is of.
  if (read.has('client') || read.has('commitmentDate')) return null;
  const contents = contentsOf(table);
  const vehicles = columns.find(({ field }) => field === 'vehicle');
  const texts = [...(contents.get(vehicles?.column.index ?? -1)?.texts ?? [])];
  const isOwn = (name: string): boolean => names.has('vehicle', name) || isOurs(name);
  if (texts.length < 2 || !mostAre(texts, isOwn)) return null;
  const { names: said, labelled } = factsAround(table, kind, fileName);
  const isClient = (name: string): boolean => isClientLike(name) || names.has('client', name);
  if (labelled.has('client') || said.some(({ value }) => isClient(value))) return null;
  const figures = columns.filter(({ field, column }) => {
    const { numbers = 0, filled = 0 } = contents.get(column.index) ?? {};
    return field === null && numbers * 2 > filled;
  });
  if (figures.length < ENOUGH) return null;
  const [first] = figures;
  return say(
    OF_OUR_OWN,
    'warning',
    'It gives figures of our own vehicles and names no client they are of. What all the clients of a vehicle committed together, and what is left of it, the portal adds up itself, so nothing on it is read. If they are what one client committed, say what the rows are and give the client.',
    null,
    first?.column.cell ?? null,
  );
}
