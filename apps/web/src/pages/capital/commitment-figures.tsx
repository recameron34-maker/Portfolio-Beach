import type { ReactNode } from 'react';
import type { FundCommitmentRow, FundTerms } from '@pb/contracts';
import { Badge, ReasonCell } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { keptIn, unconverted } from '../../lib/currency-words.js';
import { formatDate, formatMoic, irrDisplay } from '../../lib/format.js';
import { noMarkTitle } from '../../lib/labels.js';
import { statedValueBasis } from '../../lib/stated-words.js';
import { chargesWords, fundEnds } from '../../lib/terms.js';
import {
  NO_COMMITMENT_DATE,
  noIrrReason,
  noMoicReason,
  paidInBasis,
  valueBasis,
} from '../../lib/value-words.js';
import { isOverCalled } from './notices.js';
import './capital.css';

/*
 * What a table of commitments shows of one: the commitments page, a vehicle's page, a sponsor's
 * page and a client's own list name the same columns and fill them the same way.
 */

const HEADS = ['Committed', 'Called', 'Distributed', 'Unfunded', 'NAV', 'TVPI', 'IRR'] as const;

export function CommitmentHeads(): ReactNode {
  return HEADS.map((head) => (
    <th key={head} className="num">
      {head}
    </th>
  ));
}

/** What a fund charges and when it stops investing and ends, under its name: nothing where none is on record. */
export function FundTermsLines({ terms, asOf }: { terms: FundTerms; asOf: string }): ReactNode {
  const charges = chargesWords(terms);
  const lines = [...(charges === null ? [] : [charges]), ...fundEnds(terms, asOf)];
  return lines.map((line) => (
    <span key={line} className="pb-cell-sub">
      {line}
    </span>
  ));
}

/** What the last two columns are, for the note under the table. */
export const COMMITMENT_RETURNS =
  "TVPI and IRR are our own account in each fund, after its manager's fees and carry.";

/** Unfunded, with the over-called word on the figure's line when called beyond the commitment. */
function UnfundedCell({
  row,
  why,
}: {
  row: FundCommitmentRow;
  why: string | undefined;
}): ReactNode {
  const { money } = useAmounts();
  if (!isOverCalled(row)) return <ReasonCell text={money(row.unfunded)} why={why} />;
  return (
    <td className="num">
      <span className="pb-cap-overcalled" title="Called beyond the commitment amount">
        <Badge tone="watch">Over-called</Badge>
      </span>
      {money(row.unfunded)}
    </td>
  );
}

/**
 * The figures of a commitment, one cell a column. What was called and what came back are its cash
 * flows, or what a statement states, and then the line under them says for when. The value is the
 * latest Locked mark of its position with the cash since, and under it the date the mark is for
 * and what moved; one whose position was sold and paid for holds nothing: 0 with no mark behind it
 * (docs/08 section 2). A client's own commitment has no position: its value is what a statement
 * states, and the line says which and when (rule 18.9). The multiple and the IRR are our account's
 * own (docs/08 rule 13.2). A figure that is not there shows the placeholder, never a zero, and says
 * why where there is more to say than that nothing was called yet: payments are missing (all of
 * them, or only what came back), it has no position, its position has no Locked mark, no
 * statement of a client's own commitment gives a value, or a commitment kept in another currency
 * waits for an exchange rate (docs/08 section 19).
 */
export function CommitmentFigures({ row }: { row: FundCommitmentRow }): ReactNode {
  const { money, words } = useAmounts();
  const { converted } = row;
  const noValue =
    unconverted(converted, 'value') ?? noMarkTitle(row.markReason) ?? 'No value on record.';
  // One reason for every figure that needs the payments: what was called, what came back, what is
  // left to call (some of what came back may be called again) and the multiple.
  const noPayments =
    noMoicReason({
      payments: row.payments,
      invested: row.called,
      distributions: row.distributed,
      grossMoic: row.tvpi,
      ...(converted === undefined ? {} : { converted }),
    }) ?? undefined;
  const made = row.commitmentDateKnown ? formatDate(row.commitmentDate) : NO_COMMITMENT_DATE;
  const again = row.recallable === null || Number(row.recallable) === 0 ? null : row.recallable;
  return (
    <>
      <ReasonCell
        text={money(row.amount)}
        why={unconverted(converted, 'committed')}
        sub={converted === undefined ? made : `${made}. ${keptIn(converted) ?? ''}`}
      />
      <ReasonCell
        text={money(row.called)}
        why={unconverted(converted, 'paid_in') ?? noPayments}
        sub={paidInBasis(row, [row.called, row.distributed]) ?? undefined}
      />
      <ReasonCell
        text={money(row.distributed)}
        why={unconverted(converted, 'received') ?? noPayments}
        sub={again === null ? undefined : `${money(again)} recallable`}
      />
      <UnfundedCell row={row} why={unconverted(converted, 'unfunded') ?? noPayments} />
      <ReasonCell
        text={money(row.nav)}
        why={noValue}
        sub={
          row.navDate === null
            ? 'Realized'
            : words(
                row.navSource === null || row.reported === null
                  ? valueBasis(row.reported)
                  : statedValueBasis(row.reported, row.navSource),
              )
        }
      />
      <ReasonCell
        text={formatMoic(row.tvpi)}
        why={row.nav === null ? noValue : noPayments}
        sub={row.dpi === null ? undefined : `${formatMoic(row.dpi)} DPI`}
      />
      <ReasonCell
        text={irrDisplay({ grossIrr: row.irr, irrFlag: row.irrFlag })}
        why={
          row.nav === null
            ? noValue
            : noIrrReason({
                irrFlag: row.irrFlag,
                ...(converted === undefined ? {} : { converted }),
              })
        }
      />
    </>
  );
}
