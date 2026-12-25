import type { ReactNode } from 'react';
import type { BookChoices, BookReading } from '@pb/contracts';
import { plural } from '../../lib/format.js';
import { AnswerChoice } from './AnswerButtons.js';
import { answersTo, saidAnswer } from './answers.js';
import { rowsText } from './book.js';
import type { NeedItem } from './book.js';
import { isExcept, sayExcept, sayFact } from './choices.js';
import { PickList } from './PickList.js';
import { Question } from './Question.js';
import './book.css';

const OPEN_HELD = 'openHeld';
/** The note on a holding that this answer opened (apps/api/src/book/unlisted.ts). */
const OPENED = 'opened_by_answer';

/**
 * Whether investments that payments, values and other figures name, and no list of holdings has,
 * are opened (decision 0041, D52): most often deals that were sold. Asked once for the file.
 */
export function OpenHeldQuestion({
  item,
  answered,
  reading,
  settled,
  choices,
  onSay,
}: {
  item: NeedItem;
  answered: boolean;
  reading: BookReading;
  settled: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const { about = [] } = item;
  const sheet = reading.sheets.find((one) => one.name === item.sheet);
  if (sheet === undefined) return null;
  const answer = saidAnswer(choices, item.sheet, OPEN_HELD);
  const rows = about.reduce((sum, one) => sum + one.count, 0);
  const opened = reading.rows.filter(({ findings }) =>
    findings.some(({ code }) => code === OPENED),
  ).length;
  const one = about.length === 1;
  return (
    <Question
      answered={answered}
      meta="Most often they were sold, so a list of what you hold today leaves them out."
      about={
        <PickList
          hint="Untick any that is not an investment of its own."
          isFixed={answer === 'no'}
          picks={about.flatMap((investment) => {
            const own = reading.sheets.find(({ name }) => name === investment.sheet);
            if (own === undefined) return [];
            return [
              {
                key: `${investment.sheet}|${investment.row}`,
                words: (
                  <>
                    {investment.name} <span className="pb-meta">{rowsText(investment.count)}</span>
                    {investment.doubt === undefined ? null : (
                      <span className="pb-meta"> {investment.doubt}</span>
                    )}
                  </>
                ),
                isApart: isExcept(choices, own.name, OPEN_HELD, investment.row),
                onApart: (isApart: boolean) =>
                  onSay((c) => sayExcept(c, own, OPEN_HELD, investment.row, isApart)),
              },
            ];
          })}
        />
      }
      answer={
        <>
          <AnswerChoice
            label={item.label}
            answers={answersTo(OPEN_HELD) ?? []}
            given={answer}
            onAnswer={(value) => onSay((c) => sayFact(c, sheet, OPEN_HELD, value))}
          />
          {settled && answered ? (
            <p className="pb-meta" aria-live="polite">
              {answer === 'yes'
                ? `${plural(opened, 'investment')} ${opened === 1 ? 'is' : 'are'} opened with ${opened === 1 ? 'its' : 'their'} rows, among the rows below.`
                : `${rowsText(rows)} ${rows === 1 ? 'waits' : 'wait'} until ${one ? 'it is' : 'they are'} on record, or can be left out.`}
            </p>
          ) : null}
        </>
      }
    >
      <strong>
        {plural(about.length, 'investment')} {one ? 'has' : 'have'} payments or values in this file,
        and no list of holdings has {one ? 'it' : 'them'}.
      </strong>{' '}
      {rowsText(rows)} {rows === 1 ? 'is' : 'are'} about {one ? 'it' : 'them'}.
    </Question>
  );
}
