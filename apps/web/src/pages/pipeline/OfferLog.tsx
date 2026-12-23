import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { OfferLog, OfferRow, OfferSummary } from '@pb/contracts';
import { ANSWER_WORDS } from '@pb/report-engine';
import { Badge, NumCell, TableWrap } from '../../components/ui.js';
import {
  formatDate,
  formatMoneyMIn,
  joinList,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { answerTone, followUpWords, sentences } from './deal-words.js';

/** The sums of each currency that has one, one under the other, and how many deals they are short of. */
function Sums({
  amounts,
  of,
  short = 0,
}: {
  amounts: OfferSummary['amounts'];
  of: 'asked' | 'received';
  short?: number;
}): ReactNode {
  const said = amounts.flatMap((a) => (a[of] === null ? [] : [formatMoneyMIn(a[of], a.currency)]));
  return said.length === 0 ? (
    <td className="num is-missing">{MISSING}</td>
  ) : (
    <td className="num">
      {said.map((text) => (
        <span key={text} className="pb-pipe-sum">
          {text}
        </span>
      ))}
      {short === 0 ? null : (
        <span className="pb-cell-sub">Without {plural(short, 'deal')} we took</span>
      )}
    </td>
  );
}

/** What each sponsor offered and what we answered, a row for each. */
export function OffersBySponsor({ sponsors }: { sponsors: OfferLog['sponsors'] }): ReactNode {
  return (
    <TableWrap label="Offers by sponsor">
      <table className="pb-table" aria-label="Offers by sponsor">
        <thead>
          <tr>
            <th>Sponsor</th>
            <th className="num">Offers</th>
            <th className="num">Taken</th>
            <th className="num">Passed</th>
            <th className="num">Open</th>
            <th className="num">Median days to answer</th>
            <th className="num">We asked for</th>
            <th className="num">We received</th>
          </tr>
        </thead>
        <tbody>
          {sponsors.map(({ sponsor, summary }) => (
            <tr key={sponsor.id}>
              <th scope="row">
                <Link to="/sponsors/$id" params={{ id: sponsor.id }}>
                  {sponsor.name}
                </Link>
              </th>
              <NumCell>{String(summary.offers)}</NumCell>
              <NumCell>{String(summary.taken)}</NumCell>
              <NumCell>{String(summary.passed)}</NumCell>
              <NumCell>{String(summary.open)}</NumCell>
              <NumCell>
                {summary.medianDays === null ? MISSING : String(summary.medianDays)}
              </NumCell>
              <Sums amounts={summary.amounts} of="asked" />
              <Sums amounts={summary.amounts} of="received" short={summary.takenWithoutAmount} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** Which clients took part, as far as the reader may read them. */
function clientsOf({ clients, hasOtherClients, answer }: OfferRow): string {
  if (clients.length === 0)
    return hasOtherClients ? 'Clients you do not read' : answer === 'taken' ? 'None on record' : '';
  return `${joinList(clients.map((c) => c.name))}${hasOtherClients ? ', and others you do not read' : ''}`;
}

/** What each deal was offered at and what became of it, newest first. */
export function OfferRows({
  rows,
  withSponsor,
}: {
  rows: readonly OfferRow[];
  withSponsor: boolean;
}): ReactNode {
  return (
    <TableWrap label="Offers and answers" tall={rows.length > 12}>
      <table className="pb-table" aria-label="Offers and answers">
        <thead>
          <tr>
            <th className="pb-col-fit">Offered on</th>
            <th>Deal</th>
            {withSponsor ? <th>Sponsor</th> : null}
            <th className="pb-col-fit">Answer</th>
            <th className="num">Days to answer</th>
            <th>Why we passed, and what became of it</th>
            <th className="num">We asked for</th>
            <th className="num">We received</th>
            <th>Clients</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.opportunityId} data-testid={`offer-row-${r.opportunityId}`}>
              <td className="pb-col-fit">{formatDate(r.offeredOn)}</td>
              <td className="pb-col-text">
                <Link to="/pipeline/$id" params={{ id: r.opportunityId }}>
                  {r.name}
                </Link>
                <span className="pb-cell-sub">
                  {r.companyName}, {labelOf(r.dealType)}
                </span>
              </td>
              {withSponsor ? (
                <td className="pb-col-text">
                  <Link to="/sponsors/$id" params={{ id: r.sponsor.id }}>
                    {r.sponsor.name}
                  </Link>
                </td>
              ) : null}
              <td className="pb-col-fit">
                <Badge tone={answerTone[r.answer]}>{ANSWER_WORDS[r.answer]}</Badge>
                {r.answer === 'open' ? null : (
                  <span className="pb-cell-sub">
                    {r.answeredOn === null ? 'Decision date not given' : formatDate(r.answeredOn)}
                  </span>
                )}
              </td>
              <NumCell>{r.days === null ? MISSING : String(r.days)}</NumCell>
              <td className="pb-col-text">
                {r.answer !== 'passed'
                  ? ''
                  : sentences([
                      r.passReasonCode === null ? 'No reason on record' : labelOf(r.passReasonCode),
                      r.passNote,
                    ])}
                {r.followUp === null ? null : (
                  <span className="pb-cell-sub">Since then: {followUpWords(r.followUp)}</span>
                )}
              </td>
              <NumCell>{formatMoneyMIn(r.asked, r.currency)}</NumCell>
              <NumCell>{formatMoneyMIn(r.received, r.currency)}</NumCell>
              <td className="pb-col-text">{clientsOf(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
