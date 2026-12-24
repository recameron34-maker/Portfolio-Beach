import { D, flowKindOf } from '@pb/calc';
import type { CapitalNoticeState } from '@pb/contracts';
import { isSettled } from '@pb/workflows';
import type { NoticeOfAccount, PaymentFlow } from '@pb/workflows';
import type { HeldAccount, StatedLines } from '../against-record/lines.js';
import { grouped } from '../common/grouped.js';
import { factNow, hasError, statedBeginning } from './model.js';
import type {
  FlowOnRecord,
  Holder,
  NoticeOnRecord,
  NoticeWrite,
  StatementOnRecord,
  StatementWrite,
} from './model.js';
import type { Plan } from './plan.js';

/*
 * An account as it would be once the file is taken in: what is on record of it, with the payments,
 * notices, statements and values that the rows of the same file bring or put right. So a file that
 * holds a statement and its payments is never told that the payments are missing.
 */

/** What the file writes of one sort, by the id of the account or position it is for. */
const byHolder = <W extends { holder: { id: string } }>(writes: readonly W[]): Map<string, W[]> =>
  grouped(
    writes,
    ({ holder }) => holder.id,
    (write) => write,
  );

/** The lines a statement will have on record: those it had, with what the row puts right. */
export const linesIn = ({ kind, asOf, figures, replaces }: StatementWrite): StatedLines =>
  linesOnRecord({ kind, asOf, figures: { ...replaces?.figures, ...figures } });

function linesOnRecord({
  kind,
  asOf,
  figures,
}: Pick<StatementOnRecord, 'kind' | 'asOf' | 'figures'>): StatedLines {
  const of = (key: string): string | null => figures[key] ?? null;
  return {
    asOf,
    source: kind,
    periodStart: of('periodStart'),
    committed: of('committed'),
    opening: of('opening'),
    contributionsInPeriod: of('contributionsInPeriod'),
    distributionsInPeriod: of('distributionsInPeriod'),
    paidIn: of('paidIn'),
    cost: of('cost'),
    distributions: of('distributions'),
    recallable: of('recallable'),
    unfunded: of('unfunded'),
    value: of('value'),
  };
}

/** A notice of an account, on record or brought by the file. */
export interface PlannedNotice extends NoticeOfAccount {
  /** What a row writes of it; null for one that is on record as it is. */
  write: NoticeWrite | null;
}

export interface PlannedAccount extends HeldAccount {
  notices: readonly PlannedNotice[];
  /** Its payments that are not the answer to a notice yet. */
  payments: readonly PaymentFlow[];
}

/** Every account the rows of a file are about. Asked for once every row is compared. */
export function accountsIn(plan: Plan): (holder: Holder) => PlannedAccount {
  const written = plan.rows.flatMap((row) => (hasError(row) ? [] : row.writes));
  const flows = byHolder(written.filter((write) => write.what === 'flow'));
  const notices = byHolder(written.filter((write) => write.what === 'notice'));
  const statements = byHolder(written.filter((write) => write.what === 'statement'));
  const values = byHolder(written.filter((write) => write.what === 'value'));
  /** The records the file puts another in the place of: they count once. */
  const replaced = new Set(
    [
      ...[...flows.values(), ...notices.values()].flat().map(({ corrects }) => corrects),
      ...[...statements.values(), ...values.values()].flat().map(({ replaces }) => replaces),
    ].flatMap((record) => (record === null ? [] : [record.id])),
  );
  const { figures } = plan;
  const { currency } = plan.input;

  return (holder) => {
    // The payments of a fund are kept by its commitment, and its value by its position.
    const other = holder.kind === 'commitment' ? holder.position : holder.commitment;
    const ids = other === null ? [holder.id] : [holder.id, other.id];
    const onRecord = <T extends { id: string }>(of: ReadonlyMap<string, readonly T[]>): T[] =>
      ids.flatMap((id) => of.get(id) ?? []).filter(({ id }) => !replaced.has(id));
    const brought = <T>(of: ReadonlyMap<string, readonly T[]>): T[] =>
      ids.flatMap((id) => of.get(id) ?? []);
    const held = onRecord(figures.flows);
    const answered = new Set(held.flatMap(({ noticeId }) => noticeId ?? []));
    const free = [...held.filter(({ noticeId }) => noticeId === null), ...brought(flows)];
    return {
      committed: holder.kind === 'commitment' ? factNow(holder, 'committed') : null,
      began: statedBeginning((holder.kind === 'commitment' ? holder.position : null) ?? holder),
      flows: [...held, ...brought(flows)].map(asFlow),
      payments: free.map(({ date, type, amount }, i) => ({
        id: String(i),
        date,
        flowType: type,
        amount,
        currency,
      })),
      notices: [
        ...onRecord(figures.notices).map((notice) => ({
          ...asNotice(notice),
          id: notice.id,
          isPaid: isSettled(notice.state as CapitalNoticeState) || answered.has(notice.id),
          write: null,
        })),
        ...brought(notices).map((write, i) => ({
          ...asNotice(write),
          id: `new ${String(i)}`,
          isPaid: false,
          write,
        })),
      ],
      statements: [
        ...onRecord(figures.statements).map(linesOnRecord),
        ...brought(statements).map(linesIn),
      ],
      // A client's own account has no position, and so no value of ours.
      marks:
        holder.kind === 'commitment' && holder.client !== null
          ? null
          : [
              ...onRecord(figures.values).filter(({ state }) => state === 'Locked'),
              ...brought(values),
            ].map(({ asOf, value }) => ({ asOf, value })),
    };
  };
}

const asFlow = ({
  date,
  type,
  amount,
}: Pick<FlowOnRecord, 'date' | 'type' | 'amount'>): HeldAccount['flows'][number] => ({
  date,
  kind: flowKindOf(type),
  amount: D(amount),
});

type NoticeSaid = Pick<NoticeOnRecord, 'noticeType' | 'issueDate' | 'dueDate' | 'amount'>;
const asNotice = ({ noticeType, issueDate, dueDate, amount }: NoticeSaid): NoticeSaid => ({
  noticeType,
  issueDate,
  dueDate,
  amount,
});
