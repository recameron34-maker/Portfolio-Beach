import { Button, Input, Label } from '@fluentui/react-components';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { isCalendarDate } from '@pb/calc';
import {
  HOLDINGS_NOT_CHECKED_WORDS,
  HOLDINGS_TIE_WORDS,
  holdingsCurrency,
  holdingsFigureText,
  holdingsRefusal,
} from '@pb/validation';
import type {
  HoldingsCheck,
  HoldingsFieldTotal,
  HoldingsRead,
  HoldingsReadOutcome,
  HoldingsRuleEntry,
} from '@pb/validation';
import {
  CheckList,
  Field,
  Notice,
  NumCell,
  PageHeader,
  SectionHeader,
  TableWrap,
  Toolbar,
} from '../../components/ui.js';
import type { CheckRow } from '../../components/ui.js';
import {
  MISSING,
  formatDate,
  formatDateTime,
  formatExactIn,
  formatMoneyMIn,
  plural,
} from '../../lib/format.js';
import {
  HOLDINGS_PAGE_WORDS,
  UNREADABLE,
  holdingsFieldLabel,
  readHoldings,
  signInSentence,
  useHeldRead,
  useSignInState,
} from './holdings.js';
import type { HoldingsSignIn, TeamHoldingsEnvironment } from './holdings.js';
import { TemplateView } from './TemplateView.js';
import './holdings.css';

/*
 * The Team holdings page (decision 0034, Option A, slice A5): pick a date, and the rows of the
 * one source the configuration names are read in this browser under the reader's own Microsoft
 * sign-in, checked row by row and totalled per currency. A missing value shows the placeholder,
 * with the finding that says why beside it; a total that cannot be worked out says so. The rows
 * live in this page's state alone (holdings.ts, useHeldRead) and nothing is saved, sent or
 * logged. There is no export, stage, approve or AI command here, by design.
 */

export function TeamHoldingsPage({
  environment,
  notice,
}: {
  environment: TeamHoldingsEnvironment;
  /** A line under the title from the build that shows the page (the portal's made-up source says what it is). */
  notice?: string | undefined;
}): ReactNode {
  const source = environment.config.source;
  return (
    <>
      <PageHeader
        title="Team holdings"
        meta="Read in this browser, under your own Microsoft sign-in"
        testId="team-holdings"
      />
      {notice === undefined ? null : (
        <Notice tone="watch" testId="team-holdings-made-up">
          {notice}
        </Notice>
      )}
      <SignInBar signIn={environment.signIn} />
      <Notice testId="team-holdings-nothing-saved">{HOLDINGS_PAGE_WORDS.nothingSaved}</Notice>
      <Notice testId="team-holdings-checked-against">{HOLDINGS_PAGE_WORDS.checkedAgainst}</Notice>
      {source.connection === 'team_workbooks' && source.template === null ? (
        <Notice tone="watch">{holdingsRefusal('no_template').sentence}</Notice>
      ) : (
        <HoldingsReader environment={environment} />
      )}
      {source.connection === 'team_workbooks' ? (
        <TemplateView environment={environment} source={source} />
      ) : null}
    </>
  );
}

function SignInBar({ signIn }: { signIn: HoldingsSignIn }): ReactNode {
  const state = useSignInState(signIn);
  return (
    <Toolbar className="pb-holdings-sign-in">
      <p data-testid="team-holdings-sign-in">{signInSentence(state)}</p>
      {state.status === 'signed_in' ? (
        <Button size="small" onClick={() => void signIn.signOut()}>
          Sign out of Microsoft
        </Button>
      ) : (
        <Button size="small" appearance="primary" onClick={() => void signIn.signIn()}>
          Sign in with Microsoft
        </Button>
      )}
    </Toolbar>
  );
}

function HoldingsReader({ environment }: { environment: TeamHoldingsEnvironment }): ReactNode {
  const dateId = useId();
  const [asOf, setAsOf] = useState('');
  const { held, busy, run, clear } = useHeldRead<HoldingsReadOutcome>(environment.signIn);
  const signedIn = useSignInState(environment.signIn).status === 'signed_in';
  const read = (): void => {
    run((signal) => readHoldings(environment, asOf, signal), UNREADABLE);
  };
  return (
    <section aria-label="Rows" className="pb-card">
      <SectionHeader>Rows</SectionHeader>
      <Toolbar>
        <Field>
          <Label htmlFor={dateId}>As of</Label>
          <Input
            id={dateId}
            type="date"
            value={asOf}
            onChange={(_e, d) => {
              // Another date clears what was read for the last one.
              clear();
              setAsOf(d.value);
            }}
          />
        </Field>
        <Button
          size="small"
          appearance="primary"
          disabled={!signedIn || busy || !isCalendarDate(asOf)}
          onClick={read}
        >
          Read
        </Button>
      </Toolbar>
      <div role="status" data-testid="team-holdings-status">
        {busy ? <p className="pb-meta">Reading the source.</p> : null}
        {held?.ok === false ? <Notice tone="bad">{held.refusal.sentence}</Notice> : null}
        {held?.ok === true ? <p className="pb-meta">{readLine(held.read)}</p> : null}
      </div>
      {held?.ok === true ? <ReadView read={held.read} /> : null}
    </section>
  );
}

/** What was read and when: the file and its last change, or the table's pages. */
function readLine(read: HoldingsRead): string {
  const rows = plural(read.check.rows.length, 'row');
  const when = formatDateTime(read.readAt);
  if (read.source.connection === 'team_tables')
    return `${rows} as of ${formatDate(read.asOf)}, read ${when} from the table in ${plural(read.source.pages, 'page')}.`;
  const file = read.source.name ?? 'the workbook';
  const changed =
    read.source.modifiedAt === null
      ? ''
      : `, last changed ${formatDateTime(read.source.modifiedAt)}`;
  return `${rows} as of ${formatDate(read.asOf)}, read ${when} from ${file}${changed}.`;
}

/** A money figure of a row in $M in the row's currency, or the placeholder when it is blank or not a plain number. */
function figure(value: string | null, currency: string | null): string {
  return formatMoneyMIn(holdingsFigureText(value), currency ?? '').trim();
}

function ReadView({ read }: { read: HoldingsRead }): ReactNode {
  const check = read.check;
  return (
    <>
      <TableWrap label="Rows read">
        <table className="pb-table" aria-label="Rows read" data-testid="team-holdings-rows">
          <thead>
            <tr>
              <th scope="col" className="num">
                Row
              </th>
              <th scope="col">{holdingsFieldLabel('investmentNumber')}</th>
              <th scope="col">{holdingsFieldLabel('companyName')}</th>
              <th scope="col">{holdingsFieldLabel('vehicle')}</th>
              <th scope="col">{holdingsFieldLabel('currency')}</th>
              <th scope="col" className="num">
                {holdingsFieldLabel('cost')}
              </th>
              <th scope="col" className="num">
                {holdingsFieldLabel('fairValue')}
              </th>
              <th scope="col">{holdingsFieldLabel('periodEnd')}</th>
              <th scope="col">Findings</th>
            </tr>
          </thead>
          <tbody>
            {check.rows.map(({ row, findings }) => {
              const currency = holdingsCurrency(row);
              return (
                <tr key={row.rowNo}>
                  <NumCell>{String(row.rowNo)}</NumCell>
                  <td>{row.investmentNumber ?? MISSING}</td>
                  <td>{row.companyName ?? MISSING}</td>
                  <td>{row.vehicle ?? MISSING}</td>
                  <td>{row.currency ?? MISSING}</td>
                  <NumCell>{figure(row.cost, currency)}</NumCell>
                  <NumCell>{figure(row.fairValue, currency)}</NumCell>
                  <td className="pb-nowrap">
                    {isCalendarDate(row.periodEnd ?? '')
                      ? formatDate(row.periodEnd)
                      : (row.periodEnd ?? MISSING)}
                  </td>
                  <td>
                    {findings.length === 0
                      ? 'None'
                      : findings.map((found, i) => <p key={i}>{found.message}</p>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      <Totals check={check} />
      <SectionHeader>Rules</SectionHeader>
      <CheckList
        label="Rules"
        testId="team-holdings-rules"
        rows={[
          ...check.checked.map((rule) => ruleLine(check, rule)),
          ...check.notChecked.map((rule) => ({
            check: rule.title,
            result: HOLDINGS_NOT_CHECKED_WORDS,
          })),
        ]}
      />
    </>
  );
}

/**
 * A rule the read ran, and what it came to: its findings, or "Passed". A rule of the tie-out that
 * found nothing passed only as far as a total was there to compare with: where the source holds
 * no total of its own (as no table does) it reads as the totals table does, "not tied to a total";
 * and the rows' tie to the totals says how many totals it compared when it compared only some.
 */
function ruleLine(check: HoldingsCheck, rule: HoldingsRuleEntry): CheckRow {
  const found =
    check.rows.reduce((n, r) => n + r.findings.filter((f) => f.ruleId === rule.id).length, 0) +
    check.fileFindings.filter((f) => f.ruleId === rule.id).length;
  const line = (result: string, tone?: 'good' | 'watch'): CheckRow => ({
    check: rule.title,
    tone,
    result,
  });
  if (found > 0) return line(plural(found, 'finding'), 'watch');
  if (rule.category !== 'totals_tie') return line('Passed', 'good');
  const ties = check.totals.flatMap((total) => [total.cost.tie, total.fairValue.tie]);
  if (ties.every((tie) => tie === 'no_total')) return line(HOLDINGS_TIE_WORDS.no_total);
  if (rule.id !== 'TH-TIE-01') return line('Passed', 'good');
  const tied = ties.filter((tie) => tie === 'tied').length;
  if (tied === ties.length) return line('Passed', 'good');
  if (tied === 0) return line(HOLDINGS_TIE_WORDS.not_compared);
  return line(`Passed for ${tied} of ${plural(ties.length, 'total')}`, 'good');
}

function Totals({ check }: { check: HoldingsCheck }): ReactNode {
  const line = (currency: string, label: string, total: HoldingsFieldTotal): ReactNode => (
    <tr key={`${currency} ${label}`}>
      <td>{currency}</td>
      <td>{label}</td>
      <td className="num">
        {total.sum === null ? 'Not calculable' : formatExactIn(total.sum, currency)}
      </td>
      <NumCell>{formatExactIn(total.controlTotal, currency)}</NumCell>
      <td>{HOLDINGS_TIE_WORDS[total.tie]}</td>
      <td className="num">
        {total.difference === null ? '' : formatExactIn(total.difference, currency)}
      </td>
    </tr>
  );
  return (
    <>
      <SectionHeader>Totals by currency</SectionHeader>
      {check.rowsWithoutCurrency > 0 ? (
        <Notice tone="watch">
          {`${plural(check.rowsWithoutCurrency, 'row')} without a currency code, so no total is calculable.`}
        </Notice>
      ) : null}
      {check.fileFindings.map((found, i) => (
        <Notice key={i} tone="watch">
          {found.message}
        </Notice>
      ))}
      <TableWrap label="Totals by currency">
        <table
          className="pb-table"
          aria-label="Totals by currency"
          data-testid="team-holdings-totals"
        >
          <thead>
            <tr>
              <th scope="col">Currency</th>
              <th scope="col">Figure</th>
              <th scope="col" className="num">
                Sum of the rows
              </th>
              <th scope="col" className="num">
                The source&apos;s total
              </th>
              <th scope="col">Tie-out</th>
              <th scope="col" className="num">
                Difference
              </th>
            </tr>
          </thead>
          <tbody>
            {check.totals.flatMap((total) => [
              line(total.currency, holdingsFieldLabel('cost'), total.cost),
              line(total.currency, holdingsFieldLabel('fairValue'), total.fairValue),
            ])}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}
