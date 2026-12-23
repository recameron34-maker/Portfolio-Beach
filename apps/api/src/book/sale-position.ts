import { and, eq } from 'drizzle-orm';
import { D, decimalStringOf, latestLocked } from '@pb/calc';
import type { BookSaleStart } from '@pb/contracts';
import { loadPositionSecurities, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { BookLists } from '@pb/validation';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { fmtAmount } from '../common/format.js';
import { ProblemError } from '../common/problem.js';
import { loadInvestmentRows, loadPositionRecords } from '../portfolio/loaders.js';
import { isEntryDateKnown } from '../portfolio/metrics.js';
import {
  costBefore,
  loadSaleMoney,
  partsIn,
  partsSoldBy,
  takenByParts,
} from '../portfolio/parts-sold.js';
import { toCorrect } from './form.js';
import { loadRecordOf } from './records.js';
import { EVER } from './sale.js';
import type { SoldPosition } from './sale.js';

/* The investment that a sale is recorded of, read under the person's own read rules. */

const notFound = (): ProblemError => new ProblemError(404, 'not-found', 'Investment not found');
/** An amount as it travels, whatever the column keeps behind the point. */
const travels = (amount: string): string => decimalStringOf(D(amount));

export async function loadSoldPosition(
  tx: Tx,
  id: string,
  lists: BookLists,
): Promise<SoldPosition> {
  const [row] = await loadInvestmentRows(tx, { where: eq(schema.investment.id, id), limit: 1 });
  if (row === undefined) throw notFound();
  if (row.dealType === FUND_COMMITMENT_DEAL_TYPE)
    throw new ProblemError(
      422,
      'workflow-precondition',
      'This is a commitment to a fund, which has no exit date in this record. Record what came for it as a cash flow, and a value of zero from that day on.',
    );
  const record = await loadRecordOf(tx, 'holding', id, lists);
  if (record === null) throw notFound();
  const held = (await loadPositionRecords(tx, [id]))(id);
  const money = (await loadSaleMoney(tx, [id]))(id);
  return { row, held: { ...held, exitDate: row.exitDate }, money, record: record.values };
}

/** What the form of a sale starts from on a day. */
export async function saleStartOf(
  tx: Tx,
  position: SoldPosition,
  { soldOn, currency }: { soldOn: string; currency: string },
): Promise<BookSaleStart> {
  const { row, held, money } = position;
  const taken = takenByParts(partsIn(held.statements));
  const cost = costBefore(held, soldOn);
  const valueAt = (is: (day: string) => boolean): { asOf: string; amount: string } | null => {
    const mark = latestLocked(
      held.valuations.filter(({ periodEnd }) => is(periodEnd)),
      EVER,
    );
    return mark === null ? null : { asOf: mark.periodEnd, amount: travels(mark.fairValue) };
  };
  const isKnown = isEntryDateKnown({ ...held, ...datesOf(position) }, soldOn);
  return {
    investmentId: row.id,
    investmentNumber: row.investmentNumber,
    companyName: row.companyName,
    vehicleName: row.vehicleName,
    currency,
    soldOn,
    entryDate: isKnown ? row.entryDate : null,
    exitDate: row.exitDate,
    costHeld: cost.amount,
    costStatedOn: cost.statedOn,
    valueBefore: valueAt((day) => day < soldOn),
    valueOnDay: valueAt((day) => day === soldOn)?.amount ?? null,
    valueAfter: valueAt((day) => day > soldOn),
    payments: money.receipts
      .filter(({ id, date }) => date >= soldOn && !taken.has(id))
      .map(({ id, date, flowType, amount }) => ({ id, date, flowType, amount: travels(amount) })),
    notices: money.notices
      .filter(({ id, isOpen }) => isOpen && !taken.has(id))
      .map(({ id, issueDate, dueDate, amount }) => ({
        id,
        issueDate,
        dueDate,
        amount: travels(amount),
      })),
    partsSold: partsSoldBy(held.statements, money, soldOn).map(({ shown }) => shown),
    hasClasses: (await loadPositionSecurities(tx, row.id)).classes.length > 0,
  };
}

const datesOf = ({
  row,
}: SoldPosition): Pick<SoldPosition['row'], 'entryDate' | 'entryDateBasis'> => ({
  entryDate: row.entryDate,
  entryDateBasis: row.entryDateBasis,
});

/**
 * Nothing waits for money that has come. A payment on record may answer the notice as soon as it is
 * there (docs/18 section 3): then what the person still expects is here already, and counted.
 */
export async function requireStillToCome(tx: Tx, noticeId: string): Promise<void> {
  const cf = schema.cashFlow;
  const [paid] = await tx
    .select({ date: cf.flowDate, amount: cf.amount })
    .from(cf)
    .where(and(eq(cf.sourceNoticeId, noticeId), eq(cf.status, 'record_status.approved')))
    .limit(1);
  if (paid === undefined) return;
  throw toCorrect([
    {
      code: 'sale',
      severity: 'error',
      message: `The ${fmtAmount(paid.amount)} received on ${fmtDate(paid.date)} pays this already. Leave it empty, or give what is still to come beside it.`,
      field: 'toCome',
      cell: null,
    },
  ]);
}
