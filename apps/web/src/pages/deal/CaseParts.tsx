import type { ReactNode } from 'react';
import type { UnderwritingCaseVersion } from '@pb/contracts';
import { TableWrap } from '../../components/TableWrap.js';
import { NumCell } from '../../components/ui.js';
import { AmountsCurrency, amountsIn } from '../../lib/amounts.js';
import { formatDate, MISSING } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { documentHref } from './data.js';
import { HubLink } from './parts.js';
import { sourcePlace } from './underwriting.js';

/* What a base case shows alike on its position's page and in the list of those that wait. */

/** Where the figures of a case come from: the document with the place in it, or the note on where the model is held. */
export function SourceValue({ source }: { source: UnderwritingCaseVersion['source'] }): ReactNode {
  const place = sourcePlace(source);
  if (source.document !== null) {
    return (
      <>
        <HubLink href={documentHref(source.document.id, source.page)} testId="underwriting-source">
          {source.document.name}
        </HubLink>
        {place === null ? null : `, ${place}`}
      </>
    );
  }
  return source.note ?? MISSING;
}

const PLAN: readonly FileColumn<UnderwritingCaseVersion['points'][number]>[] = [
  ['Twelve months ending', 'day', (p) => p.periodEnd],
  ['Revenue', 'money', (p) => p.revenueLtm],
  ['EBITDA', 'money', (p) => p.ebitdaLtm],
  ['Net debt', 'money', (p) => p.netDebt],
];

/** The plan of an equity case as it was recorded, date by date; nothing for a case without one. */
export function PlanTable({
  version,
  label,
}: {
  version: UnderwritingCaseVersion;
  label: string;
}): ReactNode {
  if (version.points.length === 0) return null;
  const { money } = amountsIn(version.currency);
  return (
    <AmountsCurrency value={version.currency}>
      <TableWrap label={label} file={tableFile('deal.plan', PLAN, version.points)}>
        <table className="pb-table" aria-label={label}>
          <thead>
            <tr>
              <th>Twelve months ending</th>
              <th className="num">Revenue</th>
              <th className="num">EBITDA</th>
              <th className="num">Net debt</th>
            </tr>
          </thead>
          <tbody>
            {version.points.map((p) => (
              <tr key={p.periodEnd}>
                <td className="pb-nowrap">{formatDate(p.periodEnd)}</td>
                <NumCell>{money(p.revenueLtm)}</NumCell>
                <NumCell>{money(p.ebitdaLtm)}</NumCell>
                <NumCell>{money(p.netDebt)}</NumCell>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </AmountsCurrency>
  );
}
