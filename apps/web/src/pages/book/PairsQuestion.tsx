import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { BookChoices, BookReading } from '@pb/contracts';
import { upperFirst } from '../../lib/format.js';
import { AnswerButtons } from './AnswerButtons.js';
import { count, partyWord, rowsText } from './book.js';
import type { NameItem } from './book.js';
import { useGoOn } from './go-on.js';
import { Question } from './Question.js';
import { otherOf, rowsNaming, saidPair, sayPair, waitForNames } from './settle.js';
import type { PairsNow } from './settle.js';
import './book.css';

/*
 * Names that are close to another one (decision 0041, D52). A file that writes some of its names
 * in two ways does so with many of them, for one reason: they are asked about together, with one
 * press for all of them and one for each.
 */

type Say = (next: (choices: BookChoices) => BookChoices) => void;

/** Whether a name is the one it is close to. */
export function PairAnswer({
  item,
  given,
  onSay,
}: {
  item: NameItem;
  given: 'same' | 'two' | null;
  onSay: Say;
}): ReactNode {
  return (
    <AnswerButtons
      label={`Whether ${item.name} is ${otherOf(item)}`}
      answers={[
        { value: 'same', words: 'The same' },
        { value: 'two', words: 'They are two' },
      ]}
      given={given ?? undefined}
      onAnswer={(value) => onSay((c) => sayPair(c, item, value === 'same'))}
    />
  );
}

/** Rows of which nobody can tell what they belong to before the names are answered. */
const waitWords = (rows: number): string =>
  `${rowsText(rows)} ${rows === 1 ? 'waits' : 'wait'} for this answer.`;

/** Names shown at first: enough to see what they have in common. */
const FIRST_NAMES = 5;

export function PairsQuestion({
  pairs,
  reading,
  choices,
  onSay,
}: PairsNow & { reading: BookReading; choices: BookChoices; onSay: Say }): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? pairs : pairs.slice(0, FIRST_NAMES);
  const list = useRef<HTMLUListElement>(null);
  const goOn = useGoOn(shown.length, (at) => list.current?.children[at]);
  const said = new Set(pairs.map(({ item }) => saidPair(choices, item)));
  const [given = null] = said.size === 1 ? said : [];
  const open = pairs.filter(({ answered }) => !answered).length;
  const waiting = waitForNames(reading).length;
  return (
    <Question
      answered={open === 0}
      meta={`${
        open === 0 || open === pairs.length
          ? 'One press answers for all of them. Change any of them below.'
          : `${count(open)} of them ${open === 1 ? 'is' : 'are'} open.`
      }${waiting === 0 ? '' : ` ${waitWords(waiting)}`}`}
      about={
        <div className="pb-book-asked">
          <ul ref={list} className="pb-book-pairs" aria-label="Names that are close">
            {shown.map(({ item, notTaken }) => (
              <li key={item.key}>
                <span>
                  <strong>{item.name}</strong> and <strong>{otherOf(item)}</strong>
                  <span className="pb-meta">
                    {' '}
                    {upperFirst(partyWord(item.party))}, in {rowsText(rowsNaming(reading, item))}
                    {notTaken === undefined ? null : `. ${notTaken}`}
                  </span>
                </span>
                <PairAnswer item={item} given={saidPair(choices, item)} onSay={onSay} />
              </li>
            ))}
          </ul>
          {shown.length < pairs.length ? (
            <button
              type="button"
              className="pb-btn-quiet"
              onClick={() => {
                goOn();
                setAll(true);
              }}
            >
              Show all {count(pairs.length)}
            </button>
          ) : null}
        </div>
      }
      answer={
        <AnswerButtons
          label="What all of these names are"
          answers={[
            { value: 'same', words: 'Each pair is one' },
            { value: 'two', words: 'All are different' },
          ]}
          given={given ?? undefined}
          onAnswer={(value) =>
            onSay((c) => pairs.reduce((now, { item }) => sayPair(now, item, value === 'same'), c))
          }
        />
      }
    >
      <strong>{count(pairs.length)} names are nearly the same as another one</strong> of this file
      or on record. Is each pair one name written in two ways?
    </Question>
  );
}
