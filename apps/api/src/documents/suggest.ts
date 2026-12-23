import { inArray, not } from 'drizzle-orm';
import { classifyByWords } from '@pb/ai';
import type { FileWords } from '@pb/ai';
import { D } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type { BookKeepAs } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { foldAccents } from '@pb/validation';
import { isRoman } from '../book/names.js';
import { documentDirectory } from './link.js';
import type { RecordLinks } from './link.js';

/*
 * What a file without a figure is and what it is about (decision 0041, D24), as its name and its
 * first page say it. It is offered to the person who keeps the file and is written only when they
 * say so. Rules say it and no model is asked: until somebody keeps a file it is only looked at, so
 * it is sent nowhere, and the private portal has no model to ask.
 */

/** A type that says no more than that none of the others fits: a person is asked instead. */
const OTHER_TYPE = 'doc_type.other';

/** What a file is, and its date, each with a gap where its words do not say it. */
export function typeOf(
  words: FileWords,
  sureFrom: Decimal,
): Pick<BookKeepAs, 'docType' | 'sure' | 'periodEnd'> {
  const { docType, confidence, periodEnd } = classifyByWords(words);
  const known = docType !== OTHER_TYPE;
  return {
    docType: known ? docType : null,
    sure: known && D(confidence).gte(sureFrom),
    periodEnd: periodEnd ?? null,
  };
}

export type About = NonNullable<BookKeepAs['about']>;

/** A record with every name it goes by. */
export interface Named {
  about: About;
  names: readonly string[];
}

/** What a file can be about: the first of the lists that a text names a record of decides. */
export interface Nameable {
  lists: readonly (readonly Named[])[];
  /** Names on record as easily taken for another: one that is there hides a shorter one in it. */
  guarded: readonly string[];
}

/** A text as its words in small letters with a space around each, so a name is in it whole or not. */
const worded = (text: string): string =>
  ` ${(foldAccents(text).match(/[\p{L}\p{Nd}]+/gu) ?? []).join(' ')} `;

/** How much of a page says what it is about: its head, and not what it goes on to compare. */
const HEAD = 1_500;

/** The longest of these names that stands in a text, or null. */
const longestIn = (text: string, names: readonly string[], leastWords: number): string | null =>
  names
    .map(worded)
    .filter((name) => name.trim().split(' ').length >= leastWords && name.trim() !== '')
    .filter((name) => text.includes(name))
    .reduce<string | null>((a, b) => (a !== null && a.length >= b.length ? a : b), null);

/**
 * A name as a text goes on with it, wherever a numeral follows: a paper of "Partners IV" is not one
 * of "Partners". A number in digits may as well be a date, a version or a second copy.
 */
function inSeries(text: string, name: string): string[] {
  const longer: string[] = [];
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    const [next = ''] = text.slice(at + name.length).split(' ', 1);
    if (isRoman(next)) longer.push(`${name}${next} `);
  }
  return longer;
}

/** The one record a text names, null when it names none, and `several` when it does not say which. */
function namedIn(text: string, from: Nameable, leastWords: number): About | 'several' | null {
  const others = from.guarded.map(worded).filter((name) => text.includes(name));
  for (const list of from.lists) {
    const found = list.flatMap(({ about, names }) => {
      const by = longestIn(text, names, leastWords);
      return by === null ? [] : [{ about, by }];
    });
    const longer = [...others, ...found.flatMap(({ by }) => [by, ...inSeries(text, by)])];
    const [first, second] = found.filter(
      ({ by }) => !longer.some((name) => name.length > by.length && name.includes(by)),
    );
    if (second !== undefined) return 'several';
    if (first !== undefined) return first.about;
  }
  return null;
}

/**
 * The one record a file is about: by its name first, and then by the head of its first page. It is
 * the whole name of one record, never a near one, and where the words name more than one record
 * nothing is offered. The records are those the person may open: nobody learns from a file of
 * their own that a deal behind a wall exists (SEC-5.3).
 */
export function aboutOf({ fileName, pageOne }: FileWords, from: Nameable): About | null {
  // One word on a page can be any word: a name of one word counts in the name of a file only.
  const said =
    namedIn(worded(fileName), from, 1) ?? namedIn(worded(pageOne.slice(0, HEAD)), from, 2);
  return said === 'several' ? null : said;
}

/** The record the book files a paper for, a position or else a fund, as it is offered to a person. */
export const filedFor = (
  { investmentId, sponsorFundId }: Pick<RecordLinks, 'investmentId' | 'sponsorFundId'>,
  { lists }: Nameable,
): About | null =>
  lists.flat().find(({ about }) => about.id === (investmentId ?? sponsorFundId))?.about ?? null;

/** A deal that is over is found by the position it became, or was passed on. */
const OVER = ['Closed', 'Passed'] as const;

/**
 * What a file can be about, as the caller may read it. A deal goes by its own name before anything
 * else, since what is written about it names its company, its sponsor and the fund as well. Several
 * positions in one company are its first by number, where a report of it is filed too (D10).
 */
export async function nameable(tx: Tx): Promise<Nameable> {
  const o = schema.opportunity;
  const deals = await tx
    .select({ id: o.id, name: o.name, companyName: o.companyName })
    .from(o)
    .where(not(inArray(o.stage, [...OVER])));
  const { investments, funds, guards } = await documentDirectory(tx);
  const byNumber = investments.toSorted((a, b) =>
    a.investmentNumber < b.investmentNumber ? -1 : 1,
  );
  const firstOf = new Map<string, (typeof byNumber)[number]>();
  for (const one of byNumber)
    if (!firstOf.has(one.canonicalName)) firstOf.set(one.canonicalName, one);
  const deal = ({ id, name }: (typeof deals)[number]): About => ({ kind: 'deal', id, name });
  const position = ({ id, companyName, investmentNumber }: (typeof byNumber)[number]): About => ({
    kind: 'position',
    id,
    name: `${companyName} (${investmentNumber})`,
  });
  return {
    lists: [
      // One that goes by the name of its company says no more than the company does.
      deals
        .filter((one) => worded(one.name) !== worded(one.companyName))
        .map((one) => ({ about: deal(one), names: [one.name] })),
      byNumber.map((one) => ({ about: position(one), names: [one.investmentNumber] })),
      [
        ...deals.map((one) => ({ about: deal(one), names: [one.companyName] })),
        ...[...firstOf.values()].map((one) => ({
          about: position(one),
          names: [one.companyName, one.canonicalName, ...one.aliases],
        })),
      ],
      funds.map((one) => ({
        about: { kind: 'fund', id: one.id, name: one.name },
        names: [one.name, one.canonicalName, ...one.aliases],
      })),
    ],
    guarded: guards.flatMap(({ nameA, nameB }) => [nameA, nameB]),
  };
}
