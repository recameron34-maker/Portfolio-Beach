import type { BookSaleSort } from '@pb/contracts';
import type { BookField } from './kinds.js';

/*
 * What the form that records a sale asks (decision 0041, D27). A sale is no kind of record: what it
 * leaves are ordinary rows of the book, an exit date or a part sold, the payment, the notice of what
 * is still to come and the value of what is still owed. These are the few things a person knows of
 * it, from which those rows are made (apps/api/src/book/sale.ts), checked the way every field of
 * the book is.
 */

export interface SaleSpec {
  /** "All of it", as the choice says it. */
  label: string;
  /** What it does to the record, in one sentence. */
  says: string;
  fields: readonly BookField[];
}

const soldOn: BookField = {
  key: 'soldOn',
  label: 'Sold on',
  type: 'date',
  required: true,
  help: 'The day it was agreed or closed, as your records have it.',
};
const received: BookField = {
  key: 'received',
  label: 'Received',
  type: 'amount',
  required: true,
  help: 'What was paid for it so far. 0 when nothing has come yet.',
};
const receivedOn: BookField = {
  key: 'receivedOn',
  label: 'Received on',
  type: 'date',
  help: 'Left empty, it is the day of the sale.',
};
const toCome: BookField = {
  key: 'toCome',
  label: 'Still to come',
  type: 'amount',
  help: 'What is held back or paid later. Leave it empty when nothing is.',
};
const expectedOn: BookField = {
  key: 'expectedOn',
  label: 'Expected on',
  type: 'date',
  help: 'The day the rest is due, or when you expect it.',
};

export const SALE_SPECS: Readonly<Record<BookSaleSort, SaleSpec>> = {
  whole: {
    label: 'All of it',
    says: 'It has an exit date from then on, and is worth what is still owed for it.',
    fields: [soldOn, received, receivedOn, toCome, expectedOn],
  },
  part: {
    label: 'A part of it',
    says: 'It stays an investment, with the cost and the value of what is left.',
    fields: [
      soldOn,
      {
        key: 'shareSold',
        label: 'Part sold',
        type: 'percent',
        required: true,
        help: 'The share that went of what was held just before.',
      },
      {
        key: 'costSold',
        label: 'Cost of the part sold',
        type: 'amount',
        required: true,
        help: 'What the part sold had cost.',
      },
      {
        key: 'costLeft',
        label: 'Cost of what is left',
        type: 'amount',
        help: 'Only when the record does not say what was invested.',
      },
      received,
      receivedOn,
      toCome,
      expectedOn,
      {
        key: 'valueLeft',
        label: 'Value of what is left',
        type: 'amount',
        help: 'What the part still held is worth on that day, without what is still to come.',
      },
    ],
  },
  write_off: {
    label: 'Written off to zero',
    says: 'It stays an investment, worth nothing from that day on.',
    fields: [
      {
        key: 'soldOn',
        label: 'Written off on',
        type: 'date',
        required: true,
        help: 'The day from which it is worth nothing.',
      },
    ],
  },
};
