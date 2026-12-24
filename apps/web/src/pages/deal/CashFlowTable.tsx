import type { ReactNode } from 'react';
import type { InvestmentDetail } from '@pb/contracts';
import { TableWrap } from '../../components/TableWrap.js';
import { EmptyState, NumCell } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { formatDate, labelOf } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';

const COLUMNS: readonly FileColumn<InvestmentDetail['cashFlows'][number]>[] = [
  ['Date', 'day', (f) => f.date],
  ['Type', 'text', (f) => labelOf(f.flowType)],
  ['Amount', 'money', (f) => f.amount],
];

/**
 * A position's approved cash flows in the order given, or the words for none: a position known
 * only by its totals has no dated one (docs/08 section 18).
 */
export function CashFlowTable({ flows }: { flows: InvestmentDetail['cashFlows'] }): ReactNode {
  const { money } = useAmounts();
  if (flows.length === 0)
    return (
      <EmptyState
        title="No cash flows on record"
        detail="Contributions and distributions appear here once they are approved."
      />
    );
  return (
    <TableWrap label="Cash flows" file={tableFile('deal.cash_flows', COLUMNS, flows)}>
      <table className="pb-table" aria-label="Cash flows">
        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {flows.map((f, i) => (
            <tr key={`${f.date}-${i}`}>
              <td className="pb-nowrap">{formatDate(f.date)}</td>
              <td>{labelOf(f.flowType)}</td>
              <NumCell>{money(f.amount)}</NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
