import { disclosureUnapprovableFrom } from '@pb/workflows';
import { describe, expect, it } from 'vitest';
import { DISCLOSURE_REFUSALS, disclosureLibrary, disclosureVersion } from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion } from '@pb/contracts';
import type { PreviewFixtures, PreviewUser } from '../fixtures.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import {
  FixtureBuilder,
  USERS,
  disclosureLibraryFixture,
  problemOf,
  send,
} from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';
import { DISCLOSURES_PATH } from './disclosures.js';
import { highlightStyle } from './extraction.js';

/**
 * The disclosure library in the static preview (docs/18 section 20, decision 0031 D25), against
 * what the API does (apps/api/src/test/disclosures.test.ts): the recorded reference wording
 * seeds the session, investor relations write a Draft that only they and the approvers read,
 * an approver who did not write it approves it once no other version of its code is in effect
 * on one of its days, and retires a version with an end date, each refusal in the API's words.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
const MISSING = 'f1000000-0000-4000-8000-0000000000ff';

/** Investor relations alone, beside the users of the other preview tests. */
const RELATIONS: PreviewUser = {
  externalId: 'ir.one',
  userId: '40000000-0000-4000-8000-000000000009',
  displayName: 'Test Relations',
  roles: ['investor_relations'],
};
const users: PreviewUser[] = [...Object.values(USERS), RELATIONS];

/** Each user's sign-in and the library as the build records it, before anything is written. */
function world(): PreviewFixtures {
  const b = new FixtureBuilder(users);
  for (const user of users) {
    b.add(user.externalId, '/api/v1/auth/me', {
      userId: user.userId,
      externalId: user.externalId,
      displayName: user.displayName,
      roles: user.roles,
      clientIds: [],
      mockIdentity: true,
    });
    b.add(user.externalId, DISCLOSURES_PATH, disclosureLibraryFixture());
  }
  return b.build();
}

interface Session {
  f: typeof fetch;
  state: PreviewState;
}
function session(): Session {
  let ids = 0;
  let ticks = 0;
  const state = createPreviewState();
  return {
    f: createPreviewFetch(world(), never, {
      env: {
        newId: () => `8d000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
        now: () => new Date(Date.UTC(2025, 6, 1, 9, 0, 0) + ++ticks * 1000).toISOString(),
      },
      state,
    }),
    state,
  };
}

const list = async (s: Session, who: string): Promise<DisclosureLibrary> => {
  const res = await send(s.f, who, 'GET', DISCLOSURES_PATH);
  expect(res.status, who).toBe(200);
  return disclosureLibrary.parse(res.json);
};
const versionsOf = async (s: Session, who: string, code: string): Promise<DisclosureVersion[]> =>
  (await list(s, who)).codes.find((c) => c.code === code)?.versions ?? [];
const write = (s: Session, who: string, body: object): Promise<Answer> =>
  send(s.f, who, 'POST', DISCLOSURES_PATH, body);
const command = (
  s: Session,
  who: string,
  id: string,
  body: object,
  ifMatch?: string,
): Promise<Answer> =>
  send(
    s.f,
    who,
    'POST',
    `${DISCLOSURES_PATH}/${id}/commands`,
    body,
    ifMatch === undefined ? {} : { 'if-match': ifMatch },
  );
const draft = async (
  s: Session,
  code: string,
  text: string,
  effectiveFrom: string,
  who = RELATIONS.externalId,
): Promise<DisclosureVersion> => {
  const res = await write(s, who, { code, text, effectiveFrom });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return disclosureVersion.parse(res.json);
};
const reference = async (s: Session, code: string): Promise<DisclosureVersion> => {
  const found = (await versionsOf(s, USERS.viewer.externalId, code)).find((v) => v.version === 1);
  if (found === undefined) throw new Error(`no version 1 of ${code}`);
  return found;
};

describe('the disclosure library in the preview', () => {
  it('lists the recorded reference wording to every signed-in role, each code in order', async () => {
    const s = session();
    for (const user of users)
      expect(
        (await list(s, user.externalId)).codes.map((c) => [
          c.code,
          c.versions.map((v) => v.version),
        ]),
        user.externalId,
      ).toEqual([
        ['basis_gross', [1]],
        ['classification', [1]],
        ['entered_in_period', [1]],
        ['no_mark', [1]],
        ['stale_valuation', [1]],
        ['weekly_classification', [1]],
      ]);
    expect(await reference(s, 'no_mark')).toMatchObject({
      state: 'Approved',
      origin: 'reference',
      writtenBy: null,
      approvedBy: null,
    });
    expect((await send(s.f, 'nobody', 'GET', DISCLOSURES_PATH)).status).toBe(401);
  });

  it('investor relations write a Draft with the next version number, read by investor relations and approvers alone', async () => {
    const s = session();
    const res = await write(s, RELATIONS.externalId, {
      code: 'classification',
      text: 'Highly Confidential: client data, prepared only for the client named in this package.',
      effectiveFrom: '2026-01-01',
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('etag')).toBe('"1"');
    expect(disclosureVersion.parse(res.json)).toMatchObject({
      code: 'classification',
      version: 2,
      state: 'Draft',
      origin: 'written',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      writtenBy: { id: RELATIONS.userId, name: RELATIONS.displayName },
      approvedBy: null,
      approvedAt: null,
      // What it may be cited for is carried from the version before it.
      appliesTo: (await reference(s, 'classification')).appliesTo,
    });
    for (const who of [RELATIONS.externalId, USERS.head.externalId, USERS.all.externalId])
      expect(
        (await versionsOf(s, who, 'classification')).map((v) => v.version),
        who,
      ).toEqual([2, 1]);
    // Whoever may not read a Draft does not learn it exists.
    for (const who of [USERS.viewer, USERS.deal, USERS.ops, USERS.admin].map((u) => u.externalId))
      expect(
        (await versionsOf(s, who, 'classification')).map((v) => v.version),
        who,
      ).toEqual([1]);
    // The activity names the code and the version, never the words.
    expect(s.state.audit.map((e) => [e.action, e.actorExternalId, e.details])).toEqual([
      ['disclosure.write', RELATIONS.externalId, { code: 'classification', version: 2 }],
    ]);
  });

  it('refuses a write by any other role, for a code the library does not hold, with other placeholders, with a phrase the house style bans, or out of shape', async () => {
    const s = session();
    const body = {
      code: 'no_mark',
      text: 'Not calculable: no locked mark at the quarter end.',
      effectiveFrom: '2026-01-01',
    };
    for (const who of [USERS.viewer, USERS.deal, USERS.ops, USERS.head, USERS.admin])
      expect(problemOf(await write(s, who.externalId, body)).code, who.externalId).toBe(
        'forbidden',
      );
    const unknown = await write(s, RELATIONS.externalId, { ...body, code: 'house_view' });
    expect(unknown.status).toBe(422);
    expect(problemOf(unknown)).toEqual({
      code: 'workflow-precondition',
      detail:
        'The library holds no code house_view: a version is written for a code the library holds.',
    });
    const placeholder = await write(s, RELATIONS.externalId, {
      code: 'stale_valuation',
      text: 'Carried at an earlier mark, rolled forward for cash flows since.',
      effectiveFrom: '2026-01-01',
    });
    expect(placeholder.status).toBe(422);
    expect(problemOf(placeholder).detail).toBe(
      'The wording of Stale valuation must hold the field {markDate} exactly once and no other field, as its earlier versions do. A report fills the field in.',
    );
    // A code whose wording has no field takes none: the refusal says so in its own words.
    const extra = await write(s, RELATIONS.externalId, {
      code: 'no_mark',
      text: 'Not calculable: no locked mark on or before {markDate}.',
      effectiveFrom: '2026-01-01',
    });
    expect(extra.status).toBe(422);
    expect(problemOf(extra).detail).toBe(
      'The wording of No mark has no field for a report to fill in, as its earlier versions have none. Write it without a name in braces.',
    );
    // The first banned phrase of config/style.json, the list the style scan reads, never spelled here.
    const phrase = highlightStyle().bannedPhrases[0]!;
    const banned = await write(s, RELATIONS.externalId, {
      ...body,
      text: `Not calculable: no locked mark at the quarter end, a ${phrase.toUpperCase()} gap.`,
    });
    expect(banned.status).toBe(422);
    expect(problemOf(banned)).toEqual({
      code: 'workflow-precondition',
      detail: DISCLOSURE_REFUSALS.bannedPhrase(phrase),
    });
    for (const bad of [
      { ...body, text: '' },
      { ...body, origin: 'reference' },
      { ...body, effectiveFrom: '2026-02-30' },
    ]) {
      const refused = await write(s, RELATIONS.externalId, bad);
      expect(refused.status).toBe(400);
      expect(problemOf(refused).code).toBe('validation');
    }
    expect((await versionsOf(s, RELATIONS.externalId, 'no_mark')).map((v) => v.version)).toEqual([
      1,
    ]);
    expect(s.state.audit).toEqual([]);
  });

  it('refuses a Draft no approval could ever put in effect, as the API does (review finding 12)', async () => {
    const s = session();
    const v1 = await reference(s, 'no_mark');
    const refused = await write(s, RELATIONS.externalId, {
      code: 'no_mark',
      text: 'Not calculable: no locked mark at the quarter end.',
      effectiveFrom: v1.effectiveFrom,
    });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: disclosureUnapprovableFrom(v1.effectiveFrom, [v1]),
    });
    expect((await versionsOf(s, RELATIONS.externalId, 'no_mark')).map((v) => v.version)).toEqual([
      1,
    ]);
  });

  it('approves a Draft once no other version of its code is in effect on one of its days, after a retirement', async () => {
    const s = session();
    const v2 = await draft(
      s,
      'basis_gross',
      'These figures are gross of all fees and carry.',
      '2026-01-01',
    );
    const v1 = await reference(s, 'basis_gross');
    const clash = await command(s, USERS.head.externalId, v2.id, { command: 'approve' });
    expect(clash.status).toBe(422);
    expect(problemOf(clash)).toEqual({
      code: 'workflow-precondition',
      detail:
        'disclosure: Version 1 of this code has no last day, so it is in effect on Jan 1, 2026, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before Jan 1, 2026. This version can be approved after that.',
    });
    const retired = await command(s, USERS.head.externalId, v1.id, {
      command: 'retire',
      effectiveTo: '2025-12-31',
    });
    expect(retired.status).toBe(200);
    expect(retired.headers.get('etag')).toBe('"2"');
    expect(disclosureVersion.parse(retired.json)).toMatchObject({
      version: 1,
      state: 'Retired',
      origin: 'reference',
      effectiveTo: '2025-12-31',
    });
    const approved = await command(s, USERS.head.externalId, v2.id, { command: 'approve' });
    expect(approved.status).toBe(200);
    expect(approved.headers.get('etag')).toBe('"2"');
    expect(disclosureVersion.parse(approved.json)).toMatchObject({
      version: 2,
      state: 'Approved',
      writtenBy: { id: RELATIONS.userId },
      approvedBy: { id: USERS.head.userId, name: USERS.head.displayName },
      // The third tick of the clock: the write and the retirement took the first two.
      approvedAt: '2025-07-01T09:00:03.000Z',
    });
    // Every signed-in role now reads both, the newest first.
    expect(
      (await versionsOf(s, USERS.viewer.externalId, 'basis_gross')).map((v) => [
        v.version,
        v.state,
      ]),
    ).toEqual([
      [2, 'Approved'],
      [1, 'Retired'],
    ]);
    expect(s.state.audit.map((e) => [e.action, e.from, e.to, e.details])).toEqual([
      ['disclosure.write', null, 'Draft', { code: 'basis_gross', version: 2 }],
      [
        'disclosure.retire',
        'Approved',
        'Retired',
        { code: 'basis_gross', version: 1, effectiveTo: '2025-12-31' },
      ],
      ['disclosure.approve', 'Draft', 'Approved', { code: 'basis_gross', version: 2 }],
    ]);
    // Nothing moves again: an Approved version is not approved twice, a Retired one never moves.
    expect(
      problemOf(await command(s, USERS.head.externalId, v2.id, { command: 'approve' })).code,
    ).toBe('workflow-transition');
    for (const body of [{ command: 'approve' }, { command: 'retire', effectiveTo: '2026-12-31' }])
      expect(problemOf(await command(s, USERS.head.externalId, v1.id, body)).detail).toMatch(
        /is not allowed from Retired/,
      );
  });

  it('whoever wrote a version does not approve it, even holding both roles', async () => {
    const s = session();
    const v2 = await draft(
      s,
      'weekly_classification',
      'Highly Confidential: internal report, for the investment team only.',
      '2026-01-01',
      USERS.all.externalId,
    );
    const v1 = await reference(s, 'weekly_classification');
    expect(
      (
        await command(s, USERS.head.externalId, v1.id, {
          command: 'retire',
          effectiveTo: '2025-12-31',
        })
      ).status,
    ).toBe(200);
    const own = await command(s, USERS.all.externalId, v2.id, { command: 'approve' });
    expect(own.status).toBe(422);
    expect(problemOf(own).detail).toBe(
      'disclosure: whoever wrote a version does not approve it (SEC-5.6)',
    );
    expect((await command(s, USERS.head.externalId, v2.id, { command: 'approve' })).status).toBe(
      200,
    );
  });

  it('retires a version with an end on or after its first day, and only as an approver', async () => {
    const s = session();
    const v1 = await reference(s, 'no_mark');
    const early = await command(s, USERS.head.externalId, v1.id, {
      command: 'retire',
      effectiveTo: '1999-12-31',
    });
    expect(early.status).toBe(422);
    expect(problemOf(early).detail).toBe(
      'disclosure: a version is retired with an end date on or after its first day',
    );
    const shapeless = await command(s, USERS.head.externalId, v1.id, { command: 'retire' });
    expect(shapeless.status).toBe(400);
    for (const who of [RELATIONS, USERS.viewer, USERS.ops, USERS.admin])
      expect(
        problemOf(
          await command(s, who.externalId, v1.id, { command: 'retire', effectiveTo: '2030-12-31' }),
        ).code,
        who.externalId,
      ).toBe('forbidden');
    expect((await reference(s, 'no_mark')).state).toBe('Approved');
  });

  it('answers a command by anyone but an approver with 403 whatever the id, as the API does (review finding 14)', async () => {
    const s = session();
    const v2 = await draft(
      s,
      'no_mark',
      'Not calculable: no locked mark at the quarter end.',
      '2026-01-01',
    );
    for (const who of [USERS.viewer, USERS.ops, USERS.admin])
      for (const id of [v2.id, MISSING])
        expect(
          (await command(s, who.externalId, id, { command: 'approve' })).status,
          `${who.externalId} ${id}`,
        ).toBe(403);
  });

  it('answers 404 for a version that is not there or not an id, and 412 for a stale If-Match', async () => {
    const s = session();
    for (const id of [MISSING, 'not-an-id']) {
      const res = await command(s, USERS.head.externalId, id, { command: 'approve' });
      expect(res.status, id).toBe(404);
      expect(problemOf(res).code).toBe('not-found');
    }
    const v2 = await draft(
      s,
      'stale_valuation',
      'Carried at the mark of {markDate}, rolled forward since.',
      '2026-01-01',
    );
    const stale = await command(s, USERS.head.externalId, v2.id, { command: 'approve' }, '"7"');
    expect(stale.status).toBe(412);
    expect(problemOf(stale).code).toBe('stale-row-version');
  });

  it('forgets what the session wrote on a reset, and seeds the recorded wording again', async () => {
    const s = session();
    await draft(s, 'entered_in_period', 'New this quarter: entered in the quarter.', '2026-01-01');
    expect(
      (await versionsOf(s, RELATIONS.externalId, 'entered_in_period')).map((v) => v.version),
    ).toEqual([2, 1]);
    expect((await send(s.f, RELATIONS.externalId, 'POST', '/api/v1/preview/reset')).status).toBe(
      200,
    );
    expect(
      (await versionsOf(s, RELATIONS.externalId, 'entered_in_period')).map((v) => v.version),
    ).toEqual([1]);
  });
});
