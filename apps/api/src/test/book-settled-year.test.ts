import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { capitalNoticePage, commitmentList, vehicleDetail, vehicleList } from '@pb/contracts';
import type { BookValues, VehicleDetail } from '@pb/contracts';
import {
  CONTINUATION,
  CO_INVEST,
  PROGRAM,
  bookAs,
  effectsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A made-up year of notices and payments of three vehicles, taken in as five files in every order
 * they can come in (docs/18 section 3, decision 0041 D14). It has what a real year has: two equal
 * calls a month apart, payments that come late, one that is short by its bank fee, and one that
 * the bank sent back and that was made again. Whatever came first, each notice ends with its own
 * payment or with none, and every total is what the payments add up to by hand.
 *
 * Each order has a commitment and two investments of its own, so all 120 go through one book: the
 * first files of every order are one file here, then the second ones, and so on.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

/** One order's commitment to a fund, its co-investment and its continuation fund's asset. */
interface Holders {
  fund: BookValues;
  deal: BookValues;
  asset: BookValues;
}
const holdersOf = (name: string): Holders => ({
  fund: { fund: `Example Orders Fund ${name}`, vehicle: PROGRAM },
  deal: { investmentNumber: `YD-${name}`, vehicle: CO_INVEST },
  asset: { investmentNumber: `YA-${name}`, vehicle: CONTINUATION },
});

const began = (name: string): GivenRow[] => {
  const { fund, deal, asset } = holdersOf(name);
  const company = {
    sponsor: 'Placeholder Capital',
    entryDate: '2024-09-16',
    asOf: '2025-03-31',
    value: '4000000.00',
  };
  return [
    {
      kind: 'commitment',
      values: {
        ...fund,
        sponsor: 'Example Growth Partners',
        committed: '20000000.00',
        commitmentDate: '2024-07-15',
      },
    },
    {
      kind: 'holding',
      values: {
        ...deal,
        ...company,
        company: `Sample Orders Deal ${name}`,
        dealType: 'deal_type.co_invest_equity',
      },
    },
    {
      kind: 'holding',
      values: {
        ...asset,
        ...company,
        company: `Sample Orders Asset ${name}`,
        dealType: 'deal_type.cv_single_asset',
      },
    },
  ];
};

const CALL = 'notice_type.capital_call';
const notice = (of: BookValues, issueDate: string, dueDate: string, amount: string, type = CALL) =>
  ({ kind: 'notice', values: { ...of, noticeType: type, issueDate, dueDate, amount } }) as const;
const flow = (of: BookValues, date: string, amounts: BookValues) =>
  ({ kind: 'cash_flow', values: { ...of, date, ...amounts } }) as const;

/** The five files of the year. */
const FILES: readonly ((of: Holders) => GivenRow[])[] = [
  // The notices of the second half of 2024.
  ({ fund, deal, asset }) => [
    notice(fund, '2024-12-02', '2024-12-16', '1000000.00'),
    notice(deal, '2024-09-02', '2024-09-16', '400000.00'),
    notice(asset, '2024-12-02', '2024-12-16', '2000000.00'),
  ],
  // The notices of the first half of 2025.
  ({ fund, deal, asset }) => [
    notice(fund, '2025-01-02', '2025-01-16', '1000000.00'),
    notice(fund, '2025-03-03', '2025-03-17', '530000.00'),
    notice(fund, '2025-05-12', '2025-05-20', '250000.00', 'notice_type.distribution'),
    notice(deal, '2025-02-03', '2025-02-17', '750000.00'),
    notice(asset, '2025-01-02', '2025-01-16', '2000000.00'),
    notice(asset, '2025-03-31', '2025-04-15', '45000.00', 'notice_type.fee_notice'),
  ],
  // What was paid in the second half of 2024: a call short by its bank fee, and one three days late.
  ({ deal, asset }) => [
    flow(deal, '2024-09-16', { contribution: '399975.00' }),
    flow(asset, '2024-12-19', { contribution: '2000000.00' }),
  ],
  // What was paid in the first half of 2025. The call of December 16 is twenty days late here.
  ({ fund, deal, asset }) => [
    flow(fund, '2025-01-05', { contribution: '1000000.00' }),
    flow(fund, '2025-01-16', { contribution: '1000000.00' }),
    flow(fund, '2025-03-17', { contribution: '500000.00', fee: '30000.00' }),
    flow(fund, '2025-05-21', { distribution: '200000.00', recallable: '50000.00' }),
    flow(deal, '2025-02-17', { contribution: '750000.00' }),
    flow(asset, '2025-01-16', { contribution: '2000000.00' }),
    flow(asset, '2025-05-25', { fee: '45000.00' }),
  ],
  // What the bank did after: it sent a payment back, and it was made again.
  ({ deal }) => [
    flow(deal, '2025-02-20', { recallable: '750000.00' }),
    flow(deal, '2025-02-26', { contribution: '750000.00' }),
  ],
];

/** Each notice by its due date, and the days and amounts that paid it; none for one left open. */
const PAID: Readonly<Record<keyof Holders, Readonly<Record<string, readonly string[]>>>> = {
  fund: {
    '2024-12-16': ['2025-01-05 -1000000.00'],
    '2025-01-16': ['2025-01-16 -1000000.00'],
    '2025-03-17': ['2025-03-17 -30000.00', '2025-03-17 -500000.00'],
    '2025-05-20': ['2025-05-21 200000.00', '2025-05-21 50000.00'],
  },
  deal: {
    '2024-09-16': [],
    '2025-02-17': ['2025-02-26 -750000.00'],
  },
  asset: {
    '2024-12-16': ['2024-12-19 -2000000.00'],
    '2025-01-16': ['2025-01-16 -2000000.00'],
    '2025-04-15': ['2025-05-25 -45000.00'],
  },
};

const ordersOf = (files: readonly number[]): number[][] =>
  files.length === 0
    ? [[]]
    : files.flatMap((first) =>
        ordersOf(files.filter((file) => file !== first)).map((rest) => [first, ...rest]),
      );
const ORDERS = ordersOf(FILES.map((_, i) => i)).map((order) => ({
  order,
  name: order.map((file) => file + 1).join(''),
}));

interface Kept {
  holder: string;
  due: string;
  state: string;
  payment: string[];
}
/** Every notice of the year with the flows that name it, as they are kept. */
const kept = (): Promise<Kept[]> =>
  h.runtime.db.query<Kept>(
    `select coalesce(i.investment_number, sf.name) as holder, n.due_date::text as due,
            n.state::text as state,
            coalesce(array_agg(f.flow_date || ' ' || f.amount order by f.flow_date || ' ' || f.amount)
              filter (where f.id is not null), '{}') as payment
       from mon.capital_notice n
       left join core.investment i on i.id = n.investment_id
       left join core.commitment c on c.id = n.commitment_id
       left join core.sponsor_fund sf on sf.id = c.sponsor_fund_id
       left join mon.cash_flow f on f.source_notice_id = n.id
      group by 1, 2, 3, n.id
      order by 1, 2`,
  );

const read = async (path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1${path}`).set('authorization', h.as('ops.one')).expect(200)).body;
const vehicle = async (name: string): Promise<VehicleDetail> => {
  const { items } = vehicleList.parse(await read('/vehicles'));
  return vehicleDetail.parse(
    await read(`/vehicles/${items.find((v) => v.name === name)?.id ?? ''}`),
  );
};

/** What each order has of its year, under the files it has by now. */
function byFiles(rows: readonly Kept[], steps: number): Map<string, Set<string>> {
  const years = new Map<string, unknown[]>(ORDERS.map(({ name }) => [name, []]));
  for (const { holder, ...rest } of rows) {
    const name = holder.slice(-FILES.length);
    years.get(name)?.push([holder.slice(0, -FILES.length), rest]);
  }
  const out = new Map<string, Set<string>>();
  for (const [name, year] of years) {
    const files = [...name.slice(0, steps)].sort().join('');
    out.set(files, (out.get(files) ?? new Set()).add(JSON.stringify(year)));
  }
  return out;
}

describe('a year of three vehicles, in every order of its five files', () => {
  it('says the same with the same files on record, whichever came first', async () => {
    expect(ORDERS).toHaveLength(120);
    await takeAndApprove(
      ops,
      ORDERS.flatMap(({ name }) => began(name)),
    );
    for (const step of FILES.keys()) {
      await takeAndApprove(
        ops,
        ORDERS.flatMap(({ order, name }) => FILES[order[step] ?? 0]?.(holdersOf(name)) ?? []),
      );
      for (const [files, years] of byFiles(await kept(), step + 1))
        expect([files, years.size]).toEqual([files, 1]);
    }
  });

  it('ends with each notice paid by its own payment, and the short one open', async () => {
    const wanted = ORDERS.flatMap(({ name }) => {
      const of = holdersOf(name);
      return (['fund', 'deal', 'asset'] as const).flatMap((which) =>
        Object.entries(PAID[which]).map(([due, payment]) => ({
          holder: of[which].fund ?? of[which].investmentNumber ?? '',
          due,
          state: payment.length === 0 ? 'Extracted' : 'Reconciled',
          payment: [...payment],
        })),
      );
    });
    const byKey = (a: Kept, b: Kept): number =>
      `${a.holder} ${a.due}` < `${b.holder} ${b.due}` ? -1 : 1;
    expect((await kept()).sort(byKey)).toEqual(wanted.sort(byKey));
  });

  it('and every total is what the payments add up to', async () => {
    const program = await vehicle(PROGRAM);
    const ours = program.fundCommitments.filter((c) => c.sponsorFundName.includes('Orders'));
    expect(ours).toHaveLength(120);
    for (const one of ours)
      expect(one).toMatchObject({
        amount: '20000000.00',
        // 1,000,000 twice and 500,000: the fee is not paid in.
        called: '2500000',
        // 200,000 and the 50,000 that can be called again.
        distributed: '250000',
        recallable: '50000',
        unfunded: '17550000',
        payments: 'dated',
      });
    const [deals, assets] = [await vehicle(CO_INVEST), await vehicle(CONTINUATION)];
    const positions = [...deals.positions, ...assets.positions];
    const of = (letter: string) => positions.filter((p) => p.investmentNumber.startsWith(letter));
    expect([of('YD').length, of('YA').length]).toEqual([120, 120]);
    // 399,975 and 750,000 twice, of which 750,000 came back.
    for (const one of of('YD'))
      expect(one).toMatchObject({ invested: '1899975', distributions: '750000' });
    // 2,000,000 twice: the fee is not paid in.
    for (const one of of('YA'))
      expect(one).toMatchObject({ invested: '4000000', distributions: '0' });
    const { totals } = commitmentList.parse(await read('/commitments'));
    expect(totals).toMatchObject({ called: '300000000', distributed: '30000000' });
  });

  it('and the lists hold the short one of each order alone', async () => {
    const { attention, toConfirm, otherAmounts } = capitalNoticePage.parse(
      await read('/capital-notices?limit=200'),
    );
    expect(attention).toHaveLength(120);
    expect(new Set(attention.map((n) => [n.dueDate, n.amount, n.settledAmount].join()))).toEqual(
      new Set(['2024-09-16,400000.00,']),
    );
    expect(toConfirm).toEqual([]);
    // Each says that a payment of another amount is on record, which it is: 25 short.
    expect(new Set(otherAmounts)).toEqual(new Set(attention.map(({ id }) => id)));
  });

  it('and none of the files has anything new to say', async () => {
    const [{ name } = { name: '' }] = ORDERS;
    const again = await ops.read(FILES.flatMap((file) => file(holdersOf(name))));
    expect(new Set(effectsOf(again.rows))).toEqual(new Set(['unchanged']));
  });
});
