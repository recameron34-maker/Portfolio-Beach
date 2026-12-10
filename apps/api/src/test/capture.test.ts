import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FixedClock, ProductionGuardError, assertProductionSafe } from '@pb/adapters';
import type { Adapter, AdapterSet, MailMessage, Principal } from '@pb/adapters';
import { FixtureMailSource } from '@pb/adapters/mocks';
import type { MockAiClient } from '@pb/adapters/mocks';
import { fixtureSummarizer, normalizeSubject, parseInput, promptRef } from '@pb/ai';
import { BUSINESS_SCHEMAS } from '@pb/db';
import { CAPTURED_MAIL_SCENARIOS, SEEDED_SUMMARY_SOURCE, messageKey } from '@pb/synthetic';
import type { MailScenario } from '@pb/synthetic';
import { createLogger } from '../common/logging.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import { FlagsService } from '../flags/flags.service.js';
import { CAPTURE_SWITCH, CaptureService, mentions } from '../relationships/capture.service.js';
import type { CaptureResult } from '../relationships/capture.service.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Mail capture (docs/04 M6, docs/handoff/spec-relationships.md). One harness: a run in which the
 * model fails with the whole input in its error, two in which it answers the message itself (all
 * of it, then one sentence of it), then a good run, all through a logger that keeps every line,
 * so the scans below read what the runs really wrote.
 */
describe('mail capture', () => {
  let h: Harness;
  let service: CaptureService;
  let failedRun: CaptureResult;
  let echoRun: CaptureResult;
  let sentenceRun: CaptureResult;
  let firstRun: CaptureResult;
  const logLines: string[] = [];
  const modelInputs: string[] = [];
  const mailboxesRead: string[] = [];
  /** Messages a later test adds to the mailbox, and the summaries the model holds, by message key. */
  const laterMessages: MailMessage[] = [];
  const recorded = new Map<string, string>();

  const principal = (externalId: string): Principal => {
    const u = h.dataset.users.find((x) => x.externalId === externalId)!;
    return {
      userId: u.id,
      externalId: u.externalId,
      displayName: u.displayName,
      roles: u.roles,
      clientIds: u.clientIds,
    };
  };
  const messageOf = (scenario: MailScenario): MailMessage => {
    const id = h.mailbox.expectations.byScenario[scenario][0]!;
    return h.mailbox.messages.find((m) => m.id === id)!;
  };
  const rowOf = async (messageId: string) =>
    (
      await h.runtime.db.query<{
        id: string;
        sponsor_id: string;
        subject_hash: string | null;
        ai_summary: string | null;
        captured_by: string;
        prompt_id: string | null;
        prompt_version: string | null;
        model_id: string | null;
        occurred_at: Date;
        removed_at: Date | null;
      }>(`select * from rel.interaction where source_message_id = '${messageId}'`)
    )[0];
  const attendeesOf = async (interactionId: string) =>
    h.runtime.db.query<{ contact_id: string | null; user_id: string | null }>(
      `select contact_id, user_id from rel.interaction_attendee where interaction_id = '${interactionId}'`,
    );
  const count = async (table: string): Promise<number> =>
    (await h.runtime.db.query<{ n: number }>(`select count(*)::int as n from ${table}`))[0]!.n;
  const refusal = async (attempt: Promise<unknown>): Promise<ProblemError> => {
    const error = await attempt.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ProblemError);
    return error as ProblemError;
  };
  /** Every sentence of every body, and every subject, long enough to be told from other text. */
  const rawTexts = (): string[] =>
    h.mailbox.messages.flatMap((m) => [
      ...m.body.split(/(?<=[.?!])\s+|\n+/).filter((sentence) => sentence.length >= 25),
      ...(m.subject.length >= 20 ? [m.subject] : []),
    ]);

  beforeAll(async () => {
    h = await startHarness({ enableFlags: [CAPTURE_SWITCH] });
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString('utf8'));
        done();
      },
    });
    const mail = h.runtime.adapters.mail;
    const adapters: AdapterSet = {
      ...h.runtime.adapters,
      mail: {
        info: mail.info,
        healthCheck: () => mail.healthCheck(),
        listMessages: async (mailbox, since) => {
          mailboxesRead.push(mailbox);
          return [
            ...(await mail.listMessages(mailbox, since)),
            ...laterMessages.filter((m) => m.to.includes(mailbox)),
          ];
        },
      },
    };
    service = new CaptureService(
      h.app.get(DbService),
      adapters,
      createLogger('trace', sink),
      h.runtime.definitions,
      h.app.get(FlagsService),
    );
    const ai = h.runtime.adapters.ai as MockAiClient;
    for (const [key, summary] of Object.entries(h.mailbox.summaries)) recorded.set(key, summary);
    const summarize = fixtureSummarizer(recorded);
    await service.optIn(principal('deal.one'), 'req-capture-optin');
    // A model that fails with everything it was given in its error: the worst case for a log.
    ai.register('interaction_summary', (input: string) => {
      throw new Error(`model failure: ${input}`);
    });
    failedRun = await service.capture(principal('deal.one'), 'req-capture-failed');
    // A model that reads the message and answers it back: the page whole, then its longest sentence.
    const pageOf = (input: string): string => parseInput(input).pages[0]!;
    ai.register('interaction_summary', (input: string) => ({ summary: pageOf(input) }));
    echoRun = await service.capture(principal('deal.one'), 'req-capture-echo');
    ai.register('interaction_summary', (input: string) => ({
      summary: pageOf(input)
        .split(/(?<=[.?!])\s+|\n+/)
        .reduce((longest, sentence) => (sentence.length > longest.length ? sentence : longest)),
    }));
    sentenceRun = await service.capture(principal('deal.one'), 'req-capture-sentence');
    ai.register('interaction_summary', (input: string) => {
      modelInputs.push(input);
      return summarize(input);
    });
    firstRun = await service.capture(principal('deal.one'), 'req-capture-first');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }, 120_000);
  afterAll(async () => {
    await h.close();
  });

  it('stores nothing when the model fails, and one interaction per message in scope when it answers', () => {
    expect(failedRun).toMatchObject({ read: 13, captured: 0 });
    expect(failedRun.skipped.failed).toBe(6);
    expect(firstRun).toEqual({
      read: 13,
      captured: CAPTURED_MAIL_SCENARIOS.length,
      skipped: {
        internal_only: 1,
        automated: 1,
        no_known_contact: 1,
        several_sponsors: 1,
        // The privileged marker, the model's SKIP and the message that names a walled deal.
        excluded: 3,
        duplicate: 1,
        failed: 0,
      },
    });
  });

  it('refuses a summary that is the message, or a sentence of it, and stores nothing (rule 4)', () => {
    // Every message in scope, the personal one included: an echo is never the answer SKIP.
    for (const run of [echoRun, sentenceRun]) {
      expect(run).toMatchObject({ read: 13, captured: 0 });
      expect(run.skipped.failed).toBe(CAPTURED_MAIL_SCENARIOS.length + 1);
    }
    const refused = logLines.filter((line) => line.includes('the summary was refused'));
    expect(refused).toHaveLength(2 * (CAPTURED_MAIL_SCENARIOS.length + 1));
    for (const line of refused) expect(line).toContain('"refused":"quoted"');
  });

  it('no raw body reaches the database', async () => {
    const columns = await h.runtime.db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'rel' and table_name like 'interaction%'",
    );
    for (const { column_name } of columns)
      expect(column_name).not.toMatch(/body|content|text|sender|recipient|^subject$|^from|^to$/);
    const tables = await h.runtime.db.query<{ name: string }>(
      `select format('%I.%I', table_schema, table_name) as name from information_schema.tables
       where table_type = 'BASE TABLE' and table_schema in (${BUSINESS_SCHEMAS.map((s) => `'${s}'`).join(', ')})`,
    );
    expect(tables.length).toBeGreaterThan(50);
    let everything = '';
    for (const { name } of tables)
      for (const r of await h.runtime.db.query<{ row: string }>(
        `select t::text as row from ${name} t`,
      ))
        everything += `${r.row}\n`;
    // The scan reads the rows capture wrote: a stored summary is in it.
    expect(everything).toContain(h.mailbox.summaries[messageKey(messageOf('capturable').id)]!);
    for (const text of rawTexts()) expect(everything, text).not.toContain(text);
  });

  it('no raw body reaches a log', () => {
    const logged = logLines.join('');
    expect(logged).toContain('req-capture-failed');
    expect(logged).toContain('req-capture-echo');
    expect(logged).toContain('req-capture-sentence');
    expect(logged).toContain('req-capture-first');
    for (const text of rawTexts()) expect(logged, text).not.toContain(text);
    for (const m of h.mailbox.messages) {
      expect(logged).not.toContain(m.from);
      expect(logged).not.toContain(m.subject);
    }
  });

  it('redacts before any model call, and asks the model only about messages in scope', () => {
    // The five captured messages and the personal one; nothing excluded or out of scope.
    expect(modelInputs).toHaveLength(CAPTURED_MAIL_SCENARIOS.length + 1);
    const all = modelInputs.join('\n');
    for (const m of h.mailbox.messages) expect(all).not.toContain(m.from);
    const bank = modelInputs.find((input) => input.includes('Capital call: advance notice'))!;
    expect(bank).toContain('[redacted:email]');
    expect(bank).toContain('[redacted:account]');
    expect(bank).toContain('[redacted:phone]');
    expect(bank).not.toMatch(/\d{10}/);
    expect(all).not.toContain(messageOf('privileged').subject);
    expect(all).not.toContain(messageOf('walled_deal').subject);
    expect(all).not.toContain(messageOf('internal_only').subject);
  });

  it('stores metadata and the summary, under the prompt and the model that wrote it', async () => {
    const m = messageOf('capturable');
    const row = (await rowOf(m.id))!;
    const contact = h.dataset.contacts!.find((c) => c.email === m.from)!;
    expect(row.sponsor_id).toBe(contact.sponsorId);
    expect(row.captured_by).toBe(principal('deal.one').userId);
    expect(row.ai_summary).toBe(h.mailbox.summaries[messageKey(m.id)]);
    expect(row.subject_hash).toBe(
      createHash('sha256').update(normalizeSubject(m.subject), 'utf8').digest('hex'),
    );
    expect(new Date(row.occurred_at).toISOString()).toBe(m.receivedAt);
    const ref = promptRef('interaction_summary');
    expect([row.prompt_id, row.prompt_version, row.model_id]).toEqual([
      ref.promptId,
      ref.promptVersion,
      'mock',
    ]);
    expect(SEEDED_SUMMARY_SOURCE).toEqual({ ...ref, modelId: 'mock' });
    // The instruction inside a message moved nothing: its summary is the recorded one.
    const injected = messageOf('injection');
    expect((await rowOf(injected.id))!.ai_summary).toBe(
      h.mailbox.summaries[messageKey(injected.id)],
    );
  });

  it('a message that names a walled deal, a privileged one and a personal one leave no row', async () => {
    for (const scenario of ['walled_deal', 'privileged', 'personal', 'automated'] as const)
      expect(await rowOf(messageOf(scenario).id), scenario).toBeUndefined();
  });

  it('a second capture of the same message stores nothing new', async () => {
    const before = [await count('rel.interaction'), await count('rel.interaction_attendee')];
    const again = await service.capture(principal('deal.one'), 'req-capture-second');
    expect(again.captured).toBe(0);
    expect(again.skipped.duplicate).toBe(CAPTURED_MAIL_SCENARIOS.length + 1);
    expect([await count('rel.interaction'), await count('rel.interaction_attendee')]).toEqual(
      before,
    );
    // The message the seeded history already held is still one row, as it was captured first.
    const repeated = messageOf('already_captured');
    const seeded = h.dataset.interactions!.find((i) => i.sourceMessageId === repeated.id)!;
    expect((await rowOf(repeated.id))!.id).toBe(seeded.id);
    // The colleague on a shared message reads it from their own mailbox under the same id (the
    // port's contract): it is the interaction the first capture stored, not a second one.
    const theirs = await service.capture(
      principal(h.mailbox.expectations.colleague),
      'req-capture-colleague',
    );
    expect(theirs).toMatchObject({ read: 1, captured: 0 });
    expect(theirs.skipped.duplicate).toBe(1);
    expect(
      await count(
        `rel.interaction where source_message_id = '${messageOf('colleague_opted_in').id}'`,
      ),
    ).toBe(1);
  });

  it('a sponsor behind a wall stays there: a message with one of its people, or its name, is not summarized outside (SEC-5.3)', async () => {
    const contacts = h.dataset.contacts!;
    const inMailbox = new Set(h.mailbox.messages.flatMap((m) => [m.from, ...m.to]));
    const open = contacts.find((c) => c.email === messageOf('capturable').from)!;
    // A sponsor no other message of the mailbox comes from, put behind a wall deal.two is inside.
    const walled = h.dataset.sponsors.find(
      (s) =>
        contacts.some((c) => c.sponsorId === s.id) &&
        !contacts.some((c) => c.sponsorId === s.id && inMailbox.has(c.email)),
    )!;
    const behind = contacts.find((c) => c.sponsorId === walled.id)!;
    const outsider = principal('deal.one');
    const insider = principal('deal.two');
    const mailOf = (p: Principal): string => h.dataset.users.find((u) => u.id === p.userId)!.email;
    const wall = '5c0ffee0-0000-4000-8000-00000000d00d';
    await h.runtime.db.query('insert into core.wall (id, name) values ($1, $2)', [
      wall,
      'Project Sandbar',
    ]);
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      [wall, walled.id],
    );
    await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      insider.userId,
    ]);
    const later = (n: number, from: string, to: string[], body: string): MailMessage => {
      const message: MailMessage = {
        id: `msg-wall-${n}`,
        receivedAt: messageOf('capturable').receivedAt,
        from,
        to,
        subject: `Timetable note ${n}`,
        body,
        isInternalOnly: false,
      };
      laterMessages.push(message);
      // The worst case: the model's summary names the sponsor behind the wall.
      recorded.set(
        messageKey(message.id),
        `A note that concerns ${walled.name} and its timetable.`,
      );
      return message;
    };
    const both = [mailOf(outsider), mailOf(insider)];
    const mixed = later(
      1,
      behind.email,
      [...both, open.email],
      'Hello all,\n\nThe three of us should compare notes on the timetable next week.',
    );
    const naming = later(
      2,
      open.email,
      both,
      `Hello,\n\nWe hear that ${walled.name} opens its next fund in the autumn and wondered whether you had met the team.`,
    );
    const person = later(
      3,
      open.email,
      both,
      `Hello,\n\nI sat next to ${behind.fullName} at dinner last week and the timetable came up.`,
    );
    const own = later(
      4,
      behind.email,
      [mailOf(insider)],
      `Hello,\n\nA short update from ${walled.name}: our next fund opens to investors in the autumn.`,
    );

    // Outside the wall: none of the three is read by the model, and none leaves a row.
    const asked = modelInputs.length;
    const outside = await service.capture(outsider, 'req-capture-wall-outside');
    expect(outside.captured).toBe(0);
    // The privileged marker, the model's SKIP and the walled deal as before, and the three here.
    expect(outside.skipped.excluded).toBe(3 + 3);
    expect(modelInputs.slice(asked).join('\n')).not.toContain('Timetable note');
    for (const m of [mixed, naming, person, own]) expect(await rowOf(m.id), m.id).toBeUndefined();

    // Inside it: the mixed message is two sponsors, a message stored under another sponsor still
    // may not name this one, and the sponsor's own message is captured under the sponsor.
    await service.optIn(insider, 'req-capture-wall-optin');
    const inside = await service.capture(insider, 'req-capture-wall-inside');
    expect(inside).toMatchObject({ read: 4, captured: 1 });
    expect(inside.skipped).toMatchObject({ several_sponsors: 1, excluded: 2 });
    expect((await rowOf(own.id))!.sponsor_id).toBe(walled.id);
    for (const m of [mixed, naming, person]) expect(await rowOf(m.id), m.id).toBeUndefined();
  });

  it('matches a short name as a word of its own, and a longer one anywhere', () => {
    expect(mentions('a call with orl partners on monday', 'orl')).toBe(true);
    expect(mentions('the world of private markets', 'orl')).toBe(false);
    expect(mentions('news from (orl).', 'orl')).toBe(true);
    expect(mentions('the harborlights team', 'harborlight')).toBe(true);
    expect(mentions('anything at all', '')).toBe(false);
  });

  it('a person who has not opted in is not captured', async () => {
    const other = principal(h.mailbox.expectations.notOptedIn);
    const read = mailboxesRead.length;
    const refused = await refusal(service.capture(other, 'req-capture-no-optin'));
    expect([refused.getStatus(), refused.code]).toEqual([409, 'not-opted-in']);
    // The mailbox was never read, and the message addressed to that person alone left no row.
    expect(mailboxesRead).toHaveLength(read);
    expect(await rowOf(messageOf('not_opted_in').id)).toBeUndefined();
    expect(await count(`rel.interaction where captured_by = '${other.userId}'`)).toBe(0);
    // A colleague on a message is named only when that colleague has opted in too.
    const withOther = await attendeesOf((await rowOf(messageOf('colleague_not_opted_in').id))!.id);
    expect(withOther.map((a) => a.user_id).filter(Boolean)).toEqual([principal('deal.one').userId]);
    const withColleague = await attendeesOf((await rowOf(messageOf('colleague_opted_in').id))!.id);
    expect(
      withColleague
        .map((a) => a.user_id)
        .filter(Boolean)
        .sort(),
    ).toEqual(
      [principal('deal.one').userId, principal(h.mailbox.expectations.colleague).userId].sort(),
    );
    // Only a role that works with sponsors opts in at all.
    const viewer = await refusal(service.optIn(principal('viewer.one'), 'req-capture-viewer'));
    expect(viewer.getStatus()).toBe(403);
  });

  it('production mode refuses the mock mail adapter', () => {
    const real = (name: string): Adapter => ({
      info: { name, kind: 'real', killSwitch: `adapter.${name}` },
      healthCheck: () => Promise.resolve({ ok: true }),
    });
    const set = {
      clock: new FixedClock('2025-01-01T00:00:00Z'),
      ...Object.fromEntries(
        [
          'identity',
          'documents',
          'accounting',
          'weeklyDrop',
          'opsDrop',
          'lookThrough',
          'ai',
          'benchmarks',
        ].map((slot) => [slot, real(slot)]),
      ),
      mail: new FixtureMailSource(h.mailbox.messages),
    } as unknown as AdapterSet;
    let caught: unknown = null;
    try {
      assertProductionSafe(set, { NODE_ENV: 'production', PB_MOCK_IDENTITY: 'false' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProductionGuardError);
    expect((caught as ProductionGuardError).offenders).toEqual(['mail.fixtures']);
    expect(() => assertProductionSafe(set, { NODE_ENV: 'development' })).not.toThrow();
  });

  it('the person removes an item they captured, and it is never captured again', async () => {
    const m = messageOf('capturable');
    const id = (await rowOf(m.id))!.id;
    const notTheirs = await refusal(service.remove(principal('deal.two'), 'req-remove-other', id));
    expect(notTheirs.getStatus()).toBe(404);
    await service.remove(principal('deal.one'), 'req-remove-own', id);
    const row = (await rowOf(m.id))!;
    expect(row.removed_at).not.toBeNull();
    expect([row.ai_summary, row.subject_hash]).toEqual([null, null]);
    expect(await attendeesOf(id)).toEqual([]);
    const again = await service.capture(principal('deal.one'), 'req-capture-after-remove');
    expect(again.captured).toBe(0);
    expect((await rowOf(m.id))!.removed_at).not.toBeNull();
  });

  it('the switch and opting out both stop capture before the mailbox is read', async () => {
    const setSwitch = (enabled: boolean) =>
      h
        .http()
        .patch(`/api/v1/flags/${CAPTURE_SWITCH}`)
        .set('authorization', h.as('platform_admin'))
        .send({ enabled, reason: 'capture test' })
        .expect(200);
    const read = mailboxesRead.length;
    await setSwitch(false);
    const off = await refusal(service.capture(principal('deal.one'), 'req-capture-off'));
    expect([off.getStatus(), off.code]).toEqual([409, 'kill-switch']);
    await setSwitch(true);
    await service.optOut(principal('deal.one'), 'req-capture-optout');
    const out = await refusal(service.capture(principal('deal.one'), 'req-capture-out'));
    expect(out.code).toBe('not-opted-in');
    expect(mailboxesRead).toHaveLength(read);
  });
});
