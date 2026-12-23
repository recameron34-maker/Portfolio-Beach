import { useState } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Field as FluentField, Input } from '@fluentui/react-components';
import { capitalStructureQuery } from '@pb/contracts';
import type { CapitalStructure, SecurityHolding } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { LineChart } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Card,
  Notice,
  ReasonCell,
  RowsSkeleton,
  SectionHeader,
  StatTile,
  Subhead,
} from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { formatDate, formatPerShare } from '../../lib/format.js';
import { balanceTiles } from '../../lib/tiles.js';
import { useActionLog } from '../../lib/workflow.js';
import { asTyped, readTyped } from '../book/form-values.js';
import { EditRecordButton, RecordResult } from '../book/RecordButton.js';
import { saleQuery } from './api.js';
import type { SaleAsked } from './api.js';
import {
  changeRows,
  multipleOf,
  needsOf,
  NOT_PAID,
  payoffLine,
  rightsWords,
  saleRows,
  startWords,
  stopsSale,
} from './sale.js';
import type { ChangingRight } from './sale.js';
import { changesFile, saleFile } from './securities-files.js';
import { isSomething } from './terms.js';
import { WholeCompanyButton } from './WholeCompany.js';
import { expiredWords, notBegunWords, wordNeeded } from './words.js';

type Classes = readonly SecurityHolding[];
type OnSaid = (tone: 'good' | 'bad', words: string) => void;

const TITLE = 'What we would receive in a sale';
const AMOUNT = { type: 'amount' } as const;
const SAME_SPLIT = 'The split is the same at every equity value.';

/** The rights that change who is paid what: a sale is worked out without them only when asked. */
function RightsList({
  rights,
  investmentNumber,
  onSaid,
}: {
  rights: readonly ChangingRight[];
  investmentNumber: string;
  onSaid: OnSaid;
}): ReactNode {
  return (
    <ul className="pb-item-list" aria-label="Rights that change who is paid what">
      {rights.map((right) => (
        <li key={right.id} className="pb-sec-need">
          <span>
            <strong>{right.name}</strong>: {right.summary}
            {right.isSaid ? null : (
              <span className="pb-cell-sub">
                Nobody has said whether it changes who is paid what, so it is read as one that does.
              </span>
            )}
          </span>
          {right.isSaid ? null : (
            <EditRecordButton
              kind="security_right"
              id={right.id}
              name={investmentNumber}
              beginAt="affectsWaterfall"
              words="Say it"
              label={`Say whether this right of ${right.name} changes who is paid what`}
              quiet
              onSaid={onSaid}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/** What stands in the way of a sale being worked out, each with what closes it. */
function WhatIsMissing({
  answer,
  classes,
  investmentNumber,
  maySay,
  onAlone,
  onSaid,
}: {
  answer: CapitalStructure;
  classes: Classes;
  investmentNumber: string;
  maySay: boolean;
  /** Works it out on the terms alone, without the rights that change them. */
  onAlone: () => void;
  onSaid: OnSaid;
}): ReactNode {
  const needs = needsOf(answer, classes);
  const stops = stopsSale(answer, classes);
  const rights = answer.rights.leftOut ? [] : rightsWords(answer.rights.changing, classes);
  return (
    <div data-testid="sale-missing">
      <p>
        {needs.length > 0 || !answer.company.complete
          ? 'To work this out, the record still needs:'
          : 'This cannot be worked out from the terms alone:'}
      </p>
      <ul className="pb-item-list" aria-label="What a sale still needs">
        {needs.map((need) => (
          <li key={need.classId} className="pb-sec-need">
            <span>
              <strong>{need.name}</strong>: {need.gaps}
            </span>
            <EditRecordButton
              kind="security"
              id={need.versionId}
              name={investmentNumber}
              beginAt={need.beginAt}
              words="Add it"
              label={`Add what a sale needs of ${need.name}`}
              quiet
              onSaid={onSaid}
            />
          </li>
        ))}
        {answer.company.complete ? null : (
          <li className="pb-sec-need">
            <span>{wordNeeded(answer.company, classes)}</span>
            {maySay ? (
              <WholeCompanyButton
                investmentId={answer.investmentId}
                company={answer.company}
                classes={classes}
                onSaid={onSaid}
              />
            ) : null}
          </li>
        )}
        {stops === null ? null : <li>{stops}</li>}
      </ul>
      {rights.length === 0 ? null : (
        <>
          <p className="pb-sec-between">
            {rights.length === 1 ? 'This right changes' : 'These rights change'} who is paid what,
            in a way that is not worked out here:
          </p>
          <RightsList rights={rights} investmentNumber={investmentNumber} onSaid={onSaid} />
          <Button appearance="secondary" onClick={onAlone}>
            Work it out on the terms alone
          </Button>
        </>
      )}
    </div>
  );
}

/** Who is paid what at the value asked for: our figures first, then class by class. */
function SaleFigures({
  answer,
  classes,
  busy,
}: {
  answer: CapitalStructure;
  classes: Classes;
  busy: boolean;
}): ReactNode {
  const { money, words, cell } = useAmounts();
  const { sale } = answer;
  const waterfall = sale.waterfall;
  if (waterfall === null) return null;
  const rows = saleRows(answer, classes);
  const multiple = multipleOf(sale);
  const value = money(sale.value);
  const ours = money(waterfall.ourPayout);
  const unknown =
    waterfall.oursReason === null
      ? undefined
      : 'Our share of the vehicle that holds them is not on record';
  const name = `A sale at ${value}, class by class`;
  return (
    <div className="pb-sec-sale" aria-busy={busy || undefined}>
      <p role="status" className="pb-visually-hidden">
        In a sale at {value} on {formatDate(answer.asOf)} we receive {ours}.
      </p>
      <div
        ref={balanceTiles}
        className="pb-tiles pb-deal-tiles pb-deal-aligned"
        data-testid="sale-tiles"
      >
        <StatTile
          label="We receive"
          value={ours}
          hint={unknown ?? `Of ${value} for the whole of the equity`}
        />
        <StatTile
          label="We paid"
          value={money(sale.cost)}
          hint={sale.cost === null ? NOT_PAID : 'For what we hold'}
        />
        <StatTile label="Multiple" value={multiple.value} hint={multiple.hint} />
        <StatTile
          label="A share of common is paid"
          value={words(formatPerShare(waterfall.price))}
          hint={
            answer.stack.some(({ role }) => role === 'claim')
              ? 'Once the claims ahead of it are met'
              : 'No class is paid before it'
          }
        />
      </div>
      <TableWrap label={name} file={saleFile(answer, classes, words)}>
        <table className="pb-table pb-deal-totals" aria-label={name}>
          <thead>
            <tr>
              <th scope="col">Class</th>
              {['In all', 'Ours', 'Paid first', 'Of the rest', 'Per share'].map((head) => (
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
                  {row.note === undefined ? null : <span className="pb-cell-sub">{row.note}</span>}
                </th>
                <ReasonCell text={words(row.payout)} />
                <ReasonCell text={words(row.ours)} why={unknown} />
                <ReasonCell text={words(row.first)} />
                <ReasonCell text={words(row.rest)} />
                <ReasonCell {...cell(row.each)} />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All classes</th>
              <ReasonCell text={value} />
              <ReasonCell text={ours} why={unknown} />
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </TableWrap>
    </div>
  );
}

/** What we receive at every equity value: the line, and the values at which it bends. */
function Payoff({ answer, classes }: { answer: CapitalStructure; classes: Classes }): ReactNode {
  const { money, label, words, axis, unit } = useAmounts();
  const line = payoffLine(answer);
  const x = axis(line?.x ?? []);
  const rows = changeRows(answer, classes);
  const { ourPayout = null } = answer.sale.waterfall ?? {};
  const name = 'Where the split changes';
  const bends =
    rows.length === 0
      ? SAME_SPLIT
      : `The split changes at ${rows.length === 1 ? 'one value' : `${rows.length} values`}.`;
  return (
    <>
      {line === null || line.values.every((value) => value === null) ? null : (
        <LineChart
          title="What we receive at each equity value"
          subtitle={`In ${unit}, against the equity value of the company`}
          x={x}
          xLabel="Equity value"
          at={line.at}
          series={[{ name: 'What we receive', values: line.values }]}
          kind="money"
          format={label}
          summary={`What we receive from an equity value of ${words(line.x[0] ?? '')} to ${words(line.x[line.x.length - 1] ?? '')}. ${bends}`}
          marked={
            line.sale === null
              ? undefined
              : { index: line.sale, label: `${money(ourPayout)} in this sale` }
          }
          testId="sale-payoff"
        />
      )}
      {rows.length === 0 ? (
        <p className="pb-meta">{SAME_SPLIT}</p>
      ) : (
        <>
          <Subhead>{name}</Subhead>
          <TableWrap label={name} file={changesFile(answer, classes, words)}>
            <table className="pb-table pb-sec-changes-table" aria-label={name}>
              <thead>
                <tr>
                  <th scope="col">Equity value</th>
                  <th scope="col">What changes</th>
                  <th scope="col" className="num">
                    We receive
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.value} ${row.words}`}>
                    <th scope="row">{words(row.value)}</th>
                    <td>{words(row.words)}</td>
                    <ReasonCell text={words(row.ours)} />
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </>
      )}
    </>
  );
}

/**
 * What a sale of the company at a chosen equity value pays each class and us, by the terms on
 * record (docs/04, decision 0041 D21; docs/08 rules 15.7 and 15.8). It starts at a value the
 * record gives, and asks for nothing until it can be worked out: then it says what is missing.
 */
export function SaleCard({
  investmentId,
  investmentNumber,
  classes,
  doubts,
  maySay,
}: {
  investmentId: string;
  investmentNumber: string;
  classes: Classes;
  /** What of the record may make our part of a sale come out wrong, in words. */
  doubts: readonly string[];
  /** Whether the person signed in may say that the classes on record are all there are. */
  maySay: boolean;
}): ReactNode {
  const { sign, words } = useAmounts();
  const log = useActionLog();
  const [asked, setAsked] = useState<SaleAsked>({});
  const [value, setValue] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sale = useQuery({ ...saleQuery(investmentId, asked), placeholderData: keepPreviousData });
  const answer = sale.data;
  const work = (): void => {
    const read = value === null ? { value: undefined } : readTyped(AMOUNT, value);
    if ('problem' in read) {
      setProblem(read.problem);
      return;
    }
    if (read.value === null) {
      setProblem('Type the equity value of the company, such as 50,000,000.');
      return;
    }
    if (!capitalStructureQuery.safeParse({ value: read.value }).success) {
      setProblem('This amount is too large.');
      return;
    }
    setProblem(null);
    setAsked({ ...asked, value: read.value, asOf: day === null || day === '' ? undefined : day });
  };
  const form = (
    <form
      className="pb-sec-ask"
      aria-label="The sale"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        work();
      }}
    >
      <FluentField
        label="Equity value of the company"
        {...(problem === null
          ? {}
          : { validationState: 'error' as const, validationMessage: problem })}
      >
        <Input
          value={value ?? asTyped(AMOUNT, answer?.sale.value ?? null)}
          onChange={(_e, data) => setValue(data.value)}
          contentBefore={sign}
          inputMode="decimal"
          autoComplete="off"
        />
      </FluentField>
      {previewMode ? null : (
        <FluentField label="Sold on">
          <Input
            type="date"
            value={day ?? answer?.asOf ?? ''}
            onChange={(_e, data) => setDay(data.value)}
          />
        </FluentField>
      )}
      <Button type="submit" appearance="secondary" disabledFocusable={sale.isFetching}>
        Work it out
      </Button>
    </form>
  );
  const from = answer === undefined ? null : startWords(answer);
  const start = from === null ? null : words(from);
  const body = ((): ReactNode => {
    if (sale.isPending) return <RowsSkeleton rows={4} label="Working out what a sale brings" />;
    if (answer === undefined)
      return (
        <>
          {form}
          <UnavailableState error={sale.error} subject="What a sale brings" inline />
        </>
      );
    if (answer.reason !== null)
      return (
        <WhatIsMissing
          answer={answer}
          classes={classes}
          investmentNumber={investmentNumber}
          maySay={maySay}
          onAlone={() => setAsked({ ...asked, withoutRights: true })}
          onSaid={log.record}
        />
      );
    return (
      <>
        {answer.rights.leftOut && answer.rights.changing.length > 0 ? (
          <div className="pb-sec-alone" data-testid="sale-alone">
            <Notice tone="watch">
              Worked out on the terms alone. What these rights change is left out:
            </Notice>
            <RightsList
              rights={rightsWords(answer.rights.changing, classes)}
              investmentNumber={investmentNumber}
              onSaid={log.record}
            />
            <Button
              appearance="subtle"
              size="small"
              onClick={() => setAsked({ ...asked, withoutRights: undefined })}
            >
              Count them again
            </Button>
          </div>
        ) : null}
        {form}
        {start === null ? null : <p className="pb-meta pb-sec-start">{start}</p>}
        {[...doubts, ...notBegunWords(answer.notBegun, classes, answer.asOf)].map((text) => (
          <Notice key={text} tone="watch">
            {words(text)}
          </Notice>
        ))}
        <SaleFigures answer={answer} classes={classes} busy={sale.isPlaceholderData} />
        {expiredWords(classes, answer.asOf).map((words) => (
          <p key={words} className="pb-meta">
            {words}
          </p>
        ))}
        <Payoff answer={answer} classes={classes} />
        <p className="pb-note">
          By the terms on record, before taxes, fees and what is held back in a sale.
          {classes.some(({ terms }) => isSomething(terms?.dividendRate))
            ? ` Unpaid dividends and interest run to ${formatDate(answer.asOf)}.`
            : null}
        </p>
      </>
    );
  })();
  return (
    <Card id="securities-sale" testId="securities-sale">
      <SectionHeader aside={answer === undefined ? undefined : `On ${formatDate(answer.asOf)}`}>
        {TITLE}
      </SectionHeader>
      <RecordResult log={log} />
      {body}
    </Card>
  );
}
