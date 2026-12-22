import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IdentityProvider } from '@pb/adapters';
import { loadSyntheticDataset } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { generateDataset } from '@pb/synthetic';
import type { Seat, SeatRole } from './protocol.js';
import { seatIdentity, takeSeat } from './seats.js';

const seat = (role: SeatRole, over: Partial<Seat> = {}): Seat => ({
  id: 'b1f7f1f0-5a35-4d2a-9a44-000000000001',
  name: 'Alex Example',
  role,
  ...over,
});

describe('who a seat is in the book', () => {
  let db: DbHandle;
  beforeAll(async () => {
    db = await createTestDb();
    await loadSyntheticDataset(db, generateDataset({ profile: 'small', seed: 42 }));
  });
  afterAll(() => db.close());

  /** Takes the seat as a start does, and gives the sign-in it makes. */
  const signIn = async (as: Seat): Promise<IdentityProvider> => {
    await takeSeat(db, as);
    return seatIdentity(db, as);
  };
  const people = (): Promise<{ name: string; row_version: number }[]> =>
    db.query(`select display_name as name, row_version from core.app_user
      where external_id like 'seat:%' or external_id like 'second-look:%' order by external_id`);
  const events = async (): Promise<number> =>
    (await db.query<{ n: number }>('select count(*)::int as n from audit.event'))[0]?.n ?? 0;

  it.each([
    ['editor', ['operations', 'deal_team', 'investor_relations']],
    ['reviewer', ['deal_team', 'approver']],
    ['reader', ['viewer']],
    [
      'owner',
      ['operations', 'deal_team', 'investor_relations', 'approver', 'platform_admin', 'auditor'],
    ],
  ] as const)('gives the %s of the private area its roles', async (role, roles) => {
    const identity = await signIn(seat(role));
    const person = await identity.authenticate('seat');
    expect(person?.displayName).toBe('Alex Example');
    expect(person?.roles).toEqual(roles);
  });

  it('gives an owner a second seat, which is its own person and says so', async () => {
    const identity = await signIn(seat('owner'));
    const first = await identity.authenticate('seat');
    const second = await identity.authenticate('second-look');
    expect(second?.displayName).toBe('Alex Example, second look');
    expect(second?.roles).toEqual(['deal_team', 'approver']);
    expect(second?.userId).not.toBe(first?.userId);
    // Both are on record under those ids, so what either does names it.
    const onRecord = await db.query<{ id: string; name: string }>(
      'select id, display_name as name from core.app_user where id = any($1) order by name',
      [[first?.userId, second?.userId]],
    );
    expect(onRecord).toEqual([
      { id: first?.userId, name: 'Alex Example' },
      { id: second?.userId, name: 'Alex Example, second look' },
    ]);
  });

  it('refuses the second seat to everyone else, and any other credential to all', async () => {
    for (const role of ['editor', 'reviewer', 'reader'] as const) {
      const identity = await signIn(seat(role, { id: `other-${role}` }));
      expect(await identity.authenticate('second-look')).toBeNull();
    }
    const identity = await signIn(seat('owner'));
    // A made-up person of the dataset signs in nowhere here, nor does a seat's own id.
    for (const credential of ['', 'Seat', 'ops.one', 'seat:x', seat('owner').id, 'service'])
      expect(await identity.authenticate(credential), credential).toBeNull();
  });

  it('is the same person at every start, and a new name is taken over once', async () => {
    const as = seat('owner', { id: 'renamed', name: 'Sam Sample' });
    await takeSeat(db, as);
    const before = { people: await people(), events: await events() };
    await takeSeat(db, as);
    expect({ people: await people(), events: await events() }).toEqual(before);

    await takeSeat(db, { ...as, name: 'Sam Sample-Smith' });
    const names = (await people()).map((p) => p.name);
    expect(names).toContain('Sam Sample-Smith');
    expect(names).toContain('Sam Sample-Smith, second look');
    expect(names).not.toContain('Sam Sample');
    expect(names).toHaveLength(before.people.length);
    // Who was added to the book, and who took another name, is in its audit trail (SEC-11.1).
    expect(await events()).toBe(before.events + 2);
  });

  it('lets a seat that prepares client reports do so for every client on record', async () => {
    const clients = await db.query<{ id: string }>('select id from core.client order by id');
    const clientIds = async (role: SeatRole): Promise<string[] | undefined> =>
      (await (await signIn(seat(role))).authenticate('seat'))?.clientIds.toSorted();
    expect(clients.length).toBeGreaterThan(1);
    expect(await clientIds('editor')).toEqual(clients.map((c) => c.id));
    expect(await clientIds('owner')).toEqual(clients.map((c) => c.id));
    expect(await clientIds('reader')).toEqual([]);
  });
});
