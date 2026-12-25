import type { ReactNode } from 'react';
import { formatMoneyMIn, MISSING } from '../../lib/format.js';

/** The sum of each currency that has one, one under the other: two currencies are never added up. */
export function SumsCell({
  sums,
  children,
}: {
  sums: readonly { currency: string; amount: string | null }[];
  children?: ReactNode;
}): ReactNode {
  const said = sums.flatMap(({ currency, amount }) =>
    amount === null ? [] : [formatMoneyMIn(amount, currency)],
  );
  return said.length === 0 ? (
    <td className="num is-missing">{MISSING}</td>
  ) : (
    <td className="num">
      {said.map((text) => (
        <span key={text} className="pb-pipe-sum">
          {text}
        </span>
      ))}
      {children}
    </td>
  );
}
