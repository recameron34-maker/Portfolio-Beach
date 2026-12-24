import { and, asc, eq, gt, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { D, ZERO, costHeldOn, decimalStringOf, partSold, partsSoldTogether } from '@pb/calc';
import type { PartSold as SoldPart } from '@pb/calc';
import type { PartSold, PartsSoldView, StillAtCost } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { isSettled } from '@pb/workflows';
import { grouped } from '../common/grouped.js';
import { compareText } from '../common/order.js';
import { heldOn, loadInvestmentsWithFigures } from './loaders.js';
import { typedFlows } from './metrics.js';
import type { PositionInput } from './metrics.js';
import type { StatementRow } from './statements.js';

/*
 * The parts of positions that were sold (docs/08 rule 27.2, decision 0041 D27). A part is a schedule
 * of its day: the share that went, what it had cost and what is left at cost. What it brought is the
 * payment and the notice it names; one that came from a file names none, and then the money of its
 * day is its own, as it is when the payment was taken out since. Both are read under the caller's own
 * read rules, as every figure of a position is.
 */

/** A position as the rules of its cost read it. */
export type HeldPosition = Omit<PositionInput, 'statements'> & {
  statements: readonly StatementRow[];
};

/** What is still invested at cost on a day, and the schedule that says so where one does. */
export function stillAtCostOn(position: HeldPosition, asOf: string): StillAtCost {
  const { flows, statements, valuations: marks, exitDate } = position;
  const { cost, statedOn } = costHeldOn({
    flows: typedFlows(flows),
    statements,
    marks,
    asOf,
    exitDate,
  });
  return { amount: cost, statedOn };
}

/**
 * What was at cost just before a sale of a day. A schedule of the day itself may know of the sale
 * already, so it is asked only when nothing before it says, and never when a part is what it states.
 */
export function costBefore(position: HeldPosition, day: string): StillAtCost {
  const by = (is: (said: StatementRow) => boolean): StillAtCost =>
    stillAtCostOn({ ...position, exitDate: null, statements: position.statements.filter(is) }, day);
  const before = by((said) => said.asOf < day);
  return before.amount !== null ? before : by((said) => said.shareSold === null || said.asOf < day);
}

const cf = schema.cashFlow;
const cn = schema.capitalNotice;
const ps = schema.positionStatement;

const DISTRIBUTION = 'notice_type.distribution';

/** Money a position received, on record. */
export interface Receipt {
  id: string;
  date: string;
  flowType: string;
  amount: string;
  /** The notice it is the payment of. */
  noticeId: string | null;
}
/** A notice of money that is to come. */
export interface Awaited {
  id: string;
  issueDate: string;
  dueDate: string;
  amount: string;
  /** Nothing has paid it yet. */
  isOpen: boolean;
}
export interface SaleMoney {
  receipts: readonly Receipt[];
  notices: readonly Awaited[];
}

/** What a set of positions received, and what was announced to them, each oldest first. */
export async function loadSaleMoney(
  tx: Tx,
  ids: readonly string[],
): Promise<(id: string) => SaleMoney> {
  if (ids.length === 0) return () => ({ receipts: [], notices: [] });
  const receipts = grouped(
    await tx
      .select({
        investmentId: sql<string>`${cf.investmentId}`,
        id: cf.id,
        date: cf.flowDate,
        flowType: cf.flowType,
        amount: cf.amount,
        noticeId: cf.sourceNoticeId,
      })
      .from(cf)
      .where(
        and(
          inArray(cf.investmentId, [...ids]),
          eq(cf.status, 'record_status.approved'),
          gt(cf.amount, '0'),
        ),
      )
      .orderBy(asc(cf.flowDate), asc(cf.id)),
    (row) => row.investmentId,
    ({ investmentId: _of, ...receipt }): Receipt => receipt,
  );
  const notices = grouped(
    await tx
      .select({
        investmentId: sql<string>`${cn.investmentId}`,
        id: cn.id,
        issueDate: cn.issueDate,
        dueDate: cn.dueDate,
        amount: cn.amount,
        state: cn.state,
      })
      .from(cn)
      .where(and(inArray(cn.investmentId, [...ids]), eq(cn.noticeType, DISTRIBUTION)))
      .orderBy(asc(cn.issueDate), asc(cn.id)),
    (row) => row.investmentId,
    ({ investmentId: _of, state, ...notice }): Awaited => ({
      ...notice,
      isOpen: !isSettled(state),
    }),
  );
  return (id) => ({ receipts: receipts.get(id) ?? [], notices: notices.get(id) ?? [] });
}

/** A statement of a day on which a part was sold. */
type PartStatement = Pick<StatementRow, 'id' | 'asOf' | 'saleFlowId' | 'saleNoticeId'> & {
  shareSold: string;
  costSold: string;
  cost: string;
};

/** The parts that were sold, oldest first, whenever that was. */
export const partsIn = (statements: readonly StatementRow[]): PartStatement[] =>
  statements
    .flatMap(({ id, asOf, saleFlowId, saleNoticeId, shareSold, costSold, cost }) =>
      shareSold === null || costSold === null || cost === null
        ? []
        : [{ id, asOf, saleFlowId, saleNoticeId, shareSold, costSold, cost }],
    )
    .sort((a, b) => compareText(a.asOf, b.asOf));

/** The payments and the notices that are some part's own. */
export const takenByParts = (parts: readonly PartStatement[]): ReadonlySet<string> =>
  new Set(
    parts.flatMap((part) => [part.saleFlowId, part.saleNoticeId]).filter((id) => id !== null),
  );

/** What a part brought by a day, and what was still to come for it then. */
function moneyOf(
  part: PartStatement,
  { receipts, notices }: SaleMoney,
  taken: ReadonlySet<string>,
  asOf: string,
): Pick<SoldPart, 'received' | 'toCome'> {
  const own = receipts.find(({ id }) => id === part.saleFlowId);
  const announced = notices.find(({ id }) => id === part.saleNoticeId);
  const isNamed = own !== undefined || announced !== undefined;
  // It named a payment that was taken out since, say for the one a file brought.
  const isGone = own === undefined && part.saleFlowId !== null;
  // Then, and where it names nothing at all, the money of its day that is nobody else's is its own.
  const ofItsDay =
    isGone || !isNamed
      ? receipts.filter(
          (r) => r.date === part.asOf && !taken.has(r.id) && r.noticeId !== announced?.id,
        )
      : [];
  const payments = [
    ...receipts.filter((r) => r === own || r.noticeId === announced?.id),
    ...ofItsDay,
  ];
  const awaited = isNamed
    ? notices.filter((n) => n === announced)
    : notices.filter((n) => n.issueDate === part.asOf && !taken.has(n.id));
  const isKnown = isGone ? ofItsDay.length > 0 : payments.length > 0 || awaited.length > 0;
  const sum = (amounts: readonly string[]) => amounts.reduce((all, one) => all.plus(D(one)), ZERO);
  const came = payments.filter((r) => r.date <= asOf);
  const all = [
    // What has a notice is counted by it, and what was paid of it comes off.
    ...payments.filter((r) => !awaited.some((n) => n.id === r.noticeId)).map((r) => r.amount),
    ...awaited.map((n) => n.amount),
  ];
  const received = sum(came.map((r) => r.amount));
  const toCome = sum(all).minus(received);
  return { received: isKnown ? received : null, toCome: toCome.isNegative() ? ZERO : toCome };
}

const isSold = (part: PartStatement, asOf: string): boolean => part.asOf <= asOf;

const toCalc = (
  part: PartStatement,
  money: SaleMoney,
  taken: ReadonlySet<string>,
  asOf: string,
): SoldPart => ({
  costHeld: D(part.cost).plus(D(part.costSold)),
  shareSold: part.shareSold,
  costSold: part.costSold,
  ...moneyOf(part, money, taken, asOf),
});

const travels = (amount: string): string => decimalStringOf(D(amount));

/** The parts of a position sold by a day, the newest first, each with what it cost and what it made. */
export function partsSoldBy(
  statements: readonly StatementRow[],
  money: SaleMoney,
  asOf: string,
): { shown: PartSold; part: SoldPart }[] {
  const parts = partsIn(statements);
  const taken = takenByParts(parts);
  return parts
    .filter((part) => isSold(part, asOf))
    .reverse()
    .map((said) => {
      const part = toCalc(said, money, taken, asOf);
      const { proceeds, gain, multiple, reason } = partSold(part);
      return {
        part,
        shown: {
          id: said.id,
          soldOn: said.asOf,
          shareSold: travels(said.shareSold),
          costSold: travels(said.costSold),
          costLeft: travels(said.cost),
          received: part.received === null ? null : decimalStringOf(D(part.received)),
          toCome: decimalStringOf(D(part.toCome)),
          proceeds,
          gain,
          multiple,
          noMultiple: reason,
        },
      };
    });
}

/**
 * Every part sold of the positions held on a day, the newest first, and what they come to. A
 * position sold since is realized as a whole, with everything it brought, so its parts are not
 * counted a second time beside it.
 */
export async function loadPartsSold(tx: Tx, asOf: string): Promise<PartsSoldView> {
  const sold = await tx
    .selectDistinct({ id: sql<string>`${ps.investmentId}` })
    .from(ps)
    .where(
      and(
        isNotNull(ps.shareSold),
        isNotNull(ps.investmentId),
        eq(ps.status, 'record_status.approved'),
        lte(ps.asOf, asOf),
      ),
    );
  const ids = sold.map(({ id }) => id);
  const positions =
    ids.length === 0
      ? []
      : await loadInvestmentsWithFigures(
          tx,
          asOf,
          and(inArray(schema.investment.id, ids), heldOn(asOf)),
        );
  const moneyOfPosition = await loadSaleMoney(
    tx,
    positions.map(({ row }) => row.id),
  );
  const all = positions.flatMap((position) => {
    const { row, summary } = position;
    const { amount } = stillAtCostOn({ ...position, exitDate: row.exitDate }, asOf);
    return partsSoldBy(position.statements, moneyOfPosition(row.id), asOf).map(
      ({ shown, part }) => ({
        part,
        item: {
          ...shown,
          investmentId: row.id,
          investmentNumber: row.investmentNumber,
          companyName: row.companyName,
          vehicleName: row.vehicleName,
          stillAtCost: amount,
          nav: summary.nav,
        },
      }),
    );
  });
  all.sort(
    ({ item: a }, { item: b }) =>
      compareText(b.soldOn, a.soldOn) || compareText(a.investmentNumber, b.investmentNumber),
  );
  return {
    asOf,
    items: all.map(({ item }) => item),
    together: partsSoldTogether(all.map(({ part }) => part)),
  };
}
