import type { ReactNode } from 'react';
import type { InvestmentDetail } from '@pb/contracts';
import { PartCells, PartHeads } from '../../components/PartCells.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, NumCell, SectionHeader } from '../../components/ui.js';
import { formatDate, formatMoneyM } from '../../lib/format.js';
import { PARTS_OF_ONE } from '../../lib/parts-file.js';
import { tableFile } from '../../lib/table-file.js';

type Held = Pick<
  InvestmentDetail,
  'partsSold' | 'stillAtCost' | 'exitDate' | 'isActive' | 'reported'
>;

/** What is left of it, and what the figures of the page are of: they do not stop at the part. */
function leftWords({ partsSold, stillAtCost, exitDate, isActive, reported }: Held): string[] {
  const whole =
    'Invested, NAV and the returns of this page are of the whole investment, with what its parts brought.';
  if (!isActive) return [`The rest was sold on ${formatDate(exitDate)}.`, whole];
  const [latest] = partsSold;
  const cost = stillAtCost?.amount ?? null;
  return [
    ...(cost === null ? [] : [`What is left is held at a cost of ${formatMoneyM(cost)}.`]),
    whole,
    // A value from before the sale is of what was held then, and only the money that came is off it.
    ...(latest === undefined || (reported !== null && reported.date >= latest.soldOn)
      ? []
      : [
          `No value of what is left is on record yet: add one for ${formatDate(latest.soldOn)} or a later day.`,
        ]),
  ];
}

/**
 * The parts of an investment that were sold (docs/06 section 2, "Parts sold"; decision 0041, D27),
 * the newest first. One that no part was sold of has no card.
 */
export function PartsSoldCard({ detail: d }: { detail: Held }): ReactNode {
  if (d.partsSold.length === 0) return null;
  return (
    <Card testId="parts-sold">
      <SectionHeader aside={d.partsSold.length === 1 ? undefined : 'The newest first'}>
        Parts sold
      </SectionHeader>
      <TableWrap label="Parts sold" file={tableFile('deal.parts_sold', PARTS_OF_ONE, d.partsSold)}>
        <table className="pb-table" aria-label="Parts sold">
          <thead>
            <tr>
              <th>Sold on</th>
              <PartHeads />
              <th className="num">Remaining cost</th>
            </tr>
          </thead>
          <tbody>
            {d.partsSold.map((part) => (
              <tr key={part.id}>
                <td className="pb-nowrap">{formatDate(part.soldOn)}</td>
                <PartCells part={part} />
                <NumCell>{formatMoneyM(part.costLeft)}</NumCell>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-note">{leftWords(d).join(' ')}</p>
    </Card>
  );
}
