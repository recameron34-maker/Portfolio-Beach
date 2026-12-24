import { datesIn, nameApart, wordsIn } from './beside-name.js';
import { measureOfPair } from './currency-in-title.js';
import { MADE_LABEL } from './heading-words.js';
import { dayIn, oneDay, readHeading } from './headings.js';
import { measureBeside, pairInside } from './labels.js';
import { measureIn, NO_MEASURE, unmarked } from './measures.js';
import type { Measure } from './measures.js';

/*
 * A line that stands alone over some rows (decision 0041, D7): "Vehicle: Sample Beach Co-Invest
 * II (EUR in thousands)". What it names, what it says that name is of, and what it says of the
 * figures under it are three things.
 */

export interface LineOver {
  /** What it names, without its number, its label and what stands beside it. */
  name: string;
  /** The same as the file writes it, which can be how the file lists it too. */
  whole: string;
  label: string | null;
  /** What it says of the amounts under it. */
  said: Measure;
  /** The words that say it: "EUR in thousands". */
  words: string;
  /** The day beside the name; null for one that could be two, or has no year. */
  day: { words: string; iso: string | null } | null;
  /** It names nobody: "EUR in thousands", "Schedule of investments". */
  isNobody: boolean;
}

/** A heading over a group without its number, its colon and the count of what is under it. */
export function sectionName(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ');
  const from = /^(?:\d{1,2}|[ivx]{1,4}|[a-h])[.)] /i.exec(line)?.[0].length ?? 0;
  let name = line.slice(from);
  if (name.endsWith(':')) name = name.slice(0, -1).trimEnd();
  const count = /\(\d{1,3}\)$/.exec(name);
  return count === null ? name : name.slice(0, count.index).trimEnd();
}

/** What "EUR investments" and "USD-denominated holdings" are besides their currency. */
const OF_A_CURRENCY = new Set(
  'denominated investment holding position asset deal commitment'.split(' '),
);
/** The currency of some investments called by nothing else. */
function currencyOfAll(name: string): string | null {
  const { currency, core } = readHeading(name.replace(/-denominated\b/i, ' denominated'));
  return core.split(' ').every((word) => OF_A_CURRENCY.has(word)) ? currency : null;
}

/** The day among the words beside a name. */
function dayBeside(words: string): LineOver['day'] {
  const { dates } = datesIn(words);
  const [first, another] = dates;
  if (first !== undefined)
    return { words: first.text, iso: another === undefined ? oneDay(first.parts) : null };
  const day = dayIn(wordsIn(words));
  return day === null || day.isYear ? null : { words, iso: null };
}

/** Takes such a line apart. Its label can stand in a cell of its own. */
export function lineOver(text: string, besideIt: string | null = null): LineOver {
  const line = sectionName(text);
  const pair = besideIt === null ? pairInside(line) : null;
  const whole = pair?.value ?? line;
  const label = besideIt ?? pair?.label ?? null;
  const nobody = { name: whole, whole, label, words: whole, day: null, isNobody: true };
  const ofLabel =
    label === null ? null : (measureBeside(label, whole) ?? measureOfPair(label, whole));
  if (ofLabel !== null) return { ...nobody, said: ofLabel };
  if (label !== null && MADE_LABEL.test(label)) return { ...nobody, said: NO_MEASURE };
  const { name, beside, isNobody } = nameApart(whole);
  if (isNobody && label === null) return { ...nobody, said: measureIn(whole) };
  const currency = label === null ? currencyOfAll(name) : null;
  if (currency !== null) return { ...nobody, said: { ...NO_MEASURE, currency } };
  const own = { name, whole, label, isNobody: false };
  if (beside.length === 0) return { ...own, said: NO_MEASURE, words: '', day: null };
  const words = beside.map((part) => unmarked(part, ' ()[]')).join(', ');
  return { ...own, said: measureIn(beside.join('; ')), words, day: dayBeside(words) };
}

/** Whether a line says anything of the amounts under it. */
export const isMeasured = ({ said }: LineOver): boolean =>
  Object.values(said).some((one) => one !== null);
