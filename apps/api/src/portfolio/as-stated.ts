import {
  D,
  decimalStringOf,
  isStatedTotal,
  statementInForce,
  summarizeFlows,
  totalsHeldOn,
  unfunded,
  ZERO,
} from '@pb/calc';
import type { Decimal, FlowSummary } from '@pb/calc';
import type { ApartFromStated, StatementBeside } from '@pb/contracts';
import { compareText } from '../common/order.js';
import { positionMetrics, str, typedFlows } from './metrics.js';
import type { DatedPosition } from './metrics.js';
import type { StatementRow } from './statements.js';

/** A position with what its statements say in full. */
export type StatedPosition = Omit<DatedPosition, 'statements'> & {
  statements: readonly StatementRow[];
};

/** An amount as it travels, whatever scale the record keeps it with. */
const read = (amount: string | null): string | null =>
  amount === null ? null : decimalStringOf(D(amount));

/**
 * Where a stated total is not what the payments on record add up to by its date, and why: the
 * record holds it on a later day, with a payment it counted ahead; it goes beyond it; the fees on
 * record make up for it; or some of it is not on record. The other total has no part in it.
 */
function apartFrom(
  figure: ApartFromStated['figure'],
  asOf: string,
  stated: Decimal | null,
  { now, heldOn, fees }: { now: Decimal; heldOn: string | null; fees: Decimal },
): ApartFromStated[] {
  if (stated === null || isStatedTotal(stated, now)) return [];
  const withFees = now.plus(fees);
  const onRecord =
    heldOn !== null && heldOn > asOf
      ? 'later'
      : now.gt(stated)
        ? 'more'
        : withFees.gt(stated) || isStatedTotal(stated, withFees)
          ? 'as_fees'
          : 'less';
  return [{ figure, by: decimalStringOf(stated.minus(now).abs()), onRecord, heldOn }];
}

/**
 * The sale of a part that gives no figure of a source is our own record of it (docs/08 rule 27.2),
 * and stands with the parts sold: there is nothing of ours to set beside it.
 */
const isPartAlone = (said: StatementRow): boolean =>
  said.shareSold !== null &&
  [
    said.committed,
    said.paidIn,
    said.distributions,
    said.recallable,
    said.unfunded,
    said.value,
    said.ownership,
    said.statedMultiple,
    said.statedIrr,
  ].every((figure) => figure === null);

/**
 * Each approved statement of a position dated on or before a date, the newest first, with what the
 * record gives on the statement's own date beside it (docs/08 section 18; decision 0041, D17).
 * `commitment` is the amount of the commitment the position is held under, null for a deal.
 *
 * Our value, multiple and IRR are the position's figures as of that date. What was paid in and
 * received is what the payments on record add up to: where they do not hold the statement our
 * figures rest on its totals, and those would be set beside themselves.
 */
export function besideStatements(
  position: StatedPosition,
  commitment: string | null,
  asOf: string,
): StatementBeside[] {
  const flows = typedFlows(position.flows).filter((f) => f.date <= asOf);
  const upTo = (day: string): FlowSummary => summarizeFlows(flows.filter((f) => f.date <= day));
  return (
    position.statements
      .filter((said) => said.asOf <= asOf && !isPartAlone(said))
      // A stable sort: of one date, the source that counts first stays first (loadStatements).
      .sort((a, b) => compareText(b.asOf, a.asOf))
      .map((said) => {
        const ours = positionMetrics(position, said.asOf);
        const paidIn = statementInForce([said], said.asOf)?.paidIn ?? null;
        const received = said.distributions === null ? null : D(said.distributions);
        const heldOn = totalsHeldOn({ ...said, paidIn }, flows);
        const now = upTo(said.asOf);
        // What a sale brought can be missing alone: every payment into it is on record then.
        const known = ours.payments !== 'stated' && ours.invested !== null;
        // Where some payments are missing, a sum of none of them is not a zero.
        const onRecord = (sum: Decimal, isWhole: boolean): string | null =>
          isWhole || !sum.isZero() ? decimalStringOf(sum) : null;
        return {
          asOf: said.asOf,
          source: said.source,
          currency: said.currency,
          stated: {
            committed: read(said.committed),
            paidIn: str(paidIn),
            cost: read(said.cost),
            distributions: read(said.distributions),
            recallable: read(said.recallable),
            unfunded: read(said.unfunded),
            value: read(said.value),
            ownership: read(said.ownership),
            multiple: read(said.statedMultiple),
            irr: read(said.statedIrr),
          },
          ours: {
            committed: read(commitment),
            paidIn: onRecord(now.contributions, known),
            distributions: onRecord(now.distributions, known && ours.distributions !== null),
            unfunded: known ? str(unfunded(commitment, now.contributions, now.recallable)) : null,
            value: ours.nav,
            multiple: ours.grossMoic,
            irr: ours.grossIrr,
            irrFlag: ours.irrFlag,
          },
          payments: ours.payments,
          apart: [
            ...apartFrom('paid_in', said.asOf, paidIn, {
              now: now.contributions,
              heldOn: heldOn.paidIn,
              fees: now.feesAndExpenses,
            }),
            ...apartFrom('received', said.asOf, received, {
              now: now.distributions,
              heldOn: heldOn.received,
              fees: ZERO,
            }),
          ],
          note: said.note,
        };
      })
  );
}
