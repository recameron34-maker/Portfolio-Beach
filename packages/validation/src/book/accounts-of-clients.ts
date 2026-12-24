import type { BookFinding, BookKind } from '@pb/contracts';
import { isClientLike } from './client-names.js';
import { haveAccounts } from './clients-across.js';
import { areClosings } from './closings.js';
import { columnWords } from './columns.js';
import { contentsOf, isNumbered, isOurs, mostAre } from './contents.js';
import type { FileNames } from './names.js';
import { isNoName } from './no-name.js';
import { OTHER_LIST, plainWords } from './other-lists.js';
import { NO_PAYDAY, arePayments } from './payments.js';
import { recognize } from './recognize.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { say, upper } from './say.js';
import { NAMES_INVESTMENT } from './sections.js';
import { factsAround, tabAndFile, trustOf } from './sheet-facts.js';
import type { NamedFact, SheetFacts } from './sheet-facts.js';
import type { GridTable } from './table.js';
import { notRead } from './wide.js';

/*
 * The accounts of those who invest with us (decision 0041, D51). The book keeps what a client has
 * committed to a vehicle, and neither the value nor the payments of one. A sheet of them has the
 * headings of a capital account, of values or of cash flows, and nothing on it names an investment,
 * so each client became a company or a fund with a value, or the title over the payments did. The
 * people on a page of its pack were asked for their sponsor, with the client offered for it. The
 * register of what clients committed has a client or a vehicle and an amount on each row, and so
 * has a list of the drawdowns of a vehicle: read as commitments, what a client pays in October is
 * all it ever promised.
 */

/** Calls and payments of our own vehicles that do not say what they were for. */
export const CALLS_OF_VEHICLES = say(
  OTHER_LIST,
  'warning',
  'Its amounts are calls or payments of our own vehicles, with no fund and no company beside them, and not what was committed, so nothing is read. A cash flow needs the fund or the company it was with.',
);

/** "Fund" over names that are none of ours is a fund we are in: what is missing is the day. */
const CALLED_FUND = /^(?:our )?funds?(?: names?)?$/;
const callsOfFunds = ({ column }: ColumnUse): BookFinding =>
  say(
    NO_PAYDAY,
    'warning',
    `Its amounts are calls or payments of the funds in ${columnWords(column)} and no column says that it gives the day each was paid, so nothing is read. Say that the rows are cash flows, and which column gives that day.`,
    null,
    column.cell,
  );

/** The kinds whose rows are figures of an investment. */
const OF_AN_INVESTMENT: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'cash_flow',
  'quarter',
  'mark',
  'statement',
  'notice',
]);

const SAYS_CLIENT = /^(?:our )?(?:clients?(?: names?)?|mandanten?|kunden?)$/;
/** Somebody who invests beside us in a company is called that too, so a name around the table says more. */
const CAN_SAY_CLIENT = /^(?:investors?|lps?|limited partners?|anleger|investisseurs?)(?: names?)?$/;

/** "Client contributions" over the amounts. "LP contributions" can be our own, to a fund. */
const THEIR_AMOUNTS =
  /^clients?\b.* (?:contributions?|distributions?|drawdowns?|calls?|called|payments?|paid|received|flows?|amounts?)\b/;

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

/**
 * The lines that speak of clients: the ones that name nobody, and the ones with a name in them.
 * `lines` are the tab and the file as they are called: "Calls" is taken off "Calls issued to
 * clients", as it is no part of a name.
 */
const saidOfClients = (
  { names, phrases = [] }: SheetFacts,
  lines: ReadonlyMap<string, string>,
): NamedFact[] =>
  [...names, ...phrases]
    .map(({ value, whole, from }): NamedFact => ({
      value: whole ?? lines.get(from) ?? value,
      from,
    }))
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
  if (kind === null || context.kind !== undefined) return null;
  // Where a column gives the firm of each, people-of-others.ts looks at every one of them.
  const isPeople = use && kind === 'contact' && !columns.some(({ field }) => field === 'sponsor');
  const isPromise = kind === 'client_commitment';
  const said = [...context.titles, table.grid.name, context.fileName];
  if (isPromise ? !arePayments(columns, said) : !(isPeople || OF_AN_INVESTMENT.has(kind)))
    return null;
  // Whoever says what a column holds has looked at the sheet.
  if (Object.keys(context.given ?? {}).length > 0) return null;
  const contents = contentsOf(read);
  const textsOf = ({ column }: ColumnUse): ReadonlySet<string> =>
    contents.get(column.index)?.texts ?? new Set();
  const isClient = (name: string): boolean => isClientLike(name) || names.has('client', name);
  const around = { rows: new Set<string>(), said, file: names };
  const areClients = (one: ColumnUse): boolean => {
    const texts = textsOf(one);
    const { heading, isMadeUp = false } = one.column;
    // With no word over them the title says that they are accounts.
    return (
      mostAre(texts, isClient) ||
      ((isMadeUp || heading.text === '') && haveAccounts([...texts], around))
    );
  };
  const isCalled = (one: ColumnUse, words: RegExp): boolean =>
    [...textsOf(one)].some((text) => !isNoName(text)) &&
    words.test(plainWords(one.column.heading.text));

  const itsNames = columns.filter(({ field }) => field !== null && NAMES_INVESTMENT.has(field));
  if (itsNames.some((one) => !areClients(one))) return null;
  const facts = (): SheetFacts => factsAround(table, kind, context.fileName, titleRows);
  // Whose the rows can be when nothing else names an investment: the nearest title comes first.
  const others = (): NamedFact[] =>
    facts().names.filter(
      ({ value }) => !isOurs(value) && !isNumbered(value) && !WITH_CLIENTS.test(plainWords(value)),
    );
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
    // With nothing over them the names alone say that they are clients.
    const gives = (key: string): boolean =>
      own.columns.some((one) => {
        const isBare = one.column.heading.text === '' && areClients(one);
        return one.field === key && (one.strength === 'strong' || isBare);
      });
    if (gives('client') && gives('committed')) return own;
    const { column } = theirs;
    const [name = ''] = textsOf(theirs);
    const message = `${upper(columnWords(column))} names clients, such as "${name}". ${SO}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message, null, column.cell));
  }
  // What each closing of a vehicle came to is of all its clients together.
  const closings = columns.find((one) => areClosings([...textsOf(one)]));
  if (
    closings !== undefined &&
    itsNames.length === 0 &&
    facts().names.every(({ value }) => isOurs(value) || isNoName(value))
  ) {
    const { column } = closings;
    const [name = ''] = textsOf(closings);
    const message = `${upper(columnWords(column))} gives the closings of a vehicle, such as "${name}", and each amount is of all clients together. The book keeps what each of them committed, ${NOTHING}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message, null, column.cell));
  }
  // "Net IRR to clients" says it of a sheet where no title of the same kind names an investment.
  const lines = new Map(tabAndFile(table, context.fileName).map(({ from, text }) => [from, text]));
  const first = [...others(), ...saidOfClients(facts(), lines)].sort(
    (a, b) => trustOf(a) - trustOf(b),
  )[0];
  if (first !== undefined && (isClient(first.value) || speaksOfClients(first.value))) {
    const message = `${upper(first.from)} says "${first.value}", so these are the figures of clients. ${SO}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message));
  }
  const { column: amounts } =
    columns.find(({ column }) => THEIR_AMOUNTS.test(plainWords(column.heading.text))) ?? {};
  if (amounts !== undefined && itsNames.length === 0) {
    const message = `${upper(columnWords(amounts))} gives what clients paid or got back. ${SO}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message, null, amounts.cell));
  }
  if (!isPromise) return null;
  const funds = columns.find((one) => isCalled(one, CALLED_FUND) && !mostAre(textsOf(one), isOurs));
  return notRead(table, null, funds === undefined ? CALLS_OF_VEHICLES : callsOfFunds(funds));
}
