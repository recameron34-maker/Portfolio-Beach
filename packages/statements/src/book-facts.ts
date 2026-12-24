import { D } from '@pb/calc';
import type { BookScale } from '@pb/contracts';
import { inSentence } from '@pb/validation';
import { groupedBy } from './groups.js';
import type { PaperPlace } from './pieces.js';
import type { PointedType } from './pointed.js';
import type { ReadFigure } from './reading.js';
import { listed } from './say.js';

/*
 * What a paper says, on its way to a field of the record: the figure with the words it was read
 * from, the field it goes to, and how several of them are named in one sentence.
 */

/** One thing the paper says, and the field of the record it goes to. */
export interface Fact {
  /** The figure's own key, or the party's for a name. */
  key: string;
  heading: string;
  type: PointedType;
  figure: ReadFigure;
  field: string | null;
  /** The letter it goes by in what a person says of the paper; null for a gap. */
  letter: string | null;
  /** A person put it where it is, or left it out. */
  moved: boolean;
  /** Where it stands on its page, as far as that is known. */
  place: PaperPlace | null;
  /** "page 3", or "C12" where the paper is a sheet: what a row and a finding name it by. */
  cell: string | null;
  /** A person gave it from its page. */
  pointed?: true;
  /** The company it is said of, where a paper lists several. */
  of?: string | undefined;
}
export type Said = Omit<Fact, 'letter' | 'moved' | 'place' | 'cell'>;

/** A value of the row with where it was read. */
export interface Placed {
  value: string;
  cell: string | null;
  words: string[];
  place: PaperPlace | null;
  pointed?: true | undefined;
  /** A person gave it: pointed at it, typed it, or put it where it is. */
  byHand: boolean;
}
/** A value that is said of the paper as a whole. */
export const unplaced = (value: string): Placed => ({
  ...{ value, cell: null, words: [], place: null },
  byHand: false,
});
/** A value a person typed for a paper. */
export const typedValue = (value: string): Placed => ({ ...unplaced(value), byHand: true });
/** A value where its figure stands. */
export const placed = (value: string, { figure, place, cell, pointed, moved }: Fact): Placed => ({
  value,
  cell,
  words: figure.quote === null ? [] : [figure.quote],
  place,
  pointed,
  byHand: moved,
});

/** Adds up what goes to one field, with the words of each part. */
export const plus = (before: Placed, value: string, { quote }: ReadFigure): Placed => ({
  ...before,
  value: cents(D(before.value).plus(value).toFixed()),
  words: [...before.words, ...(quote === null ? [] : [quote])],
});

/** The figures with one reason together, in the order they come. */
export function byReason(all: readonly { fact: Fact; why: string }[]): [string, Fact[]][] {
  const groups = groupedBy(all, ({ why }) => why);
  return [...groups].map(([why, ones]) => [why, ones.map(({ fact }) => fact)]);
}

/** How many companies are named one by one before they are only counted. */
const MOST_NAMED = 3;

/**
 * "Opening balance, fees and value", the first as a sentence starts or as its middle goes on. What
 * is said of the companies of a list is named once: "Fund's cost and fund's value of 12 companies".
 */
export function headings(facts: readonly Pick<Fact, 'heading' | 'of'>[], starts: boolean): string {
  const own = facts.filter(({ of }) => of === undefined).map(({ heading }) => heading);
  const ofThem = [...new Set(facts.filter(({ of }) => of !== undefined).map((one) => one.heading))];
  const companies = [...new Set(facts.flatMap(({ of }) => of ?? []))];
  const whose = companies.length > MOST_NAMED ? `${companies.length} companies` : listed(companies);
  const said = [...own, ...ofThem].map((heading, index) =>
    index === 0 && starts ? heading : inSentence(heading),
  );
  return `${listed(said)}${companies.length === 0 ? '' : ` of ${whose}`}`;
}
/** "For investments 2,000,000 and for management fees 200,000". */
export const joined = (parts: readonly string[]): string =>
  listed(parts.map((part, index) => (index === 0 ? part : inSentence(part))));

export function cents(amount: string): string {
  const rounded = D(amount).toDecimalPlaces(2);
  return rounded.isZero() ? '0.00' : rounded.toFixed(2);
}

/** What an amount was printed in: whole, thousands or millions. */
export function unitOf({ value, amount }: ReadFigure): BookScale | null {
  if (value === null || amount === null || D(value).isZero()) return null;
  const times = D(amount).div(D(value)).toFixed();
  return times === '1' || times === '1000' || times === '1000000' ? times : null;
}
