import { isClientLike } from './client-names.js';
import { contentsOf, isOurs, mostAre } from './contents.js';
import type { FileNames } from './names.js';
import { recognize } from './recognize.js';
import type { Recognition, SheetContext } from './recognize.js';
import { factsAround, trustOf } from './sheet-facts.js';
import type { NamedFact, SheetFacts } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * What one client has with us (decision 0041, D51). The page for the yearly meeting with a client
 * has a line for each vehicle with what the client committed, what was called of it and what it is
 * worth, and the client in the title. The commitments are what the book keeps of a client, so they
 * are read, and only the rest is left out. Before, the whole page was, or our vehicles were read
 * off it with everything beside them unread.
 */

/** The client a title over the rows or the tab names, by the form of the name or because the file lists it. */
export function clientOver(facts: SheetFacts, file: FileNames): NamedFact | undefined {
  const could = facts.names.filter(
    (fact) => trustOf(fact) < 2 && (isClientLike(fact.value) || file.has('client', fact.value)),
  );
  const nearest = could.filter((fact) => trustOf(fact) === trustOf(could[0] ?? fact));
  return new Set(nearest.map(({ value }) => value)).size === 1 ? nearest[0] : undefined;
}

/** The entry of a table with what one client committed to each of our vehicles; null for every other. */
export function ofOneClient(
  { table, read, titleRows }: { table: GridTable; read: GridTable; titleRows: number },
  { kind }: Recognition,
  context: SheetContext,
  file: FileNames,
): Recognition | null {
  if (context.kind !== undefined || kind === 'client_commitment' || table !== read) return null;
  if (Object.keys(context.given ?? {}).length > 0) return null;
  const facts = factsAround(table, 'client_commitment', context.fileName, titleRows);
  if (clientOver(facts, file) === undefined) return null;
  const own = recognize(table, { ...context, kind: 'client_commitment' });
  const strong = (key: string): number | undefined =>
    own.columns.find(({ field, strength }) => field === key && strength === 'strong')?.column.index;
  const vehicle = strong('vehicle');
  if (vehicle === undefined || strong('committed') === undefined) return null;
  const texts = contentsOf(table).get(vehicle)?.texts ?? new Set<string>();
  const areOurs = mostAre(texts, (name) => isOurs(name) || file.has('vehicle', name));
  return areOurs ? own : null;
}
