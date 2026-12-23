import type { BookKind } from '@pb/contracts';
import { isClientLike } from './client-names.js';
import { columnWords } from './columns.js';
import { contentsOf, isNumbered, isOurs, mostAre } from './contents.js';
import type { FileNames } from './names.js';
import { OTHER_LIST, plainWords } from './other-lists.js';
import { recognize } from './recognize.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { say, upper } from './say.js';
import { factsAround, trustOf } from './sheet-facts.js';
import type { NamedFact, SheetFacts } from './sheet-facts.js';
import type { GridTable } from './table.js';
import { notRead } from './wide.js';

/*
 * The accounts of those who invest with us (decision 0041, D51). The book keeps what a client has
 * committed to a vehicle, and neither the value nor the payments of one. A sheet of them has the
 * headings of a capital account, of values or of cash flows, and nothing on it names an investment,
 * so each client became a company or a fund with a value, or the title over the payments did. The
 * people on a page of its pack were asked for their sponsor, with the client offered for it.
 */

/** The kinds whose rows are figures of an investment, and the fields that name it. */
const OF_AN_INVESTMENT: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'cash_flow',
  'quarter',
  'mark',
  'statement',
  'notice',
]);
const NAMES_IT: ReadonlySet<string> = new Set(['fund', 'company', 'investmentNumber']);

const SAYS_CLIENT = /^(?:our )?(?:clients?(?: names?)?|mandanten?|kunden?)$/;
/** Somebody who invests beside us in a company is called that too, so a name around the table says more. */
const CAN_SAY_CLIENT = /^(?:investors?|lps?|limited partners?|anleger|investisseurs?)(?: names?)?$/;

/** "Flows between SBCI II and its clients", "Net IRR to clients": what a title says of its figures. */
const WITH_CLIENTS =
  /\b(?:to|from|of|by|with|and|for|per) (?:our |its |the |all )*(?:clients?|investors|limited partners|lps)\b/;
const OF_MONEY =
  /\b(?:flows?|payments?|receipts?|calls?|distributions?|contributions?|irr|returns?|capital|accounts?|navs?|values?|balances?)\b/;
const THEIR_MONEY =
  /\b(?:clients?|investors?|limited partners?|lps?)['\u2019]?s? (?:flows?|payments?|receipts?|capital(?: accounts?)?|accounts?|navs?|balances?|returns?)\b/;
const speaksOfClients = (text: string): boolean => {
  const plain = plainWords(text);
  return THEIR_MONEY.test(plain) || (WITH_CLIENTS.test(plain) && OF_MONEY.test(plain));
};

/** The lines that speak of clients: the ones that name nobody, and the ones with a name in them. */
const saidOfClients = ({ names, phrases = [] }: SheetFacts): NamedFact[] =>
  [...names, ...phrases]
    .map(({ value, whole = value, from }): NamedFact => ({ value: whole, from }))
    .filter(({ value }) => speaksOfClients(value));

const NOTHING =
  'so nothing on it is read. If its rows are a record all the same, say what they are.';
const SO = `The book keeps what a client has committed to a vehicle, and neither the value nor the payments of one, ${NOTHING}`;
const SO_PEOPLE = `The people in the book are those at sponsors, ${NOTHING}`;

/**
 * What becomes of a sheet that holds the accounts of clients: what each has committed is read, and
 * nothing else of it. Null for every other sheet. `read` is the table that is read for `table`,
 * and `titleRows` how many rows the sheet's own title takes.
 */
export function accountsOfClients(
  { table, read, titleRows }: { table: GridTable; read: GridTable; titleRows: number },
  { kind, use, columns }: Recognition,
  context: SheetContext,
  names: FileNames,
): Recognition | null {
  if (kind === null || !use || context.kind !== undefined) return null;
  // Where a column gives the firm of each, people-of-others.ts looks at every one of them.
  const isPeople = kind === 'contact' && !columns.some(({ field }) => field === 'sponsor');
  if (!isPeople && !OF_AN_INVESTMENT.has(kind)) return null;
  // Whoever says what a column holds has looked at the sheet.
  if (Object.keys(context.given ?? {}).length > 0) return null;
  const contents = contentsOf(read);
  const textsOf = ({ column }: ColumnUse): ReadonlySet<string> =>
    contents.get(column.index)?.texts ?? new Set();
  const isClient = (name: string): boolean => isClientLike(name) || names.has('client', name);
  const areClients = (one: ColumnUse): boolean => mostAre(textsOf(one), isClient);
  const isCalled = (one: ColumnUse, words: RegExp): boolean =>
    textsOf(one).size > 0 && words.test(plainWords(one.column.heading.text));

  const itsNames = columns.filter(({ field }) => field !== null && NAMES_IT.has(field));
  if (itsNames.some((one) => !areClients(one))) return null;
  const around = (): SheetFacts => factsAround(table, kind, context.fileName, titleRows);
  // Whose the rows can be when nothing else names an investment: the nearest title comes first.
  const others = (): NamedFact[] =>
    around().names.filter(({ value }) => !isOurs(value) && !isNumbered(value));
  if (isPeople) {
    const [at] = others();
    if (at === undefined || !isClient(at.value)) return null;
    const message = `${upper(at.from)} says "${at.value}", so these are people at a client. ${SO_PEOPLE}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message));
  }
  const theirs =
    columns.find(areClients) ??
    columns.find((one) => isCalled(one, SAYS_CLIENT)) ??
    columns.find((one) => isCalled(one, CAN_SAY_CLIENT) && others().length === 0);
  if (theirs !== undefined) {
    const own = recognize(table, { ...context, kind: 'client_commitment' });
    const gives = (key: string): boolean =>
      own.columns.some(({ field, strength }) => field === key && strength === 'strong');
    if (gives('client') && gives('committed')) return own;
    const { column } = theirs;
    const [name = ''] = textsOf(theirs);
    const message = `${upper(columnWords(column))} names clients, such as "${name}". ${SO}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message, null, column.cell));
  }
  // "Net IRR to clients" says it of a sheet where no title of the same kind names an investment.
  const first = [...others(), ...saidOfClients(around())].sort(
    (a, b) => trustOf(a) - trustOf(b),
  )[0];
  if (first === undefined || !(isClient(first.value) || speaksOfClients(first.value))) return null;
  const message = `${upper(first.from)} says "${first.value}", so these are the figures of clients. ${SO}`;
  return notRead(table, null, say(OTHER_LIST, 'note', message));
}
