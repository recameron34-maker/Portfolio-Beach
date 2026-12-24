import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdapterSet, MailMessage, Principal } from '@pb/adapters';
import type { MockAiClient } from '@pb/adapters/mocks';
import { bookOrigins, investmentDetail, problemDetails } from '@pb/contracts';
import type { BookKind, BookOrigins } from '@pb/contracts';
import { createLogger } from '../common/logging.js';
import { DbService } from '../db/db.service.js';
import { FlagsService } from '../flags/flags.service.js';
import { CAPTURE_SWITCH, CaptureService } from '../relationships/capture.service.js';
import type { CaptureResult } from '../relationships/capture.service.js';
import { bookAs, changesOf, countOf, problemsOf, rowsReader } from './book-kit.js';
import type { BookAs } from './book-kit.js';
import { dealKit } from './deal-kit.js';
import { enterAsNew, idOf, settle } from './doubles-kit.js';
import type { Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What comes after two records were joined (decision 0041 D39): whatever still says the name, the
 * address or the id of the one that closed finds the one that stays, and what stood behind a wall
 * under the one name stands behind it under the other.
 */

let h: Harness;
let ops: BookAs;

const TIDE = 'Example Tidewater Partners';
const TIDE_TWO = 'Tidewater Example Group';
const COVE = 'Trial Cove Holdings';
const COVE_LLC = 'Trial Cove Holdings, LLC';
const FIRST = 'ada@tidewater-partners.example';
const SECOND = 'a.sample@tidewater-group.example';

beforeAll(async () => {
  h = await startHarness({ bookReader: rowsReader, enableFlags: [CAPTURE_SWITCH] });
  ops = bookAs(h, 'ops.one');
  await enterAsNew(h, 'sponsor', { sponsor: TIDE });
  await enterAsNew(h, 'sponsor', { sponsor: TIDE_TWO }, 'sponsor');
}, 240_000);
afterAll(async () => {
  await h.close();
});

const query = <T extends object = Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> => h.runtime.db.query<T>(text, values);
const person = (externalId: string) => h.dataset.users.find((u) => u.externalId === externalId)!;
const principal = (externalId: string): Principal => {
  const { id, displayName, roles, clientIds } = person(externalId);
  return { userId: id, externalId, displayName, roles, clientIds };
};
const originsOf = async (kind: BookKind, id: string, who = 'ops.one'): Promise<BookOrigins> =>
  bookOrigins.parse(
    (
      await h
        .http()
        .get(`/api/v1/book/records/${kind}/${id}/origins`)
        .set('authorization', h.as(who))
        .expect(200)
    ).body,
  );

/** Mail as somebody's own mailbox holds it, read by the capture that reads the real one. */
async function captured(who: string, messages: readonly MailMessage[]): Promise<CaptureResult> {
  const { mail, ai } = h.runtime.adapters;
  const adapters: AdapterSet = {
    ...h.runtime.adapters,
    mail: {
      info: mail.info,
      healthCheck: () => mail.healthCheck(),
      listMessages: (mailbox) => Promise.resolve(messages.filter(({ to }) => to.includes(mailbox))),
    },
  };
  (ai as MockAiClient).register('interaction_summary', () => ({
    summary: 'They asked how the calendar of the next weeks looks.',
  }));
  const service = new CaptureService(
    h.app.get(DbService),
    adapters,
    createLogger('silent'),
    h.runtime.definitions,
    h.app.get(FlagsService),
  );
  const optedIn = await query(
    "select 1 from rel.capture_optin where user_id = $1 and 'mail' = any (scopes)",
    [person(who).id],
  );
  if (optedIn.length === 0) await service.optIn(principal(who), 'req-optin');
  return service.capture(principal(who), 'req-capture');
}
let sent = 0;
const mail = (from: string, who: string, body: string): MailMessage => ({
  id: `msg-after-${(sent += 1)}`,
  receivedAt: `${h.dataset.asOf}T08:00:00Z`,
  from,
  to: [person(who).email],
  subject: `Calendar, note ${sent}`,
  body,
  isInternalOnly: false,
});

describe('a sponsor that was closed', () => {
  let pair: Pair;

  it('is not lost for a file that waited: its rows go to the one that stays', async () => {
    pair = ['sponsor', await idOf(h, 'sponsor', TIDE), await idOf(h, 'sponsor', TIDE_TWO)];
    const staged = await ops.take(
      [
        { kind: 'fund', values: { fund: 'Example Tidewater Fund II', sponsor: TIDE_TWO } },
        { kind: 'fund', values: { fund: 'Example Tidewater Growth III', sponsor: 'Tidewater Ex' } },
      ],
      { names: [{ party: 'sponsor', name: 'Tidewater Ex', recordId: pair[2] }] },
      'funds.xlsx',
    );
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(staged.rows.map(({ links }) => links.find((l) => l.party === 'sponsor'))).toMatchObject([
      { recordId: pair[2] },
      { recordId: pair[2] },
    ]);
    await settle(h, pair);

    const inAll = await countOf(h, 'core.sponsor');
    const taken = await ops.command(staged.id, { command: 'approve' });
    expect(taken.rows.map(({ status }) => status)).toEqual(['promoted', 'promoted']);
    expect(await countOf(h, 'core.sponsor')).toBe(inAll);
    const funds = await query<{ sponsor_id: string }>(
      "select sponsor_id::text from core.sponsor_fund where name like 'Example Tidewater %'",
    );
    expect(funds).toEqual([{ sponsor_id: pair[1] }, { sponsor_id: pair[1] }]);
  });

  it('is found in the lists by the name it had, and by the one a file gave it', async () => {
    for (const name of [TIDE_TWO, 'tidewater ex'])
      expect((await ops.records('sponsor', `?q=${encodeURIComponent(name)}`)).items).toMatchObject([
        { id: pair[1], title: TIDE, otherNames: ['Tidewater Ex', TIDE_TWO] },
      ]);
    // A record with one name says nothing of others.
    const [other] = (await ops.records('sponsor', '?limit=1')).items;
    expect(other).not.toHaveProperty('otherNames');
  });

  it('leads to the one that stays where a form is still open on it', async () => {
    const entry = { kind: 'sponsor', recordId: pair[2], values: { description: 'Typed too late' } };
    const refused = await ops.post('entries', entry).expect(404);
    expect(problemDetails.parse(refused.body).detail).toBe(
      `This one was joined with another record since (${TIDE}), and the two are one now. Open that one and enter it there.`,
    );
    // Whoever may not read the one that stays is told what they are told of any record they do not see.
    const wall = randomUUID();
    await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Wall of the form']);
    await query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      [wall, pair[1]],
    );
    const outside = await ops.post('entries', entry).expect(404);
    expect(problemDetails.parse(outside.body).detail).toBe('Record not found');
    await query('delete from core.walled_record where wall_id = $1', [wall]);
  });

  it('keeps where it came from: the one that stays shows what wrote either of them', async () => {
    const { items } = await originsOf('sponsor', pair[1]);
    expect(items.map(({ fileName, added }) => [fileName, added])).toEqual([
      ['Sponsor form', true],
      ['Sponsor form', true],
    ]);
    expect((await originsOf('sponsor', pair[2])).items).toEqual([]);
  });

  it('is a company or a fund of the same kind: each list is searched by the other names', async () => {
    const [first, second] = ['Example Tidewater Fund II', 'Example Tidewater Growth III'];
    await settle(h, ['fund', await idOf(h, 'fund', first), await idOf(h, 'fund', second)]);
    expect((await ops.records('fund', '?q=growth%20iii')).items).toMatchObject([
      { title: first, otherNames: [second] },
    ]);
  });
});

describe('a person who was entered twice', () => {
  let pair: Pair;
  const people = (address: string) =>
    ops.records('contact', `?q=${encodeURIComponent(address)}`).then(({ items }) => items);

  it('is found by either address, and keeps the main one', async () => {
    await enterAsNew(h, 'contact', { fullName: 'Ada Sample', sponsor: TIDE, email: FIRST });
    await enterAsNew(h, 'contact', { fullName: 'Ada B. Sample', sponsor: TIDE, email: SECOND });
    // The words of an address stand in the name of their sponsor too, so a search finds both.
    const idOfWhom = async (address: string): Promise<string> =>
      (await people(address)).find(({ values }) => values.email === address)?.id ?? '';
    pair = ['contact', await idOfWhom(FIRST), await idOfWhom(SECOND)];
    await settle(h, pair);
    expect(await people(SECOND)).toMatchObject([{ id: pair[1], otherNames: [SECOND] }]);

    const inAll = await countOf(h, 'rel.contact');
    const staged = await ops.take([
      {
        kind: 'contact',
        values: { fullName: 'Ada Sample', sponsor: TIDE, email: SECOND, title: 'Partner' },
      },
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(changesOf(staged.rows[0])).toEqual(['Title: none to Partner']);
    await ops.command(staged.id, { command: 'approve' });
    expect(await people(FIRST)).toMatchObject([
      { id: pair[1], values: { email: FIRST, title: 'Partner' } },
    ]);
    expect(await countOf(h, 'rel.contact')).toBe(inAll);
  });

  it('keeps an address no other person is given', async () => {
    const other = await enterAsNew(h, 'contact', {
      fullName: 'Ben Trial',
      sponsor: TIDE,
      email: 'ben@tidewater-partners.example',
    });
    const refused = await ops
      .post('entries', {
        kind: 'contact',
        recordId: other.rows[0]?.recordId,
        values: { email: SECOND },
      })
      .expect(400);
    expect(JSON.stringify(refused.body)).toContain(
      'Another contact on record has this email address.',
    );
  });

  it('is given the other address as the main one by a form, and is still found by both', async () => {
    const file = await ops.enter({ kind: 'contact', recordId: pair[1], values: { email: SECOND } });
    expect(problemsOf(file.rows)).toEqual([]);
    for (const address of [FIRST, SECOND])
      expect(await people(address)).toMatchObject([
        { id: pair[1], values: { email: SECOND }, otherNames: [FIRST] },
      ]);
    await ops.enter({ kind: 'contact', recordId: pair[1], values: { email: FIRST } });
    expect(await people(SECOND)).toMatchObject([
      { values: { email: FIRST }, otherNames: [SECOND] },
    ]);
  });

  it('is on a call that a mail from the other address was summarized to', async () => {
    const message = mail(SECOND, 'deal.one', 'Hello,\n\nCould we find an hour in the next weeks?');
    expect(await captured('deal.one', [message])).toMatchObject({ read: 1, captured: 1 });
    const calls = await query<{ contact_id: string; sponsor_id: string }>(
      `select a.contact_id::text, i.sponsor_id::text from rel.interaction i
         join rel.interaction_attendee a on a.interaction_id = i.id and a.contact_id is not null
        where i.source_message_id = $1`,
      [message.id],
    );
    expect(calls).toEqual([
      { contact_id: pair[1], sponsor_id: await idOf(h, 'sponsor', TIDE, 'ops.one') },
    ]);
  });
});

describe('a company that was closed', () => {
  let stays: string;
  let position: string;

  it('is not opened again by a deal that was captured under its name', async () => {
    await enterAsNew(h, 'company', { company: COVE });
    await enterAsNew(h, 'company', { company: COVE_LLC }, 'company');
    stays = await idOf(h, 'company', COVE);
    await settle(h, ['company', stays, await idOf(h, 'company', COVE_LLC)]);
    const inAll = await countOf(h, 'core.portfolio_company');
    const fund = h.dataset.sponsorFunds.find((f) => f.strategy !== 'strategy.credit')!;
    const vehicle = h.dataset.vehicles.find((v) => v.vehicleType === 'vehicle_type.co_invest')!;
    const kit = dealKit(h);
    const closed = await kit.closed(
      {
        name: 'Project Cove',
        companyName: COVE_LLC,
        sponsorId: fund.sponsorId,
        sponsorFundId: fund.id,
        dealType: 'deal_type.co_invest_equity',
      },
      [{ vehicleId: vehicle.id, received: '4000000.00' }],
    );
    position = closed.positions[0]?.investmentId ?? '';
    const res = await kit.send('ops.one', 'get', `/api/v1/investments/${position}`);
    expect(investmentDetail.parse(res.body)).toMatchObject({
      companyId: stays,
      companyName: COVE,
    });
    expect(await countOf(h, 'core.portfolio_company')).toBe(inAll);
  });

  it('is not named in a summary once its investment stands behind a wall, whichever name a mail uses (SEC-5.3)', async () => {
    const wall = randomUUID();
    await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Wall of the mail']);
    for (const [entity, id] of [
      ['investment', position],
      ['sponsor', await idOf(h, 'sponsor', TIDE)],
    ] as const)
      await query(
        'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
        [wall, entity, id],
      );
    // Somebody of a sponsor that stands behind no wall.
    const [open] = h.mailbox.expectations.byScenario.capturable;
    const { from } = h.mailbox.messages.find(({ id }) => id === open)!;
    const messages = [
      mail(from, 'deal.one', `Hello,\n\nWe hear that ${COVE_LLC} is looking for a new home.`),
      mail(from, 'deal.one', `Hello,\n\nHave you met the team of ${TIDE_TWO} this year?`),
      mail(SECOND, 'deal.one', 'Hello,\n\nCould we find an hour in January?'),
      mail(from, 'deal.one', 'Hello,\n\nHow does your week look after the holidays?'),
    ];
    expect(await captured('deal.one', messages)).toMatchObject({
      read: 4,
      captured: 1,
      skipped: { excluded: 3 },
    });
  });
});
