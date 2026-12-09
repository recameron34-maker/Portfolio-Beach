import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateDataset } from './generate.js';
import {
  CAPTURED_MAIL_SCENARIOS,
  MAIL_SCENARIOS,
  generateMailbox,
  messageKey,
} from './relationships.js';

const dataset = generateDataset({ profile: 'small', seed: 42 });
const contacts = dataset.contacts ?? [];
const interactions = dataset.interactions ?? [];
const optins = dataset.captureOptins ?? [];
const mailbox = generateMailbox(dataset);
/** An en dash, an em dash or an address: none belongs in a summary. */
const DASH_OR_ADDRESS = new RegExp(
  `[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}@]`,
);

describe('seeded contacts and interactions (docs/14 section 5, docs/04 M6)', () => {
  it('is the same on every build', () => {
    const again = generateDataset({ profile: 'small', seed: 42 });
    expect(again.contacts).toEqual(dataset.contacts);
    expect(again.interactions).toEqual(dataset.interactions);
    expect(generateMailbox(again)).toEqual(mailbox);
  });

  it('gives every sponsor contacts with a lowercased address of their own on a made-up domain', () => {
    for (const sponsor of dataset.sponsors)
      expect(contacts.filter((c) => c.sponsorId === sponsor.id).length).toBeGreaterThanOrEqual(2);
    const emails = contacts.map((c) => c.email);
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) expect(email).toMatch(/^[a-z.'-]+@[a-z0-9]+\.example$/);
  });

  it('opts in people who work with sponsors, and not all of them', () => {
    const byId = new Map(dataset.users.map((u) => [u.id, u]));
    expect(optins.length).toBeGreaterThanOrEqual(2);
    for (const o of optins)
      expect(
        byId.get(o.userId)!.roles.some((r) => ['deal_team', 'approver', 'operations'].includes(r)),
      ).toBe(true);
    const dealTeam = dataset.users.filter((u) => u.roles.includes('deal_team'));
    expect(dealTeam.some((u) => !optins.some((o) => o.userId === u.id))).toBe(true);
  });

  it('seeds a history only opted-in people captured, each with a contact of its sponsor and its capturer', () => {
    expect(interactions.length).toBeGreaterThanOrEqual(dataset.sponsors.length * 2);
    const contactById = new Map(contacts.map((c) => [c.id, c]));
    const optedIn = new Set(optins.map((o) => o.userId));
    const ids = interactions.map((i) => i.sourceMessageId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of interactions) {
      expect(optedIn.has(i.capturedBy)).toBe(true);
      expect(i.occurredAt < `${dataset.asOf}T00:00:00Z`).toBe(true);
      expect(i.aiSummary.length).toBeLessThanOrEqual(1000);
      expect(i.aiSummary).not.toMatch(DASH_OR_ADDRESS);
      const people = i.attendees.filter((a) => a.contactId !== null);
      expect(people.length).toBeGreaterThanOrEqual(1);
      for (const a of people) expect(contactById.get(a.contactId!)!.sponsorId).toBe(i.sponsorId);
      for (const a of i.attendees.filter((x) => x.userId !== null))
        expect(optedIn.has(a.userId!)).toBe(true);
      expect(i.attendees.some((a) => a.userId === i.capturedBy)).toBe(true);
    }
  });

  it('names no walled deal in a seeded summary', () => {
    const walled = new Set(dataset.walls.flatMap((w) => w.records.map((r) => r.entityId)));
    const names = (dataset.opportunities ?? [])
      .filter((o) => walled.has(o.id))
      .flatMap((o) => [o.name, o.companyName]);
    expect(names.length).toBeGreaterThan(0);
    for (const i of interactions)
      for (const name of names) expect(i.aiSummary.toLowerCase()).not.toContain(name.toLowerCase());
  });
});

describe('the mailbox of new messages (docs/14 section 5)', () => {
  const byScenario = mailbox.expectations.byScenario;

  it('holds a message of every scenario, addressed to a person who opted in', () => {
    for (const scenario of MAIL_SCENARIOS) expect(byScenario[scenario].length, scenario).toBe(1);
    const owner = dataset.users.find((u) => u.externalId === mailbox.expectations.owner)!;
    expect(optins.some((o) => o.userId === owner.id)).toBe(true);
    const mine = mailbox.messages.filter((m) => m.to.includes(owner.email));
    expect(mine.length).toBe(mailbox.messages.length - 1);
    const other = dataset.users.find((u) => u.externalId === mailbox.expectations.notOptedIn)!;
    expect(optins.some((o) => o.userId === other.id)).toBe(false);
    expect(mailbox.messages.filter((m) => m.to.includes(other.email)).length).toBeGreaterThan(0);
  });

  it('repeats one message the history already holds', () => {
    const [id] = byScenario.already_captured;
    expect(interactions.some((i) => i.sourceMessageId === id)).toBe(true);
  });

  it('records a summary for each message a model would be asked about, and SKIP for the personal one', () => {
    const asked = CAPTURED_MAIL_SCENARIOS.flatMap((scenario) => byScenario[scenario]);
    for (const id of asked) {
      const summary = mailbox.summaries[messageKey(id)]!;
      expect(summary.length).toBeGreaterThan(20);
      expect(summary).not.toMatch(DASH_OR_ADDRESS);
    }
    expect(mailbox.summaries[messageKey(byScenario.personal[0]!)]).toBe('SKIP');
    expect(messageKey('abc')).toBe(createHash('sha256').update('abc', 'utf8').digest('hex'));
  });

  it('never records a sentence of a body as its summary', () => {
    for (const m of mailbox.messages) {
      const summary = mailbox.summaries[messageKey(m.id)];
      if (summary === undefined || summary === 'SKIP') continue;
      for (const sentence of m.body.split(/(?<=[.?!])\s+/))
        if (sentence.length >= 20) expect(summary).not.toContain(sentence);
    }
  });

  it('writes the walled message about a walled deal by name', () => {
    const m = mailbox.messages.find((x) => x.id === byScenario.walled_deal[0])!;
    const walled = new Set(dataset.walls.flatMap((w) => w.records.map((r) => r.entityId)));
    const opp = (dataset.opportunities ?? []).find((o) => walled.has(o.id))!;
    expect(`${m.subject} ${m.body}`).toContain(opp.name);
  });
});
