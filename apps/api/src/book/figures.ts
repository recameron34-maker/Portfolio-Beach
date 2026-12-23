import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { BookKind } from '@pb/contracts';
import { asSystemActor, loadSecuritiesOf, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUNDED_HERE } from '../capital/settlement.js';
import { grouped } from '../common/grouped.js';
import type {
  FlowOnRecord,
  Holder,
  NoticeOnRecord,
  QuarterOnRecord,
  SecuritiesOnRecord,
  StatementOnRecord,
  ValueOnRecord,
} from './model.js';
import { POSITION_FIGURES, positionOf } from './model.js';
import type { RowInput } from './plan.js';
import { plain } from './record.js';
import { securitiesOnRecord } from './security-record.js';

/*
 * The figures on record of the positions a file is about: flows, statements, values, quarters,
 * notices and classes of shares, read once for the whole file and only for what its kinds are
 * compared with. As the system actor, like the record itself (record.ts).
 */

export interface FiguresOnRecord {
  /** Approved flows by the id of the investment or commitment that holds them. */
  flows: ReadonlyMap<string, readonly FlowOnRecord[]>;
  /** Those that somebody took out of the record. */
  takenOut: ReadonlyMap<string, readonly FlowOnRecord[]>;
  /** Approved statements, by holder. */
  statements: ReadonlyMap<string, readonly StatementOnRecord[]>;
  /** Every version of every value, by investment, oldest version first. */
  values: ReadonlyMap<string, readonly ValueOnRecord[]>;
  quarters: ReadonlyMap<string, readonly QuarterOnRecord[]>;
  notices: ReadonlyMap<string, readonly NoticeOnRecord[]>;
  /** The classes of shares or notes of an investment's company, with all that is Current of each. */
  securities: ReadonlyMap<string, SecuritiesOnRecord>;
}

export const NO_FIGURES: FiguresOnRecord = {
  flows: new Map(),
  takenOut: new Map(),
  statements: new Map(),
  values: new Map(),
  quarters: new Map(),
  notices: new Map(),
  securities: new Map(),
};

const APPROVED = 'record_status.approved';
const TAKEN_OUT = 'record_status.superseded';

/** The kinds that are compared with each sort of figure. */
const COMPARED: Readonly<Record<Exclude<keyof FiguresOnRecord, 'takenOut'>, readonly BookKind[]>> =
  {
    // A statement is set against the payments and the notices of its account, and a notice against
    // what its account and the others in the fund paid in (D41).
    flows: ['cash_flow', 'statement', 'notice'],
    // A flow that is corrected may have been the first date known, and then the next one is.
    statements: ['holding', 'commitment', 'statement', 'cash_flow', 'notice'],
    values: ['holding', 'commitment', 'mark', 'statement', 'cash_flow'],
    quarters: ['quarter'],
    notices: ['notice', 'statement'],
    // An investment that is moved to another company would leave its classes behind.
    securities: ['security', 'security_right', 'holding'],
  };

/**
 * Where each figure that a form changes stands: the id of its investment or commitment, by the
 * figure's own id. The figure itself is read with every other one of that position.
 */
export async function loadFigureHolders(
  tx: Tx,
  rows: readonly RowInput[],
  clientIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const holders = new Map<string, string>();
  const forms = rows.flatMap(({ kind, recordId = null }) =>
    recordId !== null && POSITION_FIGURES.has(kind) ? [{ kind, recordId }] : [],
  );
  if (forms.length === 0) return holders;
  await asSystemActor(
    tx,
    async (stx) => {
      for (const { kind, recordId } of forms) {
        const holder = await holderIn(stx, kind, recordId);
        if (holder !== null) holders.set(recordId, holder);
      }
    },
    { clientIds },
  );
  return holders;
}

/** The figures that only an investment has. */
const OF_INVESTMENT: Partial<Record<BookKind, PgTable & { id: PgColumn; investmentId: PgColumn }>> =
  {
    mark: schema.valuation,
    quarter: schema.quarterlyPerformance,
    security: schema.securityClassVersion,
    security_right: schema.securityRight,
  };

async function holderIn(tx: Tx, kind: BookKind, id: string): Promise<string | null> {
  const byInvestment = OF_INVESTMENT[kind];
  if (byInvestment !== undefined) {
    const t = byInvestment;
    const [found] = await tx
      .select({ id: sql<string>`${t.investmentId}` })
      .from(t)
      .where(eq(t.id, id));
    return found?.id ?? null;
  }
  const t =
    kind === 'cash_flow'
      ? schema.cashFlow
      : kind === 'statement'
        ? schema.positionStatement
        : schema.capitalNotice;
  const [found] = await tx
    .select({ investmentId: t.investmentId, commitmentId: t.commitmentId })
    .from(t)
    .where(eq(t.id, id));
  return found?.commitmentId ?? found?.investmentId ?? null;
}

export function loadFigures(
  tx: Tx,
  kinds: ReadonlySet<BookKind>,
  holders: ReadonlySet<Holder>,
  clientIds: readonly string[],
): Promise<FiguresOnRecord> {
  const wanted = (what: keyof typeof COMPARED): boolean =>
    COMPARED[what].some((kind) => kinds.has(kind));
  const investments = new Set<string>();
  const commitments = new Set<string>();
  for (const holder of holders) {
    const position = positionOf(holder);
    if (position?.onRecord === true) investments.add(position.id);
    if (holder.kind === 'commitment' && holder.onRecord) commitments.add(holder.id);
  }
  /** Rows of a table that belongs to an investment or a commitment. Null when none can. */
  const ofHolders = (investment: PgColumn, commitment: PgColumn): SQL | undefined | null => {
    const either: SQL[] = [];
    if (investments.size > 0) either.push(inArray(investment, [...investments]));
    if (commitments.size > 0) either.push(inArray(commitment, [...commitments]));
    return either.length === 0 ? null : or(...either);
  };
  return asSystemActor(
    tx,
    async (stx) => {
      const figures = { ...NO_FIGURES };
      const f = schema.cashFlow;
      const n = schema.capitalNotice;
      const flowsOf = wanted('flows') ? ofHolders(f.investmentId, f.commitmentId) : null;
      if (flowsOf !== null) {
        const flows = await stx
          .select({
            id: f.id,
            investmentId: f.investmentId,
            commitmentId: f.commitmentId,
            date: f.flowDate,
            type: f.flowType,
            amount: f.amount,
            noticeId: f.sourceNoticeId,
            settles: sql<boolean>`coalesce(${n.state} = 'Reconciled' and not ${FUNDED_HERE}, false)`,
            status: f.status,
          })
          .from(f)
          .leftJoin(n, eq(n.id, f.sourceNoticeId))
          .where(and(inArray(f.status, [APPROVED, TAKEN_OUT]), flowsOf))
          .orderBy(asc(f.flowDate), asc(f.id));
        const those = (status: string): Map<string, FlowOnRecord[]> =>
          grouped(
            flows.filter((r) => r.status === status),
            (r) => r.commitmentId ?? r.investmentId,
            ({ id, date, type, amount, noticeId, settles }) => ({
              id,
              date,
              type,
              amount,
              noticeId,
              settles,
            }),
          );
        figures.flows = those(APPROVED);
        figures.takenOut = those(TAKEN_OUT);
      }
      const s = schema.positionStatement;
      const statementsOf = wanted('statements') ? ofHolders(s.investmentId, s.commitmentId) : null;
      if (statementsOf !== null)
        figures.statements = grouped(
          await stx
            .select()
            .from(s)
            .where(and(eq(s.status, APPROVED), statementsOf))
            .orderBy(asc(s.asOf), asc(s.id)),
          (r) => r.commitmentId ?? r.investmentId,
          (r): StatementOnRecord => ({
            id: r.id,
            kind: r.sourceKind === 'schedule' ? 'schedule' : 'capital_account',
            asOf: r.asOf,
            figures: {
              periodStart: r.periodStart,
              note: r.note,
              committed: r.committed,
              cost: r.cost,
              paidIn: r.paidIn,
              distributions: r.distributions,
              recallable: r.recallable,
              unfunded: r.unfunded,
              opening: r.opening,
              contributionsInPeriod: r.contributionsInPeriod,
              distributionsInPeriod: r.distributionsInPeriod,
              feesInPeriod: r.feesInPeriod,
              gainInPeriod: r.gainInPeriod,
              value: r.value,
              ownership: plain(r.ownership),
              statedMultiple: plain(r.statedMultiple),
              statedIrr: plain(r.statedIrr),
            },
          }),
        );
      if (investments.size > 0 && wanted('values')) {
        const v = schema.valuation;
        figures.values = grouped(
          await stx
            .select({
              id: v.id,
              investmentId: v.investmentId,
              asOf: v.periodEnd,
              value: v.fairValue,
              version: v.version,
              method: v.method,
              state: v.state,
              note: sql<string | null>`${v.inputs} ->> 'note'`,
            })
            .from(v)
            .where(inArray(v.investmentId, [...investments]))
            .orderBy(asc(v.periodEnd), asc(v.version)),
          (r) => r.investmentId,
          ({ investmentId: _investmentId, ...value }) => value,
        );
      }
      if (investments.size > 0 && wanted('quarters')) {
        const q = schema.quarterlyPerformance;
        figures.quarters = grouped(
          await stx
            .select({
              id: q.id,
              investmentId: q.investmentId,
              periodEnd: q.periodEnd,
              revenueLtm: q.revenueLtm,
              ebitdaLtm: q.ebitdaLtm,
              ev: q.ev,
              netDebt: q.netDebt,
              cash: q.cash,
              totalEquity: q.totalEquity,
              commentary: q.commentary,
              status: q.status,
              isEntrySnapshot: q.isEntrySnapshot,
            })
            .from(q)
            .where(inArray(q.investmentId, [...investments]))
            .orderBy(asc(q.periodEnd)),
          (r) => r.investmentId,
          ({ id, investmentId: _of, periodEnd, status, isEntrySnapshot, ...figures }) => ({
            id,
            periodEnd,
            status,
            isEntrySnapshot,
            figures,
          }),
        );
      }
      const noticesOf = wanted('notices') ? ofHolders(n.investmentId, n.commitmentId) : null;
      if (noticesOf !== null)
        figures.notices = grouped(
          await stx
            .select({
              id: n.id,
              investmentId: n.investmentId,
              commitmentId: n.commitmentId,
              noticeType: n.noticeType,
              issueDate: n.issueDate,
              dueDate: n.dueDate,
              amount: n.amount,
              state: n.state,
              fundedHere: FUNDED_HERE,
              inParts: sql<boolean>`${n.split} <> '{}'::jsonb`,
            })
            .from(n)
            .where(noticesOf)
            .orderBy(asc(n.issueDate), asc(n.id)),
          (r) => r.commitmentId ?? r.investmentId,
          ({ investmentId: _investment, commitmentId: _commitment, ...on }) => on,
        );
      if (investments.size > 0 && wanted('securities'))
        figures.securities = securitiesOnRecord(await loadSecuritiesOf(stx, [...investments]));
      return figures;
    },
    { clientIds },
  );
}
