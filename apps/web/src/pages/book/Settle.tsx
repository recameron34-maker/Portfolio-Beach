import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import { Link } from '@tanstack/react-router';
import { bookScale } from '@pb/contracts';
import type { BookChoices, BookReading, BookRow, BookSheet } from '@pb/contracts';
import { bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { taxonomyQuery } from '../../app/queries.js';
import { Card, SectionHeader } from '../../components/ui.js';
import { upperFirst } from '../../lib/format.js';
import { sayable } from '../../lib/offered.js';
import { termsOf } from '../pipeline/pipeline.js';
import { AnswerButtons, AnswerChoice } from './AnswerButtons.js';
import {
  answersOfList,
  answersTo,
  isAboutSigns,
  isAboutTotals,
  listAsked,
  mayBeEmpty,
  saidAnswer,
} from './answers.js';
import { AnswerGave, AskedRows } from './AskedRows.js';
import {
  columnPlace,
  count,
  INVESTMENT_NUMBER,
  isPaper,
  partyWord,
  rowsText,
  sheetFindings,
  valueText,
} from './book.js';
import type { NameItem, NeedItem } from './book.js';
import {
  rowsLeftOut,
  saidColumn,
  saidFact,
  saidName,
  sayColumn,
  sayFact,
  sayName,
  sayRowsLeftOut,
  sayScale,
} from './choices.js';
import type { Place } from './choices.js';
import { ColumnChoice } from './ColumnChoice.js';
import { FieldInput } from './FieldInput.js';
import { asTyped, readTyped } from './form-values.js';
import { useGoOn } from './go-on.js';
import { say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { KindChoice } from './KindChoice.js';
import { useMay } from './may.js';
import { nameOf, useKnownRecords } from './names.js';
import { OpenHeldQuestion } from './OpenHeldQuestion.js';
import { PairAnswer, PairsQuestion } from './PairsQuestion.js';
import { Question } from './Question.js';
import { FROM_ANSWER } from './row-views.js';
import type { ShowRows } from './row-views.js';
import {
  groupsOf,
  isLeftOut,
  isPair,
  LARGE_FILE,
  oneOfEach,
  problemReasons,
  questionsNow,
  reasonTitle,
  rowsNaming,
  rowsWithProblems,
  saidPair,
} from './settle.js';
import type { ProblemReason } from './settle.js';
import { SignsQuestion } from './SignsQuestion.js';
import { SubjectAnswer } from './SubjectAnswer.js';
import type { OnSaid } from './SubjectAnswer.js';
import './book.css';

/** Figures are read from a column; one figure for every row of a sheet is hardly ever what is meant. */
const FIGURES: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'count',
]);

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

/**
 * A fact typed or chosen once for a sheet. It is said as soon as it can be read, and taken back as
 * soon as it cannot: what stands in the field is what counts.
 */
function FactAnswer({
  field,
  said,
  known,
  onSay,
}: {
  field: BookField;
  said: string | null;
  /** What it most likely is, to take in one press, and what says so. */
  known: { value: string; words: string; from: string } | undefined;
  onSay: (value: string | null) => void;
}): ReactNode {
  // What is typed until the person is done; after that the field follows what was said, here or
  // under "How it was read".
  const [typed, setTyped] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { records } = useKnownRecords(field.party);
  const shown = typed ?? asTyped(field, said);
  const read = readTyped(field, shown);
  const party = field.party;
  // A date, a currency or a choice is whole at once; a name or a text only once the person is done.
  const atOnce = field.type !== 'name' && field.type !== 'text' && field.type !== 'email';
  const give = (text: string): boolean => {
    const now = readTyped(field, text);
    const isRead = 'value' in now;
    const value = isRead ? now.value : null;
    if (value !== said) onSay(value);
    return isRead;
  };
  return (
    <>
      {known === undefined ? null : (
        <AnswerButtons
          label={`${field.label}, ${known.from}`}
          answers={[known]}
          given={said ?? undefined}
          onAnswer={() => {
            setTyped(null);
            onSay(known.value);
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
          typed={shown}
          names={party === undefined ? undefined : records.map((record) => nameOf(party, record))}
          onTyped={(text) => {
            setTyped(text);
            setDone(false);
            if (atOnce) give(text);
          }}
          onDone={(text) => {
            setDone(true);
            if (give(text)) setTyped(null);
          }}
        />
      </FluentField>
    </>
  );
}

const headingOf = (column: BookSheet['columns'][number], paper: boolean): string => {
  const heading = column.heading.trim();
  if (heading === '') return upperFirst(columnPlace(column.letter));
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

/** A question about what the totals of some rows leave open, with those rows and what came of it. */
function TotalsQuestion({
  item,
  answered,
  reading,
  sheet,
  sheetNamed,
  settled,
  choices,
  onSay,
  onShow,
}: {
  item: NeedItem;
  answered: boolean;
  reading: BookReading;
  sheet: BookSheet;
  sheetNamed: boolean;
  settled: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
  onShow: ShowRows;
}): ReactNode {
  const question = item.field;
  if (!isAboutTotals(question)) return null;
  const answer = saidAnswer(choices, item.sheet, question);
  const about = { question, item, reading, answer };
  return (
    <Question
      answered={answered}
      meta={sheetNamed ? sheet.name : undefined}
      about={<AskedRows {...about} sheet={sheet} choices={choices} onSay={onSay} />}
      answer={
        <>
          <AnswerChoice
            label={item.label}
            answers={answersTo(question) ?? []}
            given={answer}
            onAnswer={(value) => onSay((c) => sayFact(c, sheet, question, value))}
          />
          {settled ? <AnswerGave {...about} onShow={() => onShow(FROM_ANSWER)} /> : null}
        </>
      }
    >
      {item.reason}
    </Question>
  );
}

function NeedQuestion({
  item,
  answered,
  sheet,
  subject,
  paper,
  sheetNamed,
  choices,
  onSay,
  onSaid,
}: {
  item: NeedItem;
  answered: boolean;
  sheet: BookSheet;
  /** The paper itself, when the question is what it is about. */
  subject: BookRow | undefined;
  paper: boolean;
  /** The file has more than one sheet that is read, so the question says which it is about. */
  sheetNamed: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
  onSaid: OnSaid;
}): ReactNode {
  const said = saidFact(choices, item.sheet, item.field);
  const column = saidColumn(choices, item.sheet, item.field);
  const domain = listAsked(item.field);
  const taxonomy = useQuery({ ...taxonomyQuery, enabled: domain !== null });
  const terms = domain === null ? [] : sayable(termsOf(taxonomy.data, domain));
  const written =
    domain === null || terms.length === 0 ? answersTo(item.field) : answersOfList(domain, terms);
  const known = sheet.kind === null ? undefined : bookField(sheet.kind, item.field);
  // A question that is about no field of ours is still asked: its answer goes back as typed.
  const field: BookField = known ?? { key: item.field, label: item.label, type: 'text' };
  const { same } = item;
  const text = same === undefined ? '' : valueText(field, same, null);
  const likely =
    same === undefined
      ? undefined
      : paper
        ? { value: same, words: text, from: 'as it is known' }
        : { value: same, words: `The same: ${text}`, from: 'as the other rows have it' };
  const inColumn = !paper && FIGURES.has(field.type);
  const hasFreeColumn = sheet.columns.some((one) => one.field === null || one.letter === column);
  const misread = sheet.columns.find((one) => one.letter === item.column);
  const answer =
    subject !== undefined ? (
      <SubjectAnswer
        row={subject}
        said={said}
        onSay={(number) => onSay((c) => sayFact(c, sheet, item.field, number))}
        onSaid={onSaid}
      />
    ) : misread !== undefined && sheet.kind !== null ? (
      <div>
        <span className="pb-book-answers-label" aria-hidden="true">
          {upperFirst(columnPlace(misread.letter))} holds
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
      <AnswerChoice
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
            known={likely}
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
      {/* "It was not found on the paper" needs its subject. */}
      {paper && known !== undefined && subject === undefined ? (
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
  const pair = isPair(item) ? saidPair(choices, item) : null;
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
    ) : item.otherName !== undefined ? (
      // Two names of the file itself. There is no record yet that one of them could be.
      <>
        Is <strong>{item.name}</strong> the same as <strong>{item.otherName}</strong>, which this
        file has too?
      </>
    ) : only === undefined ? (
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
        only === undefined && item.otherName !== undefined ? (
          <PairAnswer item={item} given={pair} onSay={onSay} />
        ) : (
          <AnswerButtons
            label={`What ${item.name} is`}
            answers={answers}
            given={said}
            onAnswer={(recordId) => onSay((c) => sayName(c, item.party, item.name, recordId))}
          />
        )
      }
    >
      {text}
      {notTaken === undefined ? null : <> {notTaken}</>}
    </Question>
  );
}

/** Reasons of a paper said in full; its figures tell the rest. */
const REASONS_SHOWN = 4;

/** What to do about rows that cannot be added: a record that is missing is added, a cell corrected. */
function whatToDo(reasons: readonly ProblemReason[], one: boolean, paper: boolean): ReactNode {
  const helps = new Set(reasons.map((reason) => reason.help));
  const only = helps.size === 1;
  const records = <Link to="/data/records">Records</Link>;
  if (helps.has('record') && only)
    return (
      <>
        This file waits here while you add {one ? 'it' : 'what is missing'} under {records}, and is
        read again when you come back.
      </>
    );
  // A paper is what its sender printed: nothing in it is there to be corrected.
  if (paper)
    return <>Enter its figures under {records}, or ask the sender for a corrected paper.</>;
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

/** What of a paper cannot be added for a reason of its own, with the reasons and the way to it. */
function ProblemsOfPaper({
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
  // A paper that is one record is not a row of anything.
  const isOneRecord = reading.rows.length === 1;
  return (
    <Question
      answered={false}
      meta={whatToDo(reasons, one, true)}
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

/** Rows that are held back for one reason, with what a press does for all of them. */
function RowsHeldBack({
  reason,
  reading,
  answered,
  onSay,
  onShow,
}: {
  reason: ProblemReason;
  reading: BookReading;
  /** A press has dealt with them already: they stand here until the file is read again. */
  answered: boolean;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
  onShow: ShowRows;
}): ReactNode {
  const { rows, about, words } = reason;
  const [first] = about;
  const one = rows === 1;
  const each = oneOfEach(reason);
  const leaveOut = (which: readonly Place[]): void =>
    onSay((c) => sayRowsLeftOut(c, reading.sheets, which, true));
  // With one sheet its name says nothing.
  const place =
    first === undefined || reading.sheets.length < 2
      ? count(first?.row ?? 0)
      : `${count(first.row)} of ${first.sheet}`;
  return (
    <Question
      answered={answered}
      meta={
        answered ? 'Done. The file is read again without them.' : whatToDo([reason], one, false)
      }
      answer={
        <span className="pb-actions">
          {each === null ? null : (
            <>
              <Button size="small" onClick={() => leaveOut(each.last)}>
                Keep the last {one ? 'one' : 'of each'}
              </Button>
              <Button size="small" onClick={() => leaveOut(each.first)}>
                Keep the first {one ? 'one' : 'of each'}
              </Button>
            </>
          )}
          <Button size="small" onClick={() => leaveOut(about)}>
            Leave {one ? 'it' : 'them'} out
          </Button>
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => onShow('problem', one ? undefined : about)}
          >
            Show {one ? 'it' : 'them'}
          </button>
        </span>
      }
    >
      <strong>{reasonTitle(reason)}</strong>
      {words === '' ? null : (
        <span className="pb-book-reasons">
          <span>
            {one ? `Row ${place}: ` : `For example row ${place}: `}
            {words}
          </span>
        </span>
      )}
    </Question>
  );
}

/** Rows the person has left out here, and the way back for them. */
function LeftOutByYou({
  reading,
  choices,
  onSay,
}: {
  reading: BookReading;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const out = rowsLeftOut(choices);
  if (out.length === 0) return null;
  const one = out.length === 1;
  return (
    <p className="pb-note" data-testid="left-out-by-you">
      You left {rowsText(out.length)} of this file out.{' '}
      <button
        type="button"
        className="pb-btn-quiet"
        onClick={() => onSay((c) => sayRowsLeftOut(c, reading.sheets, out, false))}
      >
        Take {one ? 'it' : 'them'} back in
      </button>
    </p>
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
  onShow,
  onSaid,
}: {
  file: HeldFile;
  reading: BookReading;
  settled: boolean;
  onShow: ShowRows;
  onSaid: OnSaid;
}): ReactNode {
  const [all, setAll] = useState(false);
  /** What had been said when the file was read as it is shown. */
  const [readWith, setReadWith] = useState<BookChoices>({});
  if (settled && readWith !== file.choices) setReadWith(file.choices);
  const asked = questionsNow(file.asked, file.choices, reading, readWith);
  const questions = groupsOf(asked);
  const shown = all ? questions : questions.slice(0, FIRST_QUESTIONS);
  const list = useRef<HTMLUListElement>(null);
  const goOn = useGoOn(shown.length, (at) => list.current?.children[at]);
  const paper = isPaper(reading);
  const problems = rowsWithProblems(reading);
  const reasons = paper ? [] : problemReasons(reading);
  if (questions.length === 0 && problems === 0 && rowsLeftOut(file.choices).length === 0)
    return null;
  const isOpen = (one: (typeof questions)[number]): boolean =>
    'pairs' in one ? one.pairs.some(({ answered }) => !answered) : !one.answered;
  const isDone = (reason: ProblemReason): boolean => isLeftOut(reason, file.choices);
  const openReasons = reasons.filter((reason) => !isDone(reason)).length;
  const left = questions.filter(isOpen).length + (paper ? Number(problems > 0) : openReasons);
  const sheetNamed = reading.sheets.filter((sheet) => sheet.use).length > 1;
  const onSay = (next: (choices: BookChoices) => BookChoices): void => say(file.key, next);
  return (
    <Card testId="to-settle">
      <SectionHeader aside={left === 0 ? 'All settled' : `${count(left)} left`}>
        To settle
      </SectionHeader>
      {left > 0 && reading.rows.length > LARGE_FILE ? (
        <p className="pb-meta pb-book-settle-lead">
          Each answer holds for every row it names. You can also add what is ready now and settle
          the rest later: your answers wait in this tab until the file is added.
        </p>
      ) : null}
      <ul ref={list} className="pb-item-list" aria-label="To settle">
        {shown.map((question) => {
          if ('pairs' in question)
            return (
              <PairsQuestion
                key="pairs"
                pairs={question.pairs}
                reading={reading}
                choices={file.choices}
                onSay={onSay}
              />
            );
          const { item, answered, notTaken } = question;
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
          if (item.is === 'need' && item.field === 'openHeld')
            return (
              <OpenHeldQuestion
                key={item.key}
                item={item}
                answered={answered}
                reading={reading}
                settled={settled}
                choices={file.choices}
                onSay={onSay}
              />
            );
          if (item.is === 'need' && isAboutSigns(item.field))
            return (
              <SignsQuestion
                key={item.key}
                item={item}
                answered={answered}
                reading={reading}
                sheetNamed={sheetNamed}
                settled={settled}
                choices={file.choices}
                onSay={onSay}
              />
            );
          if (item.is === 'need' && isAboutTotals(item.field))
            return (
              <TotalsQuestion
                key={item.key}
                item={item}
                answered={answered}
                reading={reading}
                sheet={sheet}
                sheetNamed={sheetNamed}
                settled={settled}
                choices={file.choices}
                onSay={onSay}
                onShow={onShow}
              />
            );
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
              subject={
                paper && item.field === INVESTMENT_NUMBER
                  ? reading.rows.find((row) => row.sheet === item.sheet)
                  : undefined
              }
              paper={paper}
              sheetNamed={sheetNamed}
              choices={file.choices}
              onSay={onSay}
              onSaid={onSaid}
            />
          );
        })}
        {reasons.map((reason) => (
          <RowsHeldBack
            key={reason.key}
            reason={reason}
            reading={reading}
            answered={isDone(reason)}
            onSay={onSay}
            onShow={onShow}
          />
        ))}
        {paper && problems > 0 ? (
          <ProblemsOfPaper reading={reading} rows={problems} onShow={() => onShow('problem')} />
        ) : null}
      </ul>
      {shown.length < questions.length ? (
        <p className="pb-note">
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => {
              goOn();
              setAll(true);
            }}
          >
            Show {count(questions.length - shown.length)} more
          </button>
        </p>
      ) : null}
      <LeftOutByYou reading={reading} choices={file.choices} onSay={onSay} />
    </Card>
  );
}
