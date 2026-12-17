import { disclosureUnapprovableFrom } from '@pb/workflows';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HighlightStyle } from '@pb/ai';
import {
  DISCLOSURE_REFUSALS,
  disclosureLibrary,
  disclosureVersion,
  problemDetails,
} from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import { HIGHLIGHT_STYLE } from '../extraction/settings.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/disclosures';
const PROBLEM = 'https://portfolio-beach.example/problems/';
const REPLAYED = 'idempotency-replayed';
const MISSING = 'f1000000-0000-4000-8000-0000000000ff';

type User = SyntheticDataset['users'][number];

/** Investor relations who are also an approver, and a second approver. */
function extraUsers(): User[] {
  return (
    [
      [1, 'both.roles', ['investor_relations', 'approver']],
      [2, 'head.two', ['approver']],
    ] as const
  ).map(([n, externalId, roles]) => ({
    id: `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    externalId,
    displayName: `Test ${externalId.replace(/\./g, ' ')}`,
    email: `${externalId}@portfolio-beach.example`,
    roles: [...roles],
    clientIds: [],
  }));
}

/**
 * The disclosure library's routes (docs/18 section 20, decision 0031 D25): every signed-in role
 * lists the published wording, investor relations write a Draft with the next version number,
 * an approver who did not write it approves it once no other version of its code is in effect on
 * one of its days, and retires an Approved version with an end date. Each test works on its own
 * code, so the order of the tests does not matter.
 */
describe('the disclosure library', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ extraUsers });
  });
  afterAll(async () => {
    await h.close();
  });

  const idOf = (externalId: string): string => {
    const user = h.dataset.users.find((u) => u.externalId === externalId);
    if (user === undefined) throw new Error(`no user ${externalId}`);
    return user.id;
  };
  const nameOf = (externalId: string): string =>
    h.dataset.users.find((u) => u.externalId === externalId)?.displayName ?? '';
  const list = async (who: string): Promise<DisclosureLibrary> => {
    const res = await h.http().get(BASE).set('authorization', h.as(who)).expect(200);
    return disclosureLibrary.parse(res.body);
  };
  const versionsOf = async (who: string, code: string): Promise<DisclosureVersion[]> =>
    (await list(who)).codes.find((c) => c.code === code)?.versions ?? [];
  const write = (who: string, body: object, key: string = randomUUID()) =>
    h.http().post(BASE).set('authorization', h.as(who)).set('idempotency-key', key).send(body);
  const command = (
    who: string,
    id: string,
    body: object,
    key: string = randomUUID(),
    ifMatch?: string,
  ) => {
    const req = h
      .http()
      .post(`${BASE}/${id}/commands`)
      .set('authorization', h.as(who))
      .set('idempotency-key', key);
    return (ifMatch === undefined ? req : req.set('if-match', ifMatch)).send(body);
  };
  const problem = (body: unknown) => problemDetails.parse(body);
  const draft = async (code: string, text: string, effectiveFrom: string, who = 'ir.one') =>
    disclosureVersion.parse((await write(who, { code, text, effectiveFrom }).expect(201)).body);
  const reference = async (code: string): Promise<DisclosureVersion> => {
    const found = (await versionsOf('viewer.one', code)).find((v) => v.version === 1);
    if (found === undefined) throw new Error(`no version 1 of ${code}`);
    return found;
  };
  const events = (action: string, entityId: string) =>
    h.runtime.db.query<{ actor_id: string; details: unknown }>(
      'select actor_id, details from audit.event where action = $1 and entity_id = $2 order by at',
      [action, entityId],
    );

  it('lists the reference wording to every signed-in role: version 1 of each code, Approved, of origin reference, with no author', async () => {
    for (const who of [
      'viewer.one',
      'deal.one',
      'ops.one',
      'head.one',
      'ir.one',
      'admin.one',
      'audit.one',
    ]) {
      const library = await list(who);
      expect(
        library.codes.map((c) => c.code),
        who,
      ).toEqual([
        'basis_gross',
        'classification',
        'entered_in_period',
        'no_mark',
        'stale_valuation',
        'weekly_classification',
      ]);
    }
    // No test moves version 1 of no_mark.
    expect(await reference('no_mark')).toMatchObject({
      version: 1,
      text: 'Not calculable: no locked mark on or before the end of the quarter.',
      effectiveFrom: '2000-01-01',
      effectiveTo: null,
      appliesTo: {
        reports: ['package'],
        bases: ['gross', 'net'],
        formats: ['xlsx', 'docx', 'pptx'],
      },
      state: 'Approved',
      origin: 'reference',
      writtenBy: null,
      approvedBy: null,
      approvedAt: null,
    });
    await h.http().get(BASE).expect(401);
  });

  it('investor relations write a Draft with the next version number, read by investor relations and approvers alone', async () => {
    const res = await write('ir.one', {
      code: 'classification',
      text: 'Highly Confidential: client data, prepared only for the client named in this package.',
      effectiveFrom: '2026-01-01',
    }).expect(201);
    const written = disclosureVersion.parse(res.body);
    expect(res.headers.etag).toBe('"1"');
    expect(written).toMatchObject({
      code: 'classification',
      version: 2,
      state: 'Draft',
      origin: 'written',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      writtenBy: { id: idOf('ir.one'), name: nameOf('ir.one') },
      approvedBy: null,
      // What it may be cited for is carried from the version before it.
      appliesTo: (await reference('classification')).appliesTo,
    });
    for (const who of ['ir.one', 'ir.two', 'head.one'])
      expect(
        (await versionsOf(who, 'classification')).map((v) => v.version),
        who,
      ).toEqual([2, 1]);
    for (const who of ['viewer.one', 'deal.one', 'ops.one', 'admin.one', 'audit.one'])
      expect(
        (await versionsOf(who, 'classification')).map((v) => v.version),
        who,
      ).toEqual([1]);
    // The event names the code and the version, never the words.
    expect(await events('disclosure.write', written.id)).toEqual([
      { actor_id: idOf('ir.one'), details: { code: 'classification', version: 2 } },
    ]);
  });

  it('replays a write for the same key: one Draft, one event', async () => {
    const key = randomUUID();
    const body = {
      code: 'entered_in_period',
      text: 'New this quarter: entered in the quarter, so it has no begin NAV.',
      effectiveFrom: '2026-01-01',
      appliesTo: { reports: ['package'], bases: ['gross'], formats: ['xlsx'] },
    };
    const first = await write('ir.one', body, key).expect(201);
    const again = await write('ir.one', body, key).expect(201);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(disclosureVersion.parse(first.body).appliesTo).toEqual(body.appliesTo);
    expect((await versionsOf('ir.one', 'entered_in_period')).map((v) => v.version)).toEqual([2, 1]);
    expect(await events('disclosure.write', disclosureVersion.parse(first.body).id)).toHaveLength(
      1,
    );
  });

  it('refuses a write by any other role, for a code the library does not hold, with other placeholders, or out of shape', async () => {
    const body = {
      code: 'no_mark',
      text: 'Not calculable: no locked mark at the quarter end.',
      effectiveFrom: '2026-01-01',
    };
    for (const who of ['viewer.one', 'deal.one', 'ops.one', 'head.one', 'admin.one', 'audit.one'])
      expect(problem((await write(who, body).expect(403)).body).type, who).toBe(
        `${PROBLEM}forbidden`,
      );
    const unknown = await write('ir.one', { ...body, code: 'house_view' }).expect(422);
    expect(problem(unknown.body)).toMatchObject({
      type: `${PROBLEM}workflow-precondition`,
      detail:
        'The library holds no code house_view: a version is written for a code the library holds.',
    });
    const placeholder = await write('ir.one', {
      code: 'stale_valuation',
      text: 'Carried at an earlier mark, rolled forward for cash flows since.',
      effectiveFrom: '2026-01-01',
    }).expect(422);
    expect(problem(placeholder.body).detail).toBe(
      'The wording of Stale valuation must hold the field {markDate} exactly once and no other field, as its earlier versions do. A report fills the field in.',
    );
    // A code whose wording has no field takes none: the refusal says so in its own words.
    const extra = await write('ir.one', {
      code: 'no_mark',
      text: 'Not calculable: no locked mark on or before {markDate}.',
      effectiveFrom: '2026-01-01',
    }).expect(422);
    expect(problem(extra.body).detail).toBe(
      'The wording of No mark has no field for a report to fill in, as its earlier versions have none. Write it without a name in braces.',
    );
    for (const bad of [
      { ...body, text: '' },
      { ...body, origin: 'reference' },
      { ...body, effectiveFrom: '2026-02-30' },
    ])
      expect(problem((await write('ir.one', bad).expect(400)).body).type).toBe(
        `${PROBLEM}validation`,
      );
    expect((await versionsOf('ir.one', 'no_mark')).map((v) => v.version)).toEqual([1]);
  });

  it('refuses a Draft whose wording holds a phrase the house style bans, naming the phrase, as it refuses a long dash', async () => {
    // The first banned phrase of config/style.json, the list the style scan reads, never spelled here.
    const phrase = h.app.get<HighlightStyle>(HIGHLIGHT_STYLE).bannedPhrases[0]!;
    const refused = await write('ir.one', {
      code: 'no_mark',
      text: `Not calculable: no locked mark at the quarter end, a ${phrase.toUpperCase()} gap.`,
      effectiveFrom: '2026-01-01',
    }).expect(422);
    expect(problem(refused.body)).toMatchObject({
      type: `${PROBLEM}workflow-precondition`,
      detail: DISCLOSURE_REFUSALS.bannedPhrase(phrase),
    });
    expect((await versionsOf('ir.one', 'no_mark')).map((v) => v.version)).toEqual([1]);
  });

  it('refuses a Draft no approval could ever put in effect, naming the day it must start after (review finding 12)', async () => {
    const v1 = await reference('no_mark');
    const refused = await write('ir.one', {
      code: 'no_mark',
      text: 'Not calculable: no locked mark at the quarter end.',
      effectiveFrom: '1999-12-31',
    }).expect(422);
    expect(problem(refused.body)).toMatchObject({
      type: `${PROBLEM}workflow-precondition`,
      detail: disclosureUnapprovableFrom('1999-12-31', [v1]),
    });
    expect(problem(refused.body).detail).toContain('could never be approved');
    expect((await versionsOf('ir.one', 'no_mark')).map((v) => v.version)).toEqual([1]);
  });

  it('approves a Draft only once no other version of its code is in effect on one of its days, and never by its author', async () => {
    const v2 = await draft(
      'basis_gross',
      'These figures are gross of all fees and carry.',
      '2026-01-01',
    );
    const v1 = await reference('basis_gross');
    // Version 1 has no end yet: the two would both be in effect from 1 January 2026.
    const clash = await command('head.one', v2.id, { command: 'approve' }).expect(422);
    expect(problem(clash.body)).toMatchObject({
      type: `${PROBLEM}workflow-precondition`,
      detail:
        'disclosure: Version 1 of this code has no last day, so it is in effect on Jan 1, 2026, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before Jan 1, 2026. This version can be approved after that.',
    });
    const retired = await command('head.one', v1.id, {
      command: 'retire',
      effectiveTo: '2025-12-31',
    }).expect(200);
    expect(disclosureVersion.parse(retired.body)).toMatchObject({
      version: 1,
      state: 'Retired',
      origin: 'reference',
      effectiveTo: '2025-12-31',
    });
    const approved = await command('head.one', v2.id, { command: 'approve' }).expect(200);
    expect(disclosureVersion.parse(approved.body)).toMatchObject({
      version: 2,
      state: 'Approved',
      writtenBy: { id: idOf('ir.one') },
      approvedBy: { id: idOf('head.one') },
    });
    expect(approved.headers.etag).toBe('"2"');
    expect(disclosureVersion.parse(approved.body).approvedBy?.name).toBe(nameOf('head.one'));
    expect(await events('disclosure.retire', v1.id)).toEqual([
      {
        actor_id: idOf('head.one'),
        details: {
          code: 'basis_gross',
          version: 1,
          state: { before: 'Approved', after: 'Retired' },
          effectiveTo: '2025-12-31',
        },
      },
    ]);
    expect(await events('disclosure.approve', v2.id)).toEqual([
      {
        actor_id: idOf('head.one'),
        details: { code: 'basis_gross', version: 2, state: { before: 'Draft', after: 'Approved' } },
      },
    ]);
    // Every signed-in role now reads both, the newest first.
    expect(
      (await versionsOf('viewer.one', 'basis_gross')).map((v) => [v.version, v.state]),
    ).toEqual([
      [2, 'Approved'],
      [1, 'Retired'],
    ]);
    // Nothing moves again: an Approved version is not approved twice, a Retired one never moves.
    expect(
      problem((await command('head.one', v2.id, { command: 'approve' }).expect(409)).body).type,
    ).toBe(`${PROBLEM}workflow-transition`);
    for (const body of [{ command: 'approve' }, { command: 'retire', effectiveTo: '2026-12-31' }])
      expect(problem((await command('head.one', v1.id, body).expect(409)).body).detail).toMatch(
        /is not allowed from Retired/,
      );
  });

  it('whoever wrote a version does not approve it, even holding both roles', async () => {
    const v2 = await draft(
      'weekly_classification',
      'Highly Confidential: internal report, for the investment team only.',
      '2026-01-01',
      'both.roles',
    );
    await command('head.one', (await reference('weekly_classification')).id, {
      command: 'retire',
      effectiveTo: '2025-12-31',
    }).expect(200);
    expect(
      problem((await command('both.roles', v2.id, { command: 'approve' }).expect(422)).body).detail,
    ).toBe('disclosure: whoever wrote a version does not approve it (SEC-5.6)');
    await command('head.two', v2.id, { command: 'approve' }).expect(200);
  });

  it('retires a version with an end on or after its first day, and only as an approver', async () => {
    const v1 = await reference('no_mark');
    expect(
      problem(
        (
          await command('head.one', v1.id, { command: 'retire', effectiveTo: '1999-12-31' }).expect(
            422,
          )
        ).body,
      ).detail,
    ).toBe('disclosure: a version is retired with an end date on or after its first day');
    expect(
      problem((await command('head.one', v1.id, { command: 'retire' }).expect(400)).body).type,
    ).toBe(`${PROBLEM}validation`);
    for (const who of ['ir.one', 'viewer.one', 'ops.one', 'audit.one'])
      expect(
        problem(
          (await command(who, v1.id, { command: 'retire', effectiveTo: '2030-12-31' }).expect(403))
            .body,
        ).type,
        who,
      ).toBe(`${PROBLEM}forbidden`);
    expect((await reference('no_mark')).state).toBe('Approved');
  });

  it('answers 404 for a version that is not there or not an id, and 412 for a stale If-Match', async () => {
    for (const id of [MISSING, 'not-an-id'])
      expect(
        problem((await command('head.one', id, { command: 'approve' }).expect(404)).body).type,
      ).toBe(`${PROBLEM}not-found`);
    const v2 = await draft(
      'stale_valuation',
      'Carried at the mark of {markDate}, rolled forward since.',
      '2026-01-01',
    );
    const stale = await command(
      'head.one',
      v2.id,
      { command: 'approve' },
      randomUUID(),
      '"7"',
    ).expect(412);
    expect(problem(stale.body).type).toBe(`${PROBLEM}stale-row-version`);
  });

  it('replays a command for the same key: it moves once and is audited once', async () => {
    const v1 = await reference('entered_in_period');
    const key = randomUUID();
    const body = { command: 'retire', effectiveTo: '2025-12-31' };
    const first = await command('head.one', v1.id, body, key).expect(200);
    const again = await command('head.one', v1.id, body, key).expect(200);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await events('disclosure.retire', v1.id)).toHaveLength(1);
  });
});
