import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import { Link } from '@tanstack/react-router';
import { bookScale } from '@pb/contracts';
import type { BookChoices, BookReading, BookSheet } from '@pb/contracts';
import { bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { taxonomyQuery } from '../../app/queries.js';
import { Badge, Card, SectionHeader } from '../../components/ui.js';
import { termsOf } from '../pipeline/pipeline.js';
import { AnswerButtons } from './AnswerButtons.js';
import { answersOfList, answersTo, listAsked, mayBeEmpty, saidAnswer } from './answers.js';
import type { BookAnswer } from './answers.js';
import { count, isPaper, partyWord, rowsText, sheetFindings, valueText } from './book.js';
import type { NameItem, NeedItem } from './book.js';
import {
  saidColumn,
  saidFact,
  saidName,
  sayColumn,
  sayFact,
  sayName,
  sayScale,
} from './choices.js';
import { ColumnChoice } from './ColumnChoice.js';
import { FieldInput } from './FieldInput.js';
import { readTyped } from './form-values.js';
import { say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { KindChoice } from './KindChoice.js';
import { useMay } from './may.js';
import { nameOf, useKnownRecords } from './names.js';
import { problemReasons, questionsNow, rowsWithProblems } from './settle.js';
import type { ProblemReason } from './settle.js';
import './book.css';

/** Figures are read from a column; one figure for every row of a sheet is hardly ever what is meant. */
const FIGURES: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'count',
]);

/** More answers than this are a list to choose from; as many as this stand side by side. */
const SIDE_BY_SIDE = 3;

/** How a sheet is written: one of the answers the reader takes, in its words. */
function WrittenAnswer({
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

/** Where the reader's words about a word of the file start to list the values it could be. */
const VALUES_FOLLOW = [' Which is it: ', ' Which are they: '];

/**
 * The question about a word, without the list of values: the answer beside it offers those. Until
 * it is answered it says what becomes of the rows.
 */
function wordsBeforeList(reason: string, domain: string, answered: boolean): string {
  const [one = '', others = ''] = VALUES_FOLLOW;
  const at = Math.max(reason.indexOf(one), reason.indexOf(others));
  if (at < 0) return reason;
  const several = reason.includes(others);
  const then = mayBeEmpty(domain)
    ? `${several ? 'They are' : 'It is'} left empty until you choose.`
    : 'The rows wait until you choose.';
  const which = `${reason.slice(0, at)} ${several ? 'Which are they' : 'Which is it'}?`;
  return answered ? which : `${which} ${then}`;
}

/** A fact typed or chosen once for a sheet. It is said as soon as it can be read. */
function FactAnswer({
  field,
  said,
  same,
  onSay,
}: {
  field: BookField;
  said: string | null;
  /** What the other rows of the sheet give for it, to take over in one press. */
  same: string | undefined;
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
    <>
      {same === undefined ? null : (
        <AnswerButtons
          label={`${field.label}, as the other rows have it`}
          answers={[{ value: same, words: `The same: ${valueText(field, same, null)}` }]}
          given={said ?? undefined}
          onAnswer={() => {
            setTyped(same);
            give(same);
          }}
        />
      )}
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
    </>
  );
}

const headingOf = (column: BookSheet['columns'][number], paper: boolean): string => {
  const heading = column.heading.trim();
  if (heading === '') return `Column ${column.letter}`;
  return paper ? heading : `${column.letter}, ${heading}`;
};

/** The column, or figure of a paper, that holds what the sheet seems not to give: one not read yet. */
function ColumnAnswer({
  label,
  sheet,
  paper,
  said,
  onSay,
}: {
  label: string;
  sheet: BookSheet;
  paper: boolean;
  said: string | null;
  onSay: (letter: string | null) => void;
}): ReactNode {
  const chosen = sheet.columns.find((column) => column.letter === said);
  const free = sheet.columns.filter((column) => column.field === null || column.letter === said);
  return (
    <FluentField label={label}>
      <Dropdown
        placeholder={paper ? 'Choose a figure' : 'Choose a column'}
        value={chosen === undefined ? '' : headingOf(chosen, paper)}
        selectedOptions={said === null ? [] : [said]}
        onOptionSelect={(_e, data) =>
          onSay(data.optionValue === '' ? null : (data.optionValue ?? null))
        }
      >
        <Option value="" text="">
          {paper ? 'None of them' : 'No column'}
        </Option>
        {free.map((column) => (
          <Option key={column.letter} value={column.letter} text={headingOf(column, paper)}>
            {headingOf(column, paper)}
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

/** What the rows of a sheet are, when its headings do not tell; or what a paper is. */
function KindQuestion({
  answered,
  sheet,
  paper,
  choices,
  onSay,
}: {
  answered: boolean;
  sheet: BookSheet;
  paper: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const headings = headingsOf(sheet);
  const mayEnter = useMay('enter');
  return (
    <Question
      answered={answered}
      meta={
        paper ? (
          // A scan has no words to read: then its figures are typed in.
          answered || !mayEnter ? undefined : (
            <Link to="/data/records">Enter its figures under Records</Link>
          )
        ) : headings === '' ? undefined : (
          `Its headings: ${headings}`
        )
      }
      answer={<KindChoice sheet={sheet} paper={paper} choices={choices} onSay={onSay} />}
    >
      {paper ? 'What is' : 'What are the rows of'} <strong>{sheet.name}</strong>?{' '}
      {answered ? null : sheetFindings(sheet)[0]?.message}
    </Question>
  );
}

function NeedQuestion({
  item,
  answered,
  sheet,
  paper,
  sheetNamed,
  choices,
  onSay,
}: {
  item: NeedItem;
  answered: boolean;
  sheet: BookSheet;
  paper: boolean;
  /** The file has more than one sheet that is read, so the question says which it is about. */
  sheetNamed: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const said = saidFact(choices, item.sheet, item.field);
  const column = saidColumn(choices, item.sheet, item.field);
  const domain = listAsked(item.field);
  const taxonomy = useQuery({ ...taxonomyQuery, enabled: domain !== null });
  const terms = domain === null ? [] : termsOf(taxonomy.data, domain);
  const written =
    domain === null || terms.length === 0 ? answersTo(item.field) : answersOfList(domain, terms);
  const known = sheet.kind === null ? undefined : bookField(sheet.kind, item.field);
  // A question that is about no field of ours is still asked: its answer goes back as typed.
  const field: BookField = known ?? { key: item.field, label: item.label, type: 'text' };
  const inColumn = !paper && FIGURES.has(field.type);
  const hasFreeColumn = sheet.columns.some((one) => one.field === null || one.letter === column);
  const misread = sheet.columns.find((one) => one.letter === item.column);
  const answer =
    misread !== undefined && sheet.kind !== null ? (
      <div>
        <span className="pb-book-answers-label" aria-hidden="true">
          Column {misread.letter} holds
        </span>
        <ColumnChoice
          sheet={sheet}
          kind={sheet.kind}
          column={misread}
          paper={paper}
          onSay={onSay}
        />
      </div>
    ) : written !== undefined ? (
      <WrittenAnswer
        label={item.label}
        answers={written}
        given={saidAnswer(choices, item.sheet, item.field)}
        onAnswer={(value) =>
          onSay((c) => {
            const scale = item.field === 'scale' ? bookScale.safeParse(value) : undefined;
            return scale?.success === true
              ? sayScale(c, sheet, scale.data)
              : sayFact(c, sheet, item.field, value);
          })
        }
      />
    ) : (
      <>
        {inColumn ? null : (
          <FactAnswer
            field={field}
            said={said}
            same={item.same}
            onSay={(value) => onSay((c) => sayFact(c, sheet, item.field, value))}
          />
        )}
        {known !== undefined && hasFreeColumn ? (
          <ColumnAnswer
            label={
              inColumn ? field.label : paper ? 'Or it is on the paper as' : 'Or a column holds it'
            }
            sheet={sheet}
            paper={paper}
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
  // What a word means holds wherever the file has it, and its question counts those rows itself.
  const about =
    domain !== null
      ? ''
      : [...(sheetNamed ? [sheet.name] : []), ...(paper ? [] : [rowsText(sheet.rowCount)])].join(
          ', ',
        );
  return (
    <Question answered={answered} meta={about === '' ? undefined : about} answer={answer}>
      {/* "The paper does not state it" needs its subject. */}
      {paper && known !== undefined ? (
        <>
          <strong>{item.label}</strong>.{' '}
        </>
      ) : null}
      {domain === null || terms.length === 0
        ? item.reason
        : wordsBeforeList(item.reason, domain, answered)}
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
  notTaken,
  reading,
  choices,
  onSay,
}: {
  item: NameItem;
  answered: boolean;
  /** Why the answer given does not settle it: two names a team keeps apart are never one record. */
  notTaken: string | undefined;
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
    { value: null, words: only === undefined ? 'They are two' : 'A new one' },
  ];
  const text =
    known !== undefined ? (
      <>
        Is <strong>{item.name}</strong> the same as <strong>{known.name}</strong>?
      </>
    ) : only === undefined ? (
      // Two names of the file itself. There is no record yet that one of them could be.
      (item.reason ?? `"${item.name}" is close to another name in this file.`)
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
        <AnswerButtons
          label={`What ${item.name} is`}
          answers={answers}
          given={said}
          onAnswer={(recordId) => onSay((c) => sayName(c, item.party, item.name, recordId))}
        />
      }
    >
      {text}
      {notTaken === undefined ? null : <> {notTaken}</>}
    </Question>
  );
}

/** Reasons said in full; the rows themselves tell the rest. */
const REASONS_SHOWN = 4;

/** What to do about rows that cannot be added: a record that is missing is added, a cell corrected. */
function whatToDo(reasons: readonly ProblemReason[], one: boolean, paper: boolean): ReactNode {
  const helps = new Set(reasons.map((reason) => reason.help));
  const only = helps.size === 1;
  const records = <Link to="/data/records">Records</Link>;
  // A paper is what its sender printed: nothing in it is there to be corrected.
  if (helps.has('record') && (only || paper))
    return (
      <>
        This file waits here while you add {one && only ? 'it' : 'what is missing'} under {records},
        and is read again when you come back.
      </>
    );
  if (paper) return 'This file waits here until you remove it or close the tab.';
  if (helps.has('record'))
    return (
      <>
        What is not on record can be added under {records} while this file waits here. Correct the
        rest in the file and add the file again, or leave the rows out.
      </>
    );
  if (helps.has('nothing') && only)
    return `Nothing in the file is wrong: leave the ${one ? 'row' : 'rows'} out for now, or let ${one ? 'it' : 'them'} wait.`;
  return one
    ? 'Correct it in the file and add the file again, or leave the row out.'
    : 'Correct them in the file and add the file again, or leave the rows out.';
}

/** The rows that cannot be added for a reason of their own, with the reasons and the way to them. */
function ProblemRows({
  reading,
  rows,
  onShow,
}: {
  reading: BookReading;
  rows: number;
  onShow: () => void;
}): ReactNode {
  const reasons = problemReasons(reading);
  const [first] = reasons;
  const one = rows === 1;
  const paper = isPaper(reading);
  // A paper that is one record is not a row of anything.
  const isOneRecord = paper && reading.rows.length === 1;
  return (
    <Question
      answered={false}
      meta={whatToDo(reasons, one, paper)}
      answer={
        <button type="button" className="pb-btn-quiet" onClick={onShow}>
          Show {one ? 'it' : 'them'}
        </button>
      }
    >
      {isOneRecord ? 'It' : rowsText(rows)} cannot be added as {one ? 'it is' : 'they are'}
      {reasons.length === 1 && first !== undefined ? (
        `: ${first.words}`
      ) : (
        <>
          .
          <span className="pb-book-reasons">
            {reasons.slice(0, REASONS_SHOWN).map((reason) => (
              <span key={reason.words}>
                {isOneRecord ? null : `${rowsText(reason.rows)}: `}
                {reason.words}
              </span>
            ))}
            {reasons.length > REASONS_SHOWN ? (
              <span>And {count(reasons.length - REASONS_SHOWN)} more reasons.</span>
            ) : null}
          </span>
        </>
      )}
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
  const paper = isPaper(reading);
  const onSay = (next: (choices: BookChoices) => BookChoices): void => say(file.key, next);
  return (
    <Card testId="to-settle">
      <SectionHeader aside={left === 0 ? 'All settled' : `${count(left)} left`}>
        To settle
      </SectionHeader>
      <ul className="pb-item-list" aria-label="To settle">
        {shown.map(({ item, answered, notTaken }) => {
          if (item.is === 'name')
            return (
              <NameQuestion
                key={item.key}
                item={item}
                answered={answered}
                notTaken={notTaken}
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
              paper={paper}
              choices={file.choices}
              onSay={onSay}
            />
          ) : (
            <NeedQuestion
              key={item.key}
              item={item}
              answered={answered}
              sheet={sheet}
              paper={paper}
              sheetNamed={sheetNamed}
              choices={file.choices}
              onSay={onSay}
            />
          );
        })}
        {problems === 0 ? null : (
          <ProblemRows reading={reading} rows={problems} onShow={onShowProblems} />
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
