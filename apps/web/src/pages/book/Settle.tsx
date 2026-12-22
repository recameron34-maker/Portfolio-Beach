import { useState } from 'react';
import type { ReactNode } from 'react';
import { Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import type { BookChoices, BookReading, BookSheet } from '@pb/contracts';
import { bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { Badge, Card, SectionHeader } from '../../components/ui.js';
import { count, partyWord, rowsText, sheetFindings } from './book.js';
import type { NameItem, NeedItem } from './book.js';
import { saidColumn, saidFact, saidName, sayColumn, sayFact, sayName } from './choices.js';
import { FieldInput } from './FieldInput.js';
import { readTyped } from './form-values.js';
import { say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { KindChoice } from './KindChoice.js';
import { nameOf, useKnownRecords } from './names.js';
import { questionsNow, rowsWithProblems, WRITING_ANSWERS } from './settle.js';
import './book.css';

/** Figures are read from a column; one figure for every row of a sheet is hardly ever what is meant. */
const FIGURES: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'count',
]);

/** A few answers side by side, the one given pressed. */
function Answers({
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

/** One question: its words at the left, its answer at the right, and a word once it is settled. */
function Question({
  answered,
  children,
  meta,
  answer,
}: {
  answered: boolean;
  children: ReactNode;
  meta?: ReactNode;
  answer: ReactNode;
}): ReactNode {
  return (
    <li className="pb-book-question">
      <div className="pb-book-question-words">
        <span className="pb-book-question-text">{children}</span>
        {meta === undefined ? null : <span className="pb-meta">{meta}</span>}
      </div>
      <div className="pb-book-question-answer">{answer}</div>
      <span className="pb-book-question-state">
        {answered ? <Badge tone="good">Settled</Badge> : null}
      </span>
    </li>
  );
}

/** A fact typed or chosen once for a sheet. It is said as soon as it can be read. */
function FactAnswer({
  field,
  said,
  onSay,
}: {
  field: BookField;
  said: string | null;
  onSay: (value: string | null) => void;
}): ReactNode {
  const [typed, setTyped] = useState(said ?? '');
  const [done, setDone] = useState(false);
  const { records } = useKnownRecords(field.party);
  const read = readTyped(field, typed);
  const party = field.party;
  // A date, a currency or a choice is whole at once; a name or a text only once the person is done.
  const atOnce = field.type !== 'name' && field.type !== 'text' && field.type !== 'email';
  const give = (text: string): void => {
    const now = readTyped(field, text);
    if ('value' in now && now.value !== said) onSay(now.value);
  };
  return (
    <FluentField
      label={field.label}
      {...(done && 'problem' in read
        ? { validationState: 'error' as const, validationMessage: read.problem }
        : {})}
    >
      <FieldInput
        field={field}
        typed={typed}
        names={party === undefined ? undefined : records.map((record) => nameOf(party, record))}
        onTyped={(text) => {
          setTyped(text);
          setDone(false);
          if (atOnce) give(text);
        }}
        onDone={(text) => {
          setDone(true);
          give(text);
        }}
      />
    </FluentField>
  );
}

const headingOf = (column: BookSheet['columns'][number]): string =>
  column.heading.trim() === ''
    ? `Column ${column.letter}`
    : `${column.letter}, ${column.heading.trim()}`;

/** The column that holds what the sheet seems not to give, chosen among those not read yet. */
function ColumnAnswer({
  label,
  sheet,
  said,
  onSay,
}: {
  label: string;
  sheet: BookSheet;
  said: string | null;
  onSay: (letter: string | null) => void;
}): ReactNode {
  const chosen = sheet.columns.find((column) => column.letter === said);
  const free = sheet.columns.filter((column) => column.field === null || column.letter === said);
  return (
    <FluentField label={label}>
      <Dropdown
        placeholder="Choose a column"
        value={chosen === undefined ? '' : headingOf(chosen)}
        selectedOptions={said === null ? [] : [said]}
        onOptionSelect={(_e, data) =>
          onSay(data.optionValue === '' ? null : (data.optionValue ?? null))
        }
      >
        <Option value="" text="">
          No column
        </Option>
        {free.map((column) => (
          <Option key={column.letter} value={column.letter} text={headingOf(column)}>
            {headingOf(column)}
            {column.samples.length === 0 ? null : (
              <span className="pb-meta pb-book-option-samples">{column.samples.join(', ')}</span>
            )}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}

/** What the headings are, for the person to know the sheet by. */
const headingsOf = (sheet: BookSheet): string => {
  const headings = sheet.columns.map((column) => column.heading.trim()).filter((h) => h !== '');
  return headings.length <= 6 ? headings.join(', ') : `${headings.slice(0, 6).join(', ')} and more`;
};

/** What the rows of a sheet are, when its headings do not tell. */
function KindQuestion({
  answered,
  sheet,
  choices,
  onSay,
}: {
  answered: boolean;
  sheet: BookSheet;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const headings = headingsOf(sheet);
  return (
    <Question
      answered={answered}
      meta={headings === '' ? undefined : `Its headings: ${headings}`}
      answer={<KindChoice sheet={sheet} choices={choices} onSay={onSay} />}
    >
      What are the rows of <strong>{sheet.name}</strong>?{' '}
      {answered ? null : sheetFindings(sheet)[0]?.message}
    </Question>
  );
}

function NeedQuestion({
  item,
  answered,
  sheet,
  sheetNamed,
  choices,
  onSay,
}: {
  item: NeedItem;
  answered: boolean;
  sheet: BookSheet;
  /** The file has more than one sheet that is read, so the question says which it is about. */
  sheetNamed: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const said = saidFact(choices, item.sheet, item.field);
  const column = saidColumn(choices, item.sheet, item.field);
  const writing = WRITING_ANSWERS[item.field];
  const known = sheet.kind === null ? undefined : bookField(sheet.kind, item.field);
  // A question that is about no field of ours is still asked: its answer goes back as typed.
  const field: BookField = known ?? { key: item.field, label: item.label, type: 'text' };
  const isFigure = FIGURES.has(field.type);
  const hasFreeColumn = sheet.columns.some((one) => one.field === null || one.letter === column);
  const answer =
    writing !== undefined ? (
      <Answers
        label={item.reason}
        answers={writing}
        given={said ?? undefined}
        onAnswer={(value) => onSay((c) => sayFact(c, sheet, item.field, value))}
      />
    ) : (
      <>
        {isFigure ? null : (
          <FactAnswer
            field={field}
            said={said}
            onSay={(value) => onSay((c) => sayFact(c, sheet, item.field, value))}
          />
        )}
        {known !== undefined && hasFreeColumn ? (
          <ColumnAnswer
            label={isFigure ? field.label : 'Or a column holds it'}
            sheet={sheet}
            said={column}
            onSay={(letter) =>
              onSay((c) =>
                letter === null
                  ? column === null
                    ? c
                    : sayColumn(c, sheet, column, null)
                  : sayColumn(c, sheet, letter, item.field),
              )
            }
          />
        ) : null}
      </>
    );
  return (
    <Question
      answered={answered}
      meta={sheetNamed ? `${sheet.name}, ${rowsText(sheet.rowCount)}` : rowsText(sheet.rowCount)}
      answer={answer}
    >
      {item.reason}
    </Question>
  );
}

/** How many rows a name stands in, so the person knows what an answer reaches. */
const rowsNaming = (reading: BookReading, item: NameItem): number =>
  reading.rows.filter((row) =>
    row.links.some((link) => link.party === item.party && link.name === item.name),
  ).length;

function NameQuestion({
  item,
  answered,
  reading,
  choices,
  onSay,
}: {
  item: NameItem;
  answered: boolean;
  reading: BookReading;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const said = saidName(choices, item.party, item.name);
  const [only, ...more] = item.candidates;
  const known = more.length === 0 ? only : undefined;
  const words = partyWord(item.party);
  const answers = [
    ...item.candidates.map((candidate) => ({
      value: candidate.id,
      words: known === undefined ? candidate.name : 'The same',
    })),
    { value: null, words: 'A new one' },
  ];
  const text =
    known !== undefined ? (
      <>
        Is <strong>{item.name}</strong> the same as <strong>{known.name}</strong>?
      </>
    ) : only === undefined ? (
      <>
        <strong>{item.name}</strong> is close to another name in this file. Is it a {words} of its
        own?
      </>
    ) : (
      <>
        Which {words} is <strong>{item.name}</strong>?
      </>
    );
  return (
    <Question
      answered={answered}
      meta={`${words.charAt(0).toUpperCase()}${words.slice(1)}, in ${rowsText(rowsNaming(reading, item))}`}
      answer={
        <Answers
          label={`What ${item.name} is`}
          answers={answers}
          given={said}
          onAnswer={(recordId) => onSay((c) => sayName(c, item.party, item.name, recordId))}
        />
      }
    >
      {text}
    </Question>
  );
}

/** Questions shown at first: more than a person settles without a pause. */
const FIRST_QUESTIONS = 12;

/**
 * What a file needs and does not say, each asked once, and the names that are close to one on
 * record or to each other. An answer reads the file again; the question stays where it was.
 */
export function SettleSection({
  file,
  reading,
  settled,
  onShowProblems,
}: {
  file: HeldFile;
  reading: BookReading;
  settled: boolean;
  onShowProblems: () => void;
}): ReactNode {
  const [all, setAll] = useState(false);
  const questions = questionsNow(file.asked, file.choices, reading, settled);
  const problems = rowsWithProblems(reading);
  if (questions.length === 0 && problems === 0) return null;
  const left = questions.filter((one) => !one.answered).length + (problems > 0 ? 1 : 0);
  const shown = all ? questions : questions.slice(0, FIRST_QUESTIONS);
  const sheetNamed = reading.sheets.filter((sheet) => sheet.use).length > 1;
  const onSay = (next: (choices: BookChoices) => BookChoices): void => say(file.key, next);
  return (
    <Card testId="to-settle">
      <SectionHeader aside={left === 0 ? 'All settled' : `${count(left)} left`}>
        To settle
      </SectionHeader>
      <ul className="pb-item-list" aria-label="To settle">
        {shown.map(({ item, answered }) => {
          if (item.is === 'name')
            return (
              <NameQuestion
                key={item.key}
                item={item}
                answered={answered}
                reading={reading}
                choices={file.choices}
                onSay={onSay}
              />
            );
          const sheet = reading.sheets.find((one) => one.name === item.sheet);
          if (sheet === undefined) return null;
          return item.is === 'kind' ? (
            <KindQuestion
              key={item.key}
              answered={answered}
              sheet={sheet}
              choices={file.choices}
              onSay={onSay}
            />
          ) : (
            <NeedQuestion
              key={item.key}
              item={item}
              answered={answered}
              sheet={sheet}
              sheetNamed={sheetNamed}
              choices={file.choices}
              onSay={onSay}
            />
          );
        })}
        {problems === 0 ? null : (
          <Question
            answered={false}
            meta={
              problems === 1
                ? 'Correct it in the file and add the file again, or leave the row out.'
                : 'Correct them in the file and add the file again, or leave the rows out.'
            }
            answer={
              <button type="button" className="pb-btn-quiet" onClick={onShowProblems}>
                Show {problems === 1 ? 'it' : 'them'}
              </button>
            }
          >
            {rowsText(problems)} cannot be added as {problems === 1 ? 'it is' : 'they are'}.
          </Question>
        )}
      </ul>
      {shown.length < questions.length ? (
        <p className="pb-note">
          <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
            Show {count(questions.length - shown.length)} more
          </button>
        </p>
      ) : null}
    </Card>
  );
}
