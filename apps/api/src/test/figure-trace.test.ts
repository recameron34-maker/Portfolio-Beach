import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, ZERO, decimalStringOf, toDecimalString, xirr } from '@pb/calc';
import {
  TRACED_FIGURES,
  analyticsSummary,
  bookFile,
  figureTrace,
  investmentPage,
  vehicleDetail,
  vehicleList,
} from '@pb/contracts';
import type {
  BookFile,
  FigureTrace,
  InvestmentSummary,
  PooledMetrics,
  TraceLine,
  TracedFigure,
} from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import { looksLikePdf } from '../documents/receive.js';
import { bookAs, eventsOf, problemsOf, rowsReader } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Where a figure comes from (decision 0041, D28): the lines a figure is made of add up to it, for
 * every figure of the made-up book and for a reader outside the wall as well as one inside it, and
 * each line of a book that came in by file leads to its row, its form or the page of its paper.
 */

type Kind<K extends TraceLine['kind']> = Extract<TraceLine, { kind: K }>;
const linesOf = <K extends TraceLine['kind']>({ lines }: FigureTrace, kind: K): Kind<K>[] =>
  lines.filter((line): line is Kind<K> => line.kind === kind);

const ask =
  (h: Harness) =>
  async (who: string, query: string): Promise<FigureTrace> =>
    figureTrace.parse(
      (
        await h
          .http()
          .get(`/api/v1/figures/trace?${query}`)
          .set('authorization', h.as(who))
          .expect(200)
      ).body,
    );
const reading =
  (h: Harness) =>
  async (who: string, path: string): Promise<unknown> =>
    (await h.http().get(`/api/v1${path}`).set('authorization', h.as(who)).expect(200)).body;

const sum = (amounts: readonly string[]): string =>
  decimalStringOf(amounts.reduce((all, amount) => all.plus(amount), ZERO));
/** The rate that brings these lines to nothing, as it travels. */
const rateOf = (flows: readonly { amount: string; on: string }[]): string | null => {
  const result = xirr(
    flows
      .map(({ amount, on }) => ({ date: on, amount }))
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
  );
  return toDecimalString(result.value);
};
/** The payments and the value of a line list, as a return runs over them. */
const flowsOf = (trace: FigureTrace): { amount: string; on: string }[] => [
  ...linesOf(trace, 'payment'),
  ...linesOf(trace, 'mark'),
];

/** What a multiple comes to, from the figures it is made of. */
function multipleOf(trace: FigureTrace): string | null {
  const amount = (figure: Kind<'figure'>['figure']): string | null =>
    linesOf(trace, 'figure').find((line) => line.figure === figure)?.amount ?? null;
  const [received, value, paid] = [amount('distributions'), amount('nav'), amount('invested')];
  const over = { dpi: [received], rvpi: [value] }[trace.figure as string] ?? [received, value];
  const known = over.flatMap((sum) => (sum === null ? [] : [D(sum)]));
  if (paid === null || known.length < over.length) return null;
  return toDecimalString(known.reduce((all, sum) => all.plus(sum), ZERO).div(paid));
}

describe('the made-up book', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  }, 120_000);
  afterAll(() => h.close());

  const positionsFor = async (who: string, asOf: string): Promise<InvestmentSummary[]> => {
    const page = investmentPage.parse(await reading(h)(who, `/investments?limit=200&asOf=${asOf}`));
    expect(page.nextCursor).toBeNull();
    return page.items;
  };

  /** What a pool's page shows, followed figure by figure. */
  async function follow(who: string, query: string, metrics: PooledMetrics): Promise<void> {
    const positions = metrics.count;
    for (const figure of TRACED_FIGURES) {
      const trace = await ask(h)(who, `${query}&figure=${figure}`);
      const at = `${who} ${query} ${figure}`;
      expect(trace.value, at).toBe(metrics[figure]);
      if (trace.of.kind === 'position') throw new Error('a pool was asked for');
      expect(trace.of.metrics, at).toEqual(metrics);
      const parts = linesOf(trace, 'position');
      const amounts = parts.flatMap(({ amount }) => (amount === null ? [] : [amount]));
      if (figure === 'grossIrr') {
        const shares = linesOf(trace, 'return');
        expect(shares.length + trace.withNothing, at).toBe(positions);
        const flows: { amount: string; on: string }[] = [];
        for (const share of shares) {
          const own = await ask(h)(
            who,
            `of=position&id=${share.position.id}&figure=grossIrr&asOf=${trace.asOf}`,
          );
          const payments = linesOf(own, 'payment').map(({ amount }) => D(amount));
          expect(own.value, at).toBe(share.grossIrr);
          expect(share.payments, at).toBe(payments.length);
          expect(share.paid, at).toBe(
            decimalStringOf(payments.reduce((all, a) => (a.lt(0) ? all.minus(a) : all), ZERO)),
          );
          expect(share.received, at).toBe(
            decimalStringOf(payments.reduce((all, a) => (a.gt(0) ? all.plus(a) : all), ZERO)),
          );
          const [end = null] = linesOf(own, 'mark').map(({ amount, on }) => ({ amount, on }));
          expect(share.end, at).toEqual(end);
          flows.push(...flowsOf(own));
        }
        if (trace.value !== null) expect(rateOf(flows), at).toBe(trace.value);
      } else if (figure === 'invested' || figure === 'distributions' || figure === 'nav') {
        expect(parts.length + trace.withNothing, at).toBe(positions);
        if (trace.value === null)
          expect(amounts.length === 0 || amounts.length < parts.length, at).toBe(true);
        else expect(sum(amounts), at).toBe(trace.value);
      } else expect(multipleOf(trace), at).toBe(trace.value);
    }
  }

  describe.each([
    ['an approver inside the wall', 'head.one'],
    ['a reader outside it', 'viewer.one'],
  ])('for %s', (_who, who) => {
    it('has every figure of every position made of its own payments, totals and value', async () => {
      let followed = 0;
      for (const asOf of [h.dataset.asOf, '2023-09-30']) {
        const seen = new Set<TraceLine['kind']>();
        for (const position of await positionsFor(who, asOf)) {
          const query = `of=position&id=${position.id}&asOf=${asOf}`;
          const figures: TracedFigure[] = [
            'invested',
            'distributions',
            'nav',
            'grossMoic',
            'grossIrr',
          ];
          for (const figure of figures) {
            const trace = await ask(h)(who, `${query}&figure=${figure}`);
            const at = `${position.investmentNumber} ${figure} on ${asOf}`;
            const shown = position[figure as 'invested'];
            expect(trace.value, at).toBe(shown);
            expect(trace.of, at).toEqual({ kind: 'position', position });
            expect(trace.withNothing, at).toBe(0);
            trace.lines.forEach(({ kind }) => seen.add(kind));
            if (trace.value === null) continue;
            followed += 1;
            if (figure === 'grossMoic') expect(multipleOf(trace), at).toBe(shown);
            else if (figure === 'grossIrr') expect(rateOf(flowsOf(trace)), at).toBe(shown);
            else
              expect(
                sum(trace.lines.flatMap((line) => ('amount' in line ? [line.amount ?? '0'] : []))),
                at,
              ).toBe(shown);
          }
        }
        expect([...seen]).toEqual(expect.arrayContaining(['payment', 'mark', 'figure']));
      }
      expect(followed).toBeGreaterThan(100);
    }, 240_000);

    it('has every figure of every vehicle made of its positions', async () => {
      const { items } = vehicleList.parse(await reading(h)(who, '/vehicles'));
      expect(items.length).toBeGreaterThan(2);
      for (const { id, name } of items) {
        const { metrics } = vehicleDetail.parse(await reading(h)(who, `/vehicles/${id}`));
        await follow(who, `of=vehicle&id=${id}`, metrics);
        const trace = await ask(h)(who, `of=vehicle&id=${id}&figure=nav`);
        expect(trace.of).toMatchObject({ kind: 'vehicle', id, name, positions: 'all' });
      }
    }, 240_000);

    it('has every figure of Home and of Analytics made of the positions they count', async () => {
      const summary = analyticsSummary.parse(await reading(h)(who, '/analytics/summary'));
      await follow(who, 'of=portfolio&positions=active', summary.active);
      await follow(who, 'of=portfolio&positions=realized', summary.realized);
      await follow(who, 'of=portfolio', summary.totals);
      for (const [which, held] of [
        ['active', true],
        ['realized', false],
      ] as const) {
        const pool = await ask(h)(who, `of=portfolio&positions=${which}&figure=invested`);
        const lines = linesOf(pool, 'position');
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every(({ position }) => position.isActive === held)).toBe(true);
      }
    }, 240_000);
  });

  it('says nothing of a position behind a wall to a reader outside it: no line, no count, no name', async () => {
    const walled = h.dataset.investments.find(
      ({ id }) => id === h.dataset.scenarios.walled_deal?.[0],
    )!;
    const company = h.dataset.portfolioCompanies.find(
      ({ id }) => id === walled.portfolioCompanyId,
    )!;
    const unknown = randomUUID();
    const refused = async (id: string): Promise<unknown> => {
      const { body } = await h
        .http()
        .get(`/api/v1/figures/trace?of=position&id=${id}&figure=nav`)
        .set('authorization', h.as('viewer.one'))
        .expect(404);
      const { request_id: _request, ...said } = body as Record<string, unknown>;
      return said;
    };
    expect(await refused(walled.id)).toEqual(await refused(unknown));
    for (const figure of TRACED_FIGURES)
      for (const pool of [`of=vehicle&id=${walled.vehicleId}`, 'of=portfolio']) {
        const outside = await ask(h)('viewer.one', `${pool}&figure=${figure}`);
        const inside = await ask(h)('head.one', `${pool}&figure=${figure}`);
        const said = JSON.stringify(outside);
        for (const word of [walled.id, walled.investmentNumber, company.name])
          expect(said).not.toContain(word);
        if (outside.of.kind === 'position' || inside.of.kind === 'position')
          throw new Error('a pool');
        expect(outside.of.metrics.count).toBe(inside.of.metrics.count - 1);
      }
  });

  it('leads a payment that a notice booked to the notice', async () => {
    const booked = h.dataset.cashFlows.find(
      ({ sourceNoticeId }) => (sourceNoticeId ?? null) !== null,
    )!;
    const notice = h.dataset.capitalNotices.find(({ id }) => id === booked.sourceNoticeId)!;
    const trace = await ask(h)(
      'head.one',
      `of=position&id=${booked.investmentId!}&figure=grossIrr`,
    );
    expect(linesOf(trace, 'payment').find(({ id }) => id === booked.id)).toMatchObject({
      amount: decimalStringOf(D(booked.amount)),
      on: booked.flowDate,
      flowType: booked.flowType,
      notice: { id: notice.id, noticeType: notice.noticeType, dueDate: notice.dueDate },
    });
  });

  it('is asked for by its record, and refuses one it is not of', async () => {
    const status = async (query: string, who = 'viewer.one'): Promise<number> =>
      (await h.http().get(`/api/v1/figures/trace?${query}`).set('authorization', h.as(who))).status;
    await h.http().get('/api/v1/figures/trace?of=portfolio&figure=nav').expect(401);
    expect(await status('of=portfolio&figure=nav')).toBe(200);
    expect(await status(`of=portfolio&figure=nav&id=${randomUUID()}`)).toBe(400);
    expect(await status('of=position&figure=nav')).toBe(400);
    expect(await status('of=position&figure=nav&id=none')).toBe(400);
    expect(await status('of=portfolio&figure=revenue')).toBe(400);
    expect(await status('of=portfolio&figure=nav&asOf=2025-02-30')).toBe(400);
    expect(await status(`of=vehicle&figure=nav&id=${randomUUID()}`)).toBe(404);
  });

  it('writes down who followed the figures of a position, as opening it does', async () => {
    const [position] = await positionsFor('viewer.one', h.dataset.asOf);
    await ask(h)('viewer.one', `of=position&id=${position!.id}&figure=invested`);
    const events = await eventsOf(h, position!.id);
    expect(events.at(-1)).toMatchObject({
      action: 'investment.read',
      entity: 'core.investment',
      details: { figure: 'invested' },
    });
  });
});

/* ---- A book that came in by file, by form and by paper ---- */

const CO_INVEST = 'Sample Beach Co-Invest I';
const PROGRAM = 'Trial Beach Primary Program';
const SPONSOR = 'Example Growth Partners';
const FUND = 'Example Growth Partners IV';
const Q1 = '2025-03-31';
const Q2 = '2025-06-30';

const holding = (
  investmentNumber: string,
  company: string,
  entryDate: string,
  asOf: string,
  more: Record<string, string>,
): GivenRow => ({
  kind: 'holding',
  sheet: 'Holdings',
  values: {
    investmentNumber,
    company,
    vehicle: CO_INVEST,
    sponsor: SPONSOR,
    dealType: 'deal_type.co_invest_equity',
    entryDate,
    asOf,
    ...more,
  },
});
const payment = (
  investmentNumber: string,
  date: string,
  flowType: string,
  amount: string,
): GivenRow => ({
  kind: 'cash_flow',
  sheet: 'Payments',
  values: { investmentNumber, date, flowType: `flow_type.${flowType}`, amount },
});

/**
 * Worked out by hand, on June 30, 2025 with the first file alone:
 *   FT-001 Trial Cedar   10,000,000 paid in with a fee of 50,000, 1,500,000 back in 2023; 14,000,000
 *                        on March 31 and 2,000,000 back in May: 12,000,000 left
 *   FT-002 Trial Alder   8,000,000 paid in and 500,000 received as the schedule of March states;
 *                        400,000 paid in April; 9,100,000 on March 31: 9,500,000
 *   FT-003 Trial Fern    3,000,000 paid in, sold on June 16 for 4,200,000 of which 1,000,000 came
 *                        in on June 20: 3,200,000 is owed
 */
const first: readonly GivenRow[] = [
  {
    kind: 'vehicle',
    sheet: 'Vehicles',
    values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' },
  },
  {
    kind: 'vehicle',
    sheet: 'Vehicles',
    values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' },
  },
  holding('FT-001', 'Trial Cedar Holdings', '2022-05-31', Q1, { value: '14000000.00' }),
  holding('FT-002', 'Trial Alder Works', '2022-11-02', Q1, {
    paidIn: '8000000.00',
    distributions: '500000.00',
    value: '9100000.00',
  }),
  holding('FT-003', 'Trial Fern Logistics', '2021-12-31', Q1, { value: '3900000.00' }),
  payment('FT-001', '2022-05-31', 'contribution', '10000000.00'),
  payment('FT-001', '2022-05-31', 'fee', '50000.00'),
  payment('FT-001', '2023-06-30', 'distribution', '1500000.00'),
  payment('FT-001', '2025-05-15', 'distribution', '2000000.00'),
  payment('FT-002', '2025-04-10', 'contribution', '400000.00'),
  payment('FT-003', '2021-12-31', 'contribution', '3000000.00'),
  {
    kind: 'commitment',
    sheet: 'Commitments',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      sponsor: SPONSOR,
      committed: '20000000.00',
      commitmentDate: '2023-01-15',
    },
  },
];
/** The same file, by its name, a quarter later: every value stands in the row it stood in before. */
const second: readonly GivenRow[] = [
  holding('FT-001', 'Trial Cedar Holdings', '2022-05-31', Q2, { value: '12600000.00' }),
];

describe('a book that came in by file, by form and by paper', () => {
  let h: Harness;
  let ops: BookAs;
  const files: Record<'first' | 'second' | 'paper', BookFile> = {} as never;
  const ids: Record<string, string> = {};

  const reader: BookFileReader = {
    read: (file) => (looksLikePdf(file.bytes) ? bookFileReader : rowsReader).read(file),
  };
  const approve = async (staged: BookFile): Promise<BookFile> => {
    expect(problemsOf(staged.rows)).toEqual([]);
    return ops.command(staged.id, { command: 'approve', reason: 'The books of the quarter' });
  };
  const trace = (number: string, figure: TracedFigure, asOf = Q2, who = 'ops.one') =>
    ask(h)(who, `of=position&id=${ids[number]}&figure=${figure}&asOf=${asOf}`);
  /** A line as a person reads it: what it adds, when, and where it came from. */
  const said = ({ lines }: FigureTrace): string[] =>
    lines.map((line) => {
      if (
        line.kind === 'floor' ||
        line.kind === 'figure' ||
        line.kind === 'position' ||
        line.kind === 'return'
      )
        return line.kind;
      return `${line.kind} ${D(line.amount).toFixed(0)} on ${line.on}: ${line.source ?? 'nowhere'}`;
    });
  const rowOf = (
    file: BookFile,
    sheet: string,
    row: number,
  ): { fileId: string; rowId: string | null } => ({
    fileId: file.id,
    rowId: file.rows.find((one) => one.sheet === sheet && one.row === row)!.id,
  });

  beforeAll(async () => {
    h = await startHarness({ emptyBook: true, bookReader: reader });
    ops = bookAs(h, 'ops.one');
    files.first = await approve(await ops.take(first, undefined, 'Our book.xlsx'));
    const page = investmentPage.parse(await reading(h)('ops.one', '/investments?limit=200'));
    for (const { id, investmentNumber, companyName, dealType } of page.items)
      ids[dealType === FUND_COMMITMENT_DEAL_TYPE ? 'fund' : investmentNumber] = id || companyName;
    const statement = writePdf({
      pages: [
        [
          [FUND],
          ['Capital Account Statement'],
          [`As of ${Q1}`],
          [`Investor: ${PROGRAM}`],
          ['Beginning balance', '$ 0'],
          ['Contributions', '5,000,000'],
          ['Net gain', '250,000'],
          ['Ending balance', '$ 5,250,000'],
        ],
      ].map((lines) => ({
        items: lines.flatMap((columns, line) =>
          columns.map((text, column) => ({
            kind: 'text' as const,
            text,
            x: 72 + column * 300,
            y: 720 - line * 18,
            size: 10,
            font: 'Helvetica' as const,
          })),
        ),
      })),
    });
    files.paper = await approve(
      bookFile.parse(
        (
          await h
            .http()
            .post('/api/v1/book/files')
            .set('authorization', h.as('ops.one'))
            .set('idempotency-key', randomUUID())
            .send({
              fileName: 'statement-iv.pdf',
              contentBase64: Buffer.from(statement).toString('base64'),
            })
            .expect(201)
        ).body,
      ),
    );
  }, 180_000);
  afterAll(() => h.close());

  it('leads each payment and each value to its row of the file', async () => {
    const paid = await trace('FT-001', 'invested');
    expect(paid.value).toBe('10000000');
    expect(said(paid)).toEqual([
      'payment 10000000 on 2022-05-31: Our book.xlsx, row 2 of Payments',
    ]);
    expect(linesOf(paid, 'payment')[0]?.row).toEqual(rowOf(files.first, 'Payments', 2));

    const value = await trace('FT-001', 'nav');
    expect(value.value).toBe('12000000');
    expect(said(value)).toEqual([
      'mark 14000000 on 2025-03-31: Our book.xlsx, row 2 of Holdings',
      'payment -2000000 on 2025-05-15: Our book.xlsx, row 5 of Payments',
    ]);
    expect(linesOf(value, 'mark')[0]).toMatchObject({
      periodEnd: Q1,
      version: 1,
      row: rowOf(files.first, 'Holdings', 2),
    });
  });

  it('counts a fee in the return alone, and ends the return on the day of the value', async () => {
    const irr = await trace('FT-001', 'grossIrr');
    const [one, other, ...rest] = said(irr);
    expect([one, other].sort()).toEqual([
      'payment -10000000 on 2022-05-31: Our book.xlsx, row 2 of Payments',
      'payment -50000 on 2022-05-31: Our book.xlsx, row 3 of Payments',
    ]);
    expect(rest).toEqual([
      'payment 1500000 on 2023-06-30: Our book.xlsx, row 4 of Payments',
      'mark 14000000 on 2025-03-31: Our book.xlsx, row 2 of Holdings',
    ]);
    expect(rateOf(flowsOf(irr))).toBe(irr.value);
  });

  it('shows a total as the schedule states it, with the payments since, each with its row', async () => {
    const paid = await trace('FT-002', 'invested');
    expect(paid.value).toBe('8400000');
    expect(said(paid)).toEqual([
      'stated 8000000 on 2025-03-31: Our book.xlsx, row 3 of Holdings',
      'payment 400000 on 2025-04-10: Our book.xlsx, row 6 of Payments',
    ]);
    expect(linesOf(paid, 'stated')[0]).toMatchObject({
      by: 'schedule',
      atCost: false,
      row: rowOf(files.first, 'Holdings', 3),
    });
    // No return is worked out over totals without their days: what is on record of it is shown.
    const irr = await trace('FT-002', 'grossIrr');
    expect(irr.value).toBeNull();
    expect(said(irr)).toEqual(['mark 9100000 on 2025-03-31: Our book.xlsx, row 3 of Holdings']);
  });

  it('leads a value to the file of its own day where two files have the same name and row', async () => {
    files.second = await approve(await ops.take(second, undefined, 'Our book.xlsx'));
    const later = await trace('FT-001', 'nav', '2025-07-31');
    expect(said(later)).toEqual(['mark 12600000 on 2025-06-30: Our book.xlsx, row 2 of Holdings']);
    expect(linesOf(later, 'mark')[0]?.row).toEqual(rowOf(files.second, 'Holdings', 2));
    const before = await trace('FT-001', 'nav', '2025-04-30');
    expect(linesOf(before, 'mark')[0]?.row).toEqual(rowOf(files.first, 'Holdings', 2));
  });

  it('follows a sale: what was still owed, as it was entered, and what came in since', async () => {
    const enter = async (
      kind: 'cash_flow' | 'mark',
      values: Record<string, string>,
    ): Promise<void> => {
      const entered = await ops.enter({ kind, values, reason: 'Sold in June' });
      expect(problemsOf(entered.rows)).toEqual([]);
      if (entered.status !== 'promoted') await approve(entered);
    };
    await approve(
      await ops.take([
        holding('FT-003', 'Trial Fern Logistics', '2021-12-31', '2025-06-16', {
          exitDate: '2025-06-16',
          value: '4200000.00',
        }),
      ]),
    );
    await enter('cash_flow', {
      investmentNumber: 'FT-003',
      date: '2025-06-20',
      flowType: 'flow_type.distribution',
      amount: '1000000.00',
    });
    const value = await trace('FT-003', 'nav');
    expect(value.value).toBe('3200000');
    expect(value.of).toMatchObject({ position: { exitDate: '2025-06-16', isActive: false } });
    const [mark, came] = value.lines;
    expect(said(value)[0]).toBe('mark 4200000 on 2025-06-16: holdings.xlsx, row 2 of Holdings');
    expect(came).toMatchObject({ kind: 'payment', amount: '-1000000' });
    expect(said(value)[1]).toMatch(/^payment -1000000 on 2025-06-20: Entered in the .+ form$/);
    // A form is not a file to open.
    expect(came).not.toHaveProperty('row');
    expect(mark).toHaveProperty('row');
  });

  it('opens the paper a value was read from at its page', async () => {
    const value = await trace('fund', 'nav');
    expect(value.value).toBe('5250000');
    const [mark] = linesOf(value, 'mark');
    expect(mark).toMatchObject({
      source: 'statement-iv.pdf, page 1',
      document: { id: expect.any(String) as string, page: 1 },
      row: { fileId: files.paper.id, rowId: expect.any(String) as string },
    });
    await h
      .http()
      .get(`/api/v1/documents/${mark?.document?.id}`)
      .set('authorization', h.as('ops.one'))
      .expect(200);
  });

  it('names no file to a person who reads none, and leaves the figure as it is', async () => {
    const paid = await trace('FT-001', 'invested', Q2, 'viewer.one');
    expect(paid.value).toBe('10000000');
    const [line] = linesOf(paid, 'payment');
    expect(line?.source).toBeNull();
    expect(line).not.toHaveProperty('row');
    expect(JSON.stringify(paid)).not.toContain('Our book.xlsx');
  });

  it('puts the position that leaves a pool open first, and has no line for what is nothing', async () => {
    await approve(
      await ops.take([
        holding('FT-004', 'Trial Birch Clinics', '2024-02-29', Q1, { cost: '2000000.00' }),
      ]),
    );
    const pool = await ask(h)('ops.one', `of=portfolio&figure=nav&asOf=${Q2}`);
    expect(pool.value).toBeNull();
    const lines = linesOf(pool, 'position');
    expect(lines[0]).toMatchObject({
      amount: null,
      position: { investmentNumber: 'FT-004', companyName: 'Trial Birch Clinics' },
    });
    const amounts = lines.slice(1).map(({ amount }) => D(amount ?? '0').toNumber());
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
    // On March 31 nothing had come back from Trial Fern.
    const received = await ask(h)('ops.one', `of=portfolio&figure=distributions&asOf=${Q1}`);
    expect(received.withNothing).toBe(1);
    expect(linesOf(received, 'position').every(({ amount }) => amount !== '0')).toBe(true);
  });
});
