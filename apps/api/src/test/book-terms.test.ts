import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitmentList, sponsorDetail, vehicleDetail } from '@pb/contracts';
import type { BookRow } from '@pb/contracts';
import {
  bookAs,
  changesOf,
  eventsOf,
  problemsOf,
  PROGRAM,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/* When a vehicle and a fund stop investing and end, and what a fund charges (decision 0041, D22). */

const FUND = 'Example Harbor Fund IV';
const SPONSOR = 'Example Harbor Partners';

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
});
afterAll(async () => {
  await h.close();
});

const vehicleRow = (values: GivenRow['values']): GivenRow => ({
  kind: 'vehicle',
  values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program', ...values },
});
const fundRow = (values: GivenRow['values']): GivenRow => ({
  kind: 'fund',
  values: { fund: FUND, sponsor: SPONSOR, ...values },
});
const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);

/** A page of the portal, as operations open it. */
const page = async (path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1/${path}`).set('authorization', h.as('ops.one')).expect(200)).body;

describe('the terms of a vehicle and of a fund', () => {
  it('are on record as the file says, on their pages and beside our commitment', async () => {
    await takeAndApprove(ops, [
      vehicleRow({
        vintage: '2021',
        finalCloseDate: '2022-03-31',
        investmentPeriodEnd: '2026-03-31',
        termEnd: '2031-03-31',
      }),
      fundRow({
        vintage: '2020',
        managementFee: '0.0175',
        carriedInterest: '0.2',
        preferredReturn: '0.08',
        investmentPeriodEnd: '2025-12-31',
        termEnd: '2030-12-31',
        noticeDays: '10',
      }),
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: FUND,
          committed: '20000000.00',
          commitmentDate: '2021-06-30',
        },
      },
    ]);
    const [vehicle] = (await ops.records('vehicle')).items;
    expect(vehicle?.values).toMatchObject({
      investmentPeriodEnd: '2026-03-31',
      termEnd: '2031-03-31',
    });
    // A share comes back as it was given, without the zeros its column pads it with.
    const [fund] = (await ops.records('fund')).items;
    const terms = {
      managementFee: '0.0175',
      carriedInterest: '0.2',
      preferredReturn: '0.08',
      investmentPeriodEnd: '2025-12-31',
      termEnd: '2030-12-31',
    };
    expect(fund?.values).toMatchObject({ ...terms, noticeDays: '10' });
    const shown = { ...terms, noticeDays: 10 };

    const vehiclePage = vehicleDetail.parse(await page(`vehicles/${vehicle?.id ?? ''}`));
    expect(vehiclePage).toMatchObject({
      investmentPeriodEnd: '2026-03-31',
      termEnd: '2031-03-31',
    });
    expect(vehiclePage.fundCommitments.map((c) => c.terms)).toEqual([shown]);
    const [sponsor] = (await ops.records('sponsor')).items;
    const sponsorPage = sponsorDetail.parse(await page(`sponsors/${sponsor?.id ?? ''}`));
    expect(sponsorPage.funds.map((f) => f.terms)).toEqual([shown]);
    const commitments = commitmentList.parse(await page('commitments'));
    expect(commitments.items.map((c) => c.terms)).toEqual([shown]);
  });

  it('say the same again without changing anything', async () => {
    const reading = await ops.read([
      vehicleRow({ termEnd: '2031-03-31' }),
      fundRow({ managementFee: '0.0175', carriedInterest: '0.2', noticeDays: '10' }),
    ]);
    expect(reading.rows.map((row) => row.effect)).toEqual(['unchanged', 'unchanged']);
  });

  it('are changed with the old and the new in the audit trail and in their history', async () => {
    const staged = await ops.take([
      vehicleRow({ termEnd: '2032-03-31' }),
      fundRow({ managementFee: '0.015' }),
    ]);
    expect(staged.rows.map((row) => changesOf(row))).toEqual([
      ['Term end: 2031-03-31 to 2032-03-31'],
      ['Management fee: 0.0175 to 0.015'],
    ]);
    await ops.command(staged.id, { command: 'approve', reason: 'The amended agreements' });
    const [vehicle] = (await ops.records('vehicle')).items;
    const [fund] = (await ops.records('fund')).items;
    expect((await eventsOf(h, vehicle?.id)).at(-1)).toMatchObject({
      action: 'vehicle.update',
      reason: 'The amended agreements',
      details: { termEnd: { before: '2031-03-31', after: '2032-03-31' } },
    });
    expect((await eventsOf(h, fund?.id)).at(-1)).toMatchObject({
      action: 'fund.update',
      details: { managementFee: { before: '0.0175', after: '0.015' } },
    });
    const operator = h.dataset.users.find((u) => u.externalId === 'ops.one');
    const kept = await h.runtime.db.query<{ term_end: string; actor_id: string }>(
      `select row_image ->> 'term_end' as term_end, actor_id
         from core.vehicle_history where row_id = $1 order by history_id`,
      [vehicle?.id],
    );
    expect(kept.map((row) => row.term_end)).toEqual(['2031-03-31', '2032-03-31']);
    expect(new Set(kept.map((row) => row.actor_id))).toEqual(new Set([operator?.id]));
  });

  it('can be emptied in the form, which leaves a gap and no zero', async () => {
    const [fund] = (await ops.records('fund')).items;
    const staged = await ops.enter({
      kind: 'fund',
      recordId: fund?.id ?? '',
      values: {
        fund: FUND,
        sponsor: SPONSOR,
        managementFee: '0.015',
        carriedInterest: null,
        noticeDays: null,
      },
    });
    await ops.command(staged.id, { command: 'approve' });
    const [after] = (await ops.records('fund')).items;
    expect(after?.values).toMatchObject({
      managementFee: '0.015',
      carriedInterest: null,
      noticeDays: null,
    });
  });
});

describe('terms that cannot be right', () => {
  it('asks which of the two is wrong when a term ends before the investment period does', async () => {
    const { rows } = await ops.read([
      vehicleRow({
        vehicle: 'Trial Harbor CV II',
        investmentPeriodEnd: '2031-03-31',
        termEnd: '2026-03-31',
      }),
      // One of the two is on record already.
      fundRow({ termEnd: '2024-12-31' }),
      vehicleRow({ investmentPeriodEnd: '2033-03-31' }),
    ]);
    expect(problemsOf(rows)).toEqual([
      'Sheet 1 2: The term ends Mar 31, 2026, before the investment period does (Mar 31, 2031). Correct one of the two.',
      'Sheet 1 3: The term ends Dec 31, 2024, before the investment period does (Dec 31, 2025). Correct one of the two.',
      'Sheet 1 4: The term ends Mar 31, 2032, before the investment period does (Mar 31, 2033). Correct one of the two.',
    ]);
  });

  it('takes both at once when both move', async () => {
    const { rows } = await ops.read([
      vehicleRow({ investmentPeriodEnd: '2033-03-31', termEnd: '2036-03-31' }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
  });

  it('points out an end before the beginning', async () => {
    const { rows } = await ops.read([
      vehicleRow({ investmentPeriodEnd: '2021-12-31' }),
      fundRow({ investmentPeriodEnd: '2019-12-31' }),
      vehicleRow({ vehicle: 'Trial Harbor CV III', vintage: '2022', termEnd: '2021-12-31' }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
    expect(rows.map((row) => said(row, 'warning'))).toEqual([
      [
        'The investment period ends Dec 31, 2021, before the final close (Mar 31, 2022). Check the two dates.',
      ],
      ['The investment period ends Dec 31, 2019, before the vintage year 2020. Check the two.'],
      ['The term ends Dec 31, 2021, before the vintage year 2022. Check the two.'],
    ]);
  });

  it('refuses a share of more than all of it, and points out one far above the usual', async () => {
    const { rows } = await ops.read([
      fundRow({ managementFee: '1.75' }),
      fundRow({ managementFee: '0.2', carriedInterest: '0.0175' }),
      fundRow({ preferredReturn: '0.08' }),
    ]);
    expect(problemsOf(rows)).toEqual([
      'Sheet 1 2: The management fee must be between 0 and 1, where 1 is all of it.',
    ]);
    expect(said(rows[1], 'warning')).toEqual([
      "A management fee of 20% is far above the usual. Check it against the fund's documents.",
    ]);
    expect(said(rows[2], 'warning')).toEqual([]);
  });

  it('refuses a number of days that no agreement gives', async () => {
    const asked = async (noticeDays: string): Promise<string[]> =>
      problemsOf((await ops.read([fundRow({ noticeDays })])).rows);
    expect(await asked('251')).toEqual([
      'Sheet 1 2: Days to pay a call is 251. Give the business days its agreement allows, from 1 to 250.',
    ]);
    for (const none of ['0', '2026'])
      expect(await asked(none)).toEqual([
        'Sheet 1 2: Days to pay a call: Write a whole number from 1 to 1000.',
      ]);
    expect(await asked('250')).toEqual([]);
  });

  it('points out a share a hundred times too small, as 0.015 is in a column of 2, 1.5 and 1.75', async () => {
    const of = (fund: string, values: GivenRow['values']): GivenRow => fundRow({ fund, ...values });
    const { rows } = await ops.read([
      of('Trial Reef Fund I', {
        managementFee: '0.00015',
        carriedInterest: '0.002',
        preferredReturn: '0.0008',
      }),
      // What a fund may well charge: a quarter of a percent, and nothing at all.
      of('Trial Reef Fund II', {
        managementFee: '0.0025',
        carriedInterest: '0.05',
        preferredReturn: '0',
      }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
    expect(rows.map((row) => said(row, 'warning'))).toEqual([
      [
        'A management fee of 0.015% is far below the usual. If 1.5% is meant, correct the figure.',
        'A carried interest of 0.2% is far below the usual. If 20% is meant, correct the figure.',
        'A preferred return of 0.08% is far below the usual. If 8% is meant, correct the figure.',
      ],
      [],
    ]);
  });
});
