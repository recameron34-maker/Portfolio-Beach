import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Field as FluentField } from '@fluentui/react-components';
import type { BookKind, BookParty, BookRecord } from '@pb/contracts';
import { BOOK_KIND_SPECS, normalizeName } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { taxonomyQuery } from '../../app/queries.js';
import { useNarrowScreen } from '../../lib/media.js';
import { termsOf } from '../pipeline/pipeline.js';
import { AnswerButtons } from './AnswerButtons.js';
import { partyWord, valueText } from './book.js';
import { FieldInput } from './FieldInput.js';
import { LONG_TEXTS, readTyped } from './form-values.js';
import { isOwnName, nameOf, useKnownRecords } from './names.js';
import {
  candidatesIn,
  fieldsNeeded,
  fieldsShown,
  groupsAsked,
  isDateOfFigures,
} from './record-entry.js';
import type { Asks, Facts, Typed } from './record-entry.js';
import './book.css';

/** What a record is told apart by when two of them go by one name: a fund by its sponsor. */
const inFull = (party: BookParty, record: BookRecord): string => {
  const sponsor = party === 'fund' ? (record.values.sponsor ?? null) : null;
  return sponsor === null ? nameOf(party, record) : `${nameOf(party, record)}, ${sponsor}`;
};

/** What a field holds, where the list of fields says it for another kind or for a file. */
const helpOf = (kind: BookKind, field: BookField): string | undefined => {
  // Only a holding gives an investment its number: elsewhere it names one.
  if (field.key === 'investmentNumber' && kind !== 'holding')
    return 'The number of an investment that is on record.';
  // It says when a file's columns need a type; beside one amount, the amount says it.
  return field.key === 'flowType' ? undefined : field.help;
};

interface RecordFieldProps {
  kind: BookKind;
  field: BookField;
  needed: boolean;
  /** What the page it opens from says of it, in the place of what the kind says. */
  says: string | undefined;
  /** The record the form changes, as it stands for the date typed; null for a new one. */
  record: BookRecord | null;
  typed: string;
  /** What it holds when nobody has typed in it. */
  start: string;
  /** What is wrong with it, once the person tried to send it. */
  problem: string | undefined;
  /** What the API said of it as it stands. */
  refusal: string | undefined;
  onTyped: (typed: string) => void;
  /** Which record a name stands for: its id, or null for a new one. */
  onName: (name: string, recordId: string | null) => void;
  /** Goes on with a record that is on record already, in place of a new one. */
  onOpen: (record: BookRecord) => void;
}

function RecordField({
  kind,
  field,
  needed,
  says,
  record,
  typed,
  start,
  problem,
  refusal,
  onTyped,
  onName,
  onOpen,
}: RecordFieldProps): ReactNode {
  const { party } = field;
  const own = isOwnName(kind, party);
  // While a record is given a new name, the names of the others are nothing to choose from.
  const { records, known } = useKnownRecords(own && record !== null ? undefined : party);
  const names = useMemo(
    () => (party === undefined ? [] : records.map((one) => nameOf(party, one))),
    [party, records],
  );
  const cell = useRef<HTMLDivElement>(null);
  /** What the field was left with: it is judged once the person is done with it, not as they type. */
  const [left, setLeft] = useState<string | null>(null);
  const isLeft = left === typed;
  const name = typed.trim();
  const same =
    party === undefined || name === ''
      ? undefined
      : records.find((one) => normalizeName(nameOf(party, one)) === normalizeName(name));

  const read = readTyped(field, typed);
  const unread = isLeft && typed !== start && 'problem' in read ? read.problem : undefined;
  const message = refusal ?? problem ?? unread;

  const isListed = field.type === 'term';
  const lists = useQuery({ ...taxonomyQuery, enabled: isListed });
  const means = isListed
    ? termsOf(lists.data, field.domain ?? '').find(({ code }) => code === typed)?.plainWords
    : undefined;
  const hint = ((): string | undefined => {
    if (record !== null && typed !== start) {
      if (start === '') return 'Nothing was on record.';
      const was = valueText(field, record.values[field.key], record.values.currency ?? null);
      return isDateOfFigures(kind, field) && typed !== ''
        ? `The figures at ${was} stay on record. Give the ones at this date.`
        : `Was ${was}.`;
    }
    if (party !== undefined && isLeft && known && name !== '') {
      if (own && same !== undefined) return 'On record already.';
      if (!own && same === undefined)
        return `Not on record yet: a new ${partyWord(party)} is opened.`;
    }
    return means ?? says ?? helpOf(kind, field);
  })();

  const candidates =
    refusal === undefined || party === undefined ? [] : candidatesIn(refusal, party, records);
  const answer = (recordId: string | null): void => {
    const meant = candidates.find((one) => one.id === recordId);
    const now = meant === undefined || party === undefined ? name : nameOf(party, meant);
    setLeft(now);
    onName(now, recordId);
    // The answers go once one is given, and the focus stays with the field they were about.
    cell.current?.querySelector('input')?.focus();
  };
  return (
    <div
      ref={cell}
      className={LONG_TEXTS.has(field.key) ? 'is-long' : undefined}
      data-field={field.key}
    >
      <FluentField
        label={field.label}
        required={needed}
        {...(hint === undefined ? {} : { hint })}
        {...(message === undefined
          ? {}
          : { validationState: 'error' as const, validationMessage: message })}
      >
        <FieldInput field={field} typed={typed} names={names} onTyped={onTyped} onDone={setLeft} />
      </FluentField>
      {party === undefined || candidates.length === 0 ? null : (
        <AnswerButtons
          label={`What ${name} is`}
          answers={[
            ...candidates.map((one) => ({
              value: one.id,
              words: candidates.length === 1 ? 'The same' : inFull(party, one),
            })),
            // A name that is on record as it is written is not a new one.
            ...(same === undefined ? [{ value: null, words: 'A new one' }] : []),
          ]}
          given={undefined}
          onAnswer={answer}
        />
      )}
      {own && record === null && isLeft && same !== undefined ? (
        <button type="button" className="pb-btn-quiet" onClick={() => onOpen(same)}>
          Open it to change it
        </button>
      ) : null}
    </div>
  );
}

/** What each field is, with an example, folded away: the words of the entry workbook's field guide. */
function FieldMeanings({ fields }: { fields: readonly BookField[] }): ReactNode {
  return (
    <details className="pb-details pb-book-means">
      <summary>What each field means</summary>
      <dl>
        {fields.map(({ key, label, means, example }) =>
          means === undefined ? null : (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {means}
                {example === undefined ? null : (
                  <span className="pb-meta"> For example: {example}</span>
                )}
              </dd>
            </div>
          ),
        )}
      </dl>
    </details>
  );
}

/** Moves only what the panel shows of itself: the panel is still sliding in while the form begins. */
function bringIntoView(field: HTMLElement): void {
  const body = field.closest('.pb-book-panel-body');
  if (body === null) return;
  const [frame, at] = [body.getBoundingClientRect(), field.getBoundingClientRect()];
  if (at.bottom > frame.bottom) body.scrollTop += at.bottom - frame.top - frame.height / 2;
}

/**
 * Fields under one heading, folded away while the form asks for none of them. It stays as the
 * person leaves it, except that it cannot be folded over a field that needs another look.
 */
function FormPart({
  label,
  asked,
  marked,
  children,
}: {
  label: string;
  asked: boolean;
  marked: boolean;
  children: ReactNode;
}): ReactNode {
  const [left, setLeft] = useState<boolean | null>(null);
  const open = marked || (left ?? asked);
  const fold = useRef<HTMLDetailsElement>(null);
  // On every drawing: the browser folds it by itself, and React would not see that it did.
  useLayoutEffect(() => {
    if (fold.current !== null && fold.current.open !== open) fold.current.open = open;
  });
  return (
    <details
      ref={fold}
      className="pb-details pb-book-part"
      onToggle={(event) => {
        const now = event.currentTarget.open;
        if (now !== open) setLeft(now);
      }}
    >
      <summary>{label}</summary>
      <div className="pb-form-grid pb-book-form">{children}</div>
    </details>
  );
}

/**
 * One record as fields to fill in or to change, drawn from the list of what its kind holds
 * (packages/validation/src/book/kinds.ts). It shows and asks; the panel it stands in sends it.
 */
export function RecordForm({
  id,
  title,
  kind,
  record,
  fixed,
  asks,
  typed,
  start,
  problems,
  refusals,
  beginAt,
  onTyped,
  onName,
  onOpen,
  onSubmit,
}: {
  id: string;
  title: string;
  kind: BookKind;
  record: BookRecord | null;
  fixed: Facts;
  asks?: Asks | undefined;
  /** Only the fields that somebody typed in; the others hold what they start with. */
  typed: Typed;
  start: Typed;
  /** What is wrong, by field, once the person tried to send it. */
  problems: Readonly<Record<string, string>>;
  /** What the API said, by field, of what the form still holds. */
  refusals: Readonly<Record<string, string>>;
  /** The field it was opened for, by key: the form begins there and not at its first. */
  beginAt?: string | undefined;
  onTyped: (key: string, typed: string) => void;
  onName: (field: BookField, name: string, recordId: string | null) => void;
  onOpen: (record: BookRecord) => void;
  onSubmit: () => void;
}): ReactNode {
  const asked = record === null ? groupsAsked(kind, fixed) : [];
  const needed = fieldsNeeded(kind, fixed, record, typed, asks);
  const form = useRef<HTMLFormElement>(null);
  // As it was when the form opened: a phone that is turned moves nobody out of the field they are in.
  const [onPhone] = useState(useNarrowScreen());
  // The panel gives the focus to its first button as it opens; a form begins at its first field, or
  // at the one it was opened for. On a phone that would bring the keyboard up over the form before
  // it is read.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const asked =
        beginAt === undefined ? null : form.current?.querySelector(`[data-field="${beginAt}"]`);
      const first = (asked ?? form.current)?.querySelector<HTMLElement>('input, button, textarea');
      if (onPhone) form.current?.focus({ preventScroll: true });
      else if (first) {
        first.focus({ preventScroll: true });
        bringIntoView(first);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [onPhone, beginAt]);

  const { parts, typeField } = BOOK_KIND_SPECS[kind];
  const shown = fieldsShown(kind, fixed, record);
  const holds = (key: string): string => typed[key] ?? start[key] ?? '';
  // A page that has settled the type does not ask for it: new terms of a class are of its own.
  const type = typeField === undefined ? '' : (fixed[typeField] ?? holds(typeField));
  /** Whether a field is one to fill in here: the type has it, something stands in it, or it was asked for. */
  const isAsked = ({ key, forTypes }: BookField): boolean =>
    forTypes === undefined ||
    forTypes.includes(type) ||
    holds(key) !== '' ||
    key === beginAt ||
    needed.has(key);
  const asField = (field: BookField): ReactNode => (
    <RecordField
      key={field.key}
      kind={kind}
      field={field}
      needed={needed.has(field.key)}
      says={asks?.[field.key]}
      record={record}
      typed={holds(field.key)}
      start={start[field.key] ?? ''}
      problem={problems[field.key]}
      refusal={refusals[field.key]}
      onTyped={(text) => onTyped(field.key, text)}
      onName={(name, recordId) => onName(field, name, recordId)}
      onOpen={onOpen}
    />
  );
  return (
    <form
      ref={form}
      tabIndex={-1}
      id={id}
      noValidate
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {asked.length === 0 ? null : <p className="pb-meta pb-book-form-asks">{asked.join(' ')}</p>}
      {parts === undefined ? (
        <div className="pb-form-grid pb-book-form">{shown.map(asField)}</div>
      ) : (
        parts.map((part) => {
          const fields = shown.filter(({ key }) => part.fields.includes(key));
          return fields.length === 0 ? null : (
            <FormPart
              key={part.label}
              label={part.label}
              asked={fields.some(isAsked)}
              marked={fields.some(({ key }) => key in problems || key in refusals)}
            >
              {fields.map(asField)}
            </FormPart>
          );
        })
      )}
      <FieldMeanings fields={shown} />
    </form>
  );
}
