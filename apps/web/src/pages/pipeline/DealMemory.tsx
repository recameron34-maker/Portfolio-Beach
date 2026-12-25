import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type {
  DealDossier,
  EarlierDeal,
  EarlierFund,
  EarlierFunds,
  OpportunityDetail,
} from '@pb/contracts';
import { ANSWER_WORDS } from '@pb/report-engine';
import { CoverageNote } from '../../components/CoverageNote.js';
import { EntryCell, FigureCells } from '../../components/FigureCells.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, NumCell, SectionHeader, Subhead } from '../../components/ui.js';
import { AmountsCurrency } from '../../lib/amounts.js';
import { BOOK_CURRENCY, keptIn } from '../../lib/currency-words.js';
import {
  formatDate,
  formatMoneyMIn,
  formatMoic,
  formatMonthYear,
  MISSING,
  plural,
} from '../../lib/format.js';
import { positionLines, statusWord } from '../../lib/position-file.js';
import { tableFile } from '../../lib/table-file.js';
import { openReasons, openTotals } from '../../lib/value-words.js';
import { useMay } from '../book/may.js';
import { EARLIER_DEALS, EARLIER_FUNDS, SPONSOR_POSITIONS } from './deal-files.js';
import {
  answerTone,
  followUpWords,
  lastDecisionWords,
  rateWords,
  sharedWords,
  wantedWords,
  whyWords,
} from './deal-words.js';

function EarlierDeals({ deals }: { deals: readonly EarlierDeal[] }): ReactNode {
  return (
    <TableWrap
      label="Earlier deals"
      file={tableFile('opportunity.earlier_deals', EARLIER_DEALS, deals)}
    >
      <table className="pb-table" aria-label="Earlier deals">
        <thead>
          <tr>
            <th>Deal</th>
            <th>In common</th>
            <th className="pb-col-fit">Received</th>
            <th className="pb-col-fit">Answer</th>
            <th>Why, or on what conditions</th>
          </tr>
        </thead>
        <tbody>
          {deals.map((d) => (
            <tr key={d.id}>
              <td className="pb-col-text">
                <Link to="/pipeline/$id" params={{ id: d.id }}>
                  {d.name}
                </Link>
                <span className="pb-cell-sub">
                  {d.companyName}, {d.sponsor.name}
                </span>
              </td>
              <td className="pb-col-text">{sharedWords(d.sharedBy)}</td>
              <td className="pb-col-fit">{formatDate(d.receivedDate)}</td>
              <td className="pb-col-fit">
                <Badge tone={answerTone[d.answer]}>{ANSWER_WORDS[d.answer]}</Badge>
                {d.answer === 'open' ? null : (
                  <span className="pb-cell-sub">
                    {d.answeredOn === null ? 'Decision date not given' : formatDate(d.answeredOn)}
                  </span>
                )}
              </td>
              <td className="pb-col-text">
                {whyWords(d)}
                {d.followUp === null ? null : (
                  <span className="pb-cell-sub">Since then: {followUpWords(d.followUp)}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** What we know from before (docs/04 M5): earlier deals with the same names, and what we hold with the sponsor. */
export function MemoryCard({
  detail,
  dossier: { memory, asOf },
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
}): ReactNode {
  const { deals, positions, metrics } = memory;
  return (
    <Card testId="deal-memory" id="deal-memory">
      <SectionHeader aside={`On ${formatDate(asOf)}`}>What we know from before</SectionHeader>
      <Subhead>Earlier deals</Subhead>
      {deals.length === 0 ? (
        <EmptyLine
          title={`No other deal of ${detail.sponsor.name}, and none into the same company, is on record`}
          detail="Old deals can be brought in as finished, with their answer and its reason, in the Deals sheet."
          testId="earlier-deals-empty"
        />
      ) : (
        <EarlierDeals deals={deals} />
      )}
      <Subhead>Our positions with {detail.sponsor.name}</Subhead>
      {positions.length === 0 ? (
        <EmptyLine
          title="We hold and held nothing with this sponsor"
          testId="earlier-positions-empty"
        />
      ) : (
        // Everything we hold with a manager, whatever the currency of this deal.
        <AmountsCurrency value={BOOK_CURRENCY}>
          <TableWrap
            label="Our positions with the sponsor"
            file={tableFile(
              'opportunity.sponsor_positions',
              SPONSOR_POSITIONS,
              positionLines(positions, metrics),
              { asOf },
            )}
          >
            <table className="pb-table" aria-label="Our positions with the sponsor">
              <thead>
                <tr>
                  <th>Company and vehicle</th>
                  <th>Entry</th>
                  <th className="num">Invested</th>
                  <th className="num">NAV</th>
                  <th className="num">Gross MOIC</th>
                  <th className="num">Gross IRR</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => (
                  <tr key={p.id}>
                    <td className="pb-col-text">
                      <Link to="/portfolio/$id" params={{ id: p.id }}>
                        {p.companyName}
                      </Link>
                      <span className="pb-cell-sub">
                        {[p.vehicleName, keptIn(p.converted)]
                          .filter((part) => part !== null)
                          .join('. ')}
                      </span>
                    </td>
                    <EntryCell of={p} />
                    <FigureCells of={p} why={openReasons(p)} distributions={false} />
                    <td className="pb-nowrap">{statusWord(p.isActive)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={2}>
                    Together
                  </th>
                  <FigureCells of={metrics} why={openTotals(metrics)} distributions={false} />
                  <td />
                </tr>
              </tfoot>
            </table>
          </TableWrap>
          <CoverageNote metrics={metrics} />
        </AmountsCurrency>
      )}
      <p className="pb-note">
        <Link to="/sponsors/$id" params={{ id: detail.sponsor.id }}>
          Open {detail.sponsor.name}
        </Link>{' '}
        for its funds, its people and everything it offered.
      </p>
    </Card>
  );
}

function FundRow({ fund }: { fund: EarlierFund }): ReactNode {
  const decided = lastDecisionWords(fund.lastDecision, fund.decidedBy);
  const wanted = wantedWords(fund.wantedToSee, fund.lastDecision);
  return (
    <>
      <tr>
        <th scope="row">
          {fund.name}
          {fund.isPrevious ? <span className="pb-cell-sub">The fund before this one</span> : null}
        </th>
        <NumCell>{fund.vintage === null ? MISSING : String(fund.vintage)}</NumCell>
        <NumCell>{formatMoneyMIn(fund.size, fund.currency)}</NumCell>
        <td className={fund.investedShare === null ? 'num is-missing' : 'num'}>
          {rateWords(fund.investedShare)}
          {fund.investedAsOf === null ? null : (
            <span className="pb-cell-sub">{formatDate(fund.investedAsOf)}</span>
          )}
        </td>
        <td className="pb-col-text">
          {decided ?? MISSING}
          {wanted === null ? null : <span className="pb-cell-sub">{wanted}</span>}
          {fund.nextRaiseOn === null ? null : (
            <span className="pb-cell-sub">
              Next one expected {formatMonthYear(fund.nextRaiseOn)}
            </span>
          )}
        </td>
      </tr>
      {fund.commitments.map((c) => (
        <tr key={c.id} className="pb-pipe-fund-line">
          <td colSpan={5}>
            {c.vehicleName}: committed {formatMoneyMIn(c.amount, c.currency)}, paid in{' '}
            {formatMoneyMIn(c.called, c.currency)}, TVPI {formatMoic(c.tvpi)}
          </td>
        </tr>
      ))}
    </>
  );
}

/** How the fund before this one is known, and what to do where it is not; nothing once somebody named it. */
function beforeWords(by: EarlierFunds['previousBy'], mayEnter: boolean): string | null {
  if (by === 'stated') return null;
  return by === null
    ? `Which of them comes before this one is not on record.${mayEnter ? ' Name it when you edit the deal.' : ''}`
    : `The fund before this one is taken from the vintages.${mayEnter ? ' Name another when you edit the deal if that is not it.' : ''}`;
}

/** The record of the sponsor's earlier funds, beside a deal that is its next one. */
export function EarlierFundsCard({
  detail,
  dossier: { earlierFunds, asOf },
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
}): ReactNode {
  const mayEnter = useMay('enter');
  if (earlierFunds === null) return null;
  const { funds, previousBy } = earlierFunds;
  const before = beforeWords(previousBy, mayEnter);
  return (
    <Card testId="earlier-funds">
      <SectionHeader aside={funds.length === 0 ? undefined : plural(funds.length, 'fund')}>
        Earlier funds of {detail.sponsor.name}
      </SectionHeader>
      {funds.length === 0 ? (
        <EmptyLine
          title="No earlier fund of this sponsor is on record"
          detail={
            mayEnter
              ? "Add it in the Funds sheet or on the sponsor's page, and name it on this deal as the fund before."
              : 'Its size, how much of it is invested and what was decided on it stand here once it is on record.'
          }
          testId="earlier-funds-empty"
        />
      ) : (
        <>
          <TableWrap
            label="Earlier funds"
            file={tableFile('opportunity.earlier_funds', EARLIER_FUNDS, funds, { asOf })}
          >
            <table className="pb-table" aria-label="Earlier funds">
              <thead>
                <tr>
                  <th>Fund</th>
                  <th className="num">Vintage</th>
                  <th className="num">Size</th>
                  <th className="num">Share invested</th>
                  <th>What was decided, and what we wanted to see</th>
                </tr>
              </thead>
              <tbody>
                {funds.map((f) => (
                  <FundRow key={f.id} fund={f} />
                ))}
              </tbody>
            </table>
          </TableWrap>
          {before === null ? null : <p className="pb-note">{before}</p>}
        </>
      )}
    </Card>
  );
}
