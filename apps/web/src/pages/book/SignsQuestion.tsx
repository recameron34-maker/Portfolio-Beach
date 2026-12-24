import type { ReactNode } from 'react';
import type { BookChoices, BookReading, BookRow } from '@pb/contracts';
import { AnswerChoice } from './AnswerButtons.js';
import { answersTo, isAboutSigns, saidAnswer } from './answers.js';
import { RowInFacts } from './AskedRows.js';
import { count, paymentsText } from './book.js';
import type { NeedItem } from './book.js';
import { isExcept, sayExcept, sayFact } from './choices.js';
import { PickList } from './PickList.js';
import { Question } from './Question.js';
import { textOf } from './settle.js';
import './book.css';

/** The amount whose sign is the odd one, or that an answer has read since, and its day. */
function factsOf(row: BookRow): string[] {
  const field = row.findings.find(({ code }) => code === 'sign_differs' || code === 'read_as_said');
  const amount = textOf(row, field?.field ?? 'amount');
  const day = textOf(row, 'date');
  return [...(amount === null ? [] : [amount]), ...(day === null ? [] : [`on ${day}`])];
}

/**
 * What payments are whose sign is the other one than the rest of their sheet has (decision 0041,
 * D52): asked once for all of them, and unticked for one that is something else.
 */
export function SignsQuestion({
  item,
  answered,
  reading,
  sheetNamed,
  settled,
  choices,
  onSay,
}: {
  item: NeedItem;
  answered: boolean;
  reading: BookReading;
  sheetNamed: boolean;
  settled: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const question = item.field;
  const sheet = reading.sheets.find((one) => one.name === item.sheet);
  if (!isAboutSigns(question) || sheet === undefined) return null;
  const about = new Set(item.rows);
  const rows = reading.rows.filter((row) => row.sheet === item.sheet && about.has(row.row));
  const isApart = ({ row }: BookRow): boolean => isExcept(choices, sheet.name, question, row);
  const read = rows.filter((row) => !isApart(row)).length;
  return (
    <Question
      answered={answered}
      meta={sheetNamed ? sheet.name : undefined}
      about={
        <PickList
          hint="Untick any that is something else."
          isFixed={false}
          picks={rows.map((row) => ({
            key: `${row.row}`,
            words: <RowInFacts row={row} facts={factsOf(row)} />,
            isApart: isApart(row),
            onApart: (apart) => onSay((c) => sayExcept(c, sheet, question, row.row, apart)),
          }))}
        />
      }
      answer={
        <>
          <AnswerChoice
            label={item.label}
            answers={answersTo(question) ?? []}
            given={saidAnswer(choices, item.sheet, question)}
            onAnswer={(value) => onSay((c) => sayFact(c, sheet, question, value))}
          />
          {settled && answered ? (
            <p className="pb-meta" aria-live="polite">
              {paymentsText(read)} {read === 1 ? 'is' : 'are'} read that way
              {read < rows.length ? `, and ${count(rows.length - read)} left to settle` : null}.
            </p>
          ) : null}
        </>
      }
    >
      <strong>{item.reason}</strong>
    </Question>
  );
}
