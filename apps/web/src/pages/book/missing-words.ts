import { USEFUL_NEEDS } from '@pb/contracts';
import type { BookLine, BookNeed, HeldBack, MissingGap, MissingItem } from '@pb/contracts';
import { bookField } from '@pb/validation';
import definitions from '../../../../../config/definitions.json';
import { joinList, plural } from '../../lib/format.js';
import { count, lowerFirst } from './book.js';

/*
 * What is missing in words (docs/04 M1, decision 0041 D17). Pure: the page is Missing.tsx. What is
 * missing, for whom and what it holds back is the API's to say; here it only gets its words.
 */

export const NEED_WORDS: Readonly<Record<BookNeed, string>> = {
  value: 'Value',
  payments: 'Every payment with its date',
  received: 'What was received',
  exchange_rate: 'Exchange rate of each day',
  entry_date: 'Date of the investment',
  quarter: 'Company figures, latest quarter',
  entry_quarter: 'Company figures at entry',
  company: 'Sector and geography of the company',
  commitment_amount: 'Commitment amount',
  commitment_date: 'Commitment date',
  client_share: "Each client's share of the vehicle",
  base_case: 'Base case',
  fund_terms: 'Terms of the fund',
  securities: 'Classes of shares or notes',
};

/** Whether anything waits for it. What is useful only is never told as something the book lacks. */
export const isNeeded = (need: BookNeed): boolean => !USEFUL_NEEDS.has(need);

/** What is said of the others. */
export const USEFUL_WORDS = 'Useful, not needed';

/** How it is given, where that is not plain from its name. */
export const HOW_TO: Readonly<Partial<Record<BookNeed, string>>> = {
  payments:
    'Each payment has a date and an amount of its own, so a file with every cash flow fills them all at once. Where nothing has been called yet, a statement with 0 paid in says so; where a sale brought nothing, a value of 0 on the day of the sale or later does.',
  received: 'Everything that came back up to that date. If nothing did, give 0.',
  exchange_rate: `What one unit of the currency was worth in US dollars that day, from the source your accounting takes its rates from. A day without a rate of its own, such as a Sunday, counts at the last one of the ${plural(definitions.fx.daysBack, 'day')} before it.`,
  entry_date: 'Once every payment is on record, the date of the first one is used.',
  quarter:
    'Revenue and EBITDA are of the last twelve months, enterprise value and net debt of the quarter end.',
  entry_quarter:
    'Revenue, EBITDA, enterprise value and net debt for the quarter the investment is measured from.',
  company: 'It counts for every position in the company.',
  commitment_date: 'Where the first date on record is the right one, give that.',
  client_share: "As of the vehicle's final close.",
  base_case:
    'The deal team adds it, and a second person confirms it. The form here takes its terms; a file with the sheets Base cases and Base case years, or the form on the page of the position, takes its plan by year too.',
  fund_terms:
    "What it charges, and when its investment period and its term end, as the fund's documents state them. Give the ones you have: a fund with one of them is not asked for again.",
  securities:
    'No other figure waits for it. Add each class here, or all of them with the sheets Securities and Security rights of the entry workbook.',
};

/** Figures that a page leaves out, as "No ... or ..." names them. */
const FIGURES: Readonly<Partial<Record<HeldBack, string>>> = {
  value: 'value',
  committed: 'commitment',
  paid_in: 'total paid in',
  received: 'total received',
  multiple: 'multiple',
  irr: 'IRR',
  nav_by_quarter: 'NAV by quarter',
  holding_period: 'holding period',
  unfunded: 'unfunded amount',
  company_figures: 'complete company figures',
  entry_metrics: 'complete entry metrics',
  plan: 'comparison with the base case',
  client_figures: 'look-through figures for the client',
  sale_proceeds: 'answer to what we would receive in a sale',
};

/** What is said in words of its own, the longest that fits first. */
const CLAUSES: readonly (readonly [readonly HeldBack[], string])[] = [
  [['vintage'], 'vintage not known'],
  [['earlier_dates'], 'not counted before the first date on record'],
  [['value_creation'], 'not in value creation'],
  [['sector', 'geography'], 'shown as "Not recorded" by sector and by geography'],
  [['sector'], 'shown as "Not recorded" by sector'],
  [['geography'], 'shown as "Not recorded" by geography'],
  [['fund_terms'], 'fees and end dates not known'],
];

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** Where a figure is not shown, of what is known and only not everywhere. */
const WHERE: Readonly<Partial<Record<BookNeed, string>>> = {
  exchange_rate: ' in another currency than its own',
};

/** What is not worked out, or not shown as it should be, in one line without a period. */
export function heldBackWords(codes: readonly HeldBack[], need?: BookNeed): string {
  const figures = codes.flatMap((code) => FIGURES[code] ?? []);
  const last = figures.at(-1);
  const where = (need === undefined ? undefined : WHERE[need]) ?? '';
  const said =
    last === undefined
      ? []
      : [
          `no ${figures.length === 1 ? last : `${figures.slice(0, -1).join(', ')} or ${last}`}${where}`,
        ];
  let rest = codes.filter((code) => !(code in FIGURES));
  for (const [these, words] of CLAUSES)
    if (these.every((code) => rest.includes(code))) {
      said.push(words);
      rest = rest.filter((code) => !these.includes(code));
    }
  return capital(said.join(', '));
}

/** What a need holds back, and of one that is only useful that no figure of ours waits for it. */
export const withoutWords = (need: BookNeed, codes: readonly HeldBack[]): string =>
  isNeeded(need)
    ? heldBackWords(codes, need)
    : `${USEFUL_WORDS}: ${lowerFirst(heldBackWords(codes, need))}`;

/** "All 12", "11 of 14", "None of 3". */
export function onRecordWords({ has, of }: Pick<BookLine, 'has' | 'of'>): string {
  if (of > 1 && has === of) return `All ${count(of)}`;
  if (of > 1 && has === 0) return `None of ${count(of)}`;
  return `${count(has)} of ${count(of)}`;
}

/** Whose need it is, where it is not a position's. */
const WHO: Readonly<Partial<Record<BookNeed, string>>> = {
  commitment_amount: 'commitment',
  commitment_date: 'commitment',
  client_share: 'client share',
  fund_terms: 'fund',
  exchange_rate: 'rate',
};

/** "2 positions and 1 commitment": a client's own commitment has no position. */
export function whoWords({ need, items }: Pick<MissingGap, 'need' | 'items'>): string {
  const who = WHO[need];
  if (who !== undefined) return plural(items.length, who);
  const positions = items.filter(({ investmentId }) => investmentId !== null).length;
  const others = items.length - positions;
  return joinList([
    ...(positions === 0 ? [] : [plural(positions, 'position')]),
    ...(others === 0 ? [] : [plural(others, 'commitment')]),
  ]);
}

/** The fields to fill in as a sentence names them: one that explains itself after a comma by its first words. */
export const fieldWords = (labels: readonly string[]): string =>
  joinList(labels.map((label) => label.split(',')[0] ?? label));

/** What stands over the form of the record that closes it: whose it is, why, and what to fill in. */
export function aboutWords({ name, vehicleName, clientName, why, record }: MissingItem): string {
  const fields =
    record === null ? [] : record.missing.map((key) => bookField(record.kind, key)?.label ?? key);
  // A rate is of a currency and a day, whichever vehicles wait for it.
  const whose =
    record?.kind === 'exchange_rate'
      ? name
      : `${name} in ${vehicleName}${clientName === null ? '' : `, for ${clientName}`}`;
  return [
    `${whose}.`,
    ...(why === null ? [] : [why]),
    ...(fields.length === 0 ? [] : [`Fill in ${fieldWords(fields)}.`]),
  ].join(' ');
}
