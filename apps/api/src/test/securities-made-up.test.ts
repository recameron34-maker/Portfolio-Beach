import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, allocateWaterfall } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { capitalStructure, positionSecurities } from '@pb/contracts';
import type {
  BookKind,
  BookValues,
  CapitalStructure,
  PositionSecurities,
  SecurityHolding,
} from '@pb/contracts';
import { bookAs, rowsReader } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The classes of shares of the made-up book (docs/14 section 15) on the routes the Securities tab
 * reads: what a sale pays, worked out here by hand from the terms alone, and the rows they came in
 * with, which the book must read as what is on record already.
 */

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ bookReader: rowsReader });
}, 120_000);
afterAll(() => h.close());

const COMPANIES = [
  'securities_common_only',
  'securities_convertible_preferred',
  'securities_three_classes',
  'securities_note_and_warrant',
] as const;
type Company = (typeof COMPANIES)[number];
const positionOf = (company: Company): string => h.dataset.scenarios[company]![0]!;

const read = async (path: string): Promise<unknown> =>
  (await h.http().get(path).set('authorization', h.as('deal.one')).expect(200)).body as unknown;
const structureOf = async (company: Company): Promise<CapitalStructure> =>
  capitalStructure.parse(
    await read(`/api/v1/investments/${positionOf(company)}/capital-structure`),
  );
const securitiesOf = async (company: Company): Promise<PositionSecurities> =>
  positionSecurities.parse(await read(`/api/v1/investments/${positionOf(company)}/securities`));

const named = ({ classes }: PositionSecurities, name: string): SecurityHolding =>
  classes.find((one) => one.shortName === name)!;

/** The equity value the company reported last, and what the position is marked at. */
function reportedOf(company: Company): { equity: number; mark: number; paidIn: number } {
  const id = positionOf(company);
  const latest = <T extends { periodEnd: string }>(rows: T[]): T =>
    rows.sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1))[0]!;
  const quarter = latest(
    h.dataset.quarterlyPerformance.filter(
      (q) => q.investmentId === id && !q.isEntrySnapshot && q.status === 'record_status.approved',
    ),
  );
  const mark = latest(
    h.dataset.valuations.filter((v) => v.investmentId === id && v.state === 'Locked'),
  );
  const paid = h.dataset.cashFlows.filter(
    (f) => f.investmentId === id && f.flowType === 'flow_type.contribution',
  );
  return {
    equity: D(quarter.ev!).minus(D(quarter.netDebt!)).toNumber(),
    mark: Number(mark.fairValue),
    paidIn: -paid.reduce((sum, f) => sum + Number(f.amount), 0),
  };
}

describe('what a sale pays in the made-up companies', () => {
  it('in the stack of three: the preferred with what has accrued on it, then the shares, as worked out by hand', async () => {
    const { equity } = reportedOf('securities_three_classes');
    const answer = await structureOf('securities_three_classes');
    const tab = await securitiesOf('securities_three_classes');
    expect(tab.classes).toHaveLength(3);
    const senior = named(tab, 'Senior Preferred');
    const older = named(tab, 'Series A Preferred');
    const common = named(tab, 'Common Stock');
    const { entryDate } = h.dataset.investments.find((i) => i.id === answer.investmentId)!;
    // A year of twelve months of thirty days: 8% runs from Feb 15 to the first quarter end for 46
    // of them, then a quarter's 2% is added at each quarter end up to the day of the reading.
    expect([entryDate, answer.asOf]).toEqual(['2021-02-15', '2025-06-30']);
    const owed = 100 * (1 + (0.08 * 46) / 360) * Math.pow(1.02, 17);
    expect(Number(senior.preference!.perShare)).toBeCloseTo(owed, 6);

    const all = (c: SecurityHolding) => Number(c.count!.outstanding);
    const held = (c: SecurityHolding) => Number(c.holding.held);
    // What the seniors leave goes to a share of common, and the older preferred takes it as one.
    const price = (equity - owed * all(senior)) / (all(older) + all(common));
    expect(price).toBeGreaterThan(Number(older.terms!.conversionPrice));
    const ours = held(senior) * owed + held(common) * price;

    const { sale } = answer;
    expect(sale).toMatchObject({ from: 'reported', multipleReason: null });
    expect(Number(sale.value)).toBe(equity);
    expect(Number(sale.waterfall!.price)).toBeCloseTo(price, 6);
    expect(Number(sale.waterfall!.ourPayout)).toBeCloseTo(ours, 1);
    expect(sale.waterfall!.converted).toEqual([older.classId]);
    expect(
      sale.waterfall!.classes.reduce((sum, c) => sum.plus(D(c.payout)), D('0')).toFixed(2),
    ).toBe(equity.toFixed(2));
    // To the cent they are the library's figures too, on the stack the page shows beside them.
    const again = allocateWaterfall({ value: sale.value!, classes: answer.stack });
    const paid = (of: { classId: string; payout: string | Decimal }[]) =>
      Object.fromEntries(of.map((c) => [c.classId, D(c.payout).toFixed(2)]));
    expect(paid(again.classes)).toEqual(paid(sale.waterfall!.classes));
    expect(D(again.ourPayout!).toFixed(2)).toBe(D(sale.waterfall!.ourPayout!).toFixed(2));
  });

  it('brings about what each position is marked at, over what it paid in', async () => {
    for (const company of COMPANIES) {
      const { equity, mark, paidIn } = reportedOf(company);
      const { sale, reason, company: said, ...answer } = await structureOf(company);
      expect({ reason, complete: said.complete }, company).toEqual({
        reason: null,
        complete: true,
      });
      expect(Number(sale.value), company).toBe(equity);
      const ours = Number(sale.waterfall!.ourPayout);
      expect(Math.abs(ours / mark - 1), company).toBeLessThan(0.01);
      expect(Number(sale.cost), company).toBeCloseTo(paidIn, 2);
      expect(Number(sale.multiple), company).toBeCloseTo(ours / paidIn, 6);
      // Read the other way, the mark is what a company of about that value brings.
      expect(Math.abs(Number(answer.mark.impliedValue) / equity - 1), company).toBeLessThan(0.02);
    }
  });

  it('says of the convertible preferred what the page opens with: shares, price, preference and 2:1', async () => {
    const tab = await securitiesOf('securities_convertible_preferred');
    const preferred = named(tab, 'Series B Preferred');
    expect(Number(preferred.cost.averageCost)).toBeCloseTo(10, 4);
    expect(preferred.preference).toMatchObject({ reason: null, missing: [] });
    expect(Number(preferred.preference!.perShare)).toBe(10);
    expect(preferred.conversion).toMatchObject({ words: '2:1', stated: '2:1', reason: null });
  });

  it('says of the notes what is owed on them, and of the warrants what a share costs', async () => {
    const tab = await securitiesOf('securities_note_and_warrant');
    const notes = named(tab, 'Loan Notes');
    // The later form moved the day of repayment alone: everything else is as it was at first.
    expect(notes.version).toBe(2);
    expect(Number(notes.terms!.dividendRate)).toBe(0.08);
    expect(notes.terms!.compounding).toBe('compounding.semiannual');
    const structure = await structureOf('securities_note_and_warrant');
    const paid = (name: string) =>
      structure.sale.waterfall!.classes.find((c) => c.classId === named(tab, name).classId)!;
    expect(Number(paid('Loan Notes').perUnit)).toBeGreaterThan(1.08);
    expect(Number(paid('Warrants').strike)).toBe(5);
    expect(Number(paid('Warrants').payout)).toBeGreaterThan(0);
  });
});

describe('the workbook and the form the made-up classes came in with', () => {
  it('open like every other, each row with the record it became', async () => {
    const ops = bookAs(h, 'ops.one');
    for (const { id, fileName, rows } of h.dataset.intakeFiles!) {
      const file = await ops.file(id);
      expect(file).toMatchObject({ fileName, status: 'promoted' });
      expect(file.counts).toEqual({ new: rows.length, changed: 0, unchanged: 0, problem: 0 });
      expect(file.rows.map((row) => row.recordId)).toEqual(rows.map((row) => row.targetId));
    }
  });

  it('say what is on record: read again, not one row of them changes anything', async () => {
    const given = h.dataset.intakeFiles!.flatMap((file) =>
      file.rows.map(({ payload }) => ({
        kind: payload.kind as BookKind,
        sheet: payload.kind === 'security' ? 'Securities' : 'Security rights',
        values: payload.values as BookValues,
      })),
    );
    const reading = await bookAs(h, 'ops.one').read(given);
    expect(reading.rows.filter((row) => row.effect !== 'unchanged')).toEqual([]);
    expect(reading.counts.unchanged).toBe(given.length);
  });

  it('are where the records page says each class came from', async () => {
    const { items } = await bookAs(h, 'ops.one').records('security', '?limit=50');
    expect(items).toHaveLength(
      h.dataset.securityClasses!.reduce((n, { versions }) => n + versions.length, 0),
    );
    for (const item of items) expect(item.source, item.title).not.toBeNull();
  });
});
