import { currencyNamed } from './currencies.js';
import { foldAccents } from '../linking.js';
import type { BookField } from './kinds.js';
import type { BookCell } from './reading.js';
import type { GridTable } from './table.js';
import { countryOf } from './countries.js';
import { isSigned } from './no-payment.js';
import { termOf, valueNamed, wordsOfList } from './terms.js';
import type { TermLists } from './terms.js';
import {
  dateParts,
  dayOfNoYear,
  isExpected,
  isGap,
  letteredPeriod,
  numberParts,
} from './values.js';

/*
 * What the cells under a heading are, from the first rows of a table: names, amounts, dates or
 * currencies. A heading says what a column is meant for; its cells say whether that can be so,
 * and settle a word that could mean two things.
 */

/** The rows looked at. A column says what it is long before this many. */
const ROWS = 300;
const DISTINCT_KEPT = 200;

export interface Contents {
  /** Cells with something in them: not empty, not a dash. */
  filled: number;
  /** Cells that are one number. */
  numbers: number;
  /** Days and periods, and the day numbers a spreadsheet keeps for them. */
  dates: number;
  /** Numbers that can be a year. They are days only under a heading that says so. */
  years: number;
  currencies: number;
  emails: number;
  /** The numbers are 1, 2, 3 and so on, or begin with 0: the column counts the rows. */
  counting: boolean;
  /** Different texts, as the file writes them. */
  texts: ReadonlySet<string>;
}

const FIRST_DAY_NUMBER = 32_874;
const LAST_DAY_NUMBER = 54_789;

/** The rows a table's columns are judged by: no repeated headings, and no line of one cell. */
function sampleOf(table: GridTable): (readonly BookCell[])[] {
  const { grid, header, end, repeats, saidOfNames } = table;
  const rows: (readonly BookCell[])[] = [];
  for (let at = header + 1; at < end && rows.length < ROWS; at += 1) {
    const row = grid.rows[at] ?? [];
    if (repeats.has(at) || row.every(({ kind }) => kind === 'empty')) continue;
    if (saidOfNames?.has(at) === true) continue;
    rows.push(row);
  }
  const lines = rows.filter((row) => row.filter(({ kind }) => kind !== 'empty').length > 1);
  return lines.length > 0 ? lines : rows;
}

const known = new WeakMap<GridTable, ReadonlyMap<number, Contents>>();
/** What the columns of a table hold, by their index in the grid. Each step of the reading asks it again. */
export function contentsOf(table: GridTable): ReadonlyMap<number, Contents> {
  const before = known.get(table);
  if (before !== undefined) return before;
  const rows = sampleOf(table);
  const contents = new Map(
    table.columns.map(({ index }) => [index, contentsOfCells(rows.map((row) => row[index]))]),
  );
  known.set(table, contents);
  return contents;
}

/** Whether a text looks like an email address. The reader of the cell is stricter. */
function isAddress(text: string): boolean {
  const [name, host, more] = text.split('@');
  return name !== '' && more === undefined && host?.includes('.') === true && !/\s/.test(text);
}

/** Whether a cell is one number, kept as a number or typed as text the way a CSV file has them all. */
export const isNumber = (cell: BookCell | undefined): boolean =>
  cell?.kind === 'number' || (cell?.kind === 'text' && numberParts(cell.text) !== null);

/** A text longer than this is no "September 30" and no "Quarter ended June 30". */
const LONGEST_DAY = 24;
const isDayText = (text: string): boolean =>
  /\d/.test(text) &&
  (dateParts(text) !== null ||
    (text.length <= LONGEST_DAY && (dayOfNoYear(text) ?? letteredPeriod(text)) !== null));

/** Whether a cell is a day or a period: a date, one typed as text, or the number a spreadsheet keeps for a day. */
export function isDay(cell: BookCell | undefined): boolean {
  if (cell?.kind === 'date') return true;
  if (cell === undefined || !isNumber(cell)) return cell?.kind === 'text' && isDayText(cell.text);
  const text = cell.text.trim();
  const day = /^\d{5}$/.test(text) ? Number(text) : 0;
  const isDayNumber = day >= FIRST_DAY_NUMBER && day <= LAST_DAY_NUMBER;
  return isDayNumber || (cell.kind === 'text' && dateParts(text) !== null);
}

function contentsOfCells(cells: readonly (BookCell | undefined)[]): Contents {
  const texts = new Set<string>();
  const found = { filled: 0, numbers: 0, dates: 0, years: 0, currencies: 0, emails: 0 };
  let next = 1;
  let counted = 0;
  for (const cell of cells) {
    if (cell === undefined || cell.kind === 'empty' || cell.kind === 'error' || isGap(cell.text))
      continue;
    found.filled += 1;
    const text = cell.text.trim();
    if (texts.size < DISTINCT_KEPT) texts.add(text);
    if (isDay(cell)) found.dates += 1;
    if (cell.kind === 'date') continue;
    if (currencyNamed(text) !== null) found.currencies += 1;
    if (isNumber(cell)) {
      found.numbers += 1;
      if (/^(?:19|20)\d\d$/.test(text)) found.years += 1;
      if (found.numbers === 1 && text === '0') next = 0;
      if (Number(text) === next) {
        counted += 1;
        next += 1;
      }
    }
    if (cell.kind === 'text' && isAddress(text)) found.emails += 1;
  }
  const counting = counted >= 2 && counted >= found.numbers * 0.8 && counted >= found.filled * 0.8;
  return { ...found, counting, texts };
}

/** How many of some texts name a value of a list. */
export function readAsTerms(texts: ReadonlySet<string>, domain: string, lists: TermLists): number {
  const words = wordsOfList(lists, domain);
  let read = 0;
  for (const text of texts) if (termOf(text, words) !== null) read += 1;
  // Names put together from known words are types where all of them are, and so are the words of a
  // line that is no payment: "Commitment letter signed".
  const isKnown = (text: string): boolean =>
    valueNamed(text, words) !== null || (domain === 'flow_type' && isSigned(text));
  return [...texts].every(isKnown) && [...texts].some((text) => !isSigned(text))
    ? texts.size
    : read;
}

/** Whether a day is the one figures are of, which a whole year or a quarter can give. */
const isOfFigures = ({ type, key }: BookField): boolean => type === 'quarter_end' || key === 'asOf';

/**
 * Whether the cells of a column can be values of a field. A heading that only loosely names a
 * coded field needs half its values to be on the list; one that names it for certain keeps it,
 * and each value that is not on the list is then said.
 */
export function fits(
  field: BookField,
  contents: Contents,
  certain: boolean,
  lists: TermLists,
): boolean {
  const { filled, numbers, dates, years, currencies, emails, texts } = contents;
  if (filled === 0) return true;
  const most = (count: number): boolean => count * 2 >= filled;
  switch (field.type) {
    case 'name':
      return !most(numbers) && !most(dates);
    case 'amount':
    case 'signed':
    case 'percent':
    case 'multiple':
      return most(numbers);
    case 'quantity':
      // "2:1" is no number by itself, and stands under few headings that mean anything else.
      return most(numbers) || (certain && field.counts === 'ratio' && !most(dates));
    case 'year':
      return most(numbers) || most(dates);
    case 'date':
    case 'quarter_end':
      // Figures of a whole year are as of its last day, and a year is all that may be known of a day
      // to come. Nothing is bought or paid on a year.
      return most(dates) || (most(years) && (isOfFigures(field) || isExpected(field)));
    case 'currency':
      return most(currencies);
    case 'country':
      // "Country" over regions is the region, and "HQ" over cities is the city.
      return [...texts].filter((text) => countryOf(text) !== null).length * 2 >= texts.size;
    case 'email':
      return most(emails);
    case 'term':
      if (certain) return !most(numbers);
      return readAsTerms(texts, field.domain ?? '', lists) * 2 >= texts.size;
    case 'text':
      // A loose word such as "Description" is no note when it stands over amounts.
      return !most(dates) && (certain || !most(numbers));
    case 'count':
    case 'flag':
      return true;
  }
}

/* ---- Names by their form ---- */

const NUMERAL = /\b(?:[ivx]{1,5}|\d{1,2})(?:-?[a-d])?$/;
const COMPANY_FORM =
  /\b(?:inc|incorporated|corp|corporation|llc|ltd|limited|plc|gmbh|ag|sarl|sas|bv|nv|holdings?|holdco|topco|bidco|midco|company|co|group)\b/;
const FUND_FORM =
  /\b(?:funds?|fonds|feeder|sicav|sicar|scsp|fcpr|fpci|l\.?p\.?|slp|partnership|buyout|buy-out|secondaries|opportunit(?:y|ies)|ventures?|private equity|credit partners|growth equity)\b/;

/** Words of a fund that has a number behind it: "Growth III", "Mid-Market IV". */
const OF_FUNDS_BY_NUMBER =
  /\b(?:partners|capital|equity|growth|investors|(?:lower |upper )?(?:mid|middle)[- ]?market|mezzanine|special situations|turnaround)\b/;

/** Whether a name has the form of a company: "Trial Cedar Holdings", "Trial Oak Ltd". */
export const isCompanyLike = (name: string): boolean => COMPANY_FORM.test(foldAccents(name));

/** Whether a name has the form of a sponsor's fund: "Example Growth Partners III", "Sample Fund, L.P." */
export function isFundLike(name: string): boolean {
  const plain = foldAccents(name).trim();
  if (FUND_FORM.test(plain)) return true;
  if (COMPANY_FORM.test(plain) && !/\b(?:partners|capital|equity)\b/.test(plain)) return false;
  return OF_FUNDS_BY_NUMBER.test(plain) && NUMERAL.test(plain);
}

/**
 * "Demo Teachers Mandate", "Sample Mandate II": an account we run for one client, named after it.
 * "Investment mandate" is what somebody may buy, and "Sample Mandate Software" a company.
 */
const MANDATE =
  /(?<!\b(?:investment|advisory|discretionary|our|the|this|new|by|per|each|and|of) )(?<=\S )mandate(?: (?:[ivx]{1,5}|\d{1,2}|[a-h]))?$/;
const VEHICLE_FORM =
  /\b(?:funds?|co-?\s?invest(?:ments?)?|vehicle|spv|cv|continuation|sma|managed account|separate account|feeder|parallel|program(?:me)?|primaries|sidecar|l\.?p\.?|fof)\b/;

/** Whether a name has the form of one of our own vehicles: "Sample Beach Co-Invest I", "Trial SMA". */
export function isVehicleLike(name: string): boolean {
  const plain = foldAccents(name).trim();
  const [form] = [VEHICLE_FORM, MANDATE].filter((one) => one.test(plain));
  return form !== undefined && /\p{L}{3}/u.test(plain.replace(form, ''));
}

/** "Beach I", "Trial 2": the name of one of a row of vehicles or funds, and of no company. */
export const isNumbered = (name: string): boolean => /\s(?:[ivx]{1,5}|\d{1,2})$/i.test(name);
/**
 * Whether a name is what a deal is called before it is public: "Project Crane". Beside another
 * name in one title, that other one is the company.
 */
export const isProjectName = (name: string): boolean => /^project\s/i.test(name.trim());

const OUR_FORM =
  /\b(?:co-?\s?invest(?:ments?)?|vehicle|spv|cv|sma|managed account|separate account|sidecar|fund of funds|fof|program(?:me)?|primaries)\b/;
/** Whether a name can be one of our vehicles and hardly a sponsor's fund: "Sample Beach Co-Invest I, L.P." */
export function isOurs(name: string): boolean {
  const plain = foldAccents(name);
  return OUR_FORM.test(plain) || MANDATE.test(plain.trim());
}

const LEGAL_END = /,?\s(?:l\.?p\.?|llc|ltd|limited|scsp|slp|sarl)$/;
/** "Co-Invest I", "Co-Invest 2", "Co-Invest I-A", "Vehicle B". */
const ONE_OF_A_ROW = /\s(?:[ivx]{1,5}|\d{1,2}|[a-h])(?:-?[a-d])?$/;
const FOR_ONE = /\b(?:spv|cv|continuation|sma|feeder|parallel|sidecar|mandate)\b/;
/** The year a fund began, behind its name: "Example Ridgeline Fund VI (2021)". */
const ITS_YEAR = /\s\((?:19|20)\d{2}\)$/;
/**
 * Whether a name is that of a sponsor's fund, and of no vehicle of ours. "L.P." alone does not say
 * so: a partnership that holds one company has it too.
 */
export const isSponsorsFund = (name: string): boolean =>
  !isOurs(name) && isFundLike(foldAccents(name).trim().replace(LEGAL_END, ''));
/**
 * Whether a name tells one vehicle from its sisters, and from the team that runs them all: "Sample
 * Beach Co-Invest I" and "Trial Cedar CV, L.P." do, "Sample Beach Partners LP" does not.
 */
export function isOneVehicle(name: string): boolean {
  const plain = foldAccents(name).trim().replace(ITS_YEAR, '');
  const bare = plain.replace(LEGAL_END, '');
  return ONE_OF_A_ROW.test(bare) || FOR_ONE.test(plain) || (bare !== plain && isOurs(name));
}

/** Whether most of some names have a form. */
export function mostAre(names: Iterable<string>, form: (name: string) => boolean): boolean {
  let all = 0;
  let has = 0;
  for (const name of names) {
    all += 1;
    if (form(name)) has += 1;
  }
  return all > 0 && has * 2 > all;
}
