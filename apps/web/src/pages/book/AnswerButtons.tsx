import type { ReactNode } from 'react';
import './book.css';

/** A few answers side by side, the one given pressed. */
export function AnswerButtons({
  label,
  answers,
  given,
  onAnswer,
}: {
  label: string;
  answers: readonly { value: string | null; words: string }[];
  /** The value given, null among them; undefined when none was. */
  given: string | null | undefined;
  onAnswer: (value: string | null) => void;
}): ReactNode {
  return (
    <div className="pb-segmented pb-book-answers" role="group" aria-label={label}>
      {answers.map((answer) => (
        <button
          key={answer.value ?? ''}
          type="button"
          aria-pressed={given === answer.value}
          onClick={() => onAnswer(answer.value)}
        >
          {answer.words}
        </button>
      ))}
    </div>
  );
}
