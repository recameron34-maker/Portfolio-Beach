import type { RelationKind } from '@pb/contracts';
import { foldAccents, normalizeName } from '@pb/validation';
import { factNow, finding } from './model.js';
import type { ClientRecord, DraftRow, Text } from './model.js';
import type { Plan } from './plan.js';

/*
 * When a row of the investor relations workbook is about a record that is there already, and when
 * it is about another one (decision 0041 D40). A workbook is filled in further and loaded again, so
 * a row finds what it brought before. What tells two things apart keeps them two: one that took the
 * place of the other would take away what nobody said is gone.
 */

type Thing = Exclude<RelationKind, 'client_person'>;

/** What makes two rows one record, beside the client. */
export const KNOWN_BY: Readonly<Record<Thing, readonly string[]>> = {
  client_meeting: ['date', 'contactKind', 'subject'],
  client_request: ['askedOn', 'subject'],
  client_report: ['reportKind', 'about', 'howOften'],
  client_term: ['topic', 'about', 'subject'],
  client_interest: ['about'],
  client_date: ['subject'],
  client_answer: ['question'],
};
/** What tells two of them apart where both say it: the vehicle they are about, or who gets a report. */
const TOLD_APART_BY: Partial<Record<Thing, string>> = {
  client_meeting: 'about',
  client_request: 'about',
  client_date: 'about',
  client_report: 'goesTo',
};
/** What a row may bring anew of a record: two rows of one file that differ in it are two. */
const MAY_CHANGE: Partial<Record<Thing, string>> = { client_date: 'date', client_report: 'form' };

/** What a row says of a field: a form leaves out what it does not change. */
export const says = (row: DraftRow, own: ClientRecord | undefined, field: string): Text =>
  own === undefined || row.given.has(field)
    ? (row.values[field] ?? null)
    : (own.facts[field] ?? null);

/** The figures with a decimal point: "1.5%" and "15%" are the same letters and digits, and two terms. */
const decimalsIn = (text: string): string[] =>
  (text.match(/\d+(?:[.,]\d+)*/g) ?? [])
    .map((figure) => figure.replaceAll(/,(?=\d{3}(?!\d))/g, ''))
    .filter((figure) => /[.,]/.test(figure));
/** A text as it is compared: without its case, accents, spaces and signs. */
export const alike = (value: Text): string =>
  value === null ? '' : [normalizeName(value) || value, ...decimalsIn(value)].join(' ');
const differ = (a: Text, b: Text): boolean => a !== null && b !== null && alike(a) !== alike(b);

/** Who gets a report, one by one: a list with one name more is still that of the same report. */
const namesIn = (text: string): string[] =>
  text.split(/[;,&\n]| and /).flatMap((part) => normalizeName(part) || []);
const haveOneInCommon = (a: string, b: string): boolean =>
  namesIn(a).some((one) =>
    namesIn(b).some(
      (other) =>
        one === other ||
        (Math.min(one.length, other.length) > 2 && (one.includes(other) || other.includes(one))),
    ),
  );

/** A yearly date moves by days or weeks from one year to the next, never by a season. */
const MOVES_BY_DAYS = 45;
const dayOfYear = (day: string): number => {
  const [, month = 1, date = 1] = day.split('-').map(Number);
  return (month - 1) * 30.4 + date;
};
/** Whether a date that comes back is this one again: another in the year is another date. */
function comesBack(repeats: Text, theirs: Text, mine: string, other: string): boolean {
  if (repeats === null || repeats === 'client_date_repeats.never' || repeats !== theirs)
    return false;
  if (repeats !== 'client_date_repeats.yearly') return true;
  const apart = Math.abs(dayOfYear(mine) - dayOfYear(other));
  return Math.min(apart, 365 - apart) <= MOVES_BY_DAYS;
}

/** The record of a client, or the answer, that a row is about; undefined when it is a new one. */
export function sameThing(
  plan: Plan,
  kind: Thing,
  row: DraftRow,
  own: ClientRecord | undefined,
  others: readonly ClientRecord[],
): ClientRecord | undefined {
  const mine = (field: string): Text => says(row, own, field);
  const [apartBy, mayChange] = [TOLD_APART_BY[kind], MAY_CHANGE[kind]];
  const isKnownAs = (one: ClientRecord, said: (field: string) => Text): boolean =>
    KNOWN_BY[kind].every((field) => alike(said(field)) === alike(factNow(one, field)));
  const isAnother = (one: ClientRecord): boolean => {
    const [here, there] = apartBy === undefined ? [] : [mine(apartBy), factNow(one, apartBy)];
    if (differ(here ?? null, there ?? null))
      return apartBy !== 'goesTo' || !haveOneInCommon(here ?? '', there ?? '');
    const [day, theirs] = [mine('date') ?? '', factNow(one, 'date') ?? ''];
    if (kind !== 'client_date' || day === theirs) return false;
    return !comesBack(mine('repeats'), factNow(one, 'repeats'), day, theirs);
  };
  const known = others.filter((one) => isKnownAs(one, mine) && !isAnother(one));
  const isAsIs = (one: ClientRecord, said: Text): boolean =>
    mayChange === undefined || !differ(said, factNow(one, mayChange));
  const asIs = known.filter((one) => isAsIs(one, mayChange === undefined ? null : mine(mayChange)));
  const isAlike = (one: ClientRecord): boolean =>
    [apartBy, mayChange].every(
      (field) => field === undefined || alike(mine(field)) === alike(factNow(one, field)),
    );
  if (asIs.length > 0) return asIs.find(isAlike) ?? asIs[0];
  if (own !== undefined || plan.input.isForm === true || mayChange === undefined) return undefined;
  // What another row of the file is about is that row's, so this one brings one more.
  const isOfAnother = (one: ClientRecord): boolean =>
    plan.rows.some(
      (other) =>
        other !== row &&
        other.kind === kind &&
        (other.subject === one ||
          (alike(other.values.client ?? null) === alike(row.values.client ?? null) &&
            isKnownAs(one, (field) => other.values[field] ?? null) &&
            isAsIs(one, other.values[mayChange] ?? null))),
    );
  return known.find((one) => one.onRecord && !isOfAnother(one));
}

/* ---- People ---- */

const FORMS_OF_ADDRESS = new Set(['dr', 'mr', 'mrs', 'ms', 'prof']);
const wordsOf = (name: string): string[] =>
  foldAccents(name)
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((word) => word !== '' && !FORMS_OF_ADDRESS.has(word));
/** Whether two names can be of one person: "K. Example", "Example, Kim" and "Kim R. Example" are Kim Example. */
export function isOneName(a: string, b: string): boolean {
  const [few = [], left = []] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.length - y.length);
  return (
    few.length > 0 &&
    few.every((word) => {
      const at = left.findIndex((other) => other.startsWith(word) || word.startsWith(other));
      if (at >= 0) left.splice(at, 1);
      return at >= 0;
    })
  );
}

export interface SamePerson {
  /** The person a row is about; undefined when it is a new one. */
  person: ClientRecord | undefined;
  /** Nobody can say whom it is about, which the row is told. */
  isUnsure?: true;
  /** The address is somebody else's, so it is not kept of this one. */
  withoutAddress?: true;
}

/** A person is known by the email address, and by the name while one of the two has none. */
export function samePerson(
  plan: Plan,
  row: DraftRow,
  own: ClientRecord | undefined,
  others: readonly ClientRecord[],
): SamePerson {
  const [address, name] = [says(row, own, 'email'), says(row, own, 'fullName') ?? ''];
  const byAddress =
    address === null ? undefined : others.find((one) => factNow(one, 'email') === address);
  const whose = byAddress === undefined ? '' : (factNow(byAddress, 'fullName') ?? '');
  if (own !== undefined || (byAddress !== undefined && isOneName(name, whose)))
    return { person: byAddress };
  if (byAddress !== undefined && plan.input.isForm === true) {
    finding(row, 'error', 'email_taken', ADDRESS_TAKEN, 'email');
    return { person: undefined, isUnsure: true };
  }
  const named = others.filter((one) => alike(factNow(one, 'fullName')) === alike(name));
  if (byAddress !== undefined)
    finding(
      row,
      'warning',
      'shared_address',
      `The address ${address ?? ''} is that of ${whose}, so ${name} is kept without one. If the two are one person, leave this row out and change the name in their form.`,
      'email',
    );
  if (address === null || byAddress !== undefined) {
    const known = {
      person: named[0],
      ...(byAddress === undefined ? {} : { withoutAddress: true as const }),
    };
    if (named.length < 2) return known;
    finding(
      row,
      'error',
      'two_people',
      `Two people of this client are called ${name}. Give the email address of the one this is about.`,
      'email',
    );
    return { ...known, isUnsure: true };
  }
  const person = named.find((one) => factNow(one, 'email') === null);
  if (person === undefined && named.length > 0)
    finding(
      row,
      'note',
      'second_address',
      `${name} is on record with another email address, so this adds a second person. If it is one person, leave this row out and change the address in their form.`,
      'email',
    );
  return { person };
}
export const ADDRESS_TAKEN = 'Another person of this client is on record with this email address.';
