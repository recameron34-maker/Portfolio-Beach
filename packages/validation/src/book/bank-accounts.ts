import { foldAccents } from '../linking.js';
import { isNumbered, isOurs, isVehicleLike } from './contents.js';
import { currencyNamed } from './currencies.js';
import { unmarked } from './measures.js';

/*
 * The bank accounts of our vehicles (decision 0041, D51). "Sample Beach Primaries III, operating"
 * is an account and "Sample Beach Primaries III" is who has it. On a list of accounts each became
 * a vehicle of its own, and a wire "from SBCI II operating" was a payment of a vehicle nobody
 * knows. Such a name is read as the two parts it has: a list of nothing else is one of accounts,
 * and beside a payment the vehicle is the one that has the account.
 */

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** Words that say it of any name: an account, or what only an account is for. */
const CERTAIN = setOf(
  'account accounts acct a/c operating escrow checking chequing savings sweep payroll',
);
/** What an account can be for as well, or be called among several. */
const FOR = setOf(
  'main primary secondary current operations reserve collection collections distribution ' +
    'distributions capital call calls contribution contributions subscription subscriptions ' +
    'redemption redemptions expense expenses fee fees tax clearing settlement custody deposit ' +
    'deposits treasury bank cash new old',
);
/** What stands between a name and its account: "SBCI II - operating", "SBCI II (operating)". */
const BETWEEN = ' ,;:()[]/-\u2013\u2014';

export interface Account {
  /** Whoever has it. */
  holder: string;
  /** Whether its words say that it is an account, wherever the name stands. */
  isCertain: boolean;
}

/** Whether a name can be one of our vehicles, in full or by its letters: "SBCI II", "SB Growth 2019". */
const canHold = (name: string): boolean =>
  isOurs(name) || isVehicleLike(name) || isNumbered(name) || /\S\s(?:19|20)\d{2}$/.test(name);

/** A name as who has an account and which one it is, or null for every other name. */
export function accountOf(name: string): Account | null {
  const parts = name.trim().split(/\s+/);
  const words = parts.map((part) => foldAccents(unmarked(part, BETWEEN)));
  const isOfAccount = (word: string): boolean =>
    word === '' || CERTAIN.has(word) || FOR.has(word) || currencyNamed(word) !== null;
  const found = (which: readonly string[], own: readonly string[]): Account | null => {
    const holder = unmarked(own.join(' '), BETWEEN);
    return !canHold(holder) || which.every((word) => word === '')
      ? null
      : { holder, isCertain: which.some((word) => CERTAIN.has(word)) };
  };
  let from = parts.length;
  while (from > 0 && isOfAccount(words[from - 1] ?? '')) from -= 1;
  if (from > 0 && from < parts.length) return found(words.slice(from), parts.slice(0, from));
  // "Operating account of SBCI II": the word itself has to be there.
  let to = 0;
  while (to < parts.length && isOfAccount(words[to] ?? '')) to += 1;
  const isNamed = words.slice(0, to).some((word) => /^(?:accounts?|acct|a\/c)$/.test(word));
  const rest = /^(?:of|for|at)$/.test(words[to] ?? '') ? to + 1 : to;
  return isNamed && rest < parts.length ? found(words.slice(0, to), parts.slice(rest)) : null;
}

/** A heading that says that what stands under it are accounts: "From account", "Account name". */
const HEADS_ACCOUNTS = /\b(?:accounts?|acct|a\/c)\b/i;

/**
 * The accounts among the names of a column, by the name, where most of them are some. One account
 * for certain, or the heading, has to say so: "Sample Beach Co-Invest I EUR" can be a vehicle.
 */
export function accountsAmong(
  heading: string,
  names: Iterable<string>,
): ReadonlyMap<string, Account> | null {
  const all = [...new Set(names)];
  const found = new Map<string, Account>();
  for (const name of all) {
    const account = accountOf(name);
    if (account !== null) found.set(name, account);
  }
  const isSaid = HEADS_ACCOUNTS.test(heading) || [...found.values()].some((one) => one.isCertain);
  return isSaid && found.size * 2 > all.length ? found : null;
}
