import { Button, Input, Label } from '@fluentui/react-components';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { isCalendarDate } from '@pb/calc';
import { HOLDINGS_PROBE_RECORDS } from '@pb/contracts';
import {
  HOLDINGS_NOT_CHECKED_WORDS,
  HOLDINGS_PROBE_WORDS,
  HOLDINGS_TIE_WORDS,
  holdingsCurrency,
  holdingsFigureText,
  holdingsFullAmount,
  holdingsRefusal,
} from '@pb/validation';
import type {
  HoldingsCheck,
  HoldingsFigureUnit,
  HoldingsProbe,
  HoldingsFieldTotal,
  HoldingsRead,
  HoldingsReadOutcome,
  HoldingsRuleEntry,
} from '@pb/validation';
import {
  CheckList,
  EmptyLine,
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
  HOLDINGS_UNIT_WORDS,
  UNREADABLE,
  holdingsFieldLabel,
  probeHoldings,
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
 * logged. There is no export, stage, approve or AI command here, by design. The reader can check
 * the connection (slice A8): the outcome is shown in a sentence, with a word of a closed list
 * beside it for IT, whose runbook reads the same word; nothing of it is kept or sent.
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
      <ConnectionCheck environment={environment} />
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

/** The tone of a check's sentence, by what it is in the registry's terms. */
const PROBE_TONE = { passed: 'good', skipped: 'watch', failed: 'bad' } as const;

/** A check as the page holds it: what it found, when, and the sign-in it was made under. */
interface HeldCheck extends HoldingsProbe {
  under: ReturnType<HoldingsSignIn['state']>;
}

/**
 * The page's check of its connection, run only when the reader asks. Its outcome is held like a
 * read (useHeldRead), so signing out, leaving the page or checking again drops it, and it is shown
 * only while the sign-in stands as it did when the check ended: a check speaks of that sign-in.
 */
function ConnectionCheck({ environment }: { environment: TeamHoldingsEnvironment }): ReactNode {
  const signIn = environment.signIn;
  const state = useSignInState(signIn);
  const { held, busy, run } = useHeldRead<HeldCheck>(signIn);
  const connection = environment.config.source.connection;
  const check = (): void => {
    run(
      async (signal) => {
        const outcome = await probeHoldings(environment, signal);
        return { outcome, checkedAt: environment.now(), under: signIn.state() };
      },
      { outcome: 'unexpected', checkedAt: environment.now(), under: signIn.state() },
    );
  };
  const shown = held !== null && held.under === state ? held : null;
  return (
    <section aria-label="Connection">
      <Toolbar>
        <Button size="small" disabled={busy} onClick={check}>
          Check the connection
        </Button>
      </Toolbar>
      <div role="status" data-testid="team-holdings-probe">
        {busy ? <p className="pb-meta">Checking the connection.</p> : null}
        {shown === null ? null : (
          <>
            <Notice tone={PROBE_TONE[HOLDINGS_PROBE_RECORDS[shown.outcome].outcome]}>
              {HOLDINGS_PROBE_WORDS[shown.outcome]}
            </Notice>
            <p className="pb-meta" data-testid="team-holdings-probe-reference">
              {`Checked ${formatDateTime(shown.checkedAt)}. Reference for IT: ${connection} ${shown.outcome}.`}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function HoldingsReader({ environment }: { environment: TeamHoldingsEnvironment }): ReactNode {
  const dateId = useId();
  const [asOf, setAsOf] = useState('');
  const { held, busy, run, clear } = useHeldRead<HoldingsReadOutcome>(environment.signIn);
  const signedIn = useSignInState(environment.signIn).status === 'signed_in';
  const unit = environment.config.source.layout.export.figuresIn;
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
        {held?.ok === true ? (
          <p className="pb-meta">{`${readLine(held.read)} ${HOLDINGS_UNIT_WORDS[unit]}`}</p>
        ) : null}
      </div>
      {held?.ok === true ? <ReadView read={held.read} unit={unit} /> : null}
    </section>
  );
}

/**
 * What was read and when: the file and its last change, or the table's pages. The rows are given
 * the date read only when every one of them is as of it; otherwise the line says how many are not
 * (a workbook holds the rows it holds, whatever date is picked).
 */
function readLine(read: HoldingsRead): string {
  const count = read.check.rows.length;
  const date = formatDate(read.asOf);
  const offDate = read.check.rows.filter(({ row }) => row.periodEnd !== read.asOf).length;
  const rows =
    count === 0
      ? `No row as of ${date}`
      : `${plural(count, 'row')} ${offDate === 0 ? 'as of' : 'for'} ${date}`;
  const notOfDate =
    offDate === 0
      ? ''
      : offDate === count
        ? count === 1
          ? ' It is not as of that date.'
          : ' None of them is as of that date.'
        : ` ${offDate} of them ${offDate === 1 ? 'is' : 'are'} not as of that date.`;
  const when = formatDateTime(read.readAt);
  if (read.source.connection === 'team_tables')
    return `${rows}, read ${when} from the table in ${plural(read.source.pages, 'page')}.${notOfDate}`;
  const file = read.source.name ?? 'the workbook';
  const changed =
    read.source.modifiedAt === null
      ? ''
      : `, last changed ${formatDateTime(read.source.modifiedAt)}`;
  return `${rows}, read ${when} from ${file}${changed}.${notOfDate}`;
}

/**
 * A money figure of a row in $M in the row's currency, as a full amount whatever unit the source
 * writes it in, or the placeholder when it is blank or not a plain number.
 */
function figure(value: string | null, currency: string | null, unit: HoldingsFigureUnit): string {
  return formatMoneyMIn(holdingsFullAmount(holdingsFigureText(value), unit), currency ?? '').trim();
}

function ReadView({ read, unit }: { read: HoldingsRead; unit: HoldingsFigureUnit }): ReactNode {
  const check = read.check;
  return (
    <>
      {check.rows.length === 0 ? (
        <EmptyLine
          title="No row was read"
          detail={`The source holds no row as of ${formatDate(read.asOf)}.`}
          testId="team-holdings-no-rows"
        />
      ) : (
        <RowsTable check={check} unit={unit} />
      )}
      <Totals check={check} unit={unit} />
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

function RowsTable({ check, unit }: { check: HoldingsCheck; unit: HoldingsFigureUnit }): ReactNode {
  return (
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
                <NumCell>{figure(row.cost, currency, unit)}</NumCell>
                <NumCell>{figure(row.fairValue, currency, unit)}</NumCell>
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
  if (rule.category !== 'totals_tie')
    return check.rows.length === 0 ? line(HOLDINGS_PAGE_WORDS.noRowsRule) : line('Passed', 'good');
  const ties = check.totals.flatMap((total) => [total.cost.tie, total.fairValue.tie]);
  if (ties.every((tie) => tie === 'no_total')) return line(HOLDINGS_TIE_WORDS.no_total);
  if (rule.id !== 'TH-TIE-01') return line('Passed', 'good');
  const tied = ties.filter((tie) => tie === 'tied').length;
  if (tied === ties.length) return line('Passed', 'good');
  if (tied === 0) return line(HOLDINGS_TIE_WORDS.not_compared);
  return line(`Passed for ${tied} of ${plural(ties.length, 'total')}`, 'good');
}

function Totals({ check, unit }: { check: HoldingsCheck; unit: HoldingsFigureUnit }): ReactNode {
  /** A sum, a total or a difference as a full amount, every digit shown. */
  const exact = (value: string | null, currency: string): string =>
    formatExactIn(holdingsFullAmount(value, unit), currency);
  /** A tie leaves an exact zero; a total not compared, or none, has no difference to show. */
  const difference = (total: HoldingsFieldTotal, currency: string): string =>
    total.tie === 'tied' ? exact('0', currency) : exact(total.difference, currency);
  const line = (currency: string, label: string, total: HoldingsFieldTotal): ReactNode => (
    <tr key={`${currency} ${label}`}>
      <td>{currency}</td>
      <td>{label}</td>
      <td className="num">{total.sum === null ? 'Not calculable' : exact(total.sum, currency)}</td>
      <NumCell>{exact(total.controlTotal, currency)}</NumCell>
      <td>{HOLDINGS_TIE_WORDS[total.tie]}</td>
      <NumCell>{difference(total, currency)}</NumCell>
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
      {check.totals.length === 0 ? (
        <EmptyLine
          title="No total"
          detail={
            check.rows.length === 0
              ? 'No row was read, and the source holds no total of its own for the date.'
              : 'No row read carries a currency code.'
          }
          testId="team-holdings-no-totals"
        />
      ) : (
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
      )}
    </>
  );
}
