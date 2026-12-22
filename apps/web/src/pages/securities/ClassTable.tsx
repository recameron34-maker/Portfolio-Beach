import type { ReactNode } from 'react';
import type { PositionSecurities } from '@pb/contracts';
import { ReasonCell, TableWrap } from '../../components/ui.js';
import { MISSING } from '../../lib/format.js';
import { classRow, inOrder, ownershipText, whyNot } from './words.js';

const TITLE = 'Classes of the company';

/** The columns after the class itself: the head and the cell of its row. */
const COLUMNS = [
  ['Shares held', 'held'],
  ['Cost', 'cost'],
  ['Cost per share', 'costPerShare'],
  ['Preference', 'preference'],
  ['Dividend or interest', 'dividend'],
  ['Conversion', 'conversion'],
  ['Our part of the class', 'ourPart'],
  ['Our ownership as converted', 'ownership'],
] as const;

/**
 * The classes of the company side by side, as a sale pays them (docs/04, decision 0041 D21). A
 * figure that is not there says why under the pointer and to a screen reader.
 */
export function ClassTable({ answer }: { answer: PositionSecurities }): ReactNode {
  const rows = inOrder(answer.classes).map((cls) => classRow(cls, answer));
  const { asConverted, missing, notModeled } = answer.ownership;
  return (
    <TableWrap label={TITLE}>
      <table className="pb-table pb-deal-dense pb-deal-totals" aria-label={TITLE}>
        <thead>
          <tr>
            <th scope="col">Class</th>
            {COLUMNS.map(([head]) => (
              <th key={head} scope="col" className="num">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.classId}>
              <th scope="row">
                {row.name}
                <span className="pb-cell-sub">{row.type}</span>
              </th>
              {COLUMNS.map(([head, key]) => (
                <ReasonCell key={head} {...row[key]} />
              ))}
            </tr>
          ))}
        </tbody>
        {rows.length > 1 ? (
          <tfoot>
            <tr>
              <th scope="row">All we hold</th>
              <td colSpan={COLUMNS.length - 1} />
              {asConverted.ownership === null ? (
                <ReasonCell
                  text={MISSING}
                  why={whyNot(asConverted.reason, missing, answer, notModeled)}
                />
              ) : (
                <ReasonCell text={ownershipText(asConverted.ownership)} />
              )}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </TableWrap>
  );
}
