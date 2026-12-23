import { doubleKind } from '@pb/contracts';
import type { DoubleItem } from '@pb/contracts';
import type { schema, Tx } from '@pb/db';
import { companiesPastWalls } from '../book/record.js';
import { correctionStep } from '../common/correction-step.js';
import { said, sidesOf } from './read.js';
import type { Side } from './read.js';

type Pair = Pick<typeof schema.bookCorrection.$inferSelect, 'recordKind' | 'staysId' | 'leavesId'>;

/** The two records of each request by name; null when the person does not read the one that stays. */
export async function namedPairs(
  tx: Tx,
  asked: readonly Pair[],
): Promise<(one: Pair) => DoubleItem | null> {
  const records = new Map<string, Side>();
  const hidden = await companiesPastWalls(tx);
  const isRead = new Set<string>();
  for (const kind of doubleKind.options) {
    const pairs = asked.filter(({ recordKind }) => recordKind === kind);
    if (pairs.length === 0) continue;
    const ids = pairs.flatMap(({ staysId, leavesId }) => [staysId ?? '', leavesId ?? '']);
    for (const id of (await sidesOf(tx, kind, ids)).keys()) if (!hidden.has(id)) isRead.add(id);
    // The one that closed is out of the book: whoever reads the one that stays is told its name.
    for (const [id, side] of await correctionStep(tx, () => sidesOf(tx, kind, ids)))
      records.set(id, side);
  }
  const sponsorIds = [...records.values()].flatMap((side) => said(side, 'sponsor_id') ?? []);
  const sponsors = await sidesOf(tx, 'sponsor', sponsorIds);
  return ({ recordKind, staysId, leavesId }) => {
    const [stays, leaves] = [records.get(staysId ?? ''), records.get(leavesId ?? '')];
    const isTold = (side: Side): boolean => isRead.has(side.id) || side.values.has('taken_out_by');
    if (stays === undefined || leaves === undefined || !isRead.has(stays.id) || !isTold(leaves))
      return null;
    const shown = (side: Side): DoubleItem['stays'] => ({
      id: side.id,
      name: side.name,
      sponsor: sponsors.get(said(side, 'sponsor_id') ?? '')?.name ?? null,
    });
    return { kind: doubleKind.parse(recordKind), stays: shown(stays), leaves: shown(leaves) };
  };
}
