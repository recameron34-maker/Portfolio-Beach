import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BookRecord, BookRow } from '@pb/contracts';
import { investmentsFor, recordLacked } from './about-paper.js';
import { AnswerChoice } from './AnswerButtons.js';
import { everyRecordQuery } from './api.js';
import { RecordButton } from './RecordButton.js';
import './book.css';

/** What came of a record that was added from a question. */
export type OnSaid = (tone: 'good' | 'bad', words: string) => void;

const NO_RECORDS: readonly BookRecord[] = [];

/** What a paper is about when what it names is not on record: an investment, or what is missing. */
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
  const { data: holdings = NO_RECORDS } = useQuery(everyRecordQuery('holding'));
  const investments = investmentsFor(row, holdings);
  const lacked = recordLacked(row);
  return (
    <>
      {investments.length === 0 ? null : (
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
