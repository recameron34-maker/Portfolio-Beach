import type { BookFinding, BookKind } from '@pb/contracts';
import { foldAccents } from '../linking.js';
import { isClientLike } from './client-names.js';
import { columnWords, placeOf } from './columns.js';
import type { Contents } from './contents.js';
import { isCompanyLike, isNumbered, isOurs, isSponsorsFund } from './contents.js';
import type { FileNames } from './names.js';
import { saidOfNone, whyNoName } from './no-name.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { listed, say, upper } from './say.js';
import type { GridTable } from './table.js';
import { termOf } from './terms.js';
import type { TermWords } from './terms.js';
import { isGap } from './values.js';
import { notRead } from './wide.js';

/*
 * Whoever a payment is with (decision 0041, D51). A list of the payments of our vehicles has a
 * column headed "Payee" or "Counterparty", and in it stand the funds and the companies we invest
 * in, our auditors and lawyers, our own manager and our clients. Taken whole it made an investment
 * of each of them. So each row is looked at by itself: a name the file knows as an investment, one
 * with the form of a fund or a company and one whose payment says that it is an investment are
 * taken. Every other row is left out with the reason, and nobody is told to take the whole column.
 */

const plainly = (text: string): string => foldAccents(text).trim();

/**
 * Headings over whoever money goes to or comes from. They are told by their words as they stand:
 * "Received from" is somebody, and "Received" an amount or a day.
 */
const WITH_WHOM =
  /^(?:(?:name of )?(?:the )?(?:payees?|payers?|payors?|remitters?|beneficiar(?:y|ies)|counter ?part(?:y|ies)|recipients?|creditors?|debtors?|vendors?|suppliers?|ordering party|other party|third party|party)(?: names?| payers?| payors?| payees?)?|(?:paid|wired?|sent|transfer(?:red)?|payments?)(?: (?:to|by))(?: (?:or )?(?:received )?from)?|received from(?: (?:or )?paid to)?|to (?:or )?from|from (?:or )?to|to whom)$/;
export const isWithWhom = (heading: string): boolean =>
  WITH_WHOM.test(
    plainly(heading)
      .replace(/[^\p{L}]+/gu, ' ')
      .trim(),
  );

/* ---- Who a name is ---- */

/** What makes the name of a manager of ours of the name of our vehicles: "Sample Beach Capital LLC". */
const OF_A_MANAGER =
  /\b(?:capital|management|partners|advis[eo]rs?|advisory|gp|general partner|investments?)\b/;
/** Firms that are paid for their work. */
const FOR_WORK =
  /\bllp\b|\b(?:audit(?:ors?|ing)?|accountan(?:ts?|cy)|counsel|law(?:yers)?|legal|solicitors|attorneys?|avocats|rechtsanwalte|notar(?:y|ies)?|tax|custod(?:y|ians?)|trustees?|administrators?|fund (?:services|administration|admin)|registrars?|revenue|treasury|payroll|bank|banque|sparkasse|recruit(?:ing|ment)|stationery|catering)\b/;
/** What is paid for work, for an office or to the state. */
const A_COST =
  /\b(?:fees?|audit|legal|law|counsel|tax(?:es)?|vat|invoices?|bills?|retainer|expenses?|costs?|rent|salar(?:y|ies)|payroll|premium|administration|custody|filing|registration|travel|consult(?:ing|ancy)|reimbursements?|reviews?|valuation|bookkeeping|subscriptions?|licen[cs]es?)\b/;
/** What is paid into an investment or comes back from one, by the words of a payment. */
const FOR_AN_INVESTMENT =
  /\b(?:(?:capital )?calls?|draw ?downs?|contributions?|follow[- ]?ons?|invest(?:ed|ments?)?|purchases?|acquisitions?|acquired|completion|equity|funding|injections?|bridge|loan|dividends?|proceeds|exits?|sold|sale|return of capital|recap(?:italisation|italization)?|repayments?|principal|interest|coupons?|distributions?)\b/;
/** What a business does, in its name: "Example Basil Health", "Sample Thistle Packaging". */
const A_TRADE =
  /\b(?:software|systems|technolog(?:y|ies)|digital|data|cloud|networks?|telecom|health|healthcare|medical|dental|pharma|pharmaceuticals?|therapeutics|biotech|clinics?|veterinary|laborator(?:y|ies)|diagnostics|foods?|beverages?|brands|retail|restaurants?|baker(?:y|ies)|packaging|plastics|chemicals|coatings|materials|metals|steel|components|manufacturing|industries|machinery|tools|automotive|aerospace|aviation|logistics|freight|transport|shipping|marine|energy|power|solar|renewables|water|waste|environmental|construction|homes|education|learning|media|games|gaming|fitness|hotels|leisure|security|staffing|equipment|rentals?|farms?|apparel|footwear|furniture|pet|outdoor|care)\b/;

/** What the file knows of the names on it, and the words for the types of a payment. */
export interface Known {
  names: FileNames | undefined;
  types: TermWords;
}

/** Whether the words of a payment say that it is with an investment, and not for work or for an office. */
function isForInvestment(words: readonly string[], types: TermWords): boolean {
  const said = words.join(' ');
  if (A_COST.test(plainly(said))) return false;
  return (
    words.some((text) => termOf(text, types) !== null) || FOR_AN_INVESTMENT.test(plainly(said))
  );
}

/**
 * Why a payment is with nobody we invest in, as a sentence for the row; null where the file, the
 * form of the name or the words of the payment say that it is an investment.
 */
export function whyNoInvestment(
  name: string,
  words: readonly string[],
  { names, types }: Known,
): string | null {
  const plain = plainly(name);
  const none = whyNoName(name);
  if (none !== null) return `"${name}" ${saidOfNone(none, 'investment')}.`;
  if (names?.has('fund', name) === true || names?.has('company', name) === true) return null;
  if (names?.has('client', name) === true || isClientLike(name))
    return `"${name}" is a client, and what moves between us and a client is no payment with an investment.`;
  if (names?.has('vehicle', name) === true)
    return `"${name}" is one of our own vehicles and no investment.`;
  if (isSponsorsFund(name) || (isNumbered(name) && !isOurs(name))) return null;
  if (OF_A_MANAGER.test(plain) && names?.hasHouse('vehicle', name) === true)
    return `"${name}" has the name of our own vehicles, and is no investment.`;
  const cost = words.find((text) => A_COST.test(plainly(text)));
  if (cost !== undefined)
    return `It is paid to "${name}" for "${cost}", which is a cost and no payment with an investment.`;
  const isSaid = isForInvestment(words, types);
  if (FOR_WORK.test(plain) && !isSaid)
    return `"${name}" is a firm that is paid for its work, by its name, and no investment.`;
  if (isSaid || isCompanyLike(name) || A_TRADE.test(plain)) return null;
  return `Nothing says that "${name}" is an investment. If it is one, write "Investment" or "Distribution" beside it in the file.`;
}

/* ---- The column ---- */

/** The code of what is said of such a column, and of a list all of whose payments are with others. */
export const WITH_WHOM_CODE = 'with_whom';

/** Fields that say whose a payment is. */
const WHOSE: ReadonlySet<string | null> = new Set(['company', 'fund']);

/** The texts of a row beside the name that can say what the payment is for. */
function wordsBeside(
  table: GridTable,
  uses: readonly ColumnUse[],
  row: number,
  at: number,
): string[] {
  return uses.flatMap(({ column: { index }, field }) => {
    const cell = table.grid.rows[row]?.[index];
    if (index === at || cell?.kind !== 'text' || isGap(cell.text)) return [];
    return field === null || field === 'flowType' || field === 'note' ? [cell.text.trim()] : [];
  });
}

/** One column of whoever is paid: the rows that are of no investment, with the reason of each. */
interface Payees {
  use: ColumnUse;
  others: ReadonlyMap<number, string>;
  /** How many rows are of an investment. */
  taken: number;
}

function payeesOf(
  table: GridTable,
  uses: readonly ColumnUse[],
  use: ColumnUse,
  known: Known,
): Payees {
  const others = new Map<number, string>();
  let taken = 0;
  for (let row = table.header + 1; row < table.end; row += 1) {
    const cell = table.grid.rows[row]?.[use.column.index];
    if (table.repeats.has(row) || cell?.kind !== 'text' || isGap(cell.text)) continue;
    const words = wordsBeside(table, uses, row, use.column.index);
    const why = whyNoInvestment(cell.text.trim(), words, known);
    if (why === null) taken += 1;
    else others.set(row, why);
  }
  return { use, others, taken };
}

/**
 * Takes the column of whoever a payment is with for the names of the investments, where no other
 * column has them, and notes for each of its rows that is of none why that is. What is said of
 * the column is given back.
 */
export function takePayees(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
  known: Known,
): BookFinding[] {
  if (kind !== 'cash_flow') return [];
  const asked = uses.filter((use) => {
    const { field, strength, column } = use;
    if (field !== null || strength === 'given' || !isWithWhom(column.heading.text)) return false;
    const { filled, numbers, dates } = contentsOf(use);
    return filled > 0 && (numbers + dates) * 2 < filled;
  });
  const own = uses.find(({ field }) => WHOSE.has(field));
  if (own !== undefined) {
    for (const use of asked) {
      use.reason = `it says who a payment is with, and ${placeOf(own.column)} names the investment`;
      delete use.unknown;
    }
    return [];
  }
  const [best] = asked
    .map((use) => payeesOf(table, uses, use, known))
    .sort((a, b) => b.taken - a.taken);
  if (best === undefined) return [];
  const { use, others } = best;
  Object.assign(use, { field: 'company', strength: 'strong', reason: null, either: true, others });
  delete use.unknown;
  const read =
    others.size === 0
      ? 'and each of them is read as an investment. Check that this is right.'
      : 'Only the investments among them are read, and each other row is left out with the reason.';
  const message = `${upper(columnWords(use.column))} has whoever a payment is with${others.size === 0 ? ', ' : '. '}${read}`;
  return [say(WITH_WHOM_CODE, 'note', message, 'company', use.column.cell)];
}

/** Whether a table names whoever a payment is with, so that the names of the other sheets tell more of it. */
export const namesPayees = (recognition: Recognition | null): boolean =>
  recognition?.columns.some(({ others }) => others !== undefined) === true;

/** So many of the names are said. */
const SHOWN = 3;

/** The entry of a list of payments none of which is with an investment; null for every other one. */
export function onlyOthers(
  table: GridTable,
  recognition: Recognition | null,
  isGiven: boolean,
): Recognition | null {
  if (recognition === null || !recognition.use || isGiven || recognition.kind === null) return null;
  const use = recognition.columns.find(({ others }) => others !== undefined);
  if (use?.others === undefined || use.others.size === 0) return null;
  const names = new Set<string>();
  for (let row = table.header + 1; row < table.end; row += 1) {
    const text = table.grid.rows[row]?.[use.column.index]?.text.trim() ?? '';
    if (isGap(text) || table.repeats.has(row)) continue;
    if (!use.others.has(row)) return null;
    names.add(text);
  }
  const shown = [...names].slice(0, SHOWN).map((name) => `"${name}"`);
  if (names.size > SHOWN) shown.push(`${names.size - SHOWN} more`);
  const message = `${upper(columnWords(use.column))} has whoever a payment is with, and none of ${listed(shown)} is known as an investment, so nothing on this sheet is read.`;
  return notRead(
    table,
    recognition.kind,
    say(WITH_WHOM_CODE, 'warning', message, null, use.column.cell),
  );
}
