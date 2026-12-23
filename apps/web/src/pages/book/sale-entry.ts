import { D, partSold } from '@pb/calc';
import type { BookFile, BookSaleBody, BookSaleSort, BookSaleStart } from '@pb/contracts';
import { SALE_SPECS } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { formatDate, formatMoic } from '../../lib/format.js';
import { amountText, sentence, valueText } from './book.js';
import { asTyped, readTyped } from './form-values.js';
import { NEEDED, WAITS } from './record-entry.js';
import type { Typed } from './record-entry.js';

/*
 * A sale in its form (decision 0041, D27): what is asked for each sort of it, what the record offers
 * for the day that is typed, what was typed as the API takes it, and what became of it. Pure: the
 * form itself is SalePanel.tsx.
 */

export interface SaleNow {
  sort: BookSaleSort;
  /** Only the fields that somebody typed in. */
  typed: Typed;
  /** The investment as the record has it on that day; undefined until it has been read. */
  start: BookSaleStart | undefined;
  /** What the sale brought or still waits for, where that is on record: named, and not asked. */
  paymentId?: string | undefined;
  noticeId?: string | undefined;
}

/** The fields that stand under each other: a day beside its amount, and a share beside its day. */
const TOGETHER: readonly (readonly string[])[] = [
  ['soldOn', 'shareSold'],
  ['costSold', 'costLeft'],
  ['received', 'receivedOn'],
  ['toCome', 'expectedOn'],
  ['valueLeft'],
];

const isAsked = (key: string, { start, paymentId, noticeId }: SaleNow): boolean => {
  if (key === 'costLeft') return start?.costHeld === null;
  if (key === 'received' || key === 'receivedOn') return paymentId === undefined;
  if (key === 'toCome' || key === 'expectedOn') return noticeId === undefined;
  return true;
};

/** The fields the form asks for now, as they stand together; a group that asks for none is not there. */
export const saleFields = (now: SaleNow): BookField[][] =>
  TOGETHER.map((keys) =>
    SALE_SPECS[now.sort].fields.filter(({ key }) => keys.includes(key) && isAsked(key, now)),
  ).filter((fields) => fields.length > 0);

/** An amount or a share as it was typed; null for a gap and for what cannot be read. */
function readAs(key: string, type: BookField['type'], { typed }: SaleNow): string | null {
  const read = readTyped({ type }, typed[key] ?? '');
  return 'problem' in read ? null : read.value;
}

/** The share that went, once it is one: more than nothing and less than all of it. */
function shareOf(now: SaleNow): string | null {
  const share = readAs('shareSold', 'percent', now);
  return share === null || D(share).lte(0) || D(share).gte(1) ? null : share;
}

/** The cost of the part in proportion to its share: an offer, that the person may change. */
export function costOffered(now: SaleNow): string | null {
  const costHeld = now.start?.costHeld ?? null;
  const shareSold = shareOf(now);
  if (now.sort !== 'part' || costHeld === null || shareSold === null) return null;
  return partSold({ costHeld, shareSold, costSold: '0', received: null, toCome: '0' }).costOffered;
}

/** What stands in a field: what was typed, or the cost that is offered. */
export function saleText(key: string, now: SaleNow): string {
  const typed = now.typed[key];
  if (typed !== undefined || key !== 'costSold') return typed ?? '';
  return asTyped({ type: 'amount' }, costOffered(now));
}

/** What the form cannot be sent without. */
export function saleNeeds(now: SaleNow): ReadonlySet<string> {
  const toCome = readAs('toCome', 'amount', now);
  const isNeeded = ({ key, required }: BookField): boolean =>
    required === true ||
    key === 'costLeft' ||
    (key === 'expectedOn' && toCome !== null && !D(toCome).isZero()) ||
    (key === 'valueLeft' && (now.start?.valueOnDay ?? null) !== null);
  return new Set(
    saleFields(now)
      .flat()
      .filter(isNeeded)
      .map(({ key }) => key),
  );
}

export interface ReadSale {
  /** What was given, as it travels. */
  values: Record<string, string>;
  /** What is wrong, by field. */
  problems: Record<string, string>;
}

export function readSale(now: SaleNow): ReadSale {
  const needed = saleNeeds(now);
  const values: Record<string, string> = {};
  const problems: Record<string, string> = {};
  for (const field of saleFields(now).flat()) {
    const read = readTyped(field, saleText(field.key, now));
    if ('problem' in read) problems[field.key] = read.problem;
    else if (read.value !== null) values[field.key] = read.value;
    else if (needed.has(field.key)) problems[field.key] = NEEDED;
  }
  return { values, problems };
}

export function saleBody(
  investmentId: string,
  now: SaleNow,
  { values }: ReadSale,
  reason: string | null,
): BookSaleBody {
  const { sort, start, paymentId, noticeId } = now;
  const isWriteOff = sort === 'write_off';
  return {
    investmentId,
    sort,
    values,
    ...(paymentId === undefined || isWriteOff ? {} : { paymentId }),
    ...(noticeId === undefined || isWriteOff ? {} : { noticeId }),
    // The offer rests on it: with another cost on record by now, the API asks for a new look.
    ...(sort === 'part' && start !== undefined ? { costShown: start.costHeld } : {}),
    ...(reason === null ? {} : { reason }),
  };
}

/* ---- What the form says ---- */

const money = (amount: string, { start }: SaleNow): string =>
  amountText(amount, start?.currency ?? null);
const shareText = (share: string): string => asTyped({ type: 'percent' }, share);

/** What the record says beside a field; undefined where the field's own words are enough. */
export function saleHint(key: string, now: SaleNow): string | undefined {
  const { start, typed } = now;
  if (start === undefined) return undefined;
  if (key === 'soldOn' && start.exitDate !== null)
    return `On record as sold on ${formatDate(start.exitDate)}.`;
  if (key === 'costSold') {
    const { costHeld } = start;
    const offered = costOffered(now);
    if (costHeld === null)
      return 'What the part had cost. The record does not say what was invested.';
    if (offered === null) return `Of the ${money(costHeld, now)} at cost just before.`;
    return typed.costSold === undefined
      ? `Offered in proportion: ${shareText(shareOf(now) ?? '0')}% of the ${money(costHeld, now)} at cost. Change it if your records say otherwise.`
      : `In proportion it would be ${money(offered, now)}.`;
  }
  if (key === 'valueLeft') {
    const { valueOnDay, valueBefore } = start;
    if (valueOnDay !== null)
      return `A value of ${money(valueOnDay, now)} is on record for this day. This takes its place, with a reason. Leave out what is still to come.`;
    if (valueBefore !== null)
      return `Without what is still to come. The last value of all of it was ${money(valueBefore.amount, now)} at ${formatDate(valueBefore.asOf)}.`;
  }
  return undefined;
}

/** What else on record the person should know of before it is sent. */
export function saleNotes(now: SaleNow): string[] {
  const { start, sort } = now;
  if (start === undefined) return [];
  const { valueAfter, partsSold, hasClasses } = start;
  const before = partsSold.map((p) => `${shareText(p.shareSold)}% on ${formatDate(p.soldOn)}`);
  return [
    ...(before.length === 0 ? [] : [`Sold before: ${before.join(', ')}.`]),
    ...(valueAfter === null
      ? []
      : [
          `A value of ${money(valueAfter.amount, now)} at ${formatDate(valueAfter.asOf)} is on record, after this day, and counts from then on. Correct it if it leaves this out.`,
        ]),
    ...(hasClasses && sort !== 'write_off'
      ? ['The number of its shares stays as it is on the Securities tab. Change it there too.']
      : []),
  ];
}

/** What the part brings for what it had cost; null until the form says it. */
export function partMade(now: SaleNow): string | null {
  const { start, paymentId, noticeId } = now;
  const shareSold = shareOf(now);
  const cost = readTyped({ type: 'amount' }, saleText('costSold', now));
  const costSold = 'problem' in cost ? null : cost.value;
  if (now.sort !== 'part' || shareSold === null || costSold === null) return null;
  const costHeld = start?.costHeld ?? null;
  if (costHeld !== null && D(costSold).gt(costHeld)) return null;
  const received =
    paymentId === undefined
      ? readAs('received', 'amount', now)
      : (start?.payments.find(({ id }) => id === paymentId)?.amount ?? null);
  const toCome =
    noticeId === undefined
      ? readAs('toCome', 'amount', now)
      : (start?.notices.find(({ id }) => id === noticeId)?.amount ?? null);
  const made = partSold({ costHeld, shareSold, costSold, received, toCome: toCome ?? '0' });
  if (made.proceeds === null || made.gain === null) return null;
  const gain = D(made.gain);
  const isLoss = gain.isNegative();
  return [
    `The part brings ${money(made.proceeds, now)} for what had cost ${money(costSold, now)}:`,
    `a ${isLoss ? 'loss' : 'gain'} of ${money(gain.abs().toFixed(), now)}${made.multiple === null ? '' : `, ${formatMoic(made.multiple)} its cost`}.`,
  ].join(' ');
}

/** Money of the investment that is on record and may be the sale's own, as the form offers it. */
export const paymentChoices = (now: SaleNow): { value: string; words: string }[] =>
  (now.start?.payments ?? []).map(({ id, date, flowType, amount }) => ({
    value: id,
    words: `${money(amount, now)} on ${formatDate(date)}, ${valueText({ type: 'term' }, flowType, null).toLowerCase()}`,
  }));
export const noticeChoices = (now: SaleNow): { value: string; words: string }[] =>
  (now.start?.notices ?? []).map(({ id, dueDate, amount }) => ({
    value: id,
    words: `${money(amount, now)} due ${formatDate(dueDate)}`,
  }));

const DONE: Readonly<Record<BookSaleSort, string>> = {
  whole: 'Sale recorded',
  part: 'Sale of a part recorded',
  write_off: 'Written off to zero',
};

/** What the form did, from the answer: never from what was asked. */
export function soldWords(
  sort: BookSaleSort,
  about: string,
  { rows }: Pick<BookFile, 'rows'>,
): string {
  if (!rows.every(({ status }) => status === 'promoted')) return WAITS;
  const found = rows
    .flatMap(({ findings }) => findings)
    .filter(({ severity }) => severity !== 'error')
    .map(({ message }) => sentence(message));
  const isSame = rows.every(({ effect }) => effect === 'unchanged');
  return [
    isSame
      ? `Nothing changed: ${about} is on record as you entered it.`
      : `${DONE[sort]}: ${about}.`,
    ...found,
  ].join(' ');
}
