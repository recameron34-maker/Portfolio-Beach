import type { ReactNode } from 'react';
import type { PooledMetrics } from '@pb/contracts';
import { formatMoic, formatMoneyM, irrDisplay } from '../lib/format.js';
import type { openReasons } from '../lib/value-words.js';
import { ReasonCell } from './ui.js';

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
  return (
    <>
      <ReasonCell text={formatMoneyM(of.invested)} why={why.invested} />
      {distributions ? (
        <ReasonCell text={formatMoneyM(of.distributions)} why={why.distributions} />
      ) : null}
      <ReasonCell text={formatMoneyM(of.nav)} why={why.nav} />
      <ReasonCell text={formatMoic(of.grossMoic)} why={why.grossMoic} />
      <ReasonCell text={irrDisplay(of)} why={why.grossIrr} />
    </>
  );
}
