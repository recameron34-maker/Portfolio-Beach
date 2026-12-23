import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Field as FluentField, Input } from '@fluentui/react-components';
import { ArrowExit16Regular } from '@fluentui/react-icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BOOK_SALE_SORTS } from '@pb/contracts';
import type { BookSaleSort, InvestmentDetail } from '@pb/contracts';
import { SALE_SPECS } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { isReason, MIN_REASON_LENGTH } from '../../lib/workflow.js';
import { AnswerChoice } from './AnswerButtons.js';
import { saleStartQuery, useRecordSale } from './api.js';
import { FieldInput } from './FieldInput.js';
import { useFormStart } from './form-start.js';
import { readTyped } from './form-values.js';
import { useIsHere } from './is-here.js';
import { useLeaveQuestion } from './leave-question.js';
import { useMayEnter } from './may.js';
import { usePanelClose } from './panel-close.js';
import { isTouched, notEnteredWords, refusalOf } from './record-entry.js';
import type { Refusal, Typed } from './record-entry.js';
import { FormCommands, LeaveQuestion } from './RecordPanel.js';
import {
  noticeChoices,
  partMade,
  paymentChoices,
  readSale,
  saleBody,
  saleFields,
  saleHint,
  saleNeeds,
  saleNotes,
  saleText,
  soldWords,
} from './sale-entry.js';
import type { SaleNow } from './sale-entry.js';
import { PanelRefusal, SidePanel } from './SidePanel.js';

type Said = (tone: 'good' | 'bad', words: string) => void;

const TITLE = 'Record a sale';
/** Money that is not on record yet: the form asks for it. */
const NEW = 'new';
const SORTS = BOOK_SALE_SORTS.map((sort) => ({ value: sort, words: SALE_SPECS[sort].label }));

function SaleField({
  field,
  needed,
  hint,
  text,
  message,
  onTyped,
}: {
  field: BookField;
  needed: boolean;
  hint: string | undefined;
  text: string;
  /** What is wrong with it: as the form or the API said. */
  message: string | undefined;
  onTyped: (text: string) => void;
}): ReactNode {
  /** What it was left with: it is judged once the person is done with it, not as they type. */
  const [left, setLeft] = useState<string | null>(null);
  const read = readTyped(field, text);
  const unread = left === text && 'problem' in read ? read.problem : undefined;
  const wrong = message ?? unread;
  return (
    <div data-field={field.key}>
      <FluentField
        label={field.label}
        required={needed}
        {...(hint === undefined ? {} : { hint })}
        {...(wrong === undefined
          ? {}
          : { validationState: 'error' as const, validationMessage: wrong })}
      >
        <FieldInput field={field} typed={text} onTyped={onTyped} onDone={setLeft} />
      </FluentField>
    </div>
  );
}

/** Why a value is changed, or why it is nothing now: kept with it, and asked for in so many words. */
function ReasonField({
  id,
  label,
  why,
  reason,
  onReason,
}: {
  id: string;
  label: string;
  /** What asks for it; null while nothing has been tried. */
  why: string | null;
  reason: string;
  onReason: (reason: string) => void;
}): ReactNode {
  return (
    <FluentField
      label={label}
      required
      {...(why === null || isReason(reason)
        ? {}
        : {
            validationState: 'error' as const,
            validationMessage: `${why} At least ${MIN_REASON_LENGTH} characters.`,
          })}
    >
      <Input id={id} value={reason} onChange={(_e, data) => onReason(data.value)} />
    </FluentField>
  );
}

/** The answers of a sale, as they stand together; the panel they stand in sends them. */
function SaleForm({
  id,
  now,
  messages,
  onSort,
  onPayment,
  onNotice,
  onTyped,
  onSubmit,
  children,
}: {
  id: string;
  now: SaleNow;
  messages: Readonly<Record<string, string>>;
  onSort: (sort: BookSaleSort) => void;
  onPayment: (id: string | undefined) => void;
  onNotice: (id: string | undefined) => void;
  onTyped: (key: string, text: string) => void;
  onSubmit: (close: () => void) => void;
  /** What follows the fields. */
  children?: ReactNode;
}): ReactNode {
  const form = useRef<HTMLFormElement>(null);
  const close = usePanelClose();
  useFormStart(form);
  const needed = saleNeeds(now);
  const made = partMade(now);
  const isWriteOff = now.sort === 'write_off';
  const [payments, notices] = [paymentChoices(now), noticeChoices(now)];
  const choice = (
    label: string,
    choices: typeof payments,
    given: string | undefined,
    onGiven: (id: string | undefined) => void,
  ): ReactNode =>
    isWriteOff || choices.length === 0 ? null : (
      <AnswerChoice
        label={label}
        answers={[{ value: NEW, words: 'Not on record yet' }, ...choices]}
        given={given ?? NEW}
        onAnswer={(value) => onGiven(value === NEW ? undefined : value)}
      />
    );
  const asField = (field: BookField): ReactNode => (
    <SaleField
      key={field.key}
      field={field}
      needed={needed.has(field.key)}
      hint={saleHint(field.key, now) ?? field.help}
      text={saleText(field.key, now)}
      message={messages[field.key]}
      onTyped={(text) => onTyped(field.key, text)}
    />
  );
  const fields = saleFields(now);
  /** The fields of the sale itself, of what came for it, of what is to come and of what is left. */
  const groupWith = (...keys: string[]): ReactNode =>
    fields
      .filter((group) => group.some(({ key }) => keys.includes(key)))
      .map((group) => (
        <div key={group[0]?.key} className="pb-form-grid pb-book-form">
          {group.map(asField)}
        </div>
      ));
  return (
    <form
      ref={form}
      tabIndex={-1}
      id={id}
      noValidate
      aria-label={TITLE}
      className="pb-book-sale"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(close);
      }}
    >
      <div>
        <AnswerChoice
          label="What was sold"
          answers={SORTS}
          given={now.sort}
          onAnswer={(value) => {
            const sort = BOOK_SALE_SORTS.find((one) => one === value);
            if (sort !== undefined) onSort(sort);
          }}
        />
        <p className="pb-meta">{SALE_SPECS[now.sort].says}</p>
      </div>
      {groupWith('soldOn', 'costSold')}
      {choice('What was received', payments, now.paymentId, onPayment)}
      {groupWith('received')}
      {choice('What is still to come', notices, now.noticeId, onNotice)}
      {groupWith('toCome', 'valueLeft')}
      {children}
      {made === null ? null : <p data-testid="part-made">{made}</p>}
      {saleNotes(now).map((note) => (
        <p key={note} className="pb-meta">
          {note}
        </p>
      ))}
    </form>
  );
}

/**
 * A sale of an investment as a person knows it (decision 0041, D27): all of it, a part of it, or a
 * write-off to zero. What the record holds on the day typed is offered and said beside the fields;
 * the API makes the rows of the book from the answers and keeps all of them or none.
 */
function SalePanel({
  detail: d,
  onSaid,
  onClosed,
}: {
  detail: InvestmentDetail;
  onSaid: Said;
  onClosed: () => void;
}): ReactNode {
  const formId = useId();
  const reasonId = useId();
  const record = useRecordSale();
  const isOpen = useIsHere();
  /** What is on record of the sale already: a day alone, with nothing of its money. */
  const begin: Typed = d.exitDate === null ? {} : { soldOn: d.exitDate };
  const [sort, setSort] = useState<BookSaleSort>('whole');
  const [typed, setTyped] = useState<Typed>(begin);
  const [paymentId, setPaymentId] = useState<string>();
  const [noticeId, setNoticeId] = useState<string>();
  const [reason, setReason] = useState('');
  /** Why a reason is needed, once the API has said so. */
  const [why, setWhy] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [refused, setRefused] = useState<{ refusal: Refusal; typed: Typed } | null>(null);

  const day = readTyped({ type: 'date' }, typed.soldOn ?? '');
  const start = useQuery({
    ...saleStartQuery(d.id, 'problem' in day ? null : day.value),
    placeholderData: keepPreviousData,
  });
  const now: SaleNow = { sort, typed, start: start.data, paymentId, noticeId };
  // Of another day the record may hold other money: what is not offered any more is not chosen.
  const isOffered = (id: string | undefined, of: readonly { id: string }[] | undefined): boolean =>
    id === undefined || of === undefined || of.some((one) => one.id === id);
  if (!isOffered(paymentId, start.data?.payments)) setPaymentId(undefined);
  if (!isOffered(noticeId, start.data?.notices)) setNoticeId(undefined);

  const read = readSale(now);
  const isWriteOff = sort === 'write_off';
  const asksWhy = isWriteOff || why !== null;
  const problems = tries === 0 ? {} : read.problems;
  // What was refused stands only as long as the field holds what was sent.
  const refusals = Object.fromEntries(
    Object.entries(refused?.refusal.fields ?? {}).filter(
      ([key]) => refused?.typed[key] === typed[key],
    ),
  );
  const messages = { ...problems, ...refusals };
  const lacksReason = tries > 0 && asksWhy && !isReason(reason);
  const marked = Object.keys(messages).length + (lacksReason ? 1 : 0);

  useEffect(() => {
    if (tries === 0) return;
    const first = document
      .getElementById(formId)
      ?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (first ?? document.getElementById(reasonId))?.focus();
  }, [tries, refused, formId, reasonId]);

  const { leaving, mayClose, stay, goOn } = useLeaveQuestion(
    () => !record.isPending && (isTouched(begin, typed) || reason.trim() !== ''),
  );

  const about = `${d.companyName} in ${d.vehicleName}`;
  const submit = (close: () => void): void => {
    if (record.isPending) return;
    setTries((n) => n + 1);
    if (Object.keys(read.problems).length > 0 || (asksWhy && !isReason(reason))) return;
    setRefused(null);
    record.mutateAsync(saleBody(d.id, now, read, asksWhy ? reason.trim() : null)).then(
      (file) => {
        onSaid('good', soldWords(sort, about, file));
        close();
      },
      (error: unknown) => {
        const refusal = refusalOf(error, saleFields(now).flat());
        if (!isOpen.current) {
          onSaid('bad', notEnteredWords(TITLE, error, refusal));
          return;
        }
        if (refusal.reason !== null) setWhy(refusal.reason);
        setRefused({ refusal, typed });
      },
    );
  };

  const words = leaving
    ? ['What you typed is not saved.']
    : [
        ...(marked === 0
          ? []
          : [
              marked === 1
                ? 'Nothing was saved: 1 field needs another look.'
                : `Nothing was saved: ${marked} fields need another look.`,
            ]),
        ...(refused?.refusal.rest ?? []),
      ];
  const reasonField = (label: string, asked: string): ReactNode => (
    <ReasonField
      id={reasonId}
      label={label}
      why={why ?? (lacksReason ? asked : null)}
      reason={reason}
      onReason={(text) => {
        setReason(text);
        goOn();
      }}
    />
  );
  return (
    <SidePanel
      title={TITLE}
      meta={about}
      mayClose={mayClose}
      onClosed={onClosed}
      foot={
        <>
          <PanelRefusal words={words} />
          {isWriteOff || why === null || leaving ? null : reasonField('Reason', why)}
          {leaving ? (
            <LeaveQuestion onStay={stay} />
          ) : (
            <FormCommands
              formId={formId}
              label={TITLE}
              pending={record.isPending}
              mayClose={mayClose}
            />
          )}
        </>
      }
    >
      <SaleForm
        id={formId}
        now={now}
        messages={messages}
        onSort={(next) => {
          setSort(next);
          setTries(0);
          setRefused(null);
          setWhy(null);
          goOn();
        }}
        onPayment={setPaymentId}
        onNotice={setNoticeId}
        onTyped={(key, text) => {
          setTyped((was) => ({ ...was, [key]: text }));
          goOn();
        }}
        onSubmit={submit}
      >
        {isWriteOff
          ? reasonField('Why it is worth nothing', 'The reason is kept with the value.')
          : null}
        {start.isError ? (
          <p className="pb-meta">
            What is on record for this day could not be read, so nothing is offered. You can record
            the sale all the same.
          </p>
        ) : null}
      </SaleForm>
    </SidePanel>
  );
}

/** "Record a sale" on the page of an investment, for the roles that enter records. */
export function SaleButton({
  detail,
  onSaid,
}: {
  detail: InvestmentDetail;
  onSaid: Said;
}): ReactNode {
  const mayEnter = useMayEnter('holding');
  const [isOpen, setIsOpen] = useState(false);
  if (!mayEnter) return null;
  return (
    <>
      <Button icon={<ArrowExit16Regular />} onClick={() => setIsOpen(true)}>
        {TITLE}
      </Button>
      {isOpen ? (
        <SalePanel detail={detail} onSaid={onSaid} onClosed={() => setIsOpen(false)} />
      ) : null}
    </>
  );
}
