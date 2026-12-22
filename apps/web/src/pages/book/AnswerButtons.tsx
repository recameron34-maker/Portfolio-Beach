import type { ReactNode } from 'react';
import { Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import type { BookAnswer } from './answers.js';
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

/** More answers than this are a list to choose from; as many as this stand side by side. */
const SIDE_BY_SIDE = 3;

/** One answer out of those there are, under a label: the buttons, or a list once they are many. */
export function AnswerChoice({
  label,
  answers,
  given,
  onAnswer,
}: {
  label: string;
  answers: readonly BookAnswer[];
  given: string | null;
  onAnswer: (value: string) => void;
}): ReactNode {
  if (answers.length > SIDE_BY_SIDE)
    return (
      <FluentField label={label}>
        <Dropdown
          placeholder="Choose from the list"
          value={answers.find((one) => one.value === given)?.words ?? ''}
          selectedOptions={given === null ? [] : [given]}
          onOptionSelect={(_e, data) => {
            if (data.optionValue !== undefined) onAnswer(data.optionValue);
          }}
        >
          {answers.map((one) => (
            <Option key={one.value} value={one.value}>
              {one.words}
            </Option>
          ))}
        </Dropdown>
      </FluentField>
    );
  return (
    <div>
      <span className="pb-book-answers-label" aria-hidden="true">
        {label}
      </span>
      <AnswerButtons
        label={label}
        answers={answers}
        given={given ?? undefined}
        onAnswer={(value) => {
          if (value !== null) onAnswer(value);
        }}
      />
    </div>
  );
}
