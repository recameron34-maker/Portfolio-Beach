import type { BookAccount, BookChoices, BookFinding, BookReading, BookSheet } from '@pb/contracts';
import { saidAnswer } from './answers.js';
import { isOfThePaper, sheetFindings } from './book.js';
import { saidPointed } from './choices.js';

/*
 * A paper that gives several accounts by name (decision 0041, D41): which of them are read, what
 * is said once of all of them, and what a person says of one that holds for the others too.
 */

export type AccountSheet = BookSheet & { account: BookAccount };

export interface AccountsOfPaper {
  /** The sheet of the paper as one. */
  whole: BookSheet;
  /** Those known by a name on record first, then the rest, each in the order of the paper. */
  accounts: AccountSheet[];
  /** How many there are, whose, and whether they come to the total the paper prints. */
  says: BookFinding | undefined;
}

/** What is said of a file about the accounts of one of its papers: a word for each such paper. */
const ABOUT_ACCOUNTS: ReadonlySet<string> = new Set(['accounts_listed', 'whose_accounts']);
export const isAboutAccounts = ({ code }: Pick<BookFinding, 'code'>): boolean =>
  ABOUT_ACCOUNTS.has(code);

const hasAccount = (sheet: BookSheet): sheet is AccountSheet => sheet.account !== undefined;

export function accountsOf({
  sheets,
  findings,
}: Pick<BookReading, 'sheets' | 'findings'>): AccountsOfPaper[] {
  const papers = new Map<string, AccountSheet[]>();
  for (const sheet of sheets.filter(hasAccount))
    papers.set(sheet.account.of, [...(papers.get(sheet.account.of) ?? []), sheet]);
  const says = findings.filter(isAboutAccounts);
  return [...papers].flatMap(([name, accounts], at) => {
    const whole = sheets.find((sheet) => sheet.name === name);
    if (whole === undefined) return [];
    const isKnown = ({ account }: AccountSheet): boolean => account.known !== null;
    const ordered = [...accounts.filter(isKnown), ...accounts.filter((one) => !isKnown(one))];
    return [{ whole, accounts: ordered, says: says[at] }];
  });
}

/**
 * The sheets of a file without the accounts that are not read, and without the paper as one that
 * is left out for its accounts: those stand in the list of accounts, and nowhere else.
 */
export function withoutOtherAccounts(sheets: readonly BookSheet[]): BookSheet[] {
  const parted = new Set(
    sheets.flatMap(({ account }) => (account === undefined ? [] : account.of)),
  );
  return sheets.filter(
    ({ name, use, account }) => use || (account === undefined && !parted.has(name)),
  );
}

/** The other accounts of its paper that are read: what is said of the paper is said of each. */
export const accountsBeside = (sheets: readonly BookSheet[], sheet: BookSheet): BookSheet[] =>
  sheet.account === undefined
    ? []
    : sheets.filter(
        ({ name, use, account }) =>
          use && name !== sheet.name && account !== undefined && account.of === sheet.account?.of,
      );

/** What a sheet is called where several are named together: an account by its name alone. */
export const calledAs = ({ name, account }: BookSheet): string => account?.name ?? name;

/** What was said of a field of a sheet, typed or pointed at, as one text; null when nothing was. */
function saidOf(choices: BookChoices, sheet: string, field: string): string | null {
  const [fact, pointed] = [saidAnswer(choices, sheet, field), saidPointed(choices, sheet, field)];
  return fact === null && pointed === null ? null : JSON.stringify([fact, pointed]);
}

/** What was read of a field for one account: its words with their page, or what was taken for all. */
const readFor = ({ columns, fixed }: BookSheet, field: string): string =>
  JSON.stringify([
    columns.filter((one) => one.field === field).map(({ samples, page }) => [samples[0], page]),
    fixed.filter((one) => one.field === field).map(({ value }) => value),
  ]);

/**
 * The accounts that an answer about one of them is given to as well: a day or a currency is the
 * paper's, so it is asked once and corrected once, for each account that lacks it in the same
 * words, was given the same answer or was read the same. An account whose own page says another
 * day keeps that day.
 */
export function sharesAnswer(
  sheets: readonly BookSheet[],
  choices: BookChoices,
  sheet: BookSheet,
  field: string,
): BookSheet[] {
  if (!isOfThePaper(sheet, field)) return [];
  const lacks = ({ needs }: BookSheet): string | undefined =>
    needs.find((need) => need.field === field)?.reason;
  const [said, asked] = [saidOf(choices, sheet.name, field), lacks(sheet)];
  return accountsBeside(sheets, sheet).filter((other) => {
    const theirs = saidOf(choices, other.name, field);
    if (said !== null && said === theirs) return true;
    if (asked !== undefined) return asked === lacks(other);
    return said === theirs && readFor(sheet, field) === readFor(other, field);
  });
}

/** Whether the reading says of an account what it says of one before it on the same paper. */
export function saysTheSameAgain(sheets: readonly BookSheet[], sheet: BookSheet): boolean {
  const said = (one: BookSheet): string =>
    JSON.stringify(sheetFindings(one).map(({ code, message }) => [code, message]));
  const first = sheets.find((one) => one.use && one.account?.of === sheet.account?.of);
  return (
    sheet.account !== undefined &&
    first !== undefined &&
    first.name !== sheet.name &&
    first.confidence === sheet.confidence &&
    said(first) === said(sheet)
  );
}
