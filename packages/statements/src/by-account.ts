import type { BookFinding } from '@pb/contracts';
import { accountKey } from './listed.js';
import { SUM_OF_ACCOUNTS } from './notice-lists.js';
import type { PaperAccount, PaperReading } from './reading.js';
import { ended, listed } from './say.js';

/*
 * A paper that gives several accounts, as the sheets of its file (decision 0041, D41): one for
 * each account, so that each has figures of its own and is approved by itself, and one for the
 * paper as a whole. The accounts that go by the name of a vehicle or a client on record are read
 * without being asked for. The others are listed and left out, for nothing on a paper says that a
 * name it lists is ours.
 */

/** A vehicle or a client of ours by its name on record: a paper's name is that one, or only close to it. */
export interface OwnName {
  as: 'ours' | 'near';
  name: string;
}

export interface AccountSheet {
  name: string;
  account: PaperAccount;
  known: OwnName | null;
  use: boolean;
  /** Why it is left out, unless a person said so. */
  finding: BookFinding | null;
}

export interface ByAccount {
  /** The sheet of the paper as one, with the reason when it is left out. */
  whole: { use: boolean; finding: BookFinding | null };
  accounts: AccountSheet[];
  /** What is said of the file. */
  finding: BookFinding;
}

/** The name of an account's sheet. A sheet's name is what a person's answers go by, and may have 200 letters. */
export const sheetOf = (paper: string, account: string): string =>
  `${paper.slice(0, 90)}, ${account}`.slice(0, 200);

const finding = (
  code: string,
  severity: BookFinding['severity'],
  message: string,
): BookFinding => ({ code, severity, message, field: null, cell: null });

const MAIN = { capital_account: 'ending_capital_balance' } as Readonly<Record<string, string>>;

/** Null for a paper that is for one. */
export function byAccount(
  reading: PaperReading,
  name: string,
  {
    whose,
    said,
  }: {
    whose: (name: string) => OwnName | null;
    /** What a person said of a sheet: to use it, or to leave it out. */
    said: (sheet: string) => boolean | undefined;
  },
): ByAccount | null {
  if (reading.accounts.length === 0) return null;
  const { investor, figures, kind } = reading;
  const main = figures[MAIN[kind ?? ''] ?? 'amount']?.value ?? null;
  // "Investor: X" over a list: the paper is for X, and the others it lists get papers of their own.
  const forOne = investor.value !== null && investor.sure && main !== null ? investor.value : null;
  const listedHere = reading.accounts.filter(
    (one) => forOne === null || accountKey(one.name) !== accountKey(forOne),
  );
  // One of ours that the paper lists by its own name is not the account with a name close to it.
  const byName = new Set(
    listedHere.map((one) => whose(one.name)).flatMap((own) => (own?.as === 'ours' ? own.name : [])),
  );
  const accounts = listedHere.map((account): AccountSheet => {
    const sheet = sheetOf(name, account.name);
    const known = whose(account.name);
    const wish = said(sheet);
    const isOurs = known !== null && (known.as === 'ours' || !byName.has(known.name));
    // Read as one by a person's word, the paper has their money already.
    const use = wish ?? (isOurs && forOne === null && said(name) !== true);
    const why =
      forOne !== null
        ? `The paper is for ${forOne}, and lists ${account.name} as well. Read it here only if it gets no paper of its own.`
        : known === null
          ? `${account.name} is no vehicle and no client of yours by the names on record. Read it here if it is one.`
          : isOurs
            ? `The paper is read as one, so ${account.name} is not read by itself.`
            : `${account.name} is close to ${known.name}, which the paper lists by its own name. Read it here if it is an account of yours too.`;
    const isTold = use || wish === false;
    return {
      ...{ name: sheet, account, known, use },
      finding: isTold ? null : finding('other_account', 'note', why),
    };
  });
  const read = accounts.filter(({ use }) => use);
  // A list of what others pay beside an amount of ours leaves the paper one for us.
  const isOurs = forOne !== null || (read.length === 0 && main !== null);
  const use = said(name) ?? isOurs;
  return {
    whole: {
      use,
      finding:
        use || said(name) === false
          ? null
          : finding(
              'several_accounts',
              'note',
              'The paper gives several accounts figures of their own. Each is read by itself, and the paper as one is left out.',
            ),
    },
    accounts,
    finding: ofTheFile(reading, { forOne, read, accounts, use, asOne: said(name) === true }),
  };
}

/** How many accounts there are, whose, and whether they come to the total the paper prints. */
function ofTheFile(
  { accounts: all, checks }: PaperReading,
  {
    forOne,
    read,
    accounts,
    use,
    asOne,
  }: {
    forOne: string | null;
    read: AccountSheet[];
    accounts: AccountSheet[];
    /** The paper as one is read. */
    use: boolean;
    /** By a person's word. */
    asOne: boolean;
  },
): BookFinding {
  const sum = checks.find(({ name }) => name === SUM_OF_ACCOUNTS);
  const added = sum === undefined ? '' : ` ${sum.says}`;
  const names = (some: readonly AccountSheet[]): string =>
    listed(some.map(({ account }) => account.name));
  const many = `The paper gives ${String(all.length)} accounts figures of their own.${added}`;
  const severity = sum?.agrees === false ? 'warning' : 'note';
  if (forOne !== null) {
    const others = `It is read for ${forOne}`;
    const more = read.length === 0 ? '' : `, and for ${names(read)}`;
    return finding('accounts_listed', severity, ended(`${many} ${others}${more}`));
  }
  if (read.length === 0) {
    if (asOne)
      return finding('accounts_listed', severity, `${many} It is read as one paper, as you said.`);
    if (accounts.some(({ known }) => known !== null))
      return finding('accounts_listed', severity, `${many} You left yours out.`);
    const none = `${many} None goes by the name of a vehicle or a client of yours on record`;
    return use
      ? finding(
          'accounts_listed',
          'warning',
          `${none}, so the amount beside them is taken for ours.`,
        )
      : finding('whose_accounts', 'error', `${none}. Choose the ones that are yours.`);
  }
  const rest = accounts.length - read.length;
  const others = rest === 1 ? 'The other is' : `The other ${String(rest)} are`;
  const left = rest === 0 ? '' : ` ${others} left out.`;
  return finding(
    'accounts_listed',
    severity,
    `${many} Each of yours is read by itself: ${ended(names(read))}${left}`,
  );
}
