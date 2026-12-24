import type {
  BookLink,
  BookParty,
  BookReading,
  BookRecord,
  BookRow,
  BookSheet,
} from '@pb/contracts';
import { bookField, bookFieldsOf } from '@pb/validation';
import type { BookAnswer } from './answers.js';
import { INVESTMENT_NUMBER, isPaper, isReadByWords, RECORD_LACKED, withNeeds } from './book.js';
import type { SheetNeed } from './book.js';
import type { Typed } from './record-entry.js';

/*
 * A paper about something that is not on record. Nothing in it is wrong: either the commitment it
 * is of is still to be added, or it is about an investment the book has, which the paper names
 * only by the fund that calls the money. Both can be settled where the paper is read.
 */

type LackedRecord = (typeof RECORD_LACKED)[keyof typeof RECORD_LACKED];

/** What of the row says that a record is missing, and of which kind that is. */
function lackOf(row: BookRow): { kind: LackedRecord; message: string } | null {
  for (const { severity, code, message } of row.findings)
    if (severity === 'error' && Object.hasOwn(RECORD_LACKED, code))
      return { kind: RECORD_LACKED[code as keyof typeof RECORD_LACKED], message };
  return null;
}

/** Asks of each paper in a file what it is about, when what it names is not on record. */
export function withSubjects(reading: BookReading): BookReading {
  return withNeeds(reading, (sheet: BookSheet): SheetNeed[] => {
    if (!isReadByWords(isPaper(reading), sheet)) return [];
    const [row, ...others] = reading.rows.filter((one) => one.sheet === sheet.name);
    // The companies of one report are what it says of a fund: it is about none of them.
    if (row === undefined || others.length > 0) return [];
    const lack = lackOf(row);
    if (lack === null || bookField(row.kind, INVESTMENT_NUMBER) === undefined) return [];
    return [
      {
        field: INVESTMENT_NUMBER,
        label: 'the investment or commitment it is about',
        reason: lack.message,
      },
    ];
  });
}

const linkOf = (row: BookRow, party: BookParty): BookLink | undefined =>
  row.links.find((link) => link.party === party);

/** The record a row lacks, and what the form for it starts with: the names, as they are on record. */
export function recordLacked(row: BookRow): { kind: LackedRecord; begin: Typed } | null {
  const lack = lackOf(row);
  if (lack === null) return null;
  const begin = bookFieldsOf(lack.kind).flatMap(({ key, party }): [string, string][] => {
    const link = party === undefined ? undefined : linkOf(row, party);
    return link === undefined ? [] : [[key, link.recordName ?? link.name]];
  });
  return { kind: lack.kind, begin: Object.fromEntries(begin) };
}

/**
 * The investments a paper can be about: those of the vehicle it names, or any when it names none.
 * One that is held through the fund of the paper is most likely what is meant, so it comes first.
 */
export function investmentsFor(row: BookRow, holdings: readonly BookRecord[]): BookAnswer[] {
  const vehicle = linkOf(row, 'vehicle');
  const fund = linkOf(row, 'fund')?.recordName ?? null;
  const isThrough = ({ values }: BookRecord): boolean => fund !== null && values.fund === fund;
  return holdings
    .filter(({ values }) => vehicle === undefined || values.vehicle === vehicle.recordName)
    .sort((a, b) => Number(isThrough(b)) - Number(isThrough(a)))
    .flatMap(({ title, values }): BookAnswer[] => {
      const number = values[INVESTMENT_NUMBER] ?? null;
      const words = vehicle === undefined ? title : (values.company ?? title);
      return number === null ? [] : [{ value: number, words }];
    });
}
