import type { ValueKind } from '@pb/contracts';
import type { BookField, BookFieldType } from './kinds.js';

/** What the value of a field is in a file (decision 0041, D31); one that is not here is told in words. */
const KINDS: Readonly<Partial<Record<BookFieldType, ValueKind>>> = {
  amount: 'money',
  signed: 'money',
  percent: 'percent',
  multiple: 'multiple',
  quantity: 'number',
  count: 'count',
  year: 'year',
  date: 'day',
  quarter_end: 'day',
};
export const valueKindOf = ({ type }: Pick<BookField, 'type'>): ValueKind => KINDS[type] ?? 'text';
