import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IdentityProvider } from '@pb/adapters';
import { loadSyntheticDataset } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { generateDataset } from '@pb/synthetic';
import type { Seat, SeatRole, Team, TeamName } from './protocol.js';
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

  describe('the team by name', () => {
    const me = seat('editor', { id: 'team-me', name: 'Alex Example' });
    const kim: TeamName = { id: 'team-kim', name: 'Kim Trial' };
    const lee: TeamName = { id: 'team-lee', name: 'Lee Trial' };
    const team = (...others: TeamName[]): Team => ({
      names: [{ id: me.id, name: me.name }, ...others],
      current: true,
    });
    interface Person {
      id: string;
      external_id: string;
      name: string;
      active: boolean;
    }
    /** The people of the seats of this team, by seat. */
    const onRecord = async (): Promise<Map<string, Person>> =>
      new Map(
        (
          await db.query<Person>(`select id, external_id, display_name as name, is_active as active
            from core.app_user where external_id like '%:team-%' order by external_id`)
        ).map((person) => [person.external_id, person]),
      );
    const said = async (externalId: string): Promise<unknown[]> =>
      (
        await db.query<{ said: unknown }>(
          `select jsonb_build_object('actor', e.actor_type, 'action', e.action, 'details', e.details, 'reason', e.reason) as said
             from audit.event e join core.app_user u on u.id = e.entity_id
            where u.external_id = $1 and e.entity = 'core.app_user' order by e.id`,
          [externalId],
        )
      ).map((row) => row.said);

    it('is on record before anybody of it has signed in, and nobody is let in by a name', async () => {
      await takeSeat(db, me, team(kim, lee));
      const people = await onRecord();
      expect([...people.values()].map(({ name, active }) => [name, active])).toEqual([
        ['Kim Trial', true],
        ['Lee Trial', true],
        ['Alex Example', true],
      ]);
      expect(await said('seat:team-kim')).toEqual([
        {
          actor: 'service',
          action: 'app_user.create',
          details: { name: 'Kim Trial' },
          reason: null,
        },
      ]);
      const identity = seatIdentity(db, me);
      for (const credential of ['seat:team-kim', people.get('seat:team-kim')?.id ?? '', kim.id])
        expect(await identity.authenticate(credential), credential).toBeNull();

      // Kim is the same person once she signs in, and nothing is written about her again.
      const before = await events();
      const herself = await signIn({ ...kim, role: 'reviewer' });
      expect(await herself.authenticate('seat')).toMatchObject({
        userId: people.get('seat:team-kim')?.id,
        displayName: 'Kim Trial',
        roles: ['deal_team', 'approver'],
      });
      await takeSeat(db, me, team(kim, lee));
      expect(await events()).toBe(before);
    });

    it('has the names it has now, the second look of another owner and my own too', async () => {
      await takeSeat(db, { ...lee, role: 'owner' }, team(kim, lee));
      expect((await onRecord()).get('second-look:team-lee')?.name).toBe('Lee Trial, second look');
      const later = [
        { id: me.id, name: 'Alex Example-Smith' },
        kim,
        { id: lee.id, name: 'Lee Trial-Jones' },
      ];
      await takeSeat(db, me, { names: later, current: true });
      const people = await onRecord();
      expect(people.get('seat:team-lee')?.name).toBe('Lee Trial-Jones');
      expect(people.get('second-look:team-lee')?.name).toBe('Lee Trial-Jones, second look');
      // My page was opened under the name from before.
      expect(people.get('seat:team-me')?.name).toBe('Alex Example-Smith');
      expect((await said('seat:team-lee')).at(-1)).toMatchObject({
        action: 'app_user.rename',
        details: { name: { before: 'Lee Trial', after: 'Lee Trial-Jones' } },
      });
      const before = await events();
      await takeSeat(db, me, { names: later, current: true });
      expect(await events()).toBe(before);
    });

    it('keeps on record who has left it, to be given nothing new, and has them back', async () => {
      await takeSeat(db, me, team(kim, lee));
      await takeSeat(db, me, team(kim));
      const activeNow = async (): Promise<Record<string, boolean>> =>
        Object.fromEntries([...(await onRecord())].map(([id, { active }]) => [id, active]));
      expect(await activeNow()).toEqual({
        'seat:team-kim': true,
        'seat:team-lee': false,
        'second-look:team-lee': false,
        'seat:team-me': true,
      });
      expect((await said('seat:team-lee')).at(-1)).toEqual({
        actor: 'service',
        action: 'app_user.access_changed',
        details: { access: { before: 'Active', after: 'Inactive' } },
        reason: 'This person has no access to the private area any more.',
      });
      // Nobody is made inactive twice, and nobody who is on the team is made active again.
      const before = await events();
      await takeSeat(db, me, team(kim));
      expect(await events()).toBe(before);

      await takeSeat(db, me, team(kim, lee));
      expect(Object.values(await activeNow())).toEqual([true, true, true, true]);
      expect((await said('second-look:team-lee')).at(-1)).toMatchObject({
        details: { access: { before: 'Inactive', after: 'Active' } },
      });
    });

    it('never makes the person inactive who has the book open', async () => {
      await takeSeat(db, me, { names: [kim], current: true });
      expect((await onRecord()).get('seat:team-me')?.active).toBe(true);
      await takeSeat(db, me, team(kim));
    });

    it('changes nobody by names from before the book, and adds whom they name', async () => {
      await takeSeat(db, me, team(kim, lee));
      const before = await onRecord();
      const pat = { id: 'team-pat', name: 'Pat Sample' };
      const old: Team = { names: [{ id: kim.id, name: 'Kim Sample' }, pat], current: false };
      await takeSeat(db, me, old);
      const people = await onRecord();
      expect(people.get('seat:team-pat')).toMatchObject({ name: 'Pat Sample', active: true });
      people.delete('seat:team-pat');
      expect(people).toEqual(before);
    });

    it('stays as it is on record when nobody can say who it is', async () => {
      await takeSeat(db, me, team(kim, lee));
      const before = { people: await onRecord(), events: await events() };
      await takeSeat(db, me, null);
      await takeSeat(db, me);
      expect({ people: await onRecord(), events: await events() }).toEqual(before);
    });
  });
});
