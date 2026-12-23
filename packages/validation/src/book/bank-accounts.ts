import type { BookFinding } from '@pb/contracts';
import { isFundLike, isOurs } from './contents.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';
import { factsAround, tabAndFile, titlesOf } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * Bank accounts and loans (decision 0041, D51). Every bank gives a list with a day and a balance, and
 * a balance on a day is what the capital account of a fund closes with too. A bank says debit and
 * credit, a cash book money in and out, a credit line drawn and repaid, and a fund says none of it.
 */

/** Headings of the balance itself: "Balance", "Running balance", "Balance outstanding". */
const BALANCE =
  /^(?:(?:running|closing|ending|end|ledger|book|cash|bank|account|loan|outstanding|available|principal|average|daily|drawn)\s+)*balance(?:\s+(?:outstanding|drawn|forward))?$/i;
/** What goes in and out of a bank account or a loan, and what is paid for a loan. */
const MOVES =
  /^(?:debits?|credits?|money (?:in|out)|cash (?:in|out)|withdrawals?|deposits?|(?:amount )?(?:drawn|undrawn|borrowed|repaid)|draws?|drawn balance|repayments?|borrowings?|(?:rate|rate set|all.in rate|interest(?: rate| paid| due| accrued)?|margin|days|day count))$/i;
/** Words around a table that say it is of a bank account or a loan. */
const OF_A_BANK =
  /\b(?:bank (?:statements?|accounts?|balances?|recs?|reconciliations?|transactions?)|cash ?books?|cash accounts?|operating accounts?|escrow accounts?|current accounts?|deposit accounts?|sub(?:scription)?(?: credit)? (?:line|facility)|credit (?:line|facility)|lines? of credit|revolv(?:er|ing)|rcf|capital call (?:line|facility)|overdraft)\b/i;
/** The words that an account with a fund goes by, whatever its columns are called. */
const OF_A_FUND = /\b(?:capital accounts?|pcaps?|partners?['\u2019]?s?['\u2019]? capital)\b/i;

/** Why a list of balances by day is a bank account or a loan, or null when it can be an account with a fund. */
export function bankAccount(
  table: GridTable,
  columns: readonly ColumnUse[],
  fileName: string,
): BookFinding | null {
  const value = columns.find(({ field }) => field === 'value' || field === 'opening');
  if (value === undefined || !BALANCE.test(value.column.heading.text.trim())) return null;
  const around = [...titlesOf(table), ...tabAndFile(table, fileName).map(({ text }) => text)];
  if (around.some((text) => OF_A_FUND.test(text))) return null;
  if (!around.some((text) => OF_A_BANK.test(text))) {
    const moves = table.columns.filter(({ heading }) => MOVES.test(heading.text.trim())).length;
    // Under the name of a sponsor's fund debits and credits can be those of our account with it.
    const { names } = factsAround(table, 'statement', fileName);
    if (moves < 2 || names.some(({ value: name }) => isFundLike(name) && !isOurs(name)))
      return null;
  }
  return say(
    'bank_account',
    'note',
    'It gives the balance of a bank account or a loan on each day, with what went in and out, and the portal keeps no such account, so there is nothing to record from it.',
  );
}
