import type { BookKind } from '@pb/contracts';
import { isSponsorsFund, isVehicleLike } from './contents.js';
import { MADE_LABEL, UNIT_LABEL } from './heading-words.js';
import { fieldsOfHeading, headingKey, knownHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { measureIn } from './measures.js';
import type { Measure } from './measures.js';
import { isGap } from './values.js';

/*
 * A label with what it labels: "Client: Trial Endowment" in one cell, or the two in cells side by
 * side (decision 0041, D7). It stands over a table, under it, or over each of its groups.
 */

/** Labels of what is a note on the whole and names nothing. */
const NOTE_LABEL = /^(?:notes?|footnotes?|n\.?b\.?|remarks?|basis)$/i;
export const AS_OF_KEY = headingKey('as of');
/** On a statement a sponsor sends, the partner is whose account it is. A deal team has partners too. */
const PARTNER = new Set(['Partner', 'Partner name', 'Partner account'].map(headingKey));
const MOST_WORDS = 4;

/** Whether a cell is a label for the cell beside it. */
export function isLabel(text: string): boolean {
  if (text.trim().endsWith(':')) return true;
  const label = text.trim();
  if (UNIT_LABEL.test(label) || MADE_LABEL.test(label)) return true;
  const heading = readHeading(label);
  if (heading.period !== null) return false;
  return knownHeading(heading) !== null || heading.key === AS_OF_KEY || PARTNER.has(heading.key);
}

export interface LabelledText {
  label: string;
  value: string;
}

/** "Client: Trial Endowment" in one cell, taken apart; null when the text is no such pair. */
export function pairInside(text: string): LabelledText | null {
  const at = text.indexOf(':');
  // A colon inside a time of day stands between digits.
  if (at < 1 || /\d/.test(text[at - 1] ?? '')) return null;
  const [label, value] = [text.slice(0, at).trim(), text.slice(at + 1).trim()];
  if (value === '' || NOTE_LABEL.test(label) || label.split(/\s+/).length > MOST_WORDS) return null;
  return isLabel(label) ? { label, value } : null;
}

/** A label that a sponsor's fund and a vehicle of ours can both stand beside. */
const FUND = new Set(['fund', 'fund name'].map(headingKey));

/** The field of a kind a label is for; null when it is for none. */
export function fieldOfLabel(kind: BookKind, heading: Heading, value: string): BookField | null {
  const isPartner = kind === 'statement' && PARTNER.has(heading.key);
  const own = isPartner ? readHeading('Limited partner') : heading;
  const fields = fieldsOfHeading(kind, own).flatMap(({ field }) => field ?? []);
  // The investor of a fund is a client, or one of our vehicles when it is named like one.
  const isOurs = fields.includes('client') && fields.includes('vehicle') && isVehicleLike(value);
  const key = isOurs ? 'vehicle' : fields[0];
  // "Fund | Example Growth Partners V" over the quarters of a company is who bought it, and no vehicle of ours.
  if (kind === 'quarter' && FUND.has(own.key) && isSponsorsFund(value)) return null;
  return key === undefined ? null : (bookField(kind, key) ?? null);
}

/** The labels of a unit that ask for one: "Figures: unaudited" says nothing of it. */
const NAMES_UNIT = /\b(?:units?|scale|denominations?|in)$/i;
/** Whether what stands beside a label is an answer to it: "see the notes", "1:1000", and no "n/a". */
export const saysSomething = (text: string): boolean => /[a-z:]/i.test(text) && !isGap(text);

/** What stands beside a label of a unit or a currency says of the amounts; null for any other label. */
export function measureBeside(label: string, value: string): Measure | null {
  const isCurrency = /\bcurrency\b/.test(readHeading(label).key);
  if (!isCurrency && !UNIT_LABEL.test(label)) return null;
  const said = measureIn(value);
  const isSaid = Object.values(said).some((one) => one !== null);
  if (isSaid || !saysSomething(value) || !(isCurrency || NAMES_UNIT.test(label))) return said;
  return { ...said, [isCurrency ? 'noCurrency' : 'oddUnit']: value };
}
