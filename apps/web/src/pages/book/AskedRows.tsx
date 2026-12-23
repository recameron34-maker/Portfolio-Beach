import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { Checkbox } from '@fluentui/react-components';
import type { BookChoices, BookReading, BookRow, BookSheet } from '@pb/contracts';
import { D } from '@pb/calc';
import { bookField } from '@pb/validation';
import type { TotalsQuestion } from './answers.js';
import { count, currencyOf, paymentsText, valueText } from './book.js';
import type { NeedItem } from './book.js';
import { isExcept, sayExcept } from './choices.js';
import { givenBy, rowsAbout } from './settle.js';
import './book.css';

/*
 * The questions about the totals of a sheet (decision 0041, D23): the rows each is about, so that
 * a person sees what a yes would say of every one of them, and what came of the answer.
 */

/** A figure or a date of a row in words, or null where it gives none. */
function textOf(row: BookRow, key: string): string | null {
  const value = row.values[key] ?? null;
  const field = bookField(row.kind, key);
  return value === null || field === undefined ? null : valueText(field, value, currencyOf(row));
}

const paidIn = (row: BookRow): string => textOf(row, 'paidIn') ?? textOf(row, 'cost') ?? '';

/** What a yes would say of a row, in its own figures. */
const FACTS: Readonly<Record<TotalsQuestion, (row: BookRow) => string[]>> = {
  paidOnce: (row) => {
    const on = textOf(row, 'entryDate') ?? 'the investment date on record';
    const back = D(row.values.distributions ?? '0').gt(0) ? textOf(row, 'distributions') : null;
    return [`${paidIn(row)} on ${on}`, ...(back === null ? [] : [`${back} received to date`])];
  },
  noneReceived: (row) => {
    const by = textOf(row, 'asOf');
    return [`${paidIn(row)} paid in${by === null ? '' : ` by ${by}`}`];
  },
  sameNotice: (row) => {
    const due = textOf(row, 'dueDate');
    return [textOf(row, 'amount') ?? '', ...(due === null ? [] : [`due ${due}`])];
  },
};

const WORDS: Readonly<
  Record<
    TotalsQuestion,
    {
      hint: string;
      yes: (n: number) => string;
      /** What is left of the rows a yes does not hold for, after "It stays" or "They stay". */
      without: (its: 'its' | 'their') => string;
    }
  >
> = {
  paidOnce: {
    hint: 'Untick any that was paid in more than once.',
    yes: (n) =>
      n === 0
        ? 'No payment is made from it.'
        : `${paymentsText(n)} ${n === 1 ? 'is' : 'are'} made from it, among the rows below.`,
    without: (its) => `without an IRR until ${its} payments are on record`,
  },
  noneReceived: {
    hint: 'Untick any that has paid something out.',
    yes: (n) =>
      n === 0
        ? 'Nothing is read from it.'
        : `${count(n)} ${n === 1 ? 'is' : 'are'} read with nothing received.`,
    without: (its) => `without a multiple until ${its} distributions are on record`,
  },
  sameNotice: {
    hint: 'Untick any that is another notice.',
    yes: (n) =>
      n === 0
        ? 'No notice on record is corrected.'
        : `${n === 1 ? 'The notice' : `${count(n)} notices`} on record ${n === 1 ? 'is' : 'are'} corrected: the rows below say what changes.`,
    without: (its) =>
      its === 'its'
        ? 'a notice of its own, beside the one on record'
        : 'notices of their own, beside the ones on record',
  },
};

/** Rows shown at first: enough to know them by, and few enough to answer without scrolling. */
const FIRST_ROWS = 5;

interface About {
  question: TotalsQuestion;
  item: NeedItem;
  reading: BookReading;
  answer: string | null;
}

/** The rows a question is about. Those the answer does not hold for are unticked. */
export function AskedRows({
  question,
  item,
  sheet,
  reading,
  answer,
  choices,
  onSay,
}: About & {
  sheet: BookSheet;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const [all, setAll] = useState(false);
  const rows = rowsAbout(question, item, reading.rows);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  const isApart = ({ row }: BookRow): boolean => isExcept(choices, sheet.name, question, row);
  // With one row there is nothing to pick from, unless it was left out and can be taken back in.
  const fixed = answer === 'no' || (rows.length === 1 && !rows.some(isApart));
  return (
    <div className="pb-book-asked">
      {fixed || rows.length === 1 ? null : <span className="pb-meta">{WORDS[question].hint}</span>}
      <ul aria-label="What it is asked about">
        {shown.map((row) => {
          const facts = FACTS[question](row);
          const words = (
            <>
              {row.title}
              {facts.map((fact, i) => (
                <Fragment key={fact}>
                  {' '}
                  <span className="pb-meta pb-nowrap">
                    {fact}
                    {i < facts.length - 1 ? ',' : null}
                  </span>
                </Fragment>
              ))}
            </>
          );
          return (
            <li key={row.row}>
              {fixed ? (
                words
              ) : (
                <Checkbox
                  label={words}
                  checked={!isApart(row)}
                  onChange={(_e, { checked }) =>
                    onSay((c) => sayExcept(c, sheet, question, row.row, checked !== true))
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < rows.length ? (
        <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
          Show all {count(rows.length)}
        </button>
      ) : null}
    </div>
  );
}

/** What came of an answer, once the file is read with it. */
export function AnswerGave({
  question,
  item,
  reading,
  answer,
  onShow,
}: About & { onShow: () => void }): ReactNode {
  if (answer === null) return null;
  const { yes, without } = WORDS[question];
  const given = givenBy(question, item.sheet, reading.rows);
  const about = rowsAbout(question, item, reading.rows).length;
  const others = about - given.length;
  const rest = given.length === 0 ? ['It', 'They'] : ['The other', 'The others'];
  return (
    <p className="pb-meta" aria-live="polite">
      {answer === 'yes' ? (
        <>
          {yes(given.length)}
          {others === 1 ? ` ${rest[0]} stays ${without('its')}.` : null}
          {others > 1 ? ` ${rest[1]} stay ${without('their')}.` : null}
          {question === 'paidOnce' && given.length > 0 ? (
            <>
              {' '}
              <button type="button" className="pb-btn-quiet" onClick={onShow}>
                Show {given.length === 1 ? 'it' : 'them'}
              </button>
            </>
          ) : null}
        </>
      ) : about === 1 ? (
        `It stays ${without('its')}. Once it is added, this is not asked about it again.`
      ) : (
        `They stay ${without('their')}. Once they are added, this is not asked about them again.`
      )}
    </p>
  );
}
