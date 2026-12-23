import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sponsorContactList, sponsorInteractionPage } from '@pb/contracts';
import type { SponsorInteraction } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The read side of contacts and interactions (docs/04 M6, docs/handoff/spec-relationships.md):
 * a sponsor's contacts with their counters and its interactions newest first. Personal data is
 * role-gated (docs/05 section 2) and follows the sponsor's wall (SEC-5.3); nothing of a message
 * but its summary leaves the API (rule 4).
 */
describe('contacts and interactions of a sponsor (M6)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const contactsOf = (sponsorId: string) =>
    (h.dataset.contacts ?? []).filter((c) => c.sponsorId === sponsorId);
  const interactionsOf = (sponsorId: string) =>
    (h.dataset.interactions ?? [])
      .filter((i) => i.sponsorId === sponsorId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
  /** The sponsors by how much history they hold, the fullest first. */
  const sponsorsByHistory = (): string[] =>
    h.dataset.sponsors
      .map((s) => s.id)
      .sort((a, b) => interactionsOf(b).length - interactionsOf(a).length || a.localeCompare(b));
  const nameOf = (userId: string): string =>
    h.dataset.users.find((u) => u.id === userId)!.displayName;
  const get = (path: string, who: string) => h.http().get(path).set('authorization', h.as(who));

  it("lists a sponsor's contacts by name, each with the count and the latest date of its interactions", async () => {
    const sponsorId = sponsorsByHistory()[0]!;
    const res = await get(`/api/v1/sponsors/${sponsorId}/contacts`, 'deal_team').expect(200);
    const { items } = sponsorContactList.parse(res.body);
    const ordered = await h.runtime.db.query<{ id: string }>(
      'select id from rel.contact where sponsor_id = $1 order by full_name, id',
      [sponsorId],
    );
    expect(items.map((c) => c.id)).toEqual(ordered.map((r) => r.id));
    expect(items.length).toBe(contactsOf(sponsorId).length);
    expect(items.length).toBeGreaterThan(1);
    for (const item of items) {
      const seeded = contactsOf(sponsorId).find((c) => c.id === item.id)!;
      expect(item).toMatchObject({
        fullName: seeded.fullName,
        title: seeded.title,
        email: seeded.email,
      });
      const theirs = interactionsOf(sponsorId).filter((i) =>
        i.attendees.some((a) => a.contactId === item.id),
      );
      expect(item.interactions).toBe(theirs.length);
      if (theirs.length === 0) expect(item.lastInteractionAt).toBeNull();
      else expect(Date.parse(item.lastInteractionAt!)).toBe(Date.parse(theirs[0]!.occurredAt));
      expect(item.lastInteractionOn).toBe(item.lastInteractionAt?.slice(0, 10) ?? null);
    }
    expect(items.some((c) => c.interactions > 0)).toBe(true);
  });

  it('pages the interactions newest first, each with its summary and the people on it, and nothing else of the message', async () => {
    const sponsorId = sponsorsByHistory()[0]!;
    const seeded = interactionsOf(sponsorId);
    expect(seeded.length).toBeGreaterThan(2);
    const all: SponsorInteraction[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const query: string = cursor === null ? 'limit=2' : `limit=2&cursor=${cursor}`;
      const res = await get(
        `/api/v1/sponsors/${sponsorId}/interactions?${query}`,
        'operations',
      ).expect(200);
      const body = sponsorInteractionPage.parse(res.body);
      expect(body.items.length).toBeLessThanOrEqual(2);
      all.push(...body.items);
      cursor = body.nextCursor;
      if (cursor === null) break;
    }
    expect(cursor).toBeNull();
    expect(all.map((i) => i.id)).toEqual(seeded.map((i) => i.id));
    for (const [n, item] of all.entries()) {
      const row = seeded[n]!;
      // The whole answer: no subject, no hash of it, no message id, no address (rule 4).
      expect(Object.keys(item).sort()).toEqual(
        [
          'about',
          'aiSummary',
          'capturedBy',
          'colleagues',
          'contacts',
          'correctedAt',
          'id',
          'isYours',
          'nextStep',
          'note',
          'occurredAt',
          'occurredOn',
          'type',
        ].sort(),
      );
      // A captured message has none of what a person writes down (decision 0041, D24).
      expect([item.note, item.about, item.correctedAt, item.nextStep]).toEqual([
        null,
        null,
        null,
        null,
      ]);
      expect(item.type).toBe(row.type);
      expect(Date.parse(item.occurredAt)).toBe(Date.parse(row.occurredAt));
      expect(item.occurredOn).toBe(item.occurredAt.slice(0, 10));
      expect(item.aiSummary).toBe(row.aiSummary);
      expect(item.capturedBy).toBe(nameOf(row.capturedBy));
      const contactIds = row.attendees.flatMap((a) => (a.contactId === null ? [] : [a.contactId]));
      expect(item.contacts.map((c) => c.id).sort()).toEqual([...contactIds].sort());
      for (const c of item.contacts)
        expect(c.fullName).toBe(contactsOf(sponsorId).find((s) => s.id === c.id)!.fullName);
      const colleagues = row.attendees.flatMap((a) =>
        a.userId === null ? [] : [nameOf(a.userId)],
      );
      expect([...item.colleagues].sort()).toEqual([...colleagues].sort());
    }
    const text = JSON.stringify(all);
    for (const row of seeded) {
      expect(text).not.toContain(row.sourceMessageId);
      expect(text).not.toContain(row.subjectHash);
    }
  });

  it('answers a forged cursor and a query it does not know with a 400, never a database error', async () => {
    const sponsorId = sponsorsByHistory()[0]!;
    const forged = Buffer.from('2025-13-45T00:00:00.000000Z|x', 'utf8').toString('base64url');
    for (const query of [`cursor=${forged}`, 'cursor=abc', 'limit=500', 'order=asc']) {
      const res = await get(`/api/v1/sponsors/${sponsorId}/interactions?${query}`, 'auditor');
      expect(res.status, query).toBe(400);
      expect(res.body.type, query).toMatch(/validation$/);
    }
  });

  it('refuses a viewer, investor relations and a platform admin: personal data is role-gated (SEC-5.4)', async () => {
    const sponsorId = sponsorsByHistory()[0]!;
    for (const who of ['viewer', 'investor_relations', 'platform_admin'])
      for (const list of ['contacts', 'interactions']) {
        const res = await get(`/api/v1/sponsors/${sponsorId}/${list}`, who);
        expect(res.status, `${who} ${list}`).toBe(403);
        expect(JSON.stringify(res.body), `${who} ${list}`).not.toContain('@');
      }
    // Every reading role is answered: the deal team, an approver, operations and the auditor.
    for (const who of ['deal_team', 'approver', 'operations', 'auditor'])
      for (const list of ['contacts', 'interactions'])
        await get(`/api/v1/sponsors/${sponsorId}/${list}`, who).expect(200);
  });

  it('leaves a removed interaction out of the timeline and out of every counter', async () => {
    const sponsorId = sponsorsByHistory()[1]!;
    const removed = interactionsOf(sponsorId)[0]!;
    await h.runtime.db.query('delete from rel.interaction_attendee where interaction_id = $1', [
      removed.id,
    ]);
    await h.runtime.db.query(
      'update rel.interaction set removed_at = now(), ai_summary = null, subject_hash = null where id = $1',
      [removed.id],
    );
    const page = sponsorInteractionPage.parse(
      (await get(`/api/v1/sponsors/${sponsorId}/interactions`, 'deal_team').expect(200)).body,
    );
    expect(page.items.map((i) => i.id)).toEqual(
      interactionsOf(sponsorId)
        .filter((i) => i.id !== removed.id)
        .map((i) => i.id),
    );
    const { items } = sponsorContactList.parse(
      (await get(`/api/v1/sponsors/${sponsorId}/contacts`, 'deal_team').expect(200)).body,
    );
    const left = interactionsOf(sponsorId).filter((i) => i.id !== removed.id);
    for (const item of items)
      expect(item.interactions).toBe(
        left.filter((i) => i.attendees.some((a) => a.contactId === item.id)).length,
      );
  });

  it('answers 404 for a sponsor behind a wall, the same as for one that does not exist (SEC-5.3)', async () => {
    const sponsorId = sponsorsByHistory()[2]!;
    const wall = '5c0ffee0-0000-4000-8000-00000000d00d';
    const member = h.dataset.users.find((u) => u.externalId === 'deal.two')!;
    await h.runtime.db.query('insert into core.wall (id, name) values ($1, $2)', [
      wall,
      'Project Sandbar',
    ]);
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      [wall, sponsorId],
    );
    await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      member.id,
    ]);
    const unknown = '5c0ffee0-0000-4000-8000-00000000beef';
    for (const list of ['contacts', 'interactions']) {
      const outside = await get(`/api/v1/sponsors/${sponsorId}/${list}`, 'deal.one');
      const missing = await get(`/api/v1/sponsors/${unknown}/${list}`, 'deal.one');
      expect(outside.status, list).toBe(404);
      expect(missing.status, list).toBe(404);
      expect(outside.body.detail, list).toBe(missing.body.detail);
      expect((await get(`/api/v1/sponsors/not-an-id/${list}`, 'deal.one')).status).toBe(404);
      // Inside the wall the lists read as before.
      const inside = await get(`/api/v1/sponsors/${sponsorId}/${list}`, 'deal.two').expect(200);
      expect(inside.body.items.length, list).toBeGreaterThan(0);
    }
  });
});
