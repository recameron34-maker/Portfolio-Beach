import type { Principal } from '@pb/adapters';
import type { SyntheticDataset } from '@pb/db';
import { positionStatementDocument } from '@pb/synthetic';
import type { SyntheticDocument } from '@pb/synthetic';
import { DbService } from '../db/db.service.js';
import { openCommitmentPosition } from '../portfolio/commitment-position.js';
import type { CommitmentPosition } from '../portfolio/commitment-position.js';
import type { Harness } from './harness.js';

/*
 * The one hand-built case of a commitment to an outside credit fund (docs/08 section 13, decision
 * 0027), used until the seed holds one: a manager and a fund of fictional names, a pooled
 * commitment of the credit vehicle, the position that carries its mark (opened the way every
 * caller opens one, through openCommitmentPosition), its approved cash flows keyed by the
 * commitment only, the Locked marks of the position, and the capital account statement for the
 * as-of quarter. Every figure is the worked account of docs/08 section 13:
 *
 *   committed 40,000,000.00; paid in 23,500,000.00; distributed 3,315,000.00, of which
 *   800,000.00 may be called again; unfunded 17,300,000.00; value 22,180,000.00 at 2025-06-30.
 */

const MANAGER_ID = '6c1d9a52-3f0e-4b7a-8d15-2e9b40c7a101';
const FUND_ID = '6c1d9a52-3f0e-4b7a-8d15-2e9b40c7a102';
const COMMITMENT_ID = '6c1d9a52-3f0e-4b7a-8d15-2e9b40c7a103';

export interface CaseFlow {
  date: string;
  flowType: 'flow_type.contribution' | 'flow_type.distribution' | 'flow_type.recallable';
  /** Signed as the record holds it: a contribution below zero, what we receive above. */
  amount: string;
}

export interface CaseMark {
  periodEnd: string;
  fairValue: string;
}

export const CREDIT_FUND_CASE = {
  asOf: '2025-06-30',
  manager: { id: MANAGER_ID, name: 'Samphire Credit Advisers' },
  fund: {
    id: FUND_ID,
    sponsorId: MANAGER_ID,
    name: 'Samphire Direct Lending Fund II',
    vintage: 2024,
    strategy: 'strategy.credit',
  },
  /** The credit vehicle of the small profile. */
  vehicleName: 'Beach Credit Partners I',
  commitment: { id: COMMITMENT_ID, amount: '40000000.00', date: '2024-03-15' },
  flows: [
    { date: '2024-03-28', flowType: 'flow_type.contribution', amount: '-6000000.00' },
    { date: '2024-06-27', flowType: 'flow_type.contribution', amount: '-8000000.00' },
    { date: '2024-09-27', flowType: 'flow_type.contribution', amount: '-5000000.00' },
    { date: '2024-09-30', flowType: 'flow_type.distribution', amount: '310000.00' },
    // One notice of 1,450,000.00 booked as its three parts.
    { date: '2024-12-30', flowType: 'flow_type.distribution', amount: '420000.00' },
    { date: '2024-12-30', flowType: 'flow_type.distribution', amount: '230000.00' },
    { date: '2024-12-30', flowType: 'flow_type.recallable', amount: '800000.00' },
    { date: '2025-03-28', flowType: 'flow_type.contribution', amount: '-4500000.00' },
    { date: '2025-03-31', flowType: 'flow_type.distribution', amount: '455000.00' },
    { date: '2025-06-27', flowType: 'flow_type.distribution', amount: '1100000.00' },
  ] satisfies CaseFlow[],
  marks: [
    { periodEnd: '2024-06-30', fairValue: '13720000.00' },
    { periodEnd: '2025-03-31', fairValue: '22420000.00' },
    { periodEnd: '2025-06-30', fairValue: '22180000.00' },
  ] satisfies CaseMark[],
  /** The figures at the as-of date, as the API answers a decimal. */
  committed: '40000000',
  paidIn: '23500000',
  distributed: '3315000',
  recallable: '800000',
  unfunded: '17300000',
  nav: '22180000',
  /** The statement for the as-of quarter: our own account, stated in dollars. */
  statement: {
    periodEnd: '2025-06-30',
    lines: {
      contributionsToDate: '23500000.00',
      distributionsToDate: '3315000.00',
      beginningBalance: '22420000.00',
      contributionsInPeriod: '0.00',
      distributionsInPeriod: '1100000.00',
      netGainLoss: '860000.00',
      endingBalance: '22180000.00',
    },
    commitment: { total: '40000000.00', unfunded: '17300000.00' },
  },
} as const;

/** The marks on record before the as-of quarter is valued: every mark of the case but the last. */
export const MARKS_BEFORE_AS_OF: readonly CaseMark[] = CREDIT_FUND_CASE.marks.slice(0, -1);

/** The number the case's position is given: the one after the highest of the seeded book. */
export function creditFundCaseNumber(dataset: SyntheticDataset): string {
  const highest = Math.max(
    0,
    ...dataset.investments.map((i) => Number(i.investmentNumber.replace('INV-', ''))),
  );
  return `INV-${String(highest + 1).padStart(4, '0')}`;
}

/**
 * The capital account statement of the case for the as-of quarter, written with the generator's
 * own builder so the prototype extractor reads it like any other: from the fund, prepared for the
 * credit vehicle with the position's number as our reference, and no company in the file name (a
 * fund statement names a fund). Pass it to the harness as an extra document.
 */
export function creditFundStatement(dataset: SyntheticDataset): SyntheticDocument {
  const number = creditFundCaseNumber(dataset);
  const { statement, fund, vehicleName } = CREDIT_FUND_CASE;
  return positionStatementDocument({
    periodEnd: statement.periodEnd,
    fund,
    vehicleName,
    // The truth's position id is not read by the classifier or the link; the reference is.
    investment: { id: COMMITMENT_ID, investmentNumber: number, companyName: fund.name },
    fileCompany: null,
    lines: { ...statement.lines },
    commitment: { ...statement.commitment },
    denomination: 'US dollars',
  });
}

export interface CreditFundCase {
  commitmentId: string;
  positionId: string;
  investmentNumber: string;
  /** The company that stands for the fund. */
  companyId: string;
  vehicleId: string;
  sponsorId: string;
  sponsorFundId: string;
}

const principalOf = (h: Harness, externalId: string): Principal => {
  const u = h.dataset.users.find((x) => x.externalId === externalId);
  if (u === undefined) throw new Error(`no user ${externalId}`);
  return {
    userId: u.id,
    externalId: u.externalId,
    displayName: u.displayName,
    roles: [...u.roles],
    clientIds: [...u.clientIds],
  };
};

/** Opens the position of a commitment on record the way every caller does, as an operations user. */
export function openPositionOf(
  h: Harness,
  commitmentId: string,
  entryDate: string,
): Promise<CommitmentPosition> {
  return h.app
    .get(DbService)
    .run(principalOf(h, 'ops.one'), 'req-credit-fund-case', (tx, audit) =>
      openCommitmentPosition(tx, audit, { id: commitmentId }, entryDate),
    );
}

/**
 * Writes the case to the record: the manager, the fund and the commitment on the owner
 * connection (as the seed loads them), the position through openCommitmentPosition as an
 * operations user, then the approved flows keyed by the commitment and the Locked marks of the
 * position. `marks` narrows the marks written, for a test that values the as-of quarter itself.
 */
export async function writeCreditFundCase(
  h: Harness,
  options: { marks?: readonly CaseMark[] } = {},
): Promise<CreditFundCase> {
  const { manager, fund, commitment, flows } = CREDIT_FUND_CASE;
  const vehicle = h.dataset.vehicles.find((v) => v.name === CREDIT_FUND_CASE.vehicleName);
  if (vehicle === undefined) throw new Error(`no vehicle ${CREDIT_FUND_CASE.vehicleName}`);
  const user = (externalId: string): string => principalOf(h, externalId).userId;
  const q = (sql: string, params: unknown[]): Promise<unknown[]> => h.runtime.db.query(sql, params);

  await q(
    "insert into core.sponsor (id, name, canonical_name, tier) values ($1, $2, $3, 'sponsor_tier.active')",
    [manager.id, manager.name, manager.name.toLowerCase()],
  );
  await q(
    'insert into core.sponsor_fund (id, sponsor_id, name, canonical_name, vintage, strategy) values ($1, $2, $3, $4, $5, $6)',
    [fund.id, manager.id, fund.name, fund.name.toLowerCase(), fund.vintage, fund.strategy],
  );
  await q(
    'insert into core.commitment (id, vehicle_id, sponsor_fund_id, amount, commitment_date) values ($1, $2, $3, $4, $5)',
    [commitment.id, vehicle.id, fund.id, commitment.amount, commitment.date],
  );
  const opened = await openPositionOf(h, commitment.id, commitment.date);
  if (opened.investmentNumber !== creditFundCaseNumber(h.dataset))
    throw new Error(`the case's position was numbered ${opened.investmentNumber}`);

  // Ids in the order written: the flows of one day are read by id, so the case reads as listed.
  for (const [index, flow] of flows.entries())
    await q(
      `insert into mon.cash_flow (id, commitment_id, flow_date, flow_type, amount, status)
       values ($1, $2, $3, $4, $5, 'record_status.approved')`,
      [
        `6c1d9a52-3f0e-4b7a-8d15-2e9b40c7a2${String(index).padStart(2, '0')}`,
        commitment.id,
        flow.date,
        flow.flowType,
        flow.amount,
      ],
    );
  for (const mark of options.marks ?? CREDIT_FUND_CASE.marks)
    await q(
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state, lock_hash, prepared_by, deal_team_approved_by, approved_by, approved_at)
       values ($1, $2, 1, 'valuation_method.sponsor_mark', $3, 'Locked', 'hand-built-for-a-test', $4, $5, $6, now())`,
      [
        opened.investmentId,
        mark.periodEnd,
        mark.fairValue,
        user('ops.two'),
        user('deal.two'),
        user('head.one'),
      ],
    );
  return {
    commitmentId: commitment.id,
    positionId: opened.investmentId,
    investmentNumber: opened.investmentNumber,
    companyId: opened.portfolioCompanyId,
    vehicleId: vehicle.id,
    sponsorId: manager.id,
    sponsorFundId: fund.id,
  };
}
