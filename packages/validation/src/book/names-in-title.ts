import { inLaw } from '../legal-form.js';
import { nameAmong } from './beside-name.js';
import { isPartyLike } from './title-words.js';
import { isOfSheet } from './sheet-words.js';
import { dayOfNoYear } from './values.js';

/*
 * The names in a title that says more than a name (decision 0041, D51): "Largest positions, Sample
 * Beach Co-Invest II", "Sample Alder Software, held by Sample Beach Co-Invest II", "Trial Birch
 * Holdings, sponsor base case", "Carrying value in Trial Harbor Partners V". The whole of it taken
 * for a name would put a second vehicle, or a second company, on record for each sheet. What a
 * comma sets off is weighed part by part, and in each part a name is what is written with capitals.
 */

/** Words in small letters that stand inside names: "Bank of Example", "Mock van der Berg". */
const INSIDE = new Set(
  '& + / of and the for de la le les du des di da del della der den dem von van zu zum y e et und'.split(
    ' ',
  ),
);
/** What leads from what a sheet holds to whose it is: "Allocation of the", "Fees for". */
const LEADS_ON = /^(?:of|for|the|der|des|von|de|du|del|di)$/;
/** Leads that begin the names of firms as well: "Bank of Example". */
const BEGINS_A_NAME = /^(?:bank|company|capital|house|partners)$/i;
/** The form of a vehicle or a fund written small, up to its number: "Sample Beach co-invest II". */
const SMALL_FORM =
  /^(?:(?:co-?invest(?:ments?)?|fund|funds|of|program|programme|vehicle|feeder|growth|buyout|credit|opportunities|secondaries|primaries|capital|partners|equity) )+(?:[ivx]{1,5}|\d{1,2})\b/i;

/** Who has to do with a sheet and is none of its investments. */
const SOMEBODY_ELSE =
  /\b(?:lender|borrower|bank|agent|counterparty|payee|beneficiary|custodian|administrator|auditor|advis[eo]r|broker|counsel|lawyer|law firm|registrar|depositary|trustee|insurer|landlord|notary)s?$/i;

/** A line without the names of those: "Lender: Sample National Bank. Limit 25,000,000." */
export const withoutOthers = (text: string): string =>
  text
    .split(/[|;\n]/)
    .filter((part) => !SOMEBODY_ELSE.test(part.slice(0, Math.max(0, part.indexOf(':'))).trim()))
    .join(' | ');

const hasCapital = (word: string): boolean => /[\p{Lu}\p{Lo}\p{Nd}]/u.test(word);
/** Letters that stand for a name: "SBCI", "EGP". */
const isShort = (word: string): boolean => /^\p{Lu}{3,}$/u.test(word);

interface Run {
  words: string[];
  /** It begins its part, and words in small letters follow: the first word has its capital from there. */
  isStart: boolean;
}

/** The runs of words of a part that are written as names are. */
function runsOf(part: string): Run[] {
  const words = part.split(/\s+/);
  const runs: Run[] = [];
  let run: string[] = [];
  let joins: string[] = [];
  let from = 0;
  const close = (isCut: boolean): void => {
    if (run.length > 0) runs.push({ words: run, isStart: from === 0 && isCut });
    run = [];
    joins = [];
  };
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] ?? '';
    const isSmall = !hasCapital(word) && !INSIDE.has(word);
    const form =
      isSmall && run.length > 0 ? SMALL_FORM.exec(words.slice(at).join(' '))?.[0] : undefined;
    if (hasCapital(word) || form !== undefined) {
      const own = words.slice(at, at + (form?.split(' ').length ?? 1));
      if (run.length === 0) from = at;
      run.push(...joins, ...own);
      joins = [];
      at += own.length - 1;
    } else if (INSIDE.has(word) && run.length > 0) joins.push(word);
    else close(true);
  }
  close(false);
  return runs;
}

/** A run without what leads up to its name: "Allocation of the Trial Birch" is about Trial Birch. */
function withoutLead(words: readonly string[]): readonly string[] {
  if (/^fund of funds\b/i.test(words.join(' '))) return words;
  for (let at = 1; at < words.length - 1; at += 1) {
    const lead = words.slice(0, at);
    if (!LEADS_ON.test(words[at] ?? '') || lead.some((word) => BEGINS_A_NAME.test(word))) continue;
    if (!isOfSheet(lead.join(' '))) return words;
    const rest = words.slice(at).findIndex((word) => !LEADS_ON.test(word));
    return rest < 0 ? words : withoutLead(words.slice(at + rest));
  }
  return words;
}

/** The names of one part, each without the words of the sheet beside it. */
const namesOfPart = (part: string): string[] =>
  runsOf(part).flatMap(({ words, isStart }) => {
    const name = nameAmong(withoutLead(words).join(' ')).replace(/['\u2019]s?$/, '');
    // "to 30 June" says until when, and names nobody.
    if (name === '' || isOfSheet(name) || dayOfNoYear(name) !== null) return [];
    // "Tested" and "Drivers" have their capital from the beginning of the line.
    const isWord = !/\s/.test(name) && isStart && !isShort(name);
    return isWord ? [] : [name];
  });

/** The parts that commas set off. The legal form at the end of a name stays with it. */
function partsOf(text: string): string[] {
  const parts: string[] = [];
  for (const part of text.split(/,\s+/)) {
    const [word = ''] = part.split(' ');
    const last = parts.pop();
    if (last === undefined) parts.push(part);
    else if (inLaw(`x ${word}`).form !== null) parts.push(`${last}, ${part}`);
    else parts.push(last, part);
  }
  return parts;
}
/** Names of one firm after the other: "Smith, Jones & Partners". */
const IS_A_ROW = /^\p{Lu}[^\s,]*(?:, \p{Lu}[^\s,]*)+,? (?:&|and) /u;

export interface NameInTitle {
  name: string;
  /** What the title says, where the name is only a part of it: a list of the file can have it so. */
  whole?: string;
  /** Each word of it is one that sheets are called by: a name only where the file lists it. */
  isOfSheet?: true;
}

/** The names in what a title, a tab or a file says once its dates and its units are out of it. */
export function namesInPart(text: string): NameInTitle[] {
  if (text === '') return [];
  const whole: NameInTitle = { name: text, ...(isOfSheet(text) ? { isOfSheet: true } : {}) };
  // A tab or a file can be written all in small letters, which tell nothing.
  if (whole.isOfSheet === true || !/\p{Lu}|\p{Lo}/u.test(text) || IS_A_ROW.test(text))
    return [whole];
  const parts = partsOf(text).map((part) => ({ part, names: namesOfPart(part) }));
  const names = parts.flatMap((one) => one.names);
  // Two names without a form are as often one: "Trial Cedar, Berlin".
  const isOne =
    parts.length > 1 &&
    parts.every((one) => one.names.length === 1 && one.names[0] === one.part) &&
    !names.some(isPartyLike);
  if (isOne || (names.length === 1 && names[0] === text)) return [whole];
  if (names.length === 0) return [{ ...whole, isOfSheet: true }];
  return names.map((name) => ({ name, whole: text }));
}

/** Whether a line is a name to its last letter: the period of "Sample Beach Fund II, L.P." ends no sentence. */
export function isNameAlone(text: string): boolean {
  if (inLaw(text).form === null) return false;
  const [only, another] = namesInPart(text);
  return only?.name === text && only.isOfSheet !== true && another === undefined;
}
