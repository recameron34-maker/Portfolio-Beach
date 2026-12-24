import { areClosings } from './closings.js';
import { isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { wordsOf } from './heading-key.js';
import {
  describesRow,
  isOverFigures,
  isWordOfHeadings,
  knownHeading,
  readHeading,
} from './headings.js';
import { fieldOfLabel } from './labels.js';
import { lineOver } from './line-over.js';
import { BOOK_KIND_ORDER } from './kinds.js';
import { isActual, isPlanned } from './plan-words.js';
import { isOfSums } from './sections.js';
import { isHowFar } from './title-words.js';

/*
 * Words in the place where the names of a table have their heading (decision 0041, D7). Often
 * they are none: "Sample Beach Co-Invest I | Cost | FMV" says whose the companies under it are,
 * "June 30, 2026 | Cost | FMV" when, and each block of such a sheet has its own.
 */

/** Words that a heading begins with, and a name does not: "Fund Structure", "Company Website". */
const HEADS =
  /^(?:funds?|compan(?:y|ies)|portfolio|vehicles?|investments?|partnership|groups?|assets?|issuers?|managers?|sponsors?|gps?|lps?|clients?|investors?)\b/i;
/** Words that say which of some things are meant and name none of them: "Peer Group", "Next Fund". */
const WHICH = new Set(
  'peer next other new existing legacy direct indirect our own all target dry powder secondary primary continuation'.split(
    ' ',
  ),
);
const NUMERAL = /^(?:[ivx]+|\d+)$/;

/** Whether some words are the name of somebody by their form, with a word of their own in them. */
export function isName(text: string): boolean {
  if (HEADS.test(text) || ![isCompanyLike, isFundLike, isVehicleLike].some((is) => is(text)))
    return false;
  return wordsOf(text).some(
    (word) => !isWordOfHeadings(word) && !WHICH.has(word) && !NUMERAL.test(word),
  );
}

/** Whether a label is over whose something is: "Vehicle", "Fund". */
const namesParty = (label: string, value: string): boolean =>
  BOOK_KIND_ORDER.some(
    (kind) => fieldOfLabel(kind, readHeading(label), value)?.party !== undefined,
  );

/**
 * Whether the words where a heading of names would stand are said of the rows under them: surely,
 * as a day or a name by its form is, or perhaps, where nothing tells them from a heading but the
 * other words that stand there over the next rows. Null for a heading and for a unit. "Closing" is
 * a stage over some deals, and the heading over "First close" and "Final close".
 */
export function saidOfRows(
  text: string,
  under: readonly string[] = [],
): 'surely' | 'perhaps' | null {
  if (areClosings(under)) return null;
  const heading = readHeading(text);
  const { core, period, yearless, flags } = heading;
  if (core === '') return (period ?? yearless) !== null || flags.size > 0 ? 'surely' : null;
  if (isPlanned(text) || isActual(text)) return 'surely';
  const { name, label, isNobody } = lineOver(text);
  if (label !== null) return namesParty(label, name) ? 'surely' : null;
  if (isHowFar(name)) return 'surely';
  if (isNobody || isOfSums(name)) return null;
  if (knownHeading(heading) !== null || describesRow(heading) || isOverFigures(heading))
    return null;
  return isName(name) ? 'surely' : 'perhaps';
}
