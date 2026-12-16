import type { DecimalInput } from './decimal.js';
import { CalcError, D, Decimal, ZERO } from './decimal.js';
import type { IsoDate } from './dates.js';
import { parseIso } from './dates.js';
import type { LackingRecord, SecuritiesTerm } from './terms.js';
import { LACKING_RECORDS, SECURITIES_TERMS, SECURITY_TYPES, SHARE_COUNT_PLACES } from './terms.js';

/*
 * What the rules of docs/08 section 15 share when they read a company's record: how an input no
 * record can hold is refused, how a figure, a code and a date are read, which versions of a class
 * are in effect on a date, and how the records that lack a term are listed. `securities.ts` (rules
 * 15.1 to 15.6 and 15.10) and `waterfall.ts` (rule 15.7) both read through these, so the two never
 * differ on what a record says. Nothing here is part of the library's public surface but the two
 * record types, which `securities.ts` exports.
 */

export function refuse(message: string): never {
  throw new CalcError(message, 'invalid_securities_input');
}

export function listed(missing: ReadonlySet<SecuritiesTerm>): SecuritiesTerm[] {
  return SECURITIES_TERMS.filter((term) => missing.has(term));
}

/** A figure of the record, never below zero. */
export function figure(raw: DecimalInput, what: string): Decimal {
  const value = D(raw);
  if (value.lt(ZERO)) refuse(`${what} cannot be below zero`);
  return value;
}

/** A figure the record may not hold: nothing stays nothing. */
export function amount(raw: DecimalInput | null | undefined, what: string): Decimal | null {
  return raw === null || raw === undefined ? null : figure(raw, what);
}

/** A price a rule divides by: above zero. */
export function divisor(raw: DecimalInput | null | undefined, what: string): Decimal | null {
  const value = amount(raw, what);
  if (value?.isZero() === true) refuse(`${what} must be above zero`);
  return value;
}

export function code<T extends string>(
  raw: string | null,
  among: readonly T[],
  what: string,
): T | null {
  if (raw === null) return null;
  const found = among.find((known) => known === raw);
  return found ?? refuse(`not a code of ${what}: ${raw}`);
}

export function places(raw: number | null, most: number, what: string): number | null {
  if (raw === null) return null;
  if (!Number.isInteger(raw) || raw < 0 || raw > most) {
    refuse(`${what} must be a whole number from 0 to ${String(most)}`);
  }
  return raw;
}

export function day(raw: IsoDate | null): IsoDate | null {
  if (raw !== null) parseIso(raw);
  return raw;
}

/** The versions of a class in effect on a date, earliest first; one version a date. */
export function inEffect<T extends { effectiveFrom: IsoDate }>(
  versions: readonly T[],
  asOf: IsoDate,
): T[] {
  parseIso(asOf);
  const dates = versions.map((version) => day(version.effectiveFrom));
  if (new Set(dates).size !== dates.length) refuse('two versions take effect on one date');
  // ISO dates of the calendar sort as text.
  return versions
    .filter((version) => version.effectiveFrom <= asOf)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
}

/** A record that lacks terms a rule needs: a table by its date, an event by its key, a class by its id. */
export interface RecordLacking {
  record: LackingRecord;
  key: string;
  terms: SecuritiesTerm[];
}

/** What records lack, kept in one order: the table, then events, then classes, each by its key. */
export class Lacks {
  private readonly found = new Map<
    string,
    { record: LackingRecord; key: string; terms: Set<SecuritiesTerm> }
  >();

  add(record: LackingRecord, key: string, ...terms: SecuritiesTerm[]): void {
    const id = `${record}\u0000${key}`;
    const row = this.found.get(id) ?? { record, key, terms: new Set<SecuritiesTerm>() };
    for (const term of terms) row.terms.add(term);
    this.found.set(id, row);
  }

  merge(rows: readonly RecordLacking[]): void {
    for (const row of rows) this.add(row.record, row.key, ...row.terms);
  }

  get any(): boolean {
    return this.found.size > 0;
  }

  list(): RecordLacking[] {
    const order = (record: LackingRecord): number => LACKING_RECORDS.indexOf(record);
    return [...this.found.values()]
      .sort((a, b) =>
        a.record !== b.record ? order(a.record) - order(b.record) : byText(a.key, b.key),
      )
      .map(({ record, key, terms }) => ({ record, key, terms: listed(terms) }));
  }
}

/** Text in the order of its code units, which is the order both implementations sort ids in. */
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A change the record states with its sign; nothing stays nothing. */
export function signed(raw: DecimalInput | null | undefined): Decimal | null {
  return raw === null || raw === undefined ? null : D(raw);
}

/** A count at the eight places it is recorded with, to be set against zero or another count. */
export const counted = (count: Decimal): Decimal =>
  count.toDecimalPlaces(SHARE_COUNT_PLACES, Decimal.ROUND_HALF_UP);

/** A class of a company's stack as the record holds it: its type and every Current version. */
export interface SecurityClassRecord<V extends { effectiveFrom: IsoDate }> {
  id: string;
  securityType: string;
  versions: readonly V[];
}

/** The classes of a stack by id; each of a type of its domain, once. */
export function classesOf<C extends SecurityClassRecord<{ effectiveFrom: IsoDate }>>(
  raw: readonly C[],
): Map<string, C> {
  const classes = new Map<string, C>();
  for (const cls of raw) {
    code(cls.securityType, SECURITY_TYPES, 'security_type');
    if (classes.has(cls.id)) refuse('a class is on record once');
    classes.set(cls.id, cls);
  }
  return classes;
}

/** The classes a stack's tables, events, movements and versions name. */
export interface NamedByAStack {
  tables: readonly { lines: readonly { classId: string }[] }[];
  events: readonly { classId: string | null; counterClassId?: string | null }[];
  movements: readonly { classId: string }[];
}

/** Every class a table, an event, a movement or a version of a stack names is on record. */
export function namedOnRecord(
  classes: ReadonlyMap<
    string,
    SecurityClassRecord<{ effectiveFrom: IsoDate; underlyingClassId: string | null }>
  >,
  input: NamedByAStack,
): void {
  const onRecord = (...names: (string | null | undefined)[]): void => {
    for (const name of names) {
      if (name !== null && name !== undefined && !classes.has(name)) {
        refuse('a record names a class that is not on record');
      }
    }
  };
  for (const table of input.tables) onRecord(...table.lines.map((line) => line.classId));
  for (const event of input.events) onRecord(event.classId, event.counterClassId);
  onRecord(...input.movements.map((movement) => movement.classId));
  for (const cls of classes.values()) {
    onRecord(...cls.versions.map((version) => version.underlyingClassId));
  }
}
