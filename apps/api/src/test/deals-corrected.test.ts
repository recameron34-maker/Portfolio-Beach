import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dealDossier } from '@pb/contracts';
import type { BookValues, DealDossier } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/synthetic';
import {
  CO_INVEST,
  CO_INVEST_TWO,
  bookAs,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { dealKit } from './deal-kit.js';
import type { DealKit } from './deal-kit.js';
import { doublesAs, idOf, settle } from './doubles-kit.js';
import type { Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';

/*
 * Deals in a book that is corrected (decision 0041 D33 and D39). What somebody said of a deal since
 * holds it, in words of its own; what they withdrew again on its page holds nothing. What a file
 * changed of a deal goes back field by field, and what a deal says of a fund or of a person follows
 * when two of them are joined.
 */

let h: Harness;
let ops: BookAs;
let kit: DealKit;

const SPONSOR = 'Trial Avocet Partners';
const FUND = 'Trial Avocet Fund I';
const NEXT = 'Trial Avocet Fund II';
const person = (fullName: string, email: string): GivenRow => ({
  kind: 'contact',
  values: { sponsor: SPONSOR, fullName, email },
});
const deal = (name: string, values: BookValues = {}): GivenRow => ({
  kind: 'deal',
  values: {
    name,
    company: `Works of ${name}`,
    sponsor: SPONSOR,
    dealType: 'deal_type.co_invest_equity',
    receivedDate: '2025-02-01',
    ...values,
  },
});

/** A second approver: one who asks for something is never the one who decides on it. */
const ANOTHER_HEAD: SyntheticDataset['users'][number] = {
  id: '5e000000-0000-4000-8000-000000000002',
  externalId: 'head.two',
  displayName: 'Test head two',
  email: 'head.two@portfolio-beach.example',
  roles: ['approver'],
  clientIds: [],
};

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [ANOTHER_HEAD],
  });
  ops = bookAs(h, 'ops.one');
  kit = dealKit(h);
  await takeAndApprove(ops, [
    ...smallBook,
    { kind: 'sponsor', values: { sponsor: SPONSOR } },
    { kind: 'fund', values: { sponsor: SPONSOR, fund: FUND } },
    { kind: 'fund', values: { sponsor: SPONSOR, fund: NEXT } },
  ]);
}, 180_000);
afterAll(async () => {
  await h.close();
});

const at = (id: string, rest = ''): string => `/api/v1/opportunities/${id}${rest}`;
const dealId = async (name: string): Promise<string> => {
  const { items } = await ops.records('deal', `?q=${encodeURIComponent(name)}`);
  expect(items.map(({ values }) => values.name)).toEqual([name]);
  return items[0]?.id ?? '';
};
const say = async (
  who: string,
  method: 'post' | 'put',
  id: string,
  rest: string,
  body: object,
): Promise<DealDossier> => {
  const res = await kit.send(who, method, at(id, rest), body);
  expect([200, 201], JSON.stringify(res.body)).toContain(res.status);
  return dealDossier.parse(res.body);
};
/** What a member of the portal is called. */
const nameOf = async (who: string): Promise<string> =>
  (
    await h.runtime.db.query<{ name: string }>(
      'select display_name as name from core.app_user where external_id = $1',
      [who],
    )
  )[0]?.name ?? '';
const statusOf = async (id: string): Promise<number> =>
  (await kit.send('head.one', 'get', at(id, '/dossier'))).status;

interface Case {
  /** What the file says of the deal beside its name. */
  values?: BookValues;
  /** What somebody does on the page of the deal. */
  does: (id: string) => Promise<unknown>;
  because?: 'report';
  words: string;
  /** How they withdraw it again: then the deal goes with its file. */
  undoes?: (id: string) => Promise<unknown>;
}
const dossier = async (id: string): Promise<DealDossier> =>
  dealDossier.parse((await kit.send('deal.one', 'get', at(id, '/dossier'))).body);
const PART = 'recommendation';

const cases: Readonly<Record<string, Case>> = {
  'what became of a deal we passed on': {
    values: { outcome: 'deal_outcome.passed', decidedOn: '2025-02-20' },
    does: (id) =>
      say('deal.one', 'post', id, '/follow-ups', {
        knownOn: '2025-05-01',
        what: 'Somebody else bought it',
        source: 'Trade press',
      }),
    words: 'What became of a deal we passed on was noted on its page.',
  },
  'a look for a conflict': {
    does: (id) => say('head.one', 'post', id, '/conflict-checks', { result: 'none' }),
    words: 'An approver looked for a conflict on a deal and said what came of it.',
  },
  'a background check': {
    does: (id) => say('deal.one', 'post', id, '/background-checks', { subject: 'sponsor' }),
    words:
      'A background check was asked for. One that is still open can be cancelled on the page of the deal, then these can be taken back.',
    undoes: async (id) => {
      const check = (await dossier(id)).background?.checks[0]?.id ?? '';
      await say('deal.one', 'post', id, `/background-checks/${check}/commands`, {
        command: 'cancel',
      });
    },
  },
  'a part of its papers': {
    does: (id) =>
      say('deal.one', 'put', id, `/paper-parts/${PART}`, { words: 'Buy it', basedOn: null }),
    words:
      'Somebody wrote a part of the papers of a deal. Once it is empty again, these can be taken back.',
    undoes: async (id) => {
      const part = (await dossier(id)).papers.parts.find((one) => one.part === PART);
      await say('deal.one', 'put', id, `/paper-parts/${PART}`, {
        words: '',
        basedOn: part?.rowVersion ?? null,
      });
    },
  },
  'a paper that was sent': {
    does: (id) => say('deal.one', 'post', id, '/papers', { kind: 'first_look' }),
    because: 'report',
    words: 'A paper of a deal was sent with them since.',
  },
  'a vote of the committee': {
    does: (id) =>
      h.runtime.db.query(
        `insert into deal.ic_vote (opportunity_id, member_id, vote, comment)
           select $1, id, 'for', 'Agreed' from core.app_user where external_id = 'head.one'`,
        [id],
      ),
    words: 'A member of the committee voted on a deal.',
  },
  'a split between our vehicles': {
    does: async (id) =>
      say('deal.one', 'post', id, '/splits', {
        amount: '1000000.00',
        lines: [
          { vehicleId: await idOf(h, 'vehicle', CO_INVEST), asked: '600000', amount: '900000' },
          { vehicleId: await idOf(h, 'vehicle', CO_INVEST_TWO), asked: '600000', amount: '100000' },
        ],
        reason: 'More for the first',
      }),
    words:
      'A split of a deal between the vehicles was sent. One that waits for an answer can be withdrawn on the page of the deal, then these can be taken back.',
    undoes: async (id) => {
      const split = (await dossier(id)).split.versions[0]?.id ?? '';
      await say('deal.one', 'post', id, `/splits/${split}/commands`, { command: 'withdraw' });
    },
  },
};

describe('a deal of a file that somebody worked on since', () => {
  it.each(Object.keys(cases))('is held by %s, in words of its own', async (called) => {
    const { values, does, because = 'work', words, undoes } = cases[called]!;
    const name = `Project Held by ${called}`;
    const file = await takeAndApprove(ops, [deal(name, values)]);
    const id = await dealId(name);
    await does(id);
    const { leaves, stays } = await takeBackAs(h, 'head.one').show(file.id);
    expect(leaves).toEqual([]);
    expect(
      stays.map((stay) => [
        stay.because,
        stay.words,
        stay.rows.map(({ called: one, count }) => `${count} ${one}`),
      ]),
    ).toEqual([[because, words, ['1 deal']]]);
    if (undoes === undefined) return;
    await undoes(id);
    await takeItBack(h, file.id);
    expect(await statusOf(id)).toBe(404);
  });
});

describe('what a file says otherwise of a deal', () => {
  /** What the page of taking a file back says goes back of its one deal. */
  const goingBack = async (fileId: string): Promise<string[]> => {
    const { goesBack, leaves, stays } = await takeBackAs(h, 'ops.one').show(fileId);
    expect([leaves, stays]).toEqual([[], []]);
    expect(goesBack.length).toBe(1);
    return (goesBack[0]?.changes ?? []).map(
      ({ label, now, before }) => `${label}: ${now ?? '-'}, before ${before ?? '-'}`,
    );
  };

  it('goes back value by value, as its page has them', async () => {
    const NAME = 'Project Otherwise';
    const same: BookValues = {
      company: NEXT,
      fund: NEXT,
      dealType: 'deal_type.primary_fund',
    };
    await takeAndApprove(ops, [
      deal(NAME, {
        ...same,
        answerBy: '2025-07-15',
        expectedClose: '2025-08-29',
        nextStep: 'Call them',
        strategy: 'strategy.buyout',
        roundSize: '500000000.00',
        targetCommitment: '8000000.00',
        offeredAmount: '10000000.00',
        offeredFee: '0.0100',
        offeredCarry: '0.1000',
        offeredCostShare: '0.0500',
        termsFrom: 'Their first letter',
      }),
    ]);
    const before = await wholeBook(h);
    const file = await takeAndApprove(ops, [
      deal(NAME, {
        ...same,
        currency: 'EUR',
        answerBy: '2025-07-31',
        expectedClose: '2025-09-30',
        nextStep: 'Read their data room',
        parkedUntil: '2025-07-10',
        owner: await nameOf('deal.two'),
        strategy: 'strategy.growth',
        roundSize: '600000000.00',
        targetCommitment: '9000000.00',
        offeredAmount: '12000000.00',
        offeredFee: '0.0150',
        offeredCarry: '0.1250',
        offeredCostShare: '0.0600',
        termsFrom: 'Their second letter',
        previousFund: FUND,
      }),
    ]);
    const [now, then] = [await nameOf('deal.two'), await nameOf('ops.one')];
    expect((await goingBack(file.id)).sort()).toEqual([
      'Answer by: Jul 31, 2025, before Jul 15, 2025',
      'Carry offered: 12.5%, before 10%',
      'Currency: EUR, before USD',
      `Deal lead: ${now}, before ${then}`,
      'Expected close: Sep 30, 2025, before Aug 29, 2025',
      'Fee offered: 1.5%, before 1%',
      'Fund before it: Trial Avocet Fund I, before -',
      'Next step: Read their data room, before Call them',
      'Offered to us: EUR 12,000,000, before 10,000,000',
      'Our share of costs: 6%, before 5%',
      'Parked until: Jul 10, 2025, before -',
      'Size of the round: EUR 600,000,000, before 500,000,000',
      'Strategy: Growth, before Buyout',
      'Target commitment: EUR 9,000,000, before 8,000,000',
      'Terms from: Their second letter, before Their first letter',
    ]);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('goes back with where a finished deal stands, whose answer the file put right', async () => {
    const NAME = 'Project Answered Otherwise';
    await takeAndApprove(ops, [
      deal(NAME, {
        outcome: 'deal_outcome.passed',
        decidedOn: '2025-02-20',
        passReason: 'pass_reason.valuation',
        askedAmount: '5000000.00',
        note: 'Too dear for us',
      }),
    ]);
    const before = await wholeBook(h);
    const file = await takeAndApprove(ops, [
      deal(NAME, {
        outcome: 'deal_outcome.taken',
        decidedOn: '2025-02-24',
        askedAmount: '6000000.00',
        receivedAmount: '4000000.00',
      }),
    ]);
    expect((await goingBack(file.id)).sort()).toEqual([
      'Amount asked for: 6,000,000, before 5,000,000',
      'Amount received: 4,000,000, before -',
      'Decision date: Feb 24, 2025, before Feb 20, 2025',
      'Outcome: Taken, before Passed',
      'Pass note: -, before Too dear for us',
      'Pass reason: -, before Valuation',
      'Stage: Closed, before Passed',
    ]);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('a deal that a file gives in another currency', () => {
  const inEuros = (name: string, values: BookValues = {}): GivenRow =>
    deal(name, { currency: 'EUR', targetCommitment: '7000000.00', ...values });
  const currencyOf = async (id: string): Promise<string> =>
    (
      await h.runtime.db.query<{ currency: string }>(
        'select currency from deal.opportunity where id = $1',
        [id],
      )
    )[0]?.currency ?? '';

  it('is in it only where the file gives each of its amounts again', async () => {
    const NAME = 'Project Euro Terms';
    await takeAndApprove(ops, [
      deal(NAME, { targetCommitment: '8000000.00', offeredAmount: '10000000.00' }),
    ]);
    const one = await ops.read([inEuros(NAME)]);
    expect(problemsOf(one.rows)).toEqual([
      'Sheet 1 2: This is in EUR, and the deal is on record in USD. Nothing is converted on the way in: give it in USD, or give every amount of the deal in EUR. This row leaves out: Offered to us.',
    ]);
    const each = await ops.read([inEuros(NAME, { offeredAmount: '9000000.00' })]);
    expect(problemsOf(each.rows)).toEqual([]);
  });

  it('stays in it once shares were set in it, with every amount the file gave', async () => {
    const NAME = 'Project Euro Shares';
    await takeAndApprove(ops, [deal(NAME, { targetCommitment: '8000000.00' })]);
    const id = await dealId(NAME);
    const file = await takeAndApprove(ops, [inEuros(NAME)]);
    await say('deal.one', 'post', id, '/splits', {
      amount: '1000000.00',
      lines: [
        { vehicleId: await idOf(h, 'vehicle', CO_INVEST), asked: '600000', amount: '900000' },
        { vehicleId: await idOf(h, 'vehicle', CO_INVEST_TWO), asked: '600000', amount: '100000' },
      ],
      reason: 'More for the first',
    });
    const held = await takeBackAs(h, 'head.one').show(file.id);
    expect(held.goesBack).toEqual([]);
    expect(held.stays.map(({ because, words }) => [because, words])).toEqual([
      ['work', cases['a split between our vehicles']?.words],
    ]);
    const split = (await dossier(id)).split.versions[0]?.id ?? '';
    await say('deal.one', 'post', id, `/splits/${split}/commands`, { command: 'withdraw' });
    await takeItBack(h, file.id);
    expect(await currencyOf(id)).toBe('USD');
  });

  it('takes no other currency while a split of it is on record', async () => {
    const NAME = 'Project Split In Dollars';
    await takeAndApprove(ops, [deal(NAME)]);
    const id = await dealId(NAME);
    await say('deal.one', 'post', id, '/splits', {
      amount: '1000000.00',
      lines: [
        { vehicleId: await idOf(h, 'vehicle', CO_INVEST), asked: '600000', amount: '900000' },
        { vehicleId: await idOf(h, 'vehicle', CO_INVEST_TWO), asked: '600000', amount: '100000' },
      ],
      reason: 'More for the first',
    });
    const { rows } = await ops.read([inEuros(NAME)]);
    expect(problemsOf(rows)).toEqual([
      expect.stringContaining(`${NAME} has amounts on record in USD, so it stays in USD`),
    ]);
  });
});

describe('what a file says otherwise of a fund', () => {
  it('goes back as its page has it', async () => {
    const fund = (values: BookValues): GivenRow => ({
      kind: 'fund',
      values: { sponsor: SPONSOR, fund: FUND, ...values },
    });
    await takeAndApprove(ops, [
      fund({
        nextRaise: '2026-03-31',
        investedShare: '0.8500',
        investedAsOf: '2025-03-31',
        decidedBy: 'The committee of 2021',
        wantedToSee: 'A sale at a profit',
      }),
    ]);
    const before = await wholeBook(h);
    const file = await takeAndApprove(ops, [
      fund({
        nextRaise: '2026-06-30',
        investedShare: '0.9000',
        investedAsOf: '2025-05-31',
        decidedBy: 'The committee of 2022',
        wantedToSee: 'Two sales at a profit',
      }),
    ]);
    const { goesBack } = await takeBackAs(h, 'ops.one').show(file.id);
    expect(
      goesBack
        .flatMap(({ changes }) =>
          changes.map(
            ({ label, now, before: was }) => `${label}: ${now ?? '-'}, before ${was ?? '-'}`,
          ),
        )
        .sort(),
    ).toEqual([
      'Expected to raise next: Jun 30, 2026, before Mar 31, 2026',
      'Invested as of: May 31, 2025, before Mar 31, 2025',
      'Share invested: 90%, before 85%',
      'What they wanted to see: Two sales at a profit, before A sale at a profit',
      'Who decided last time: The committee of 2022, before The committee of 2021',
    ]);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('a file with a restricted name', () => {
  it('is taken back by those who read the register, and tells others only that rows are hidden', async () => {
    const NAME = 'Trial Register Mills';
    const head = bookAs(h, 'head.one');
    const before = await wholeBook(h);
    const file = await ops.take([
      { kind: 'restricted_name', values: { name: NAME, reason: 'We advise a buyer of it' } },
    ]);
    await head.command(file.id, { command: 'approve' });
    const { leaves, stays } = await takeBackAs(h, 'head.one').show(file.id);
    expect([leaves, stays]).toEqual([
      [{ called: 'restricted name', count: 1, titles: [NAME] }],
      [],
    ]);
    const others = await takeBackAs(h, 'ops.one').show(file.id);
    expect(JSON.stringify(others)).not.toContain(NAME);
    expect(others).toMatchObject({ leaves: [], goesBack: [], goingBack: 0, stays: [] });
    expect(others.stops).toMatch(/^Some rows of this file are not shown to you/);
    await takeItBack(h, file.id, { asker: 'head.one', approver: 'head.two' });
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('two entries of one person at a sponsor', () => {
  const twice = async (name: string): Promise<Pair> => {
    const emails = ['one', 'other'].map(
      (which) => `${name.toLowerCase().replace(' ', '.')}.${which}@avocet.example`,
    );
    await takeAndApprove(
      ops,
      emails.map((email) => person(name, email)),
    );
    const { items } = await ops.records('contact', `?q=${encodeURIComponent(name)}`);
    const [stays = '', leaves = ''] = emails.map(
      (email) => items.find(({ values }) => values.email === email)?.id ?? '',
    );
    return ['contact', stays, leaves];
  };
  const dealsOf = async (...names: string[]): Promise<string[]> => {
    await takeAndApprove(
      ops,
      names.map((name) => deal(name)),
    );
    return Promise.all(names.map(dealId));
  };
  const check = (id: string, contactId: string): Promise<DealDossier> =>
    say('deal.one', 'post', id, '/background-checks', { subject: 'contact', contactId });
  const cancel = async (id: string): Promise<DealDossier> => {
    const asked = (await dossier(id)).background?.checks.find(({ state }) => state === 'Open');
    return say('deal.one', 'post', id, `/background-checks/${asked?.id ?? ''}/commands`, {
      command: 'cancel',
    });
  };
  const checksOf = async (id: string): Promise<(string | null)[][]> =>
    ((await dossier(id)).background?.checks ?? []).map(({ name, state }) => [name, state]);

  it('takes the checks along, one that was cancelled as well, and gives them back when parted', async () => {
    const NAME = 'Kim Trial';
    const pair = await twice(NAME);
    const [waits = '', cancelled = ''] = await dealsOf('Project Checked', 'Project Unchecked');
    for (const id of [waits, cancelled]) await check(id, pair[2]);
    await cancel(cancelled);
    const before = await wholeBook(h);
    await settle(h, pair);
    expect([await checksOf(waits), await checksOf(cancelled)]).toEqual([
      [[NAME, 'Open']],
      [[NAME, 'Cancelled']],
    ]);
    const named = await h.runtime.db.query<{ contact_id: string }>(
      'select distinct contact_id::text from deal.background_check where opportunity_id = any($1::uuid[])',
      [[waits, cancelled]],
    );
    expect(named).toEqual([{ contact_id: pair[1] }]);
    await settle(h, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('stay two while a check on each is open for one deal', async () => {
    const pair = await twice('Lee Trial');
    const [id = ''] = await dealsOf('Project Two Checks');
    for (const contactId of pair.slice(1)) await check(id, contactId);
    const team = doublesAs(h, 'deal.one');
    expect((await team.show(pair)).stops).toEqual([
      'Both have an open background check for the same deal (Project Two Checks). Cancel one of them on the page of the deal, then join them.',
    ]);
    // Who reads no background check is not told that it is one.
    expect((await doublesAs(h, 'ops.one').show(pair)).stops).toEqual([
      'Both have the same thing (one you do not have access to). Take back the one that was entered twice, then join them.',
    ]);
    await cancel(id);
    expect((await team.show(pair)).stops).toEqual([]);
  });
});
