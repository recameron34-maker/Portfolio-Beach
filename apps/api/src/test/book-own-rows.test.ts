import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookFinding, BookKind, BookRow, BookValues } from '@pb/contracts';
import {
  CO_INVEST,
  CO_INVEST_TWO,
  PROGRAM,
  bookAs,
  effectsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the rows of a file prove of each other (decision 0041, D52): a holding with an empty cell
 * under "Vehicle" holds up every payment and value of that investment, although each of them names
 * the vehicle. It is read from them where they all name the same one and no second investment
 * could be meant; everything else is still asked.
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

const EMPTY: BookFinding = {
  code: 'missing',
  severity: 'error',
  message: 'Vehicle is missing. Cell C4 is empty.',
  field: 'vehicle',
  cell: 'C4',
};
const row = (kind: BookKind, sheet: string, values: BookValues): GivenRow => ({
  kind,
  sheet,
  values,
});
const holding = (values: BookValues): GivenRow => ({
  ...row('holding', 'Holdings', { asOf: '2025-03-31', cost: '6000000.00', ...values }),
  findings: values.vehicle === undefined ? [EMPTY] : [],
});
const commitment = (values: BookValues): GivenRow => ({
  ...row('commitment', 'Fund commitments', { committed: '9000000.00', ...values }),
  findings: values.vehicle === undefined ? [EMPTY] : [],
});
const payment = (values: BookValues): GivenRow =>
  row('cash_flow', 'Cash flows', {
    date: '2023-02-28',
    flowType: 'flow_type.contribution',
    amount: '6000000.00',
    ...values,
  });
const value = (values: BookValues): GivenRow =>
  row('mark', 'Values', { asOf: '2025-03-31', value: '7000000.00', ...values });
const vehicleOf = (read: BookRow | undefined): string | null => read?.values.vehicle ?? null;
const saidOf = (read: BookRow | undefined): string[] =>
  (read?.findings ?? []).filter((f) => f.field === 'vehicle').map((f) => f.message);

describe('a holding without a vehicle', () => {
  const linden = { investmentNumber: 'OR-1', company: 'Trial Linden Mills' };

  it('takes the one its payments and values name for its number, and lets them in', async () => {
    const { rows } = await ops.read([
      holding(linden),
      payment({ investmentNumber: 'or-1', vehicle: CO_INVEST }),
      value({ ...linden, vehicle: CO_INVEST }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
    expect(effectsOf(rows)).toEqual(['new', 'new', 'new']);
    expect(vehicleOf(rows[0])).toBe(CO_INVEST);
    expect(saidOf(rows[0])).toEqual([
      `No vehicle is given: read as ${CO_INVEST}, the only one the file names for OR-1 (row 2 of Cash flows).`,
    ]);
  });

  it('keeps it when only the holding is approved, without the rows that said so', async () => {
    const file = await ops.take([
      holding({ investmentNumber: 'OR-2', company: 'Sample Alder Press' }),
      payment({ investmentNumber: 'OR-2', vehicle: CO_INVEST_TWO }),
    ]);
    const [first] = file.rows;
    const done = await ops.command(file.id, { command: 'approve', rowIds: [first?.id ?? ''] });
    expect(done.rows.map(({ status }) => status)).toEqual(['promoted', 'validated']);
    const { items } = await ops.records('holding', '?q=alder');
    expect(items.map(({ values }) => values.vehicle)).toEqual([CO_INVEST_TWO]);
  });

  it('waits when they name two', async () => {
    const { rows } = await ops.read([
      holding(linden),
      payment({ investmentNumber: 'OR-1', vehicle: CO_INVEST }),
      value({ investmentNumber: 'OR-1', vehicle: CO_INVEST_TWO }),
    ]);
    expect(vehicleOf(rows[0])).toBeNull();
    expect(saidOf(rows[0])).toEqual([EMPTY.message]);
  });

  it('waits when a row gives its number to another company', async () => {
    const { rows } = await ops.read([
      holding(linden),
      payment({ investmentNumber: 'OR-1', company: 'Sample Willow Labs', vehicle: CO_INVEST }),
    ]);
    expect(saidOf(rows[0])).toEqual([EMPTY.message]);
  });

  it('takes it by the company, where nobody has its number', async () => {
    const { rows } = await ops.read([
      holding(linden),
      payment({ company: 'Trial Linden Mills', vehicle: CO_INVEST }),
    ]);
    expect(vehicleOf(rows[0])).toBe(CO_INVEST);
    expect(saidOf(rows[0])).toEqual([
      `No vehicle is given: read as ${CO_INVEST}, the only one the file names for Trial Linden Mills (row 2 of Cash flows).`,
    ]);
  });

  it('waits when the file holds the company a second time', async () => {
    const { rows } = await ops.read([
      holding({ company: 'Trial Linden Mills' }),
      holding({ company: 'Trial Linden Mills', vehicle: CO_INVEST }),
      payment({ company: 'Trial Linden Mills', vehicle: CO_INVEST }),
    ]);
    expect(saidOf(rows[0])).toEqual([EMPTY.message]);
  });

  it('waits when another vehicle has the company on record', async () => {
    // Trial Fern Logistics is held by both co-investment vehicles.
    const { rows } = await ops.read([
      holding({ company: 'Trial Fern Logistics' }),
      payment({ company: 'Trial Fern Logistics', vehicle: CO_INVEST }),
    ]);
    expect(saidOf(rows[0])).toEqual([EMPTY.message]);
  });

  it('takes it from the record, where its number is there for the same company', async () => {
    const { rows } = await ops.read([
      holding({
        investmentNumber: 'SB-004',
        company: 'Trial Fern Logistics',
        asOf: '2025-05-31',
        cost: '5000000.00',
      }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
    expect(saidOf(rows[0])).toEqual([
      `No vehicle is given: read as ${CO_INVEST_TWO}, which has SB-004 on record.`,
    ]);
    const [other] = (
      await ops.read([holding({ investmentNumber: 'SB-004', company: 'Trial Cedar Holdings' })])
    ).rows;
    expect(saidOf(other)).toEqual([EMPTY.message]);
  });
});

describe('a fund commitment without a vehicle', () => {
  const fund = 'Sample Meadow Fund I';

  it('takes the one its payments name', async () => {
    const { rows } = await ops.read([
      commitment({ fund, sponsor: 'Sample Meadow Partners' }),
      payment({ fund, vehicle: PROGRAM }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
    expect(vehicleOf(rows[0])).toBe(PROGRAM);
  });

  it('waits when the file has a second commitment to the fund', async () => {
    const { rows } = await ops.read([
      commitment({ fund, sponsor: 'Sample Meadow Partners' }),
      commitment({ fund, sponsor: 'Sample Meadow Partners', vehicle: CO_INVEST }),
      payment({ fund, vehicle: PROGRAM }),
    ]);
    expect(saidOf(rows[0])).toEqual([EMPTY.message]);
  });
});

describe('the question for a whole sheet', () => {
  const needs = [
    { field: 'vehicle', label: 'Vehicle', reason: 'No column gives the vehicle of these rows.' },
  ];
  const asked = async (rows: GivenRow[]): Promise<string[]> =>
    (await ops.read({ rows, needs: { Holdings: needs } })).sheets.flatMap((sheet) =>
      sheet.needs.map(({ field }) => `${sheet.name} ${field}`),
    );
  const juniper = holding({ investmentNumber: 'OR-7', company: 'Trial Juniper Dairy' });
  const poplar = holding({ investmentNumber: 'OR-8', company: 'Sample Poplar Tools' });

  it('is not asked once every row of it is settled', async () => {
    const paid = ['OR-7', 'OR-8'].map((investmentNumber) =>
      payment({ investmentNumber, vehicle: CO_INVEST }),
    );
    expect(await asked([juniper, poplar, ...paid])).toEqual([]);
    expect(await asked([juniper, poplar, ...paid.slice(0, 1)])).toEqual(['Holdings vehicle']);
  });
});
