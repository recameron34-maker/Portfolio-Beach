import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { ConvertedFigure, FundCommitmentRow, InvestmentDetail } from '@pb/contracts';
import { currencyName, rateUsedWords, unconverted } from '../../lib/currency-words.js';
import { joinList } from '../../lib/format.js';

/*
 * A position that is kept in another currency than the book's (docs/08 rule 19.2): its page is in
 * its own currency, with each figure in the book's beside it (beside.ts), which is where the
 * position stands in every list and total, and one line that says at which exchange rates.
 */

/** What each figure is called in the line that says why it is open. */
const FIGURES: readonly (readonly [ConvertedFigure, string])[] = [
  ['committed', 'the commitment'],
  ['paid_in', 'what was paid in'],
  ['received', 'what was received'],
  ['unfunded', 'what may still be called'],
  ['value', 'the value'],
  ['irr', 'the gross IRR'],
];

/** A MOIC needs all three. */
const OF_THE_MULTIPLE: readonly ConvertedFigure[] = ['paid_in', 'received', 'value'];

/**
 * At which exchange rates the figures in the book's currency stand, and which of them no rate on
 * record gives, by the day it is missing for. Nothing for a position in the book's own currency.
 */
export function RatesLine({
  detail: d,
  commitment,
}: {
  detail: InvestmentDetail;
  /** The commitment of a fund position as the list has it, in the book's currency. */
  commitment: FundCommitmentRow | undefined;
}): ReactNode {
  const book = d.inBookCurrency;
  if (book === undefined) return null;
  const name = currencyName(book.currency);
  const openAt = commitment?.converted?.openAt ?? [];
  const at = [
    ...(book.invested === null && book.distributions === null
      ? []
      : ['each payment at the exchange rate of its own day']),
    ...(book.valueAt.length === 0
      ? []
      : [`the value at ${joinList(book.valueAt.map(rateUsedWords))}`]),
    ...(openAt.length === 0
      ? []
      : [`what is still open at ${joinList(openAt.map(rateUsedWords))}`]),
  ];
  const whys = [book.converted, commitment?.converted];
  const why = (figure: ConvertedFigure): string | undefined =>
    whys.map((converted) => unconverted(converted, figure)).find((words) => words !== undefined);
  const open = FIGURES.flatMap(([figure, words]) => {
    const reason = why(figure);
    return reason === undefined ? [] : [{ figure, words, reason }];
  });
  const noMultiple = open.some(({ figure }) => OF_THE_MULTIPLE.includes(figure));
  const names = open.map(({ words }) => words);
  // The multiple is said before the return, as the figures stand.
  if (noMultiple && d.grossMoic !== null)
    names.splice(
      names.at(-1) === 'the gross IRR' ? names.length - 1 : names.length,
      0,
      'the gross MOIC',
    );
  const reasons = [...new Set(open.map(({ reason }) => reason))];
  const waits = whys.some((converted) => converted?.ratesMissing !== undefined);
  return (
    <p className="pb-meta pb-deal-rates" data-testid="deal-in-book-currency">
      {at.length === 0 ? null : `In ${name}: ${joinList(at)}.`}
      {open.length === 0
        ? null
        : `${at.length === 0 ? '' : ' '}Not calculable in ${name}: ${joinList(names)}. ${reasons.join('. ')}.`}
      {waits ? (
        <>
          {' '}
          <Link to="/data/missing">See what is missing</Link>.
        </>
      ) : null}
    </p>
  );
}
