import type { ReactNode } from 'react';
import type { PartSold } from '@pb/contracts';
import { formatMoic, formatMoneyM, formatPct } from '../lib/format.js';
import { NumCell, ReasonCell } from './ui.js';

/*
 * A part of an investment that was sold (docs/08 rule 27.2), as the page of the investment and
 * Realizations show it: the same figures under the same words.
 */

const NO_MONEY = 'No payment for this part is on record';
const NO_COST = 'The part had cost nothing';

export function PartHeads(): ReactNode {
  return (
    <>
      <th className="num">Part sold</th>
      <th className="num">Cost of the part</th>
      <th className="num">Received</th>
      <th className="num">Still to come</th>
      <th className="num">Gain</th>
      <th className="num">Multiple</th>
    </>
  );
}

/** The money of one part, or of several together: what it had cost, what came, and what it made. */
export function PartMoneyCells({
  of,
}: {
  of: Pick<PartSold, 'costSold' | 'received' | 'toCome' | 'gain' | 'multiple'>;
}): ReactNode {
  const why = of.received === null ? NO_MONEY : NO_COST;
  return (
    <>
      <NumCell>{formatMoneyM(of.costSold)}</NumCell>
      <ReasonCell text={formatMoneyM(of.received)} why={NO_MONEY} />
      <NumCell>{formatMoneyM(of.toCome)}</NumCell>
      <ReasonCell text={formatMoneyM(of.gain)} why={NO_MONEY} />
      <ReasonCell text={formatMoic(of.multiple)} why={why} />
    </>
  );
}

export function PartCells({ part }: { part: PartSold }): ReactNode {
  return (
    <>
      <NumCell>{formatPct(part.shareSold)}</NumCell>
      <PartMoneyCells of={part} />
    </>
  );
}
