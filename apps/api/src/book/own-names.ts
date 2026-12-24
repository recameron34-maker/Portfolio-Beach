import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { OwnName } from '@pb/statements';
import { NameBook } from './names.js';

/*
 * Which names on a paper are ours (decision 0041, D41). A notice of a fund may list every partner,
 * and the accounts of our vehicles and clients are read from it without being asked for. A name is
 * theirs by the rule a row is linked by (names.ts): the name on record or another name on record,
 * or the same but for its legal form. One that is only close is read too, and the row then asks
 * whether it is the same. The reader sees the vehicles and clients the person may see.
 */
export async function ownNames(tx: Tx): Promise<(name: string) => OwnName | null> {
  const { vehicle, client, recordAlias, matchGuard } = schema;
  const guards = await tx
    .select({ nameA: matchGuard.nameA, nameB: matchGuard.nameB, reason: matchGuard.reason })
    .from(matchGuard);
  const names = new NameBook<{ id: string; name: string }>(guards);
  const own = new Map<string, { id: string; name: string }>();
  for (const record of [
    ...(await tx.select({ id: vehicle.id, name: vehicle.name }).from(vehicle)),
    ...(await tx.select({ id: client.id, name: client.name }).from(client)),
  ]) {
    own.set(record.id, record);
    names.add(record, record.name);
  }
  for (const { vehicleId, clientId, name } of await tx
    .select({
      vehicleId: recordAlias.vehicleId,
      clientId: recordAlias.clientId,
      name: recordAlias.alias,
    })
    .from(recordAlias)) {
    const record = own.get(vehicleId ?? clientId ?? '');
    if (record !== undefined) names.add(record, name);
  }
  return (name) => {
    const ours = names.exact(name)[0] ?? names.inOtherForm(name, () => true);
    if (ours !== null) return { as: 'ours', name: ours.name };
    const near = names.near(name).find(({ guard }) => guard === null);
    return near === undefined ? null : { as: 'near', name: near.record.name };
  };
}
