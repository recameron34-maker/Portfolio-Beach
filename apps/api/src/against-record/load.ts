import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { CapitalNoticeState, CheckedStatement } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { compareText } from '../common/order.js';
import {
  loadCommitmentFlows,
  loadCommitmentStatements,
  loadCommitmentsOnRecord,
} from '../portfolio/commitments.js';
import { enteredBy, loadInvestmentRows, loadPositionRecords } from '../portfolio/loaders.js';
import { typedFlows } from '../portfolio/metrics.js';
import type { StatementRow } from '../portfolio/statements.js';
import type { HeldAccount, NoticeDue } from './lines.js';

/*
 * The accounts a statement can be about, each with what is on record of it, as the person who asks
 * may see it: a position with the payments and statements of its commitment, as its own page reads
 * them, and a commitment that has no position, such as a client's own account. Row-level security
 * decides what is read (SEC-5.2, SEC-5.3).
 */

export interface LoadedAccount extends HeldAccount {
  /** The id of the position, or of the commitment that has none. */
  id: string;
  about: Pick<
    CheckedStatement,
    'investmentId' | 'commitmentId' | 'number' | 'name' | 'vehicleName' | 'clientName'
  >;
  statements: readonly StatementRow[];
  notices: readonly LoadedNotice[];
}
/** A notice of an account with what tells it from another, and where it stands. */
export interface LoadedNotice extends NoticeDue {
  id: string;
  issueDate: string;
  state: CapitalNoticeState;
}

/** Every account on record by a date, or those of a set of ids, by vehicle and name. */
export async function loadAccounts(
  tx: Tx,
  asOf: string,
  only: readonly string[] | null = null,
): Promise<LoadedAccount[]> {
  const [i, c] = [schema.investment, schema.commitment];
  const rows = await loadInvestmentRows(tx, {
    where: and(enteredBy(asOf), only === null ? undefined : inArray(i.id, [...only])),
  });
  const commitments = await loadCommitmentsOnRecord(
    tx,
    asOf,
    only === null
      ? undefined
      : or(
          and(isNull(c.positionId), inArray(c.id, [...only])),
          inArray(c.positionId, [...rows.map(({ id }) => id), NONE]),
        ),
  );
  const heldUnder = new Map(commitments.map((one) => [one.positionId, one]));
  const alone = commitments.filter(({ positionId }) => positionId === null);
  const recordOf = await loadPositionRecords(
    tx,
    rows.map(({ id }) => id),
  );
  const aloneIds = alone.map(({ id }) => id);
  const flowsOf = await loadCommitmentFlows(tx, aloneIds);
  const statementsOf = await loadCommitmentStatements(tx, aloneIds);
  const noticesOf = await loadNotices(
    tx,
    rows.map(({ id }) => id),
    commitments,
  );
  return [
    ...rows.map((row): LoadedAccount => {
      const { flows, statements, valuations } = recordOf(row.id);
      const commitment = heldUnder.get(row.id);
      return {
        id: row.id,
        about: {
          investmentId: row.id,
          commitmentId: row.commitmentId,
          number: row.investmentNumber,
          name:
            row.commitmentId === null ? row.companyName : (row.sponsorFundName ?? row.companyName),
          vehicleName: row.vehicleName,
          clientName: commitment?.clientName ?? null,
        },
        committed: commitment?.amount ?? null,
        began: ifStated(row.entryDate, row.entryDateBasis),
        flows: typedFlows(flows),
        notices: noticesOf.get(row.id) ?? [],
        statements,
        marks: valuations.flatMap(({ state, periodEnd, fairValue }) =>
          state === 'Locked' ? [{ asOf: periodEnd, value: fairValue }] : [],
        ),
      };
    }),
    ...alone.map((row): LoadedAccount => ({
      id: row.id,
      about: {
        investmentId: null,
        commitmentId: row.id,
        number: null,
        name: row.sponsorFundName,
        vehicleName: row.vehicleName,
        clientName: row.clientName,
      },
      committed: row.amount,
      began: ifStated(row.commitmentDate, row.dateBasis),
      flows: typedFlows(flowsOf.get(row.id) ?? []),
      notices: noticesOf.get(row.id) ?? [],
      statements: statementsOf.get(row.id) ?? [],
      marks: null,
    })),
  ].sort(
    (a, b) =>
      compareText(a.about.vehicleName, b.about.vehicleName) ||
      compareText(a.about.name, b.about.name) ||
      compareText(a.about.clientName ?? '', b.about.clientName ?? '') ||
      compareText(a.id, b.id),
  );
}

/** The date something began, unless it is only the first date known of it (docs/03 section 2). */
const ifStated = (date: string, basis: string): string | null => (basis === 'stated' ? date : null);

/** An id no record has: a list of none is no condition a query can take. */
const NONE = '00000000-0000-0000-0000-000000000000';

/** The notices of each account: those of a commitment are of its position, as its payments are. */
async function loadNotices(
  tx: Tx,
  positions: readonly string[],
  commitments: readonly { id: string; positionId: string | null }[],
): Promise<Map<string, LoadedNotice[]>> {
  const out = new Map<string, LoadedNotice[]>();
  const n = schema.capitalNotice;
  const keyed = [
    ...(positions.length === 0 ? [] : [inArray(n.investmentId, [...positions])]),
    ...(commitments.length === 0
      ? []
      : [
          inArray(
            n.commitmentId,
            commitments.map(({ id }) => id),
          ),
        ]),
  ];
  if (keyed.length === 0) return out;
  const ownerOf = new Map(commitments.map(({ id, positionId }) => [id, positionId ?? id]));
  const rows = await tx
    .select({
      id: n.id,
      state: n.state,
      investmentId: n.investmentId,
      commitmentId: n.commitmentId,
      noticeType: n.noticeType,
      issueDate: n.issueDate,
      dueDate: n.dueDate,
      amount: n.amount,
    })
    .from(n)
    .where(or(...keyed));
  for (const { investmentId, commitmentId, ...notice } of rows) {
    const owner = investmentId ?? (commitmentId === null ? undefined : ownerOf.get(commitmentId));
    if (owner === undefined) continue;
    const list = out.get(owner);
    if (list === undefined) out.set(owner, [notice]);
    else list.push(notice);
  }
  return out;
}

/** The paper each statement was read from, of those the person may open. */
export async function loadPapers(
  tx: Tx,
  statementIds: readonly string[],
): Promise<Map<string, NonNullable<CheckedStatement['paper']>>> {
  if (statementIds.length === 0) return new Map();
  const [s, d] = [schema.positionStatement, schema.document];
  const rows = await tx
    .select({ id: s.id, page: s.sourcePage, documentId: d.id, title: d.title })
    .from(s)
    .innerJoin(d, eq(d.id, s.sourceDocumentId))
    .where(inArray(s.id, [...statementIds]));
  return new Map(rows.map(({ id, ...paper }) => [id, paper]));
}
