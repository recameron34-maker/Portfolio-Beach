import type { BookFinding, BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { isFundLike, isNumber, isOurs } from './contents.js';
import { wordsAround } from './figures.js';
import { whoseAccount } from './one-partner.js';
import type { SheetContext } from './recognize.js';
import { isTotalName } from './rows.js';
import { listed, say } from './say.js';
import type { GridTable } from './table.js';

/*
 * What has the lines of our account with a fund and is not that account (decision 0041, D51).
 *
 * One notice: "Management fees", "Total capital call", "Net amount due", with the commitment and
 * what is unfunded under them. It went on record as a statement at a quarter's end, with what was
 * unfunded before the call. A page that gives the days and the amount is read as the notice it is.
 *
 * The account of the whole fund: "Total fund" or "General partner | Limited partners | Total fund"
 * over the amounts, and no column for us. It went on record as ours, a hundred times too large.
 */

/** What a notice calls itself: "Capital call and distribution notice", "Notice of drawdown", "Notice 12". */
const A_NOTICE =
  /\b(?:call|distribution|drawdown|draw ?down|funding|contribution) notice\b|\bnotice of (?:an? |the )?(?:capital )?(?:call|distribution|drawdown|draw ?down|contribution)\b|^notice(?: (?:no\.? ?|# ?)?\d{1,4})?$/i;
/** The words of such a title, for the name that can stand between them: "Capital" and a number are a fund's too. */
const OF_A_NOTICE =
  /\b(?:capital|call|distribution|drawdown|funding|contribution|notice|no|number)\b\.?|[#\d]+/gi;
const BETWEEN_PARTS = /[:;,]|\s[-\u2013]\s/;
/** What an account with a fund calls itself, also in a file that has a notice beside it. */
const AN_ACCOUNT = /\b(?:statements?|accounts?|pcaps?|nav)\b/i;
/** The kinds they were taken for: an account's lines are a commitment's too. */
const TAKEN_FOR: ReadonlySet<BookKind> = new Set([
  'statement',
  'cash_flow',
  'commitment',
  'client_commitment',
  'holding',
] as const);
/** What something is worth on a day is in no notice. */
const ON_A_DAY: ReadonlySet<string> = new Set(['value', 'opening']);

/** Why the lines of one notice are left out. */
function linesOfNotice(
  table: GridTable,
  context: SheetContext,
  read: readonly (string | null)[],
): BookFinding | null {
  if (read.some((field) => ON_A_DAY.has(field ?? ''))) return null;
  const around = wordsAround(table, context.fileName, context.only);
  if (around.some(({ text }) => AN_ACCOUNT.test(text))) return null;
  const said = around.find(({ text }) => A_NOTICE.test(text.trim()));
  if (said === undefined) return null;
  // "Sample Beach Co-Invest I", and no fund: what a vehicle of ours called from its own clients.
  const isFund = (part: string): boolean => isFundLike(part.replace(OF_A_NOTICE, ' ').trim());
  const isTheirs =
    read.includes('fund') ||
    around.some(({ text }) => !isOurs(text) && text.split(BETWEEN_PARTS).some(isFund));
  const own = around.find(
    ({ text, loose }) => !loose && isOurs(text) && !A_NOTICE.test(text) && !text.includes(':'),
  );
  if (own !== undefined && !isTheirs)
    return say(
      'lines_of_notice',
      'note',
      `It is a notice, as ${said.from} says, and it names ${own.text.trim()} and no sponsor's fund. The portal keeps the notices that funds send us, and none that a vehicle of ours sends to its clients, so nothing on it is read.`,
    );
  return say(
    'lines_of_notice',
    'warning',
    `It is one notice with a row for each line of it, as ${said.from} says, and is not read yet: this portal takes one row for each notice. Add it on a list under "Fund", "Vehicle", "Type", "Notice date", "Due date" and "Amount".`,
  );
}

/** Why an account is left out whose columns are all of the whole fund, or of others in it. */
export function accountOfWhole({ grid }: GridTable): BookFinding | null {
  const first = grid.rows.findIndex((row) => row.slice(1).some(isNumber));
  for (const row of grid.rows.slice(0, Math.max(first, 0))) {
    const over = row.flatMap(({ kind, text }, index) =>
      kind === 'empty' ? [] : [{ index, text: text.trim() }],
    );
    // The names of the lines stand before the amounts, so nothing is over them.
    if (over.length === 0 || over.some(({ index }) => index === 0)) continue;
    const whose = whoseAccount(over.map(({ text }) => text));
    const isWhole = over.some(({ text }) => whose(text) === 'not ours');
    if (!isWhole || over.some(({ text }) => whose(text) !== 'not ours' && !isTotalName(text)))
      continue;
    const which = listed(over.map(({ index, text }) => `${columnLetters(index)} "${text}"`));
    return say(
      'of_whole_fund',
      'warning',
      `It gives the account of all partners together (${which}), and the record keeps our own account with a fund, so nothing on it is read. If the figures of a column are ours, write "Our share" over it and load the file again.`,
    );
  }
  return null;
}

/** Why a table or a page is no account of ours with a fund, or null when nothing says so. */
export function noAccount(
  table: GridTable,
  context: SheetContext,
  kind: BookKind | null,
  read: readonly (string | null)[],
): BookFinding | null {
  if (context.kind !== undefined || (kind !== null && !TAKEN_FOR.has(kind))) return null;
  return linesOfNotice(table, context, read) ?? accountOfWhole(table);
}
