import { createHash } from 'node:crypto';
import { eq, like, or, sql } from 'drizzle-orm';
import type { IdentityProvider } from '@pb/adapters';
import { schema, SYSTEM_USER_ID, withUserContext } from '@pb/db';
import type { AppRole, DbHandle } from '@pb/db';
import { SEAT_CREDENTIAL, SECOND_LOOK_CREDENTIAL } from './protocol.js';
import type { Seat, SeatRole, Team, TeamName } from './protocol.js';

/*
 * Who a seat of the private area is in the book (decision 0041, D5). The private area's own
 * sign-in decides who may open the engine and with which seat; here the seat becomes a person
 * on record with the app's roles, so the rules and the audit trail work as they do everywhere.
 *
 * An owner has a second seat, for the rules that need two people (SEC-5.6). It is a person of
 * its own whose name says it is a second look of the same one: a team of one can lock a value,
 * and the audit trail shows how it was done.
 *
 * Everybody else on the team is on record by name (D50), so that a colleague can be given something
 * to do before they have ever signed in. A name lets nobody in and gives nobody a role: both come
 * with the seat, and only for whoever sits in it.
 */

const ROLES: Readonly<Record<SeatRole, readonly AppRole[]>> = {
  owner: ['operations', 'deal_team', 'investor_relations', 'approver', 'platform_admin', 'auditor'],
  editor: ['operations', 'deal_team', 'investor_relations'],
  reviewer: ['deal_team', 'approver'],
  reader: ['viewer'],
};
const SECOND_LOOK_ROLES: readonly AppRole[] = ['deal_team', 'approver'];

/** A person of the private area as the book has them. */
interface TeamPerson {
  id: string;
  externalId: string;
  name: string;
}
interface SeatPerson extends TeamPerson {
  credential: string;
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

/** The person a seat is, or the second look of its owner. */
function personOf(credential: string, { id, name }: TeamName): TeamPerson {
  const externalId = `${credential}:${id}`;
  return {
    id: idOf(externalId),
    externalId,
    name: credential === SECOND_LOOK_CREDENTIAL ? `${name}, second look` : name,
  };
}

function peopleOf(seat: Seat): SeatPerson[] {
  const person = (credential: string, roles: readonly AppRole[]): SeatPerson => ({
    credential,
    roles,
    ...personOf(credential, seat),
  });
  const first = person(SEAT_CREDENTIAL, ROLES[seat.role]);
  return seat.role === 'owner'
    ? [first, person(SECOND_LOOK_CREDENTIAL, SECOND_LOOK_ROLES)]
    : [first];
}

/** What `docs/18` calls the two states of a person, and why the private area moves them. */
const ACTIVE = 'Active';
const INACTIVE = 'Inactive';
const HAS_ACCESS = 'This person has access to the private area again.';
const LOST_ACCESS = 'This person has no access to the private area any more.';

/**
 * Puts the people of a seat on record and everybody else on the team by name, each under the same
 * id in every book. Somebody who lost their place stays on record, for what they did, and can be
 * given nothing new (docs/18 section 17). Who is on record as they are writes nothing, so a book
 * that was only opened is the same book.
 */
export async function takeSeat(db: DbHandle, seat: Seat, team: Team | null = null): Promise<void> {
  const { appUser } = schema;
  await withUserContext(db.db, { userId: SYSTEM_USER_ID, roles: ['service'] }, async (tx) => {
    const rows = await tx
      .select({ id: appUser.id, name: appUser.displayName, active: appUser.isActive })
      .from(appUser)
      .where(
        or(
          like(appUser.externalId, `${SEAT_CREDENTIAL}:%`),
          like(appUser.externalId, `${SECOND_LOOK_CREDENTIAL}:%`),
        ),
      );
    const onRecord = new Map(rows.map((row) => [row.id, row]));
    const log = async (action: string, id: string, details: object, reason?: string) => {
      await tx.execute(sql`
        insert into audit.event (actor_id, actor_type, action, entity, entity_id, details, reason)
        values (${SYSTEM_USER_ID}, 'service', ${action}, 'core.app_user', ${id},
          ${JSON.stringify(details)}::jsonb, ${reason ?? null})`);
    };
    const setActive = async (id: string, active: boolean): Promise<void> => {
      await tx.update(appUser).set({ isActive: active }).where(eq(appUser.id, id));
      const access = active
        ? { before: INACTIVE, after: ACTIVE }
        : { before: ACTIVE, after: INACTIVE };
      await log('app_user.access_changed', id, { access }, active ? HAS_ACCESS : LOST_ACCESS);
    };

    const listed = team?.names ?? [];
    const current = team?.current === true;
    // Renamed since this page was opened: the seat still says the name from then.
    const renamed = current ? listed.find(({ id }) => id === seat.id)?.name : undefined;
    const own = peopleOf({ ...seat, name: renamed ?? seat.name });
    const others = listed
      .filter(({ id }) => id !== seat.id)
      .flatMap((member) => {
        // The names do not say who is an owner: whose second look is on record is one.
        const second = personOf(SECOND_LOOK_CREDENTIAL, member);
        return [personOf(SEAT_CREDENTIAL, member), ...(onRecord.has(second.id) ? [second] : [])];
      });
    const put = async ({ id, externalId, name }: TeamPerson, isNow: boolean): Promise<void> => {
      const before = onRecord.get(id);
      if (before === undefined) {
        await tx.insert(appUser).values({
          id,
          externalId,
          displayName: name,
          // The book holds no address of anyone: the table asks for one, so it is given one
          // that can never be written to (RFC 2606).
          email: `${id}@seat.invalid`,
        });
        await log('app_user.create', id, { name });
        return;
      }
      if (!isNow) return;
      if (before.name !== name) {
        await tx.update(appUser).set({ displayName: name }).where(eq(appUser.id, id));
        await log('app_user.rename', id, { name: { before: before.name, after: name } });
      }
      if (!before.active) await setActive(id, true);
    };
    for (const person of own) await put(person, true);
    for (const person of others) await put(person, current);
    if (!current) return;
    const here = new Set([...own, ...others].map(({ id }) => id));
    for (const { id, active } of rows) if (active && !here.has(id)) await setActive(id, false);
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
