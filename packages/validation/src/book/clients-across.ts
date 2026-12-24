import { isClientLike } from './client-names.js';
import { isFundLike, isNumbered, isOurs } from './contents.js';
import type { FileNames } from './names.js';
import type { BookGrid } from './reading.js';

/*
 * Clients across the top, over what each of them committed (decision 0041, D51): a line for each
 * vehicle, or for each closing of one. The names of clients have many forms. One that is not known
 * by its form made the table a list of vehicles, and what was committed was left behind.
 */

/** "Client commitments by vehicle", "Commitments of our clients", or "Investors" over the names. */
const OF_CLIENTS =
  /\b(?:clients?|investors?|lps?|limited partners?)(?:['\u2019]s?)? (?:capital |total )?commitments?\b|\bcommitments? (?:of|by|from|per) (?:(?:all|our|the|each) )*(?:clients?|investors?|lps?|limited partners?)\b|^(?:our )?(?:clients?|investors?|lps?|limited partners?)$/i;
/** What our investors have with a vehicle, and no company has: "Capital accounts". */
const OF_ACCOUNTS =
  /\bcapital accounts?\b|\bpcaps?\b|\b(?:clients?|investors?|lps?|limited partners?)(?:['\u2019]s?)? (?:capital|accounts?|navs?|flows?|payments?|distributions?|contributions?|calls?)\b/i;
const OTHERS = ['vehicle', 'fund', 'company', 'sponsor'] as const;

interface Around {
  /** Whose names the rows have already. */
  rows: ReadonlySet<string>;
  /** The lines around the table. */
  said: readonly string[];
  file: FileNames;
}

/** Whether none of some names is known to be of somebody else than a client. */
const canBeClients = (names: readonly string[], { rows, file }: Around): boolean =>
  // Beside a fund or a company it is the part of each client in an investment, which is not kept.
  !['client', 'fund', 'company'].some((party) => rows.has(party)) &&
  !names.some(
    (name) =>
      isOurs(name) ||
      // The investors of a company are funds as well: "Example Growth Partners IV".
      (isNumbered(name) && isFundLike(name)) ||
      OTHERS.some((party) => file.has(party, name)),
  );

/** Whether the names over some commitments are those of clients: something says so, or half of them have the form. */
export const areClients = (names: readonly string[], around: Around): boolean =>
  canBeClients(names, around) &&
  (around.said.some((text) => OF_CLIENTS.test(text.trim())) ||
    names.filter(isClientLike).length * 2 >= names.length);

/**
 * Whether the names over some payments or values are those of clients: most have the form, or one
 * does, none is a fund and the title is of accounts.
 */
export function haveAccounts(names: readonly string[], around: Around): boolean {
  if (!canBeClients(names, around)) return false;
  const count = names.filter(
    (name) => isClientLike(name) || around.file.has('client', name),
  ).length;
  return (
    count * 2 > names.length ||
    (count > 0 &&
      !names.some(isFundLike) &&
      around.said.some((text) => OF_ACCOUNTS.test(text) || OF_CLIENTS.test(text.trim())))
  );
}

/**
 * Whether the one heading that would tell a sheet of the portal's own stands over the names of
 * several columns: "Client" in the row above theirs. Its own list of clients has one column.
 */
export function isOverSeveral(
  { rows }: BookGrid,
  { header, columns }: { header: number | null; columns: Readonly<Record<string, string | null>> },
): boolean {
  if (header === null || Object.keys(columns).length > 1) return false;
  const under = rows
    .slice(header + 1)
    .map((row) => row.filter(({ kind }) => kind !== 'empty').length)
    .filter((filled) => filled > 0);
  return under.filter((filled) => filled > 2).length * 2 > under.length;
}
