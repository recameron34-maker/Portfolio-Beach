import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BookRow } from '@pb/contracts';
import { investmentsFor, recordLacked } from './about-paper.js';
import { AnswerChoice } from './AnswerButtons.js';
import { everyRecordQuery } from './api.js';
import { CouldNotLoad } from './CouldNotLoad.js';
import { RecordButton } from './RecordButton.js';
import './book.css';

/** What came of a record that was added from a question. */
export type OnSaid = (tone: 'good' | 'bad', words: string) => void;

/**
 * What a paper is about when what it names is not on record: an investment, or what is missing.
 * Until the investments are here that is said: what is missing would look like the only answer.
 */
export function SubjectAnswer({
  row,
  said,
  onSay,
  onSaid,
}: {
  row: BookRow;
  /** The number of the investment that was chosen. */
  said: string | null;
  onSay: (investmentNumber: string) => void;
  onSaid: OnSaid;
}): ReactNode {
  const holdings = useQuery(everyRecordQuery('holding'));
  const investments = investmentsFor(row, holdings.data ?? []);
  const lacked = recordLacked(row);
  return (
    <>
      {holdings.isPending ? (
        <span className="pb-meta">Looking up the investments on record.</span>
      ) : holdings.data === undefined ? (
        <CouldNotLoad query={holdings} subject="The investments on record" inline />
      ) : investments.length === 0 ? null : (
        <AnswerChoice
          label="It is about the investment"
          answers={investments}
          given={said}
          onAnswer={onSay}
        />
      )}
      {lacked === null ? null : <RecordButton {...lacked} onSaid={onSaid} />}
    </>
  );
}
