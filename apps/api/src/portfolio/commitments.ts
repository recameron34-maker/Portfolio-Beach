import { and, asc, eq, inArray, isNull, lte } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { commitmentAccount } from '@pb/calc';
import type { FundMark, StatementSource, TypedCashFlow } from '@pb/calc';
import type { FundCommitmentRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUND_TERMS, fundTermsOf } from './fund-terms.js';
import { loadPositionFlows, loadPositionStatements } from './loaders.js';
import { typedFlows } from './metrics.js';
import type { FlowRow } from './metrics.js';
import { loadStatements } from './statements.js';
import type { StatementRow } from './statements.js';
import { compareText } from '../common/order.js';

/** Pooled rows (no client) sort ahead of client-directed rows of the same vehicle and fund. */
const compareClientName = (a: string | null, b: string | null): number => {
  if (a === null) return b === null ? 0 : -1;
  if (b === null) return 1;
  return compareText(a, b);
};

/**
 * Approved, commitment-keyed cash flows (investment_id is null) for a set of commitments that name
 * no position, oldest first, in one query: those after the as-of date too, as a position's are
 * read (loadPositionFlows), since they show whether a later statement's totals are all on record
 * (docs/08 rule 18.4). Row-level security on mon.cash_flow follows the commitment's visibility.
 */
export async function loadCommitmentFlows(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, FlowRow[]>> {
  const out = new Map<string, FlowRow[]>();
  if (ids.length === 0) return out;
  const rows = await tx
    .select({
      commitmentId: schema.cashFlow.commitmentId,
      flowDate: schema.cashFlow.flowDate,
      flowType: schema.cashFlow.flowType,
      amount: schema.cashFlow.amount,
    })
    .from(schema.cashFlow)
    .where(
      and(
        inArray(schema.cashFlow.commitmentId, [...ids]),
        isNull(schema.cashFlow.investmentId),
        eq(schema.cashFlow.status, 'record_status.approved'),
      ),
    )
    .orderBy(asc(schema.cashFlow.flowDate), asc(schema.cashFlow.id));
  for (const { commitmentId, ...flow } of rows) {
    if (commitmentId === null) continue;
    const list = out.get(commitmentId);
    if (list === undefined) out.set(commitmentId, [flow]);
    else list.push(flow);
  }
  return out;
}

/** The approved statements of a set of commitments that name no position, by commitment. */
export async function loadCommitmentStatements(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, StatementRow[]>> {
  const out = new Map<string, StatementRow[]>();
  const rows = await loadStatements(tx, { investments: [], commitments: ids });
  for (const { commitmentId, investmentId: _i, ...statement } of rows) {
    if (commitmentId === null) continue;
    const list = out.get(commitmentId);
    if (list === undefined) out.set(commitmentId, [statement]);
    else list.push(statement);
  }
  return out;
}

/**
 * The values the statements of a client's own account close on, as marks: the account has no
 * position, so no valuation of ours is Locked for it, and what its approved statements say is
 * what is known of its value.
 */
const statedMarks = (statements: readonly StatementRow[]): FundMark[] =>
  statements.flatMap(({ asOf, value }) =>
    value === null ? [] : [{ periodEnd: asOf, state: 'Locked', fairValue: value }],
  );

/** What states the value such a mark was taken from: of one date the first listed, as the mark itself. */
const statedBy = (statements: readonly StatementRow[], on: string | null): StatementSource | null =>
  statements.find(({ asOf, value }) => asOf === on && value !== null)?.source ?? null;

/** Every valuation version of a set of positions, by position: the marks rule 13.2 reads the latest Locked one from. */
async function loadPositionMarks(
  tx: Tx,
  positionIds: readonly string[],
): Promise<Map<string, FundMark[]>> {
  const out = new Map<string, FundMark[]>();
  if (positionIds.length === 0) return out;
  const rows = await tx
    .select({
      investmentId: schema.valuation.investmentId,
      periodEnd: schema.valuation.periodEnd,
      state: schema.valuation.state,
      fairValue: schema.valuation.fairValue,
    })
    .from(schema.valuation)
    .where(inArray(schema.valuation.investmentId, [...positionIds]))
    .orderBy(asc(schema.valuation.periodEnd), asc(schema.valuation.version));
  for (const { investmentId, ...mark } of rows) {
    const list = out.get(investmentId);
    if (list === undefined) out.set(investmentId, [mark]);
    else list.push(mark);
  }
  return out;
}

/** A commitment's row, and what stands behind it that no page of figures shows. */
export interface LoadedCommitment {
  row: FundCommitmentRow;
  /** The client whose own account it is; null for a commitment of a vehicle's pool. */
  clientId: string | null;
  /** `stated` when somebody gave its date, `first_on_record` when it is only the first date known. */
  dateBasis: string;
  /** What its figures are worked out from; null where that is the record of its position. */
  own: { flows: readonly TypedCashFlow[]; statements: StatementRow[]; marks: FundMark[] } | null;
}

/** A commitment as it stands on record, with the names of those it is between: no figure of it. */
export type CommitmentOnRecord = Pick<
  FundCommitmentRow,
  | 'id'
  | 'vehicleId'
  | 'vehicleName'
  | 'vehicleType'
  | 'sponsorId'
  | 'sponsorName'
  | 'sponsorFundId'
  | 'sponsorFundName'
  | 'vintage'
  | 'strategy'
  | 'terms'
  | 'clientName'
  | 'amount'
  | 'commitmentDate'
  | 'positionId'
  | 'investmentNumber'
> & { clientId: string | null; dateBasis: string; positionExitDate: string | null };

/**
 * The commitments the caller can see that were made on or before a date, before any figure of
 * theirs is worked out (loadCommitments): the deal pipeline reads the amounts alone.
 */
export async function loadCommitmentsOnRecord(
  tx: Tx,
  asOf: string,
  where?: SQL,
): Promise<CommitmentOnRecord[]> {
  const c = schema.commitment;
  return tx
    .select({
      id: c.id,
      vehicleId: c.vehicleId,
      vehicleName: schema.vehicle.name,
      vehicleType: schema.vehicle.vehicleType,
      sponsorId: schema.sponsor.id,
      sponsorName: schema.sponsor.name,
      sponsorFundId: schema.sponsorFund.id,
      sponsorFundName: schema.sponsorFund.name,
      vintage: schema.sponsorFund.vintage,
      strategy: schema.sponsorFund.strategy,
      terms: FUND_TERMS,
      clientId: c.clientId,
      clientName: schema.client.name,
      amount: c.amount,
      commitmentDate: c.commitmentDate,
      dateBasis: c.dateBasis,
      positionId: c.positionId,
      investmentNumber: schema.investment.investmentNumber,
      positionExitDate: schema.investment.exitDate,
    })
    .from(c)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, c.vehicleId))
    .innerJoin(schema.sponsorFund, eq(schema.sponsorFund.id, c.sponsorFundId))
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, schema.sponsorFund.sponsorId))
    .leftJoin(schema.client, eq(schema.client.id, c.clientId))
    .leftJoin(schema.investment, eq(schema.investment.id, c.positionId))
    .where(and(lte(c.commitmentDate, asOf), where));
}

/**
 * Vehicle-to-fund commitments the caller can see (core.commitment under RLS: pooled rows for
 * every authenticated user, client-directed rows for callers entitled to that client, SEC-5.2; a
 * commitment that names a position only for whoever may see that position, SEC-5.3), narrowed by
 * an optional condition over the commitment, its vehicle, sponsor fund or sponsor, with what the
 * approved cash flows on or before the as-of date say was called, distributed and recalled, or
 * what a statement says where they do not hold it (docs/08 section 18), and the unfunded balance
 * from @pb/calc (docs/08 section 2). A commitment that names a position reads that position's
 * flows and statements (loadPositionFlows, loadPositionStatements), so its row and the position's
 * page never tell two stories; one that names none reads those keyed by it. The one loader behind
 * the vehicle detail, the commitments board and the sponsor 360.
 *
 * A commitment without an approved flow or statement on or before the as-of date is not
 * calculable: its four figures are null, never 0 (docs/06 section 3), the same rule as a
 * position's invested capital.
 * The numbers are shown as recorded: a commitment called beyond its amount (the equalization
 * scenario books its call to a primary commitment) reads as over-called. Ordered by vehicle,
 * sponsor, fund and client name (pooled rows first), then id, so a response is byte-stable.
 *
 * Our value in the fund (decision 0027: D3) is the latest Locked mark of the commitment's
 * position on or before the as-of date with the cash that moved since, by rule 13.2 of docs/08
 * (commitmentAccount), and what is still owed once that position is sold. A client's separate account has no
 * position and no mark of ours (D4): its value is the one its latest approved statement closes
 * on, brought to the date by the same rule. Where there is none the row says why: the commitment
 * has no position yet, it is a client's separate account nobody stated a value of by the date
 * (the one reason the rule does not know, since it is a fact of the record and not of the
 * arithmetic), or its position has no Locked mark by the date.
 */
export async function loadCommitments(
  tx: Tx,
  asOf: string,
  where?: SQL,
): Promise<LoadedCommitment[]> {
  const rows = await loadCommitmentsOnRecord(tx, asOf, where);
  const positions = rows.flatMap((r) => (r.positionId === null ? [] : [r.positionId]));
  const held = await loadPositionFlows(tx, positions);
  const marks = await loadPositionMarks(tx, positions);
  const heldAsStated = await loadPositionStatements(tx, positions);
  const alone = rows.flatMap((r) => (r.positionId === null ? [r.id] : []));
  const own = await loadCommitmentFlows(tx, alone);
  const ownAsStated = await loadCommitmentStatements(tx, alone);
  return rows
    .sort(
      (a, b) =>
        compareText(a.vehicleName, b.vehicleName) ||
        compareText(a.sponsorName, b.sponsorName) ||
        compareText(a.sponsorFundName, b.sponsorFundName) ||
        compareClientName(a.clientName, b.clientName) ||
        compareText(a.id, b.id),
    )
    .map(({ clientId, positionExitDate, dateBasis, ...r }) => {
      const flows = typedFlows(
        (r.positionId === null ? own.get(r.id) : held.get(r.positionId)) ?? [],
      );
      const statements =
        (r.positionId === null ? ownAsStated.get(r.id) : heldAsStated.get(r.positionId)) ?? [];
      const clientsOwn = clientId !== null && r.positionId === null;
      const valued = clientsOwn
        ? statedMarks(statements)
        : r.positionId === null
          ? null
          : (marks.get(r.positionId) ?? []);
      const account = commitmentAccount({
        commitment: r.amount,
        // No flow on record carries a character yet (rule 13.1): each is taken as not split.
        flows: flows.map((f) => ({ ...f, character: null })),
        statements,
        asOf,
        marks: valued,
        exitDate: positionExitDate ?? null,
      });
      const row: FundCommitmentRow = {
        ...r,
        commitmentDateKnown: dateBasis === 'stated',
        terms: fundTermsOf(r.terms),
        called: account.paidIn,
        distributed: account.distributed,
        recallable: account.recallable,
        unfunded: account.unfunded,
        payments: account.payments,
        stated: account.stated,
        nav: account.nav,
        navDate: account.navDate,
        navSource: clientsOwn ? statedBy(statements, account.navDate) : null,
        reported: account.reported,
        markReason:
          clientsOwn && account.markReason !== null
            ? ('client_directed' as const)
            : account.markReason,
        dpi: account.dpi,
        tvpi: account.tvpi,
        irr: account.irr,
        irrFlag: account.irrFlag,
      };
      return {
        row,
        clientId,
        dateBasis,
        own: r.positionId === null ? { flows, statements, marks: valued ?? [] } : null,
      };
    });
}

/** The rows alone (loadCommitments): what the pages show of the commitments. */
export async function loadCommitmentRows(
  tx: Tx,
  asOf: string,
  where?: SQL,
): Promise<FundCommitmentRow[]> {
  return (await loadCommitments(tx, asOf, where)).map(({ row }) => row);
}

/** What rule 14.1 of docs/08 reads of one commitment, with the vehicle it belongs to. */
export interface PacingCommitmentRow {
  vehicleId: string;
  vehicleName: string;
  /** The currency of the vehicle: the currency its commitments are counted in. */
  vehicleCurrency: string;
  amount: string;
  currency: string;
  /** The vintage the fund's record carries; null when it has none. */
  vintage: number | null;
  /** A client's own commitment (SEC-5.2): disclosing one is an audited read. */
  clientDirected: boolean;
}

/**
 * The commitments made by the as-of date that the transaction can see, as the pacing view counts
 * them (decision 0033): the rows of loadCommitmentRows, by the same joins and under the same
 * policies, with the two currencies that loader does not read and without its flows and marks.
 */
export async function loadPacingCommitments(tx: Tx, asOf: string): Promise<PacingCommitmentRow[]> {
  const c = schema.commitment;
  const rows = await tx
    .select({
      id: c.id,
      vehicleId: c.vehicleId,
      vehicleName: schema.vehicle.name,
      vehicleCurrency: schema.vehicle.currency,
      amount: c.amount,
      currency: c.currency,
      vintage: schema.sponsorFund.vintage,
      clientId: c.clientId,
    })
    .from(c)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, c.vehicleId))
    .innerJoin(schema.sponsorFund, eq(schema.sponsorFund.id, c.sponsorFundId))
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, schema.sponsorFund.sponsorId))
    .where(lte(c.commitmentDate, asOf))
    .orderBy(asc(schema.vehicle.name), asc(c.id));
  return rows.map(({ id: _id, clientId, ...r }) => ({ ...r, clientDirected: clientId !== null }));
}
