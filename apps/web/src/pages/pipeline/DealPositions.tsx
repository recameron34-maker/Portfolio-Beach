import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { BookKind, ClosingSummary, DealPosition, OpportunityDetail } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, NumCell, SectionHeader } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { asTyped } from '../book/form-values.js';
import { useMay } from '../book/may.js';
import { inCurrency, ofInvestment } from '../book/of-investment.js';
import { RecordButton } from '../book/RecordButton.js';
import type { Typed } from '../book/record-entry.js';

/** What the closing says of a position's first payment or first value, as its form begins. */
function firstOf(
  kind: 'cash_flow' | 'mark',
  amount: string,
  { closeDate, currency }: Pick<ClosingSummary, 'closeDate' | 'currency'>,
): Typed {
  const typed = (key: string): string => {
    const field = bookField(kind, key);
    return field === undefined ? '' : asTyped(field, amount);
  };
  const kept = inCurrency(currency);
  return kind === 'cash_flow'
    ? { date: closeDate, flowType: 'flow_type.contribution', amount: typed('amount'), ...kept }
    : { asOf: closeDate, value: typed('value'), method: 'valuation_method.cost', ...kept };
}

const whether = (has: boolean): string => (has ? 'On record' : 'None yet');

/** One of the two things a new position lacks: on record, or missing with the form that adds it. */
function OnRecord({ has, children }: { has: boolean; children: ReactNode }): ReactNode {
  return (
    <td>
      {whether(has)}
      {has ? null : children}
    </td>
  );
}

const DEAL_POSITIONS: readonly FileColumn<DealPosition>[] = [
  ['Vehicle', 'text', (p) => p.vehicle.name],
  ['Position', 'text', (p) => p.investmentNumber],
  ['Amount', 'money', (p) => p.amount],
  ['Payment', 'text', (p) => whether(p.hasPayments)],
  ['Value', 'text', (p) => whether(p.hasValue)],
];

/**
 * What a closed deal became (docs/18 section 4): a position for each vehicle that took part, with
 * the way to it and whether its payment and its first value are on record. The closing proves
 * neither, so neither is written by itself (CLAUDE.md rules 5 and 10). Both are offered to those
 * who keep the records, in the book's own forms, filled in with the amount and the close date. A
 * commitment to a fund is called over time, so nothing is offered for one.
 */
export function DealPositionsCard({
  detail,
  onSaid,
}: {
  detail: OpportunityDetail;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const mayEnter = useMay('enter');
  const { money } = useAmounts();
  const { positions, closing } = detail;
  if (positions.length === 0) return null;
  const isFund = detail.dealType === FUND_COMMITMENT_DEAL_TYPE;
  const isComplete = positions.every((p) => p.hasPayments && p.hasValue);
  const offer = (kind: BookKind & ('cash_flow' | 'mark'), p: DealPosition): ReactNode =>
    isFund || closing === null ? null : (
      <RecordButton
        quiet
        kind={kind}
        label={
          kind === 'cash_flow'
            ? `Record the payment of ${p.investmentNumber}`
            : `Set the value of ${p.investmentNumber} at cost`
        }
        fixed={ofInvestment(kind, p.investmentNumber)}
        begin={firstOf(kind, p.amount, closing)}
        about={`${detail.companyName} in ${p.vehicle.name}`}
        onSaid={onSaid}
      />
    );
  return (
    <Card testId="deal-positions">
      <SectionHeader aside={plural(positions.length, 'position')}>Positions</SectionHeader>
      <TableWrap
        label="Positions"
        file={tableFile('opportunity.positions', DEAL_POSITIONS, positions)}
      >
        <table className="pb-table" aria-label="Positions">
          <thead>
            <tr>
              <th scope="col">Vehicle</th>
              <th scope="col">Position</th>
              <th scope="col" className="num">
                Amount
              </th>
              <th scope="col">Payment</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.investmentId}>
                <th scope="row">{p.vehicle.name}</th>
                <td>
                  <Link to="/portfolio/$id" params={{ id: p.investmentId }}>
                    {p.investmentNumber}
                  </Link>
                </td>
                <NumCell>{money(p.amount)}</NumCell>
                <OnRecord has={p.hasPayments}>{offer('cash_flow', p)}</OnRecord>
                <OnRecord has={p.hasValue}>{offer('mark', p)}</OnRecord>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {isComplete ? null : (
        <p className="pb-note">
          {isFund
            ? 'The fund calls a commitment over time: record each call and each value as it comes.'
            : `${positions.length === 1 ? 'Its figures start once its payment and its first value are' : 'Their figures start once their payments and first values are'} on record.${
                mayEnter
                  ? ' Each form opens with the amount and the close date filled in: change them where the money moved on another day.'
                  : ''
              }`}
        </p>
      )}
    </Card>
  );
}
