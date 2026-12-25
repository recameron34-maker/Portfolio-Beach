import { D } from '@pb/calc';
import type { PaperChange } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import type { BookField } from '@pb/validation';

/*
 * Two papers about the same (decision 0041 D39): one account on one day, one quarter of a company,
 * one notice. The later one takes the place of the earlier one when it gives every figure that one
 * gives, and at least one of them otherwise or one more. No figure of the book is touched here: it
 * keeps those of whichever paper was added last, and this says what that makes of the paper before.
 */

/** What a paper says of one thing. */
export interface Said {
  /** The thing and its day: the same for every paper that speaks of it. */
  key: string;
  kind: PaperChange['kind'];
  /** What it is called, for a person. */
  title: string;
  values: Readonly<Record<string, string | null>>;
}

export interface Compared {
  /** How many figures the earlier one gives, and how many of those the later one gives too. */
  given: number;
  again: number;
  /** What the later one gives otherwise, or in addition. */
  changes: PaperChange[];
  verdict: 'replaces' | 'same' | 'part';
}

const NUMBERS: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
]);
/** What a notice states beside its amount. */
const OF_A_NOTICE: ReadonlySet<string> = new Set(['noticeType', 'issueDate', 'dueDate']);

/** What a paper states of a thing; not which thing it is, nor what somebody wrote beside it. */
const statedOf = (kind: Said['kind']): readonly BookField[] =>
  bookFieldsOf(kind).filter(
    ({ key, type }) => NUMBERS.has(type) || (kind === 'notice' && OF_A_NOTICE.has(key)),
  );

const MONEY: ReadonlySet<BookField['type']> = new Set(['amount', 'signed']);

const isSame = (
  { type }: BookField,
  one: string,
  other: string,
  inOneCurrency: boolean,
): boolean =>
  NUMBERS.has(type) ? D(one).eq(D(other)) && (inOneCurrency || !MONEY.has(type)) : one === other;

/** One for each thing a paper speaks of: rows that speak of the same one add up to it. */
function byKey(all: readonly Said[]): Map<string, Said> {
  const out = new Map<string, Said>();
  for (const said of all) {
    const first = out.get(said.key);
    const values: Record<string, string | null> = { ...said.values };
    for (const [field, value] of Object.entries(first?.values ?? {}))
      if (value !== null) values[field] = value;
    out.set(said.key, { ...(first ?? said), values });
  }
  return out;
}

export function comparePapers(earlier: readonly Said[], later: readonly Said[]): Compared {
  const after = byKey(later);
  let [given, again, speaksOfAll] = [0, 0, true];
  const changes: PaperChange[] = [];
  for (const { key, kind, title, values } of byKey(earlier).values()) {
    const now = after.get(key);
    if (now === undefined) speaksOfAll = false;
    // A paper that names no currency is read in the one of the other.
    const [then, since] = [values.currency ?? null, now?.values.currency ?? null];
    const currencies = { earlier: then ?? since, later: since ?? then };
    const inOneCurrency = currencies.earlier === currencies.later;
    for (const field of statedOf(kind)) {
      const was = values[field.key] ?? null;
      const is = now?.values[field.key] ?? null;
      if (was !== null) given += 1;
      if (was !== null && is !== null) again += 1;
      if (is !== null && (was === null || !isSame(field, was, is, inOneCurrency)))
        changes.push({ kind, about: title, field: field.key, earlier: was, later: is, currencies });
    }
  }
  const givesAll = speaksOfAll && again === given;
  return {
    given,
    again,
    changes,
    verdict: !givesAll ? 'part' : changes.length > 0 ? 'replaces' : 'same',
  };
}
