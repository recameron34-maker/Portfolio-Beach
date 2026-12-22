import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { IdentityProvider } from '@pb/adapters';
import { schema, SYSTEM_USER_ID, withUserContext } from '@pb/db';
import type { AppRole, DbHandle } from '@pb/db';
import { SEAT_CREDENTIAL, SECOND_LOOK_CREDENTIAL } from './protocol.js';
import type { Seat, SeatRole } from './protocol.js';

/*
 * Who a seat of the private area is in the book (decision 0041, D5). The private area's own
 * sign-in decides who may open the engine and with which seat; here the seat becomes a person
 * on record with the app's roles, so the rules and the audit trail work as they do everywhere.
 *
 * An owner has a second seat, for the rules that need two people (SEC-5.6). It is a person of
 * its own whose name says it is a second look of the same one: a team of one can lock a value,
 * and the audit trail shows how it was done.
 */

const ROLES: Readonly<Record<SeatRole, readonly AppRole[]>> = {
  owner: ['operations', 'deal_team', 'investor_relations', 'approver', 'platform_admin', 'auditor'],
  editor: ['operations', 'deal_team', 'investor_relations'],
  reviewer: ['deal_team', 'approver'],
  reader: ['viewer'],
};
const SECOND_LOOK_ROLES: readonly AppRole[] = ['deal_team', 'approver'];

interface SeatPerson {
  credential: string;
  id: string;
  externalId: string;
  name: string;
  roles: readonly AppRole[];
}

/** The same id for the same seat in every book, in the form of a UUID (RFC 9562, version 8). */
function idOf(externalId: string): string {
  const hash = createHash('sha256').update(externalId, 'utf8').digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(12, 15)}-a${hash.slice(15, 18)}-${hash.slice(18, 30)}`;
}

/** The seat as the page gave it, checked: a role the app does not know is nobody's. */
export function checkedSeat(seat: Seat): Seat {
  const name = seat.name.trim();
  if (seat.id === '' || name === '') throw new Error('This seat has no name. Sign in again.');
  if (!Object.hasOwn(ROLES, seat.role))
    throw new Error('This seat has a role this version of the app does not know. Reload the page.');
  return { ...seat, name };
}

function peopleOf(seat: Seat): SeatPerson[] {
  const person = (credential: string, name: string, roles: readonly AppRole[]): SeatPerson => {
    const externalId = `${credential}:${seat.id}`;
    return { credential, id: idOf(externalId), externalId, name, roles };
  };
  const first = person(SEAT_CREDENTIAL, seat.name, ROLES[seat.role]);
  return seat.role === 'owner'
    ? [first, person(SECOND_LOOK_CREDENTIAL, `${seat.name}, second look`, SECOND_LOOK_ROLES)]
    : [first];
}

/**
 * Puts the people of a seat on record, or their new name. A seat already on record under its
 * name writes nothing, so a book that was only opened is the same book.
 */
export async function takeSeat(db: DbHandle, seat: Seat): Promise<void> {
  const { appUser } = schema;
  await withUserContext(db.db, { userId: SYSTEM_USER_ID, roles: ['service'] }, async (tx) => {
    for (const { id, externalId, name } of peopleOf(seat)) {
      const [onRecord] = await tx
        .select({ name: appUser.displayName })
        .from(appUser)
        .where(eq(appUser.id, id));
      if (onRecord?.name === name) continue;
      if (onRecord === undefined)
        await tx.insert(appUser).values({
          id,
          externalId,
          displayName: name,
          // The book holds no address of anyone: the table asks for one, so it is given one
          // that can never be written to (RFC 2606).
          email: `${id}@seat.invalid`,
        });
      else await tx.update(appUser).set({ displayName: name }).where(eq(appUser.id, id));
      const action = onRecord === undefined ? 'app_user.create' : 'app_user.rename';
      await tx.execute(sql`
        insert into audit.event (actor_id, actor_type, action, entity, entity_id, details)
        values (${SYSTEM_USER_ID}, 'service', ${action}, 'core.app_user', ${id}, ${JSON.stringify({ name })}::jsonb)`);
    }
  });
}

/** The sign-in of the engine: the credential says only which of its own seats is asking. */
export function seatIdentity(db: DbHandle, seat: Seat): IdentityProvider {
  const people = peopleOf(seat);
  return {
    info: { name: 'identity.private_area', kind: 'real', killSwitch: 'adapter.identity' },
    async authenticate(credential) {
      const person = people.find((p) => p.credential === credential);
      if (person === undefined) return null;
      // Investor relations prepare reports for the clients they are named for (SEC-5.2). Here
      // that is every client the person's other roles show them, new ones too.
      const clients = person.roles.includes('investor_relations')
        ? await withUserContext(db.db, { userId: person.id, roles: person.roles }, (tx) =>
            tx.select({ id: schema.client.id }).from(schema.client),
          )
        : [];
      return {
        userId: person.id,
        externalId: person.externalId,
        displayName: person.name,
        roles: [...person.roles],
        clientIds: clients.map((client) => client.id),
      };
    },
    healthCheck: () => Promise.resolve({ ok: true }),
  };
}
