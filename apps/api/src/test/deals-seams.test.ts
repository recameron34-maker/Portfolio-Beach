import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dealDossier, offerLog } from '@pb/contracts';
import type { BookValues, DealDossier } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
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
import { idOf, settle } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { takeBackAs, takeItBack, trailOf } from './take-back-kit.js';

/*
 * Where the deals meet what the book does with every record: a file that is taken back, two entries
 * joined into one, another currency, and a register that only some of the team read (decision 0041
 * D33 and D39). An independent reading found each of these wrong once.
 */

let h: Harness;
let ops: BookAs;
let kit: DealKit;

const SPONSOR = 'Trial Curlew Partners';
const FUND = 'Trial Curlew Fund I';
const NEXT = 'Trial Curlew Fund II';
const ANOTHER_HEAD: SyntheticDataset['users'][number] = {
  id: '5e000000-0000-4000-8000-000000000002',
  externalId: 'head.two',
  displayName: 'Test head two',
  email: 'head.two@portfolio-beach.example',
  roles: ['approver'],
  clientIds: [],
};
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
  return items.find(({ values }) => values.name === name)?.id ?? '';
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
const row = async (id: string): Promise<Record<string, unknown>> =>
  (
    await h.runtime.db.query<Record<string, unknown>>(
      'select currency, target_commitment, offered_amount, round_size, stage, outcome, asked_amount, received_amount, pass_reason_code, decided_on::text as decided_on, taken_out_by from deal.opportunity where id = $1',
      [id],
    )
  )[0] ?? {};
const shares = async (id: string): Promise<DealDossier> =>
  say('deal.one', 'post', id, '/splits', {
    amount: '1000000.00',
    lines: [
      { vehicleId: await idOf(h, 'vehicle', CO_INVEST), asked: '600000', amount: '900000' },
      { vehicleId: await idOf(h, 'vehicle', CO_INVEST_TWO), asked: '600000', amount: '100000' },
    ],
    reason: 'More for the first',
  });

/** What the page of taking a file back says, in a few words. */
const brief = async (
  fileId: string,
  who = 'head.one',
): Promise<{ leaves: string[]; stays: string[]; goesBack: string[]; stops: string | null }> => {
  const { leaves, stays, goesBack, stops } = await takeBackAs(h, who).show(fileId);
  return {
    leaves: leaves.map(({ called, count }) => `${count} ${called}`),
    stays: stays.map(({ because, words }) => `${because}: ${words}`),
    goesBack: goesBack.flatMap(({ changes }) =>
      changes.map(({ label, now, before }) => `${label}: ${now ?? '-'} > ${before ?? '-'}`),
    ),
    stops,
  };
};
const command = async (id: string, body: object): Promise<void> => {
  const res = await kit.send('deal.one', 'post', at(id, '/commands'), body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const passed = (more: BookValues = {}): BookValues => ({
  outcome: 'deal_outcome.passed',
  decidedOn: '2025-02-24',
  passReason: 'pass_reason.valuation',
  ...more,
});
const gone = { leaves: ['1 deal'], stays: [], goesBack: [], stops: null };

describe('a file taken back lets go of a deal', () => {
  it('whose draft paper somebody downloaded', async () => {
    const file = await takeAndApprove(ops, [deal('Project Only Read')]);
    const id = await dealId('Project Only Read');
    expect((await kit.file('deal.one', at(id, '/papers/draft?kind=committee'))).status).toBe(200);
    expect(await brief(file.id)).toEqual(gone);
  });
  it('of whose page somebody downloaded a list', async () => {
    const file = await takeAndApprove(ops, [deal('Project Only Listed')]);
    const res = await kit.send('deal.one', 'post', '/api/v1/exports', {
      list: 'opportunity.stages',
      record: await dealId('Project Only Listed'),
      filters: {},
      rows: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(await brief(file.id)).toEqual(gone);
  });
  it('for which shares were entered and emptied again', async () => {
    const file = await takeAndApprove(ops, [deal('Project Emptied Shares')]);
    const id = await dealId('Project Emptied Shares');
    const vehicleId = await idOf(h, 'vehicle', CO_INVEST);
    for (const allocations of [[{ vehicleId, requested: '500000.00' }], []]) {
      const res = await kit.send('deal.one', 'put', at(id, '/allocations'), { allocations });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    expect(await brief(file.id)).toEqual(gone);
  });
});

describe('a file taken back, once the team went on with a deal', () => {
  const CHANGED = 'later: They were given another value since, and that stays.';
  /** A deal passed for its sector by one file and for its value by another, and by the team since. */
  const passedAgain = async (name: string): Promise<{ id: string; fileId: string }> => {
    await takeAndApprove(ops, [deal(name, passed({ passReason: 'pass_reason.sector' }))]);
    const id = await dealId(name);
    const file = await takeAndApprove(ops, [deal(name, passed())]);
    await command(id, { command: 'reopen', reason: 'They came back to us' });
    await command(id, {
      command: 'pass',
      passReasonCode: 'pass_reason.valuation',
      note: 'Too dear for us',
    });
    return { id, fileId: file.id };
  };

  it('leaves the reason of their own pass, which the file had given before them', async () => {
    const { id, fileId } = await passedAgain('Project Passed Again');
    expect(await brief(fileId)).toMatchObject({ leaves: [], stays: [CHANGED], goesBack: [] });
    expect((await row(id)).pass_reason_code).toBe('pass_reason.valuation');
  });
  it('leaves it too where the trail did not tell the words of the pass, as before', async () => {
    const { fileId } = await passedAgain('Project Passed Before That');
    const trail = (what: string): Promise<unknown> =>
      h.runtime.db.query(`alter table audit.event ${what} trigger user`);
    await trail('disable');
    await h.runtime.db.query("update audit.event set details = details - 'passNote'");
    await trail('enable');
    expect(await brief(fileId)).toMatchObject({ leaves: [], stays: [CHANGED], goesBack: [] });
  });
  it('takes the rest of the file out, and leaves a deal that begins again as it is', async () => {
    const NAME = 'Project Begun Again';
    await takeAndApprove(ops, [
      deal(NAME, {
        outcome: 'deal_outcome.taken',
        decidedOn: '2025-02-20',
        askedAmount: '5000000.00',
        receivedAmount: '4000000.00',
      }),
    ]);
    const id = await dealId(NAME);
    const file = await takeAndApprove(ops, [
      deal(NAME, passed()),
      deal('Project In The Same File'),
    ]);
    await command(id, { command: 'reopen', reason: 'They came back to us' });
    const { digest } = await takeBackAs(h, 'ops.one').show(file.id);
    const asked = await takeBackAs(h, 'ops.one').send(file.id, {
      command: 'ask',
      reason: 'The wrong file',
      restOnly: true,
      digest,
    });
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    await takeBackAs(h, 'head.one').approve(file.id);
    expect(await dealId('Project In The Same File')).toBe('');
    expect(await row(id)).toMatchObject({
      outcome: null,
      decided_on: null,
      pass_reason_code: null,
    });
  });
});

describe('a file taken back, of values that say something only together', () => {
  /** Nothing of the file goes before the form that came after it, and then all of it does. */
  const afterTheForm = async (fileId: string, formId: string): Promise<void> => {
    expect(await brief(fileId)).toMatchObject({
      leaves: [],
      goesBack: [],
      stays: [expect.stringContaining('changed them since. Take that back first')],
      stops: expect.stringContaining('Take that back first'),
    });
    await takeItBack(h, formId);
    await takeItBack(h, fileId);
  };

  it('a term goes back with where it was read, when a later file gave another term', async () => {
    const NAME = 'Project Read Twice';
    await takeAndApprove(ops, [
      deal(NAME, { offeredFee: '0.0200', offeredCarry: '0.1000', termsFrom: 'Their first letter' }),
    ]);
    const file = await takeAndApprove(ops, [
      deal(NAME, {
        offeredFee: '0.0150',
        offeredCarry: '0.1250',
        termsFrom: 'Their second letter',
      }),
    ]);
    await takeAndApprove(ops, [
      deal(NAME, { offeredCarry: '0.1500', termsFrom: 'A call with them' }),
    ]);
    await takeItBack(h, file.id);
    const [now] = await h.runtime.db.query<{ fee: string; read: string; carry: string }>(
      `select offered_fee::float::text as fee, term_sources -> 'offeredFee' ->> 'from' as read,
         term_sources -> 'offeredCarry' ->> 'from' as carry from deal.opportunity where id = $1`,
      [await dealId(NAME)],
    );
    expect(now).toEqual({ fee: '0.02', read: 'Their first letter', carry: 'A call with them' });
  });
  it('the share invested of a fund stays with its day, once somebody corrected the share', async () => {
    const NAME = 'Trial Curlew Fund III';
    const told = (investedShare: string, investedAsOf: string): GivenRow => ({
      kind: 'fund',
      values: { sponsor: SPONSOR, fund: NAME, investedShare, investedAsOf },
    });
    await takeAndApprove(ops, [told('0.6000', '2024-06-30')]);
    const file = await takeAndApprove(ops, [told('0.7200', '2024-09-30')]);
    // The form sends only what somebody typed over.
    const form = await ops.enter({
      kind: 'fund',
      recordId: await idOf(h, 'fund', NAME),
      values: { investedShare: '0.7400' },
    });
    const now = async (): Promise<unknown> =>
      (
        await h.runtime.db.query(
          'select invested_share::float::text as share, invested_as_of::text as day from core.sponsor_fund where name = $1',
          [NAME],
        )
      )[0];
    expect(await now()).toEqual({ share: '0.74', day: '2024-09-30' });
    await afterTheForm(file.id, form.id);
    expect(await now()).toEqual({ share: '0.6', day: '2024-06-30' });
  });
  it('a deal stays taken with what it received, once somebody corrected the amount', async () => {
    const NAME = 'Project Passed With Money';
    await takeAndApprove(ops, [deal(NAME, passed({ askedAmount: '5000000.00' }))]);
    const file = await takeAndApprove(ops, [
      deal(NAME, {
        outcome: 'deal_outcome.taken',
        decidedOn: '2025-02-26',
        receivedAmount: '4000000.00',
      }),
    ]);
    const id = await dealId(NAME);
    const form = await ops.enter({
      kind: 'deal',
      recordId: id,
      values: { receivedAmount: '4200000.00' },
    });
    const offered = async (): Promise<unknown> => {
      const { items } = offerLog.parse(
        (await kit.send('deal.one', 'get', '/api/v1/deals/offers')).body,
      );
      const own = items.find((one) => one.opportunityId === id);
      return { answer: own?.answer, received: own?.received };
    };
    expect(await offered()).toEqual({ answer: 'taken', received: '4200000.00' });
    await afterTheForm(file.id, form.id);
    expect(await offered()).toEqual({ answer: 'passed', received: null });
    expect(await row(id)).toMatchObject({ stage: 'Passed', decided_on: '2025-02-24' });
  });
});

describe('two entries of one fund joined into one', () => {
  it('ask for no second look for a conflict, since that fund was looked at', async () => {
    const [ONE, TWO] = ['Trial Heron Growth I', 'Trial Osprey Income III'];
    await takeAndApprove(ops, [
      { kind: 'fund', values: { sponsor: SPONSOR, fund: ONE } },
      { kind: 'fund', values: { sponsor: SPONSOR, fund: TWO } },
    ]);
    const NAME = 'Project Two Entries';
    await takeAndApprove(ops, [
      deal(NAME, {
        company: TWO,
        fund: TWO,
        dealType: 'deal_type.primary_fund',
        stage: 'deal_stage.ic',
      }),
    ]);
    const id = await dealId(NAME);
    await kit.noConflict(id);
    const gate = async (): Promise<unknown> => (await kit.detail('deal.one', id)).gates.conflict;
    const before = await gate();
    await settle(h, ['fund', await idOf(h, 'fund', ONE), await idOf(h, 'fund', TWO)]);
    expect(await gate()).toEqual(before);
  });
  it('are not the fund before it on the form of a deal that had one of them there', async () => {
    const [ONE, TWO] = ['Trial Gannet Growth I', 'Trial Gannet Growth, the first'];
    const NAME = 'Project Own Fund Before';
    await takeAndApprove(ops, [
      { kind: 'fund', values: { sponsor: SPONSOR, fund: ONE } },
      { kind: 'fund', values: { sponsor: SPONSOR, fund: TWO } },
    ]);
    await takeAndApprove(ops, [
      deal(NAME, {
        company: TWO,
        fund: TWO,
        dealType: 'deal_type.primary_fund',
        previousFund: ONE,
      }),
    ]);
    const given = async (): Promise<unknown> =>
      (await ops.records('deal', `?q=${encodeURIComponent(NAME)}`)).items[0]?.values;
    expect(await given()).toMatchObject({ fund: TWO, previousFund: ONE });
    await settle(h, ['fund', await idOf(h, 'fund', ONE), await idOf(h, 'fund', TWO)]);
    expect(await given()).toMatchObject({ fund: ONE, previousFund: null });
  });
});

describe('a fund before it that was joined with another since', () => {
  const before = async (id: string): Promise<string | null> =>
    (
      await h.runtime.db.query<{ id: string | null }>(
        'select previous_fund_id::text as id from deal.opportunity where id = $1',
        [id],
      )
    )[0]?.id ?? null;
  const into = (name: string, previousFund: string | null): GivenRow =>
    deal(name, {
      company: NEXT,
      fund: NEXT,
      dealType: 'deal_type.primary_fund',
      ...(previousFund === null ? {} : { previousFund }),
    });
  const [ONE, TWO, THREE] = [
    'Trial Plover Credit I',
    'Trial Sandpiper Buyout',
    'Trial Dunlin Growth',
  ];
  it('goes back once the join is undone, as the page says', async () => {
    await takeAndApprove(
      ops,
      [ONE, TWO, THREE].map((fund) => ({ kind: 'fund', values: { sponsor: SPONSOR, fund } })),
    );
    const [given, none] = ['Project Another Before', 'Project None Before'];
    await takeAndApprove(ops, [into(given, TWO), into(none, null)]);
    const later = await takeAndApprove(ops, [into(given, THREE), into(none, TWO)]);
    const [one, two] = [await idOf(h, 'fund', ONE), await idOf(h, 'fund', TWO)];
    await settle(h, ['fund', one, two]);
    const [first, second] = [await dealId(given), await dealId(none)];
    expect([await before(first), await before(second)]).toEqual([
      await idOf(h, 'fund', THREE),
      one,
    ]);
    // The page says what to do: the join first. Then every value has its place again.
    expect((await brief(later.id)).stays[0]).toContain('Undo that first');
    await settle(h, ['fund', one, two]);
    await takeItBack(h, later.id);
    expect([await before(first), await before(second)]).toEqual([two, null]);
  });
});

describe('the currency of a deal', () => {
  it('can be put right once a split that was sent in it is withdrawn', async () => {
    const NAME = 'Project Withdrawn Split';
    await takeAndApprove(ops, [deal(NAME, { targetCommitment: '8000000.00' })]);
    const id = await dealId(NAME);
    const split = (await shares(id)).split.versions[0]?.id ?? '';
    await say('deal.one', 'post', id, `/splits/${split}/commands`, { command: 'withdraw' });
    const { rows } = await ops.read([
      deal(NAME, { currency: 'EUR', targetCommitment: '7000000.00' }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
  });
});

describe('a deal that was approved before anybody was asked to look for a conflict', () => {
  it('closes as before', async () => {
    const NAME = 'Project Approved Before';
    await takeAndApprove(ops, [deal(NAME)]);
    const id = await dealId(NAME);
    await kit.toApproved(id, '900000.00');
    // As a book of the live version has it: no look is kept for any of its deals.
    const looks = (what: string): Promise<unknown> =>
      h.runtime.db.query(`alter table deal.conflict_check ${what} trigger user`);
    await looks('disable');
    await h.runtime.db.query('delete from deal.conflict_check where opportunity_id = $1', [id]);
    await looks('enable');
    await kit.allocate(id, [
      { vehicleId: await idOf(h, 'vehicle', CO_INVEST), received: '900000.00' },
    ]);
    const opened = await kit.open(id, '900000.00');
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    await kit.confirm((opened.body as { closing: { id: string } }).closing.id);
    const closed = await kit.close(id);
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  });
});

describe('who does not read the register of restricted names', () => {
  const enterAs = (values: BookValues, reason?: string) =>
    bookAs(h, 'head.one').enter({
      kind: 'restricted_name',
      values: { reason: 'A client sits on its board', ...values },
      confirmed: true,
      ...(reason === undefined ? {} : { reason }),
    });
  it('cannot ask by a form of their own whether a name is on it', async () => {
    await enterAs({ name: 'Trial Dated Orchard', startsOn: '2025-01-01' });
    const says: unknown[] = [];
    for (const name of ['Trial Dated Orchard', 'Trial Unknown Orchard']) {
      const res = await ops.post('entries', {
        kind: 'restricted_name',
        values: { name, reason: 'I wonder', endsOn: '1990-01-01' },
      });
      says.push([res.status, (res.body as { status?: string }).status]);
    }
    expect(says[0]).toEqual(says[1]);
  });
  it('is not told the name by the reason somebody typed', async () => {
    const file = await enterAs(
      { name: 'Trial Hidden Orchard' },
      'Trial Hidden Orchard went on the list today',
    );
    const page = await kit.send('ops.one', 'get', `/api/v1/book/files/${file.id}`);
    expect(JSON.stringify(page.body)).not.toContain('Hidden Orchard');
    expect(JSON.stringify(await trailOf(h, 'intake.enter', 'ops.one'))).not.toContain(
      'Hidden Orchard',
    );
  });
  it('is not told that somebody put one on it', async () => {
    const { id } = await enterAs({ name: 'Trial Silent Orchard' });
    const { items } = (
      await kit.send('deal.one', 'get', '/api/v1/intake/files?source=entry&limit=100')
    ).body as { items: { id: string; fileName: string }[] };
    expect(items.find((one) => one.id === id)?.fileName ?? '').not.toMatch(/restricted/i);
    expect(await trailOf(h, 'restricted_name.create', 'ops.one')).toEqual([]);
    // That a form came in, and from whom, stays on the trail, and so does what is on the register
    // for those who read it.
    const forms = await trailOf(h, 'intake.enter', 'ops.one');
    expect(forms.some((one) => one.entityId === id)).toBe(true);
    expect(JSON.stringify(forms)).not.toMatch(/restricted/i);
    for (const who of ['head.one', 'audit.one'])
      expect((await trailOf(h, 'restricted_name.create', who)).length).toBeGreaterThan(0);
  });
  it('is not told so by a file either that brought one among its other rows', async () => {
    const { id } = await ops.take([
      {
        kind: 'restricted_name',
        sheet: 'Quiet Orchard',
        values: { name: 'Trial Quiet Orchard', reason: 'Our lender' },
      },
      deal('Project Beside A Name'),
    ]);
    await bookAs(h, 'head.one').command(id, { command: 'approve', reason: 'Quiet Orchard too' });
    const seen = [
      (await trailOf(h, 'intake.approve', 'ops.one')).filter((one) => one.entityId === id),
      (await kit.send('ops.one', 'get', `/api/v1/book/files/${id}`)).body as unknown,
      (await kit.send('ops.one', 'get', '/api/v1/intake/files?source=book&limit=100'))
        .body as unknown,
      await trailOf(h, 'intake.receive', 'ops.one'),
    ];
    expect(seen[0]).toHaveLength(1);
    for (const one of seen) expect(JSON.stringify(one)).not.toMatch(/restricted|quiet orchard/i);
  });
});
