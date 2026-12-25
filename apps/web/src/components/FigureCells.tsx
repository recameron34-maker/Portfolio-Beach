import type { ReactNode } from 'react';
import type { InvestmentSummary, PooledMetrics } from '@pb/contracts';
import { useAmounts } from '../lib/amounts.js';
import { formatDate, formatMoic, irrDisplay } from '../lib/format.js';
import { entryDay, NO_INVESTMENT_DATE } from '../lib/value-words.js';
import type { openReasons } from '../lib/value-words.js';
import { ReasonCell } from './ui.js';

/** The day a position was bought, or the placeholder with its reason where that is not known. */
export function EntryCell({
  of,
}: {
  of: Pick<InvestmentSummary, 'entryDate' | 'entryDateKnown'>;
}): ReactNode {
  const day = entryDay(of);
  return day === null ? (
    <td className="is-missing" title={NO_INVESTMENT_DATE}>
      {formatDate(day)}
      <span className="pb-visually-hidden"> {NO_INVESTMENT_DATE}</span>
    </td>
  ) : (
    <td className="pb-nowrap">{formatDate(day)}</td>
  );
}

/**
 * The figures of a position, or of the total under a table of them, as the last cells of its row:
 * invested, distributed (where the table has the column), NAV, gross MOIC and gross IRR. One that
 * is open shows the placeholder with its reason (docs/06 section 3).
 */
export function FigureCells({
  of,
  why,
  distributions = true,
}: {
  of: Pick<
    PooledMetrics,
    'invested' | 'distributions' | 'nav' | 'grossMoic' | 'grossIrr' | 'irrFlag'
  >;
  why: ReturnType<typeof openReasons>;
  distributions?: boolean;
}): ReactNode {
  const { money } = useAmounts();
  return (
    <>
      <ReasonCell text={money(of.invested)} why={why.invested} />
      {distributions ? <ReasonCell text={money(of.distributions)} why={why.distributions} /> : null}
      <ReasonCell text={money(of.nav)} why={why.nav} />
      <ReasonCell text={formatMoic(of.grossMoic)} why={why.grossMoic} />
      <ReasonCell text={irrDisplay(of)} why={why.grossIrr} />
    </>
  );
}
