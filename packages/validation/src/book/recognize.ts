import { D } from '@pb/calc';
import type { BookFinding, BookKind, BookSheetChoice } from '@pb/contracts';
import { findOpening, nameMoves } from './account-ends.js';
import { settleLines } from './account-lines.js';
import type { CountedAs } from './account-lines.js';
import { hasBothKinds } from './both-kinds.js';
import { asApproved } from './as-approved.js';
import { takeFinal } from './audited-beside.js';
import { movedAtBank } from './bank-lines.js';
import { goByItsOwnDay } from './brought-forward.js';
import { OF_A_PERIOD, cellsUnder, givenAlready, isMoney, namedAt, placeOf } from './columns.js';
import { isClientLike } from './client-names.js';
import { bookCurrencyOf } from './currencies.js';
import {
  contentsOf,
  fits,
  isFundLike,
  isOneVehicle,
  isOurs,
  isSponsorsFund,
  isVehicleLike,
  mostAre,
  readAsTerms,
} from './contents.js';
import type { Contents } from './contents.js';
import { areCurrencies } from './corner-units.js';
import { withCurrencies } from './currency-columns.js';
import { areCounted, cutOfBook, isHowMany, listsAddedUp, isBesideFunds } from './cuts.js';
import { takeDayOfEach } from './day-of-each.js';
import { oursAlone } from './deal-amounts.js';
import { notClosed, splitAhead, splitIn, takePartsOfOne, takeSplit } from './deal-split.js';
import { NOT_KEPT_YET } from './entry-workbook.js';
import type { EntrySheet } from './entry-workbook.js';
import { isOnlyEstimated, leaveTimesAhead, sayEstimates } from './estimates.js';
import { isAhead, whyAhead } from './still-to-come.js';
import { DATED_KINDS } from './figures.js';
import { COUNTS_ROWS, OF_OUR_HOLDING } from './heading-words.js';
import {
  EITHER_INVESTMENT,
  fieldsOfHeading,
  firstWord,
  headingKey,
  idsUnder,
  isOfPipeline,
  kindOfSheetName,
  knownHeading,
  namesFigure,
  readHeading,
} from './headings.js';
import type { HeadingMatch } from './headings.js';
import { areOfFigures, comesBack, datedRows } from './history.js';
import { isInPipeline } from './in-pipeline.js';
import { takeInKind } from './in-kind.js';
import { amountIn, isLedger, standApart, standTogether } from './ledger-form.js';
import { READ_KINDS, BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { markReported } from './local-for-information.js';
import { namesAre } from './names-alone.js';
import { formOf } from './names-by-form.js';
import { isValueNow } from './ledger-lines.js';
import { leaveMoved, movedBetween } from './moved-between.js';
import { takeMoves } from './moves-named.js';
import type { Moved } from './moved-between.js';
import type { FileNames } from './names.js';
import { countCarry } from './net-of-carry.js';
import { leaveNextFund } from './next-fund.js';
import { takeNewValue } from './new-value.js';
import { TICKS, whyNoAmount, whyNoShare } from './no-amounts.js';
import { columnOfNobody } from './no-names.js';
import { sayWhereCostGoes, whyNoPlace, withArticle } from './no-place.js';
import { areTicks, NET_OF_BOTH, NUMBERS_THEM, numbersThem, readEachOnce } from './one-payment.js';
import { areNoVintages } from './one-vintage.js';
import { takeOurShare } from './our-share.js';
import { takeOwnDays } from './own-days.js';
import { takeOwnMultiple } from './own-multiple.js';
import { NO_VEHICLES, ownsNothing } from './owners.js';
import { afterPayday, overDays } from './paydays.js';
import {
  fallsBack,
  holdsBalance,
  isLooselyCalled,
  kindNamed,
  linesArePayments,
  listsHoldings,
  movesBalance,
  onOrdinaryDays,
  paidOnNoDay,
} from './payments.js';
import { takePayees } from './payees.js';
import { takePeople } from './main-contact.js';
import { leaveTotals, overVehicles } from './over-vehicles.js';
import { partsOfNames } from './people.js';
import { isPivot, leavePivot, PIVOT_OF_OTHERS } from './pivot.js';
import type { BookQuestion } from './questions.js';
import { otherRates } from './rate-words.js';
import { byCells, VEHICLE } from './rows-of.js';
import { inSentence, listed, say } from './say.js';
import { DAY_OF, IDENTITY } from './sections.js';
import { CAN_BE_CALLED_AGAIN, isRecallablePart, paidOutIn } from './recallable-part.js';
import { isSecurity } from './securities.js';
import { takeSinceTheStart } from './since-the-start.js';
import type { GridTable, TableColumn, WorthAt } from './table.js';
import { wordsOfList } from './terms.js';
import type { TermLists, TermWords } from './terms.js';
import { findSale } from './sold-on.js';
import { saysSharesHeld } from './shares-held.js';
import { splitOf } from './split-by-vehicle.js';
import { leaveDayOfStage } from './stands-at.js';
import { LEFT_FOR, sidesOf } from './two-currencies.js';
import { takeWays, whichWay } from './two-ways.js';
import { typeByCells, typeOfLines } from './types-by-cells.js';
import { standsBesidePayments } from './value-apart.js';
import { isOfAValue } from './value-date.js';
import { dateParts } from './values.js';
import { areWhich, isOfOneByCase } from './which-figures.js';
import {
  areOfSponsors,
  askWhoseFund,
  isSponsorsRecord,
  RESULTS_OF_THEIRS,
  stakeOfFund,
  whoseFund,
} from './whose-fund.js';
import { leaveOtherNumbers } from './whose-number.js';
import { areWorthOfFunds } from './worth-of-funds.js';
import type { BookCell } from './reading.js';

/*
 * What a table holds and which of its columns is what (decision 0041, D7). Every kind is tried:
 * its headings are matched, the cells under them must bear the match out, and the kind that
 * explains the most of the table is taken. The name of the sheet only helps between two that are
 * close, and when it does not, the person is asked.
 */

export type Strength = HeadingMatch['strength'] | 'given';

/** What one column of a table is read as. */
export interface ColumnUse {
  column: TableColumn;
  /** The field; null when the column is not read. */
  field: string | null;
  strength: Strength | null;
  /** Why it is not read, to follow a colon; null when it is. */
  reason: string | null;
  /** Nothing in the kind knows the heading, so what the column says is lost: said with a warning. */
  unknown?: true;
  /** A further column of a field another one gives already: a row of its own, or added to it. */
  also?: 'row' | 'add';
  /** The amounts beside it show that it says the same payment again, or an earlier balance. */
  settled?: true;
  /** It is money paid or money received, and nothing says which: the words alone chose. */
  unsettled?: true;
  /** The cells are values of the field, as far as they can be looked at. */
  bears?: boolean;
  /** Only the cells say what it is, whatever stands over them. */
  byCells?: true;
  /** The names are taken for companies or funds one by one: no heading says which. */
  either?: true;
  /** The day its heading gives, on a sheet with a column for each date. */
  of?: string;
  /** Its heading gives none, and it goes with the latest one. */
  undated?: true;
  /** Of a column of IDs: the name each stands for, or null when the file does not say. */
  stands?: (id: string) => string | null;
  /** Its amounts are less than nothing, or taken off the others, whichever sign they are written with. */
  counts?: CountedAs;
  /** What it would be read as if another column did not give that already. */
  second?: { field: string; strength: Strength };
  /** The first row, as the spreadsheet counts, on which that other column has another amount. */
  differs?: number;
  /** It says which security a row is; 'mixed' when it does so among the names of the companies. */
  part?: 'own' | 'mixed';
  /**
   * Its amounts are in the currency of the report, whatever the investment of a row is in: the
   * column that gives the same in the currency of the investment, or null when none does.
   */
  twin?: TableColumn | null;
  /** The rows it calls planned, zero-based, with the reason of each. */
  planned?: ReadonlyMap<number, string>;
  /** It is not read because it can be the field or something else, and what to say where that is asked for. */
  couldBe?: { field: string; asked: string };
  /** Why it is not read is said already, of the columns of the sheet it was put together from. */
  isSaid?: true;
  /** It names whoever a payment is with: the rows that are of no investment, zero-based, with the reason of each. */
  others?: ReadonlyMap<number, string>;
  /** The part of a cell that gives the field, where one cell gives several; null where it has none. */
  piece?: (cell: BookCell) => BookCell | null;
}

/** A question the rows of a sheet wait on, that is no field of its kind. */
export interface Asked {
  question: BookQuestion;
  label: string;
  reason: string;
  /** The fields it is about, and what a row says of each one it has until it is answered. */
  fields: readonly string[];
  message: string;
  /** Whether it is about a field of one row, when it is not about them all. */
  about?: (field: string, at: { row: number; day: string | null }) => boolean;
}

export interface Recognition {
  /** What the rows are; the best guess when it is unsure, null when nothing fits. */
  kind: BookKind | null;
  confidence: 'sure' | 'likely' | 'unsure';
  use: boolean;
  columns: ColumnUse[];
  /** What the kind needs and no column gives: field keys, or the first of a group. */
  missing: string[];
  /** Fields it needs, or figures, that were read from a loose or a misspelled word. */
  loose: string[];
  /** The day the figures are of, when the headings over them say it. */
  dated: { value: string; cell: string } | null;
  /** Why it is not read, or what to settle. */
  finding: BookFinding | null;
  /** The other kind its rows could be, where a person is asked which. */
  or?: BookKind;
  /** The rows say more of the investments another sheet has the figures of, and hold none themselves. */
  details?: true;
  /** Every row is a record and a blank cell is blank: a sheet of the portal's own workbook. */
  plain?: true;
  /** What to say of how the sheet is laid out. */
  notes?: readonly BookFinding[];
  asked?: readonly Asked[];
  /** Where it gives what the investments are worth, which is none of its payments (`value-of-today.ts`). */
  worth?: readonly WorthAt[];
}

export interface SheetContext extends TermLists {
  /** The lines of text above the table. */
  titles: readonly string[];
  fileName: string;
  /** The file holds this sheet only, so the file's own name speaks for it. */
  only: boolean;
  /** No other sheet of the file has rows that this one could add up or check. */
  alone?: boolean;
  /** Another table of its own sheet has rows that this one, a pivot, adds up. */
  beside?: boolean;
  bookCurrency: string;
  /** The kind a person gave. */
  kind?: BookKind | undefined;
  /** The columns a person gave, by letter. */
  given?: Readonly<Record<string, string | null>> | undefined;
  /** What the headings of the portal's own workbook say of its columns, by letter. */
  entry?: EntrySheet['columns'] | undefined;
  /** All a person said of the sheet. */
  choice?: BookSheetChoice | undefined;
  /** The table gives figures at several dates, and the date of each is known. */
  dates?: boolean;
  /** The figures are of funds, as the names over them or in a title tell. */
  ofFunds?: boolean;
  /** Another sheet has the figures of investments, and this one can say more about them. */
  schedule?: boolean;
  /** The table is one page about one thing, with a column for each of its labels. */
  page?: boolean;
  /** What the other sheets call their names, once they have been read. */
  known?: FileNames;
  /** The day it is at the firm: a figure of a later one is not on record. */
  today?: string | undefined;
}

/* ---- One kind at a time ---- */

/**
 * What a table must show by itself to be of a kind, one column of each group. Anything else a
 * kind needs can be the same for the whole sheet, and is then found around the table or asked.
 */
const SHOWS: Readonly<Record<BookKind, readonly (readonly string[])[]>> = {
  holding: [
    ['company', 'investmentNumber'],
    ['cost', 'paidIn', 'value', 'committed'],
  ],
  commitment: [['fund'], ['committed']],
  cash_flow: [['date'], ['amount', 'contribution', 'distribution', 'recallable', 'fee', 'expense']],
  quarter: [
    ['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt', 'cash', 'totalEquity'],
    ['company', 'investmentNumber', 'periodEnd'],
  ],
  mark: [['value'], ['company', 'fund', 'investmentNumber', 'asOf']],
  statement: [
    ['value', 'paidIn', 'distributions', 'unfunded', 'opening'],
    ['fund', 'company', 'investmentNumber', 'asOf'],
  ],
  notice: [['issueDate'], ['dueDate'], ['amount']],
  vehicle: [['vehicle']],
  sponsor: [['sponsor']],
  fund: [['fund']],
  company: [['company']],
  client: [['client']],
  client_commitment: [['client', 'vehicle'], ['committed']],
  contact: [['fullName'], ['email']],
  deal: [
    ['name', 'company'],
    ['sponsor', 'receivedDate', 'targetCommitment', 'source', 'dealType'],
  ],
  fund_holding: [['company'], ['fund']],
  // Each by what no other sheet has: the exit in a case, the case its years belong to, a plan.
  base_case: [['company', 'investmentNumber'], ['plannedExit'], ['moic', 'irr', 'exitMultiple']],
  base_case_year: [['caseDate'], ['periodEnd'], ['revenueLtm', 'ebitdaLtm', 'netDebt']],
  commitment_plan: [['year'], ['planned']],
  exchange_rate: [['currency'], ['dollars']],
  // A class with one of its terms: with no more than its shares and their cost it can be a schedule.
  security: [
    ['securityClass'],
    [
      'issuePrice',
      'seniorityRank',
      'preferenceMultiple',
      'preferenceBase',
      'participation',
      'dividendForm',
      'conversionPrice',
      'conversionRatio',
      'accruedOnConversion',
      'antiDilution',
      'exercisePrice',
      'votesPerShare',
      'sharesOutstanding',
    ],
  ],
  security_right: [['securityClass'], ['rightType'], ['summary']],
  // Of investor relations: these are never looked for (READ_KINDS).
  client_person: [],
  client_meeting: [],
  client_request: [],
  client_report: [],
  client_term: [],
  client_interest: [],
  client_date: [],
  client_answer: [],
  // A name and a reason stand on many lists: all four together are this one.
  restricted_name: [['name'], ['reason'], ['startsOn'], ['endsOn']],
};
/**
 * What a heading has to say outright, unless the sheet is called by the kind: an "Exit date" beside
 * a multiple is as much of an exit that happened, and a list of who is away has a name, a reason
 * and two days too.
 */
const SAID_OUTRIGHT: Partial<Record<BookKind, (use: ColumnUse) => boolean>> = {
  base_case: ({ field, strength }) => field === 'plannedExit' && strength !== 'weak',
  commitment_plan: ({ field, strength }) => field === 'planned' && strength !== 'weak',
  exchange_rate: ({ field, strength }) => field === 'dollars' && strength !== 'weak',
  restricted_name: ({ column }) => /\brestrict/.test(column.heading.key),
};

/** Another way to show it: remarks and dates are of a company only beside its name. */
const SHOWS_TOO: Partial<Record<BookKind, readonly (readonly string[])[]>> = {
  quarter: [['commentary'], ['company', 'investmentNumber']],
};

/**
 * What is enough when the sheet is called by the kind: calls still to come give no date of their
 * notice, and a look through a fund often has the fund in its title.
 */
const SHOWS_WHEN_NAMED: Partial<Record<BookKind, readonly (readonly string[])[]>> = {
  quarter: [['commentary'], ['periodEnd']],
  notice: [['amount'], ['issueDate', 'dueDate', 'fund', 'company']],
  fund_holding: [['company']],
  contact: [['fullName'], ['sponsor', 'title']],
  base_case: SHOWS.base_case,
  base_case_year: [['company', 'investmentNumber', 'caseDate'], ...SHOWS.base_case_year.slice(1)],
  commitment_plan: SHOWS.commitment_plan,
  exchange_rate: SHOWS.exchange_rate,
  security: [['securityClass'], ['securityType', 'sharesHeld', 'cost', 'costPerShare']],
  security_right: [['securityClass', 'company'], ['rightType'], ['summary']],
  restricted_name: [['name']],
};

/** What moves, each sort in a column of its own: a further one of the same sort is a row of its own. */
const FLOWS: ReadonlySet<string> = new Set([
  'contribution',
  'distribution',
  'recallable',
  'fee',
  'expense',
]);
const WEIGHT: Readonly<Record<HeadingMatch['strength'], number>> = {
  strong: 1,
  weak: 0.6,
  near: 0.5,
};
const RANK: Readonly<Record<HeadingMatch['strength'], number>> = { strong: 0, weak: 2, near: 4 };
/** What a column speaks for a kind that knows it and leaves it out. */
const LEFT_OUT_HERE = 0.25;
/** What is kept of companies and never of a fund. A deal can be in either. */
const OF_COMPANIES: ReadonlySet<BookKind> = new Set([
  'company',
  'holding',
  'quarter',
  'base_case',
  'base_case_year',
  'security',
  'security_right',
]);
const OF_FUNDS = 'it names funds, and this is kept of companies';
/** What a heading costs a kind that does not know it, when another kind does. */
const NOT_KNOWN_HERE = 0.35;
const NOT_THERE = 0.6;
const NAMED_SO = 1;
/** "Name" over a list says nothing of what is listed, so there the sheet's own name does. */
const NAMED_SO_ALONE = 2.5;
const NAME = headingKey('Name');
/** Even a misspelled heading on the side that is read goes before a sure one on the other. */
const AFTER_THE_OTHER_SIDE = 5;
/** Two kinds closer than this are not told apart by their headings. */
const CLOSE = 0.5;

/** A column that gives a field, as its heading was matched. */
interface Holder {
  use: ColumnUse;
  match: Claim['match'];
}

interface Claim {
  at: number;
  match: HeadingMatch & { field: string };
  rank: number;
  /** Among columns that say the same, the ones better left out come later. */
  yields: number;
}

interface Try {
  kind: BookKind;
  columns: ColumnUse[];
  missing: string[];
  loose: string[];
  score: number;
  possible: boolean;
  /** Possible once the sheet is called by the kind. */
  whenNamed: boolean;
  /** What to say of how its columns were told apart. */
  notes: BookFinding[];
}

/** What moved in a period, and the same since the start. */
const TO_DATE: ReadonlyMap<string, string> = new Map([
  ['contributionsInPeriod', 'paidIn'],
  ['distributionsInPeriod', 'distributions'],
]);
/** "of which recallable", "(included in distributions)", "Fees included". */
const PART_OF = /\b(?:of which|thereof|included in|incl\.? in|part of)\b|^[^(]*\bincluded\b/i;
/** "Value" beside what was paid and what came back, in the working of a return. */
const WORTH = 'it gives what the investment is worth, and no money that moved';

/** What the days in the first column of a table are, where they have no heading. */
const A_DATE = readHeading('Date');
/** What "USD" is over the amounts of a list that says of each line what moved. */
const AMOUNT_OF_LINES: HeadingMatch = { field: 'amount', strength: 'strong' };

class Trial {
  private readonly contents: ReadonlyMap<number, Contents>;
  /** The columns that give what moved between two balances of the table. */
  readonly moved: readonly Moved[];
  /** Its rows are cases of one investment, which a title names or a person does. */
  private readonly isOfOne: boolean;

  constructor(
    private readonly table: GridTable,
    private readonly context: SheetContext,
  ) {
    this.contents = contentsOf(table);
    this.moved = movedBetween(table, (column) => {
      const { filled, numbers } = this.contentsOf(column);
      return numbers * 2 > filled;
    });
    this.isOfOne = isOfOneByCase(table, this.contents);
  }

  contentsOf(column: TableColumn): Contents {
    const found = this.contents.get(column.index);
    /* v8 ignore next -- every column of the table has been looked at */
    if (found === undefined) throw new Error('A column outside its table.');
    return found;
  }

  /** Whether "Value" stands beside its day or on lines of its own, and none says which payment it is. */
  private isValueOfADay(column: TableColumn): boolean {
    const { columns } = this.table;
    const domain = bookField('cash_flow', 'flowType')?.domain ?? '';
    const types = wordsOfList(this.context, domain);
    // "Value date" is a day.
    const hasAmounts = this.contentsOf(column).numbers > 0;
    if (hasAmounts && standsBesidePayments(this.table, column, types)) return true;
    if (!isOfAValue(column, columns)) return false;
    const others = columns.filter(({ heading }) => heading.core !== 'value');
    return typeOfLines(this.table, others, [column.index], types) === null;
  }

  /** How well one kind explains the table. */
  of(kind: BookKind): Try {
    const { columns } = this.table;
    const uses = columns.map((column): ColumnUse => ({
      column,
      field: null,
      strength: null,
      reason: null,
    }));
    const claims = this.claims(kind, uses);
    const taken = new Map<string, Holder[]>();
    const hold = (use: ColumnUse, match: Holder['match'], strength: Strength): void => {
      const { field } = match;
      const read = { field, strength, reason: null };
      const holders = taken.get(field) ?? [];
      const [first] = holders;
      const also = first === undefined ? null : this.furtherOf(kind, { use, match }, holders);
      if (first === undefined || also !== null) {
        taken.set(field, [...holders, { use, match }]);
        Object.assign(use, also === null ? read : { ...read, also });
        return;
      }
      use.field = null;
      use.second ??= { field, strength };
      const { column } = first.use;
      use.reason ??= this.isSaidAgain(column, use.column)
        ? `it gives the same as ${placeOf(column)}`
        : givenAlready(kind, column, field);
    };
    // What a person said comes before anything a heading says.
    for (const use of uses)
      if (use.strength === 'given' && use.field !== null)
        hold(use, { field: use.field, strength: 'strong', part: true }, 'given');
    for (const { at, match } of claims) {
      const use = uses[at];
      if (use?.field === null && use.strength !== 'given') hold(use, match, match.strength);
    }
    const notes = this.settleFields(kind, uses, taken);
    return { ...this.weigh(kind, uses), notes };
  }

  /** Whether a column has the heading of another one and the same in every cell. */
  private isSaidAgain(first: TableColumn, again: TableColumn): boolean {
    const { grid, header, end } = this.table;
    if (first.heading.key !== again.heading.key || this.contentsOf(again).filled === 0)
      return false;
    for (let row = header + 1; row < end; row += 1) {
      const [one, other] = [first, again].map(({ index }) => {
        const cell = grid.rows[row]?.[index];
        return amountIn(cell) ?? cell?.text.trim() ?? '';
      });
      if (one !== other) return false;
    }
    return true;
  }

  /**
   * What a further column of a field is: a row of its own, more of the same to be added, or null
   * when it only says the same again.
   */
  private furtherOf(
    kind: BookKind,
    { use, match }: Holder,
    holders: readonly Holder[],
  ): 'row' | 'add' | null {
    const { field } = match;
    const keyOf = (one: ColumnUse): string => one.column.heading.key;
    const all = [use, ...holders.map((holder) => holder.use)];
    if (kind === 'cash_flow' && FLOWS.has(field)) {
      const isTotal = all.some((one) => /\btotal\b/.test(keyOf(one)));
      return isTotal || match.strength === 'near' ? null : 'row';
    }
    // Two columns of remarks are both kept.
    if (bookField(kind, field)?.type === 'text')
      return [{ match }, ...holders].every(({ match: { strength } }) => strength === 'strong')
        ? 'add'
        : null;
    // Which of the fees and the gains have others in them is settled once all are known.
    const isLine = field === 'feesInPeriod' || field === 'gainInPeriod';
    return isLine && match.strength !== 'near' ? 'add' : null;
  }

  /** Every field every column could be, the likeliest first. */
  private claims(kind: BookKind, uses: ColumnUse[]): Claim[] {
    const claims: Claim[] = [];
    uses.forEach((use, at) => {
      const given = this.context.given?.[use.column.letter];
      if (given !== undefined) {
        const known = given !== null && bookField(kind, given) !== undefined;
        Object.assign(use, {
          field: known ? given : null,
          strength: 'given',
          reason: known ? null : 'you left it out',
        });
        return;
      }
      const entry = this.context.entry?.[use.column.letter];
      if (entry !== undefined) {
        Object.assign(use, { field: entry, strength: 'given' });
        if (entry === null) Object.assign(use, { unknown: true, reason: NOT_KEPT_YET });
        return;
      }
      const isBlank = use.column.heading.text === '';
      const heading = at === 0 && isBlank && this.areDays(use.column) ? A_DATE : use.column.heading;
      const isApart = kind === 'cash_flow' && this.isValueOfADay(use.column);
      const isOfNone = heading.text === '' || isApart;
      const matches = isOfNone
        ? []
        : this.isAmountOfLines(kind, use.column)
          ? [AMOUNT_OF_LINES]
          : overDays(
              kind,
              heading.key,
              fieldsOfHeading(kind, heading),
              this.contentsOf(use.column),
            );
      const [first] = matches;
      // The closing a client came in at is on record, and the number of a call is not.
      const isCount = matches.some(({ field }) => bookField(kind, field ?? '')?.type === 'count');
      if (!isCount && numbersThem(this.table, use.column.index, heading.key, this.contents)) {
        use.reason = NUMBERS_THEM;
        return;
      }
      if (first === undefined) {
        if (this.contentsOf(use.column).counting) {
          use.reason = COUNTS_ROWS;
          return;
        }
        use.unknown = true;
        use.reason = isBlank ? 'it has no heading' : whyNoPlace(kind, heading);
        if (isBlank && at === 0) claims.push(...this.namesWithoutHeading(kind, use));
        return;
      }
      if (first.field === null) {
        use.reason = first.reason ?? null;
        if (use.reason === OF_OUR_HOLDING) use.unknown = true;
        return;
      }
      const contents = this.contentsOf(use.column);
      if (first.field === 'vehicle' && ownsNothing(heading, contents)) {
        Object.assign(use, { unknown: true, reason: NO_VEHICLES });
        return;
      }
      const ofNobody = columnOfNobody(kind, first.field, this.table, use.column.index, contents);
      if (ofNobody !== null) {
        Object.assign(use, { unknown: true, reason: ofNobody });
        return;
      }
      if (kind === 'cash_flow' && FLOWS.has(first.field) && areTicks(contents)) {
        use.reason = TICKS;
        return;
      }
      const isId = idsUnder(heading) !== null;
      const tried = matches.flatMap((match, order) => {
        const field = match.field === null ? undefined : bookField(kind, match.field);
        if (match.field === null || field === undefined) return [];
        const noAmount = whyNoAmount(field, cellsUnder(this.table, use.column));
        if (noAmount !== null) {
          use.reason ??= noAmount;
          return [];
        }
        const noShare = whyNoShare(field, heading, cellsUnder(this.table, use.column));
        if (noShare !== null) {
          Object.assign(use, { unknown: true, reason: use.reason ?? noShare });
          return [];
        }
        const certain = match.strength === 'strong' && match.pieced !== true;
        if (match.field === 'vintage' && areNoVintages(kind, this.table, use.column)) {
          use.reason ??= 'it gives one name more than one year, and a vintage is one';
          return [];
        }
        const fitting = isId || fits(field, contents, certain, this.context);
        // An owner and a deadline are on any list of work: "LOI" over "sent" is no day to answer by.
        if (field.common === true && !fitting) {
          if (certain) Object.assign(use, { unknown: true, reason: noneOf(kind, field) });
          return [];
        }
        // "Cost | Sold" over amounts, or over nothing, is not the day of a sale.
        const isDay = field.type === 'date' && !certain && heading.groups !== undefined;
        if (isDay && (contents.filled === 0 || !fitting)) return [];
        return [{ match: { ...match, field: match.field }, field, order, certain, fitting }];
      });
      if (tried.length === 0 && use.reason === null)
        Object.assign(use, { unknown: true, reason: whyNoPlace(kind, heading) });
      // "Initial investment" over days is when it was made, and over amounts how much.
      const oneFits = tried.some(({ fitting }) => fitting);
      for (const { match, field, order, certain, fitting } of tried) {
        if (match.field === 'investmentNumber' && !certain && contents.counting) {
          use.reason = COUNTS_ROWS;
          continue;
        }
        // A name that is a number is a count: "Positions" over 12, and "Deals" over 2, 2 and 3.
        const isCount =
          field.type === 'name'
            ? (!fitting && contents.numbers === contents.filled) || areCounted(contents)
            : // "% of deal" has the share of each and the name of none.
              kind === 'deal' &&
              field.key === 'name' &&
              (heading.percent || isHowMany(heading, contents));
        if (isCount || (!fitting && !certain)) {
          if (!oneFits) use.reason ??= noneOf(kind, field);
          continue;
        }
        // The funds of sponsors under "Investment" are no companies.
        const isEither = field.key === 'company' && EITHER_INVESTMENT.has(heading.key);
        if (isEither && this.isOfCompanies(kind) && formOf(contents.texts) === 'fund') {
          use.reason = OF_FUNDS;
          continue;
        }
        // "HQ" over cities waits for "Region" over regions, and is asked about without it.
        const isListed = field.type !== 'term' || fits(field, contents, false, this.context);
        const unfit = fitting ? (isListed ? 0 : 0.6) : oneFits ? 2.5 : 1;
        // The column that gives all of a figure goes before its parts.
        const ofPart = match.part === true ? 0.4 : 0;
        claims.push({
          at,
          match,
          // An ID stands for a name only where no column gives the name.
          rank: RANK[isId ? 'near' : match.strength] + unfit + ofPart + order * 0.1,
          yields:
            this.yields(use.column, contents, tried.length - 1 - order) +
            (kind === 'cash_flow' && match.field === 'date' ? afterPayday(heading.key) : 0),
        });
      }
    });
    this.preferByContents(kind, uses, claims);
    let own = claims;
    if (kind === 'deal') own = oursAlone(this.table, uses, claims);
    if (kind === 'base_case') own = asApproved(uses, claims);
    return this.onOneSide(kind, uses, own).sort(
      (a, b) => a.rank - b.rank || a.yields - b.yields || a.at - b.at,
    );
  }

  /** Amounts in the currency of the investment and in that of the report are not read of one row. */
  private onOneSide(kind: BookKind, uses: readonly ColumnUse[], claims: Claim[]): Claim[] {
    const isOfMoney = (key: string): boolean => {
      const field = bookField(kind, key);
      return field !== undefined && isMoney(field);
    };
    const likeliest = new Map<number, Claim>();
    for (const claim of claims)
      if (isOfMoney(claim.match.field) && claim.rank < (likeliest.get(claim.at)?.rank ?? Infinity))
        likeliest.set(claim.at, claim);
    const sides = sidesOf(
      uses.flatMap((use, at) => {
        const field = use.strength === 'given' ? use.field : likeliest.get(at)?.match.field;
        return field === undefined || field === null || !isOfMoney(field)
          ? []
          : [{ at, field, column: use.column }];
      }),
      this.context.bookCurrency,
    );
    if (sides === null) return claims;
    uses.forEach((use, at) => {
      if (sides.of.get(at) === 'report') use.twin = sides.twin(at);
    });
    return claims.filter((claim) => {
      const { field } = claim.match;
      const side = sides.of.get(claim.at);
      if (side === undefined || side === sides.read || !isOfMoney(field)) return true;
      if (sides.fields.has(field)) {
        claim.rank += AFTER_THE_OTHER_SIDE;
        return true;
      }
      const use = uses[claim.at];
      if (use !== undefined) Object.assign(use, { reason: LEFT_FOR[sides.read], unknown: true });
      return false;
    });
  }

  /** Whether a column holds days and nothing else, and none that could be amounts. */
  private areDays(column: TableColumn): boolean {
    const { filled, numbers, dates } = this.contentsOf(column);
    return filled > 0 && numbers === 0 && dates === filled;
  }

  /** Whether a kind is kept of companies alone, and nobody has said that the rows are of it. */
  private isOfCompanies(kind: BookKind): boolean {
    return OF_COMPANIES.has(kind) && this.context.kind === undefined;
  }

  /** The first column often holds the names and no heading, because everybody knows what they are. */
  private namesWithoutHeading(kind: BookKind, { column }: ColumnUse): Claim[] {
    const { filled, numbers, dates, texts } = this.contentsOf(column);
    if (texts.size === 0 || numbers + dates > 0 || filled === 0 || areCurrencies(texts)) return [];
    // "Actual", "Budget" and "Prior year" say which figures of one investment a row gives.
    if (areWhich(texts)) return [];
    // "Cash flow" and "Contributions" say what moved, and of nobody.
    const areFigures = [...texts].every((text) => namesFigure(readHeading(text)));
    if (areFigures || (kind === 'cash_flow' && this.givesTypes(column))) return [];
    const [first] = IDENTITY[kind];
    // Sectors and regions are nobody's names, and our own vehicles are no company.
    const by = byCells(this.contentsOf(column), this.context);
    if (by !== null && by !== VEHICLE) return [];
    const form = formOf(texts);
    if (form === 'fund' && this.isOfCompanies(kind)) return [];
    // A deal is never called after a client, unless a person says so.
    const isClient = form === 'client' && this.context.kind === undefined;
    if (isClient && kind === 'deal') return [];
    const ofClient = isClient ? bookField(kind, 'client')?.key : undefined;
    const own = ofClient ?? IDENTITY[kind].find((key) => key === form) ?? first;
    const field = by === VEHICLE ? bookField(kind, VEHICLE)?.key : own;
    if (field === undefined) return [];
    // A unit over them says that amounts stand beside them, which a list of clients has none of.
    const isBesideAmounts = this.table.aside?.column === column.index;
    if (isBesideAmounts && kind !== 'deal' && !BOOK_KIND_SPECS[kind].figures) return [];
    // Nor are companies with an opening and a closing value the accounts of funds.
    if (isBesideAmounts && field === 'fund' && ![...texts].some(isFundLike)) return [];
    return [{ at: 0, match: { field, strength: 'weak' }, rank: RANK.near, yields: 0 }];
  }

  /** How much a column should give way to another that names the same field. */
  private yields(column: TableColumn, { filled }: Contents, others: number): number {
    const { currency, flags, key } = column.heading;
    const { bookCurrency } = this.context;
    const foreign = currency !== null && bookCurrencyOf(currency, bookCurrency) !== bookCurrency;
    return (
      (filled === 0 ? 8 : 0) +
      (foreign || flags.has('local') ? 4 : 0) +
      // Net is what a client earns; gross is before the costs of earning it.
      (/\bgross\b/.test(key) ? 2 : 0) +
      // "Total cost" can also be all that was paid in; "Remaining cost" can only be the cost.
      (others > 0 ? 1 : 0)
    );
  }

  /** Words that mean two things, settled by the cells under them. */
  private preferByContents(kind: BookKind, uses: ColumnUse[], claims: Claim[]): void {
    const claimsOf = (field: string): Claim[] =>
      claims.filter(({ match }) => match.field === field);
    const texts = (at: number): readonly string[] => {
      const column = uses[at]?.column;
      return column === undefined ? [] : [...this.contentsOf(column).texts];
    };
    if (kind === 'holding') {
      // A fund named after the sponsor beside it is that sponsor's, not one of our vehicles.
      for (const claim of claimsOf('fund'))
        if (this.isOfSponsor(claim.at, claimsOf('sponsor'), texts))
          claim.rank = Math.min(claim.rank, 1.5);
    }
    // "Date" is the day of the figures, or the day things happened: the days themselves tell.
    for (const claim of claimsOf('asOf')) {
      if (claim.match.strength !== 'weak') continue;
      const rival = claims.find(
        ({ at, match }) =>
          at === claim.at && (match.field === 'entryDate' || match.field === 'commitmentDate'),
      );
      if (rival === undefined) continue;
      claim.rank = this.areOfFigures(claim.at, claims) ? 1.9 : 2.5;
    }
    // "Security" over "Common" and "Series A Preferred" is the class, and not the company where
    // another column or the title says of whom.
    for (const claim of claimsOf('company')) {
      const isSaid = claims.some(({ at, match: { field } }) =>
        at === claim.at ? field === 'securityClass' : field === 'company',
      );
      if (isSaid && mostAre(texts(claim.at), isSecurity)) claim.rank = RANK.near;
    }
    // The investor of a fund is a client, or one of our vehicles when it is named like one.
    for (const claim of claimsOf('vehicle')) {
      const isClient = claims.some(({ at, match }) => at === claim.at && match.field === 'client');
      if (!isClient || !mostAre(texts(claim.at), isVehicleLike)) continue;
      claim.rank = -1;
      claim.match = { ...claim.match, strength: 'strong' };
    }
    if (kind === 'deal') this.preferByHowItEnded(claims, texts);
    // Of two columns that can each name the fund, the one with our own vehicles says whose it is.
    const funds = claimsOf('fund');
    for (const claim of claimsOf('vehicle')) {
      const isBeside = funds.some(({ at }) => at !== claim.at && !mostAre(texts(at), isOurs));
      const isEither = funds.some(({ at }) => at === claim.at);
      if (isBeside && isEither && mostAre(texts(claim.at), isOurs)) claim.rank = -0.5;
    }
    if (kind === 'cash_flow' || kind === 'mark' || kind === 'statement' || kind === 'notice') {
      // "Investment" over the names of funds is the fund.
      for (const claim of claimsOf('fund')) {
        const rival = claims.find(({ at, match }) => at === claim.at && match.field === 'company');
        const any = EITHER_INVESTMENT.has(uses[claim.at]?.column.heading.key ?? '');
        if (rival !== undefined && any && mostAre(texts(claim.at), isFundLike)) claim.rank = -1;
      }
      // Beside the companies "Fund" is whose investments they are, unless a sponsor shares its
      // name. "Deal" can head other things, and does not beside the names of our own vehicles.
      const vehicles = claimsOf('vehicle').filter(({ match }) => match.strength !== 'strong');
      if (vehicles.length < claimsOf('vehicle').length) return;
      for (const claim of vehicles) {
        const areOurs = mostAre(texts(claim.at), isOurs);
        const beside = claimsOf('company').some(
          ({ at, match: { strength } }) => at !== claim.at && (strength === 'strong' || areOurs),
        );
        if (beside && !this.isOfSponsor(claim.at, claimsOf('sponsor'), texts)) claim.rank = -0.5;
      }
    }
  }

  /** What only the words and the amounts of a list of deals tell: how far one is, or how it ended. */
  private preferByHowItEnded(claims: Claim[], texts: (at: number) => readonly string[]): void {
    const claimsOf = (field: string): Claim[] =>
      claims.filter(({ match }) => match.field === field);
    const besides = (claim: Claim, field: string): Claim | undefined =>
      claimsOf(field).find(({ at }) => at === claim.at);
    const listed = (field: string, at: number): number =>
      readAsTerms(new Set(texts(at)), bookField('deal', field)?.domain ?? '', this.context);
    // "Passed" is a stage and an outcome, "IC" only a stage: the list with more of the words is meant.
    for (const claim of claimsOf('outcome')) {
      const stage = besides(claim, 'stage');
      if (stage === undefined) continue;
      const isStage = listed('stage', claim.at) > listed('outcome', claim.at);
      claim.rank = isStage ? stage.rank + 0.5 : Math.min(claim.rank, stage.rank - 0.05);
    }
    // Why a deal was passed is a reason of the list, or else a sentence: a sentence is its note.
    for (const claim of claimsOf('passReason')) {
      const note = besides(claim, 'note');
      if (note === undefined) continue;
      const isListed = listed('passReason', claim.at) * 2 >= new Set(texts(claim.at)).size;
      claim.rank = note.rank + (isListed ? -0.05 : 0.5);
    }
    // "Our ask" is what we asked for where most of the deals are over, and else what we would commit.
    const rows = Math.max(0, ...[...this.contents.values()].map(({ filled }) => filled));
    const isOver =
      claimsOf('receivedAmount').length > 0 ||
      claimsOf('outcome').some((claim) => {
        const column = this.table.columns[claim.at];
        const isStage = claim.rank > (besides(claim, 'stage')?.rank ?? Infinity);
        return column !== undefined && !isStage && this.contentsOf(column).filled * 2 > rows;
      });
    for (const claim of claimsOf('askedAmount')) {
      const ours = besides(claim, 'targetCommitment');
      if (ours !== undefined) claim.rank = ours.rank + (isOver ? -0.05 : 0.5);
    }
  }

  /** Whether the days of a column headed only "Date" are those the figures of its rows are of. */
  private areOfFigures(at: number, claims: readonly Claim[]): boolean {
    const beside = (...fields: string[]): number[] =>
      claims
        .filter((claim) => claim.at !== at && fields.includes(claim.match.field))
        .sort((a, b) => a.rank - b.rank)
        .map((claim) => claim.at);
    const names = [
      ...beside('company', 'fund', 'investmentNumber'),
      ...beside('vehicle', 'client'),
    ];
    const [date = -1, ...columns] = [at, ...new Set(names)].flatMap(
      (one) => this.table.columns[one]?.index ?? [],
    );
    return areOfFigures(datedRows(this.table, date, columns));
  }

  /** Whether the names of a column begin like those of the sponsors beside it. */
  private isOfSponsor(
    at: number,
    sponsors: readonly Claim[],
    texts: (at: number) => readonly string[],
  ): boolean {
    const beside = sponsors.filter((claim) => claim.at !== at);
    const words = new Set(beside.flatMap((claim) => texts(claim.at).map(firstWord)));
    return mostAre(texts(at), (name) => words.has(firstWord(name)));
  }

  /** What only the columns together tell, and what to say of it. */
  private settleFields(
    kind: BookKind,
    uses: ColumnUse[],
    taken: ReadonlyMap<string, readonly Holder[]>,
  ): BookFinding[] {
    const notes = takeMoves(kind, this.table, uses, this.moved);
    leaveMoved(kind, uses, this.moved);
    if (kind === 'statement') {
      findOpening(this.table, uses);
      nameMoves(this.table, uses);
      takeSinceTheStart(this.table, uses);
      notes.push(...this.settlePeriods(uses));
      for (const field of ['feesInPeriod', 'gainInPeriod'] as const) {
        const lines = (taken.get(field) ?? []).map(({ use, match }) => ({
          use,
          isWhole: match.part !== true && match.strength === 'strong',
        }));
        // In the order of the sheet: a total stands next to its parts.
        lines.sort((a, b) => uses.indexOf(a.use) - uses.indexOf(b.use));
        notes.push(...settleLines(this.table, kind, field, lines));
      }
      notes.push(...countCarry(this.table, uses));
      sayWhereCostGoes(uses);
    }
    if (kind === 'cash_flow') {
      const known = { names: this.context.known, types: this.typesOfFlows() };
      notes.push(
        ...takePayees(kind, this.table, uses, ({ column }) => this.contentsOf(column), known),
      );
      takeWays(this.table, uses, ({ column }) => this.contentsOf(column));
      this.takeTypes(uses);
      notes.push(...takeInKind(this.table, uses, ({ column }) => this.contentsOf(column)));
      notes.push(...takeOwnDays(uses, ({ column }) => this.contentsOf(column)));
      readEachOnce(kind, this.table, uses, ({ column }) => this.contentsOf(column));
      this.leaveParts(uses);
      this.goByTypes(uses);
    }
    leaveOtherNumbers(kind, this.table, uses, this.context.known);
    if (kind === 'contact') this.joinNames(uses);
    takePeople(kind, this.table, uses);
    if (kind === 'holding') findSale(this.table, uses);
    if (kind === 'fund') leaveNextFund(uses);
    if (kind === 'deal') leaveDayOfStage(this.table, uses, this.context);
    notes.push(...takeOwnMultiple(kind, this.table, uses));
    takeDayOfEach(kind, uses);
    takeOurShare(kind, this.table, uses);
    takeSplit(kind, this.table, uses);
    takeNewValue(kind, this.table, uses, this.context.fileName);
    this.keepLatest(uses);
    leaveTimesAhead(kind, uses, this.context.today);
    sayEstimates(uses);
    takeFinal(kind, uses);
    markReported(kind, this.table, uses);
    goByItsOwnDay(this.table, kind, uses, this.context.fileName);
    return notes;
  }

  /**
   * Whether "Contributions" are of a period or of all time, where no heading says. With an
   * opening balance beside them they are of the period. Without one they are totals to date,
   * unless the rows show that they cannot be: a total does not fall from one date to the next.
   */
  private settlePeriods(uses: ColumnUse[]): BookFinding[] {
    const has = (field: string): boolean => uses.some((use) => use.field === field);
    if (['opening', 'gainInPeriod', 'feesInPeriod'].some(has)) return [];
    const moved = new Set(this.moved.flatMap(({ between }) => [...between]));
    const open = uses.filter(({ field, strength, column }) => {
      const toDate = TO_DATE.get(field ?? '');
      const said = /\binperiod\b/.test(column.heading.key) || moved.has(column.index);
      return toDate !== undefined && strength !== 'given' && !said && !has(toDate);
    });
    const [first] = open;
    if (first === undefined) return [];
    const one = open.length === 1;
    const which = listed(open.map(({ column }) => `"${column.heading.text}"`));
    const read = `${which} ${one ? 'is' : 'are'} read as`;
    const over = this.overTime(uses, open);
    const { cell } = first.column;
    if (over === 'falls' || over === 'apart') {
      const why =
        over === 'falls'
          ? 'some amounts fall from one date to the next, and a total to date does not'
          : 'no row gives more than one of them, and a row of totals to date gives them all';
      const message = `${read} what moved in each period: ${why}.`;
      return [say('in_period', 'note', message, null, cell)];
    }
    for (const use of open) use.field = TO_DATE.get(use.field ?? '') ?? use.field;
    if (over === null) return [];
    const total = one ? 'the total to date' : 'totals to date';
    const other = `If ${one ? 'it is' : 'they are'} what moved in each period, choose that for the ${one ? 'column' : 'columns'}.`;
    const message = `${read} ${total}, because no amount falls from one date to the next. ${other}`;
    return [say('to_date', 'warning', message, null, cell)];
  }

  /**
   * Whether some amounts of one account fall from one date to the next, or stand apart, one of them
   * on each row; null when no account has two dates.
   */
  private overTime(
    uses: ColumnUse[],
    amounts: readonly ColumnUse[],
  ): 'falls' | 'apart' | 'never' | null {
    const { grid, header, end, repeats } = this.table;
    const at = (...fields: string[]): number[] =>
      uses.flatMap(({ field, column }) =>
        field !== null && fields.includes(field) ? [column.index] : [],
      );
    const [day] = at('asOf');
    if (day === undefined) return null;
    const whose = at('fund', 'company', 'investmentNumber', 'vehicle', 'client');
    const last = new Map<number, string>();
    const accounts = new Map<string, Map<string, readonly string[]>>();
    for (let row = header + 1; row < end; row += 1) {
      const cells = grid.rows[row] ?? [];
      // A name written once stands for the rows below it.
      const name = whose.map((index) => {
        const text = cells[index]?.text.trim() ?? '';
        if (text !== '') last.set(index, text);
        return last.get(index) ?? '';
      });
      const date = dateParts(cells[day]?.text ?? '');
      const when = date?.monthFirst ?? date?.dayFirst ?? date?.period;
      if (repeats.has(row) || when === undefined || when === null) continue;
      const dates = accounts.get(name.join('|')) ?? new Map<string, readonly string[]>();
      accounts.set(name.join('|'), dates);
      const said = amounts.map(({ column }) => amountIn(cells[column.index]));
      if (said.some((amount) => amount !== null))
        dates.set(
          when,
          said.map((amount) => amount ?? ''),
        );
    }
    let over: 'never' | null = null;
    let [isApart, isTogether] = [false, false];
    for (const dates of accounts.values()) {
      const byDay = [...dates].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, said]) => said);
      if (byDay.length > 1) over ??= 'never';
      const given = byDay.map((said) =>
        said.flatMap((amount, i) => (amount === '' || D(amount).isZero() ? [] : i)),
      );
      isTogether ||= given.some((columns) => columns.length > 1);
      isApart ||= new Set(given.flat()).size > 1;
      const falls = amounts.some((_, i) => {
        const own = byDay.flatMap((said) =>
          said[i] === undefined || said[i] === '' ? [] : said[i],
        );
        return own.some(
          (amount, n) =>
            n > 0 &&
            D(amount)
              .abs()
              .lt(D(own[n - 1] ?? '0').abs()),
        );
      });
      if (falls) return 'falls';
    }
    return isApart && !isTogether ? 'apart' : over;
  }

  /** The words for the types of a payment. */
  private typesOfFlows(): TermWords {
    return wordsOfList(this.context, bookField('cash_flow', 'flowType')?.domain ?? '');
  }

  /** Whether the cells of a column say of each line with an amount what moved. */
  private givesTypes(column: TableColumn): boolean {
    const amounts = this.table.columns.flatMap((one) =>
      this.contentsOf(one).numbers > 0 ? [one.index] : [],
    );
    return typeOfLines(this.table, [column], amounts, this.typesOfFlows()) !== null;
  }

  /** Whether a column is headed by its currency alone, on a list that says of each line what moved. */
  private isAmountOfLines(kind: BookKind, column: TableColumn): boolean {
    const { core, currency } = column.heading;
    return (
      kind === 'cash_flow' &&
      core === '' &&
      currency !== null &&
      this.contentsOf(column).numbers > 0 &&
      this.table.columns.some((one) => one !== column && this.givesTypes(one))
    );
  }

  /** The column whose cells say what each line is, whatever stands over it. */
  private takeTypes(uses: ColumnUse[]): void {
    const words = this.typesOfFlows();
    const says = typeByCells(this.table, uses, ({ column }) => this.contentsOf(column), words);
    if (says === null) return;
    for (const use of uses)
      if (use.field === 'flowType')
        Object.assign(use, { field: null, reason: `${placeOf(says.column)} gives the type` });
    Object.assign(says, { field: 'flowType', strength: 'weak', reason: null });
    delete says.unknown;
  }

  /** An amount another column of the ledger has already is not read a second time. */
  private leaveParts(uses: ColumnUse[]): void {
    const has = (field: string): boolean => uses.some((use) => use.field === field);
    const net = has('contribution') && has('distribution');
    const whole = paidOutIn(uses);
    for (const use of uses) {
      if (use.strength === 'given') continue;
      if (this.contentsOf(use.column).numbers > 0 && isRecallablePart(use, whole, uses)) {
        Object.assign(use, { field: null, reason: CAN_BE_CALLED_AGAIN });
        delete use.unknown;
        continue;
      }
      const isAmount =
        use.field === 'amount' || (use.field === null && use.second?.field === 'amount');
      if (isAmount && net && use.settled !== true)
        Object.assign(use, {
          field: null,
          reason: isValueNow(use.column.heading.text) ? WORTH : NET_OF_BOTH,
        });
      else if (use.field !== null && PART_OF.test(use.column.heading.text))
        Object.assign(use, {
          field: null,
          reason: 'it is part of another column, which has it already',
        });
    }
    // A fee beside the amount of the call may be in it, and then it would count twice.
    const amount = uses.find(({ field }) => field === 'amount');
    if (amount === undefined) return;
    for (const use of uses) {
      const { field, strength, column } = use;
      if (field === null || !FLOWS.has(field) || strength === 'given') continue;
      if (!standTogether(this.table, [amount.column.index], [column.index])) continue;
      const where = namedAt(amount.column);
      Object.assign(use, {
        field: null,
        unknown: true,
        reason: `${where} gives the amount of the same lines, and this can be part of it. If it comes on top, choose what it is for the column`,
      });
    }
  }

  /**
   * With its type on each line, the one column of money is the amount of the line, whatever it is
   * called: "Amount funded" over a distribution is what came back.
   */
  private goByTypes(uses: ColumnUse[]): void {
    const [money, ...others] = uses.filter(
      ({ field }) => field === 'amount' || (field !== null && FLOWS.has(field)),
    );
    const type = uses.find(({ field }) => field === 'flowType');
    const domain = bookField('cash_flow', 'flowType')?.domain;
    if (money === undefined || others.length > 0 || money.strength === 'given') return;
    if (type === undefined || domain === undefined) return;
    const { texts } = this.contentsOf(type.column);
    if (texts.size > 0 && readAsTerms(texts, domain, this.context) * 2 >= texts.size)
      money.field = 'amount';
  }

  /** First, middle and last names in columns of their own are one name. */
  private joinNames(uses: ColumnUse[]): void {
    const places = partsOfNames(
      uses.map(({ column }) => ({
        key: column.heading.key,
        texts: this.contentsOf(column).texts,
      })),
    );
    // What a person has chosen for one of them stands, and the others are the name without it.
    const isChosen = ({ strength, field }: ColumnUse): boolean =>
      strength === 'given' && field !== 'fullName';
    const parts = (places ?? []).flatMap((at) => uses[at] ?? []).filter((use) => !isChosen(use));
    for (const use of uses) if (use.field === 'fullName' && !parts.includes(use)) return;
    for (const [place, use] of parts.entries()) {
      Object.assign(use, { field: 'fullName', reason: null });
      if (use.strength !== 'given') use.strength = 'strong';
      if (place > 0) use.also = 'add';
      delete use.unknown;
    }
  }

  /** Of two columns for one figure at two dates, the later one is read. */
  private keepLatest(uses: ColumnUse[]): void {
    const { today } = this.context;
    // A figure of a day that has not come is in the place of none that has.
    const isLater = (period: string | null, than: string): boolean =>
      period !== null &&
      (isAhead(period, today) === isAhead(than, today) ? period > than : isAhead(than, today));
    for (const use of uses) {
      const { period } = use.column.heading;
      if (use.field === null || period === null || use.strength === 'given') continue;
      const later = uses.find(
        (other) =>
          other !== use &&
          other.field === null &&
          other.strength !== 'given' &&
          isLater(other.column.heading.period, period) &&
          other.column.heading.core === use.column.heading.core &&
          !isOnlyEstimated(other, use),
      );
      if (later === undefined) continue;
      Object.assign(later, { field: use.field, strength: use.strength, reason: null });
      Object.assign(use, { field: null, strength: null });
      this.keepLatest(uses);
      break;
    }
    for (const use of uses) {
      const { period, core } = use.column.heading;
      if (use.field !== null || period === null || use.strength === 'given') continue;
      const later = uses.find(
        (other) => other.field !== null && other.column.heading.core === core && core !== '',
      );
      if (later === undefined || !isLater(later.column.heading.period, period)) continue;
      use.reason = isAhead(period, today)
        ? whyAhead(null, period)
        : `it is of an earlier date than ${placeOf(later.column)}`;
    }
  }

  private weigh(kind: BookKind, columns: ColumnUse[]): Try {
    const spec = BOOK_KIND_SPECS[kind];
    const dates = this.context.dates === true;
    const has = (field: string): boolean =>
      columns.some((use) => use.field === field) || (dates && field === DAY_OF[kind]);
    // Figures over time are often of the one investment a title names.
    const isNamed = (field: string): boolean =>
      IDENTITY[kind].includes(field) || (this.isOfOne && field === DAY_OF[kind]);
    const gives = (group: readonly string[]): boolean =>
      group.some(has) || ((dates || this.isOfOne) && group.every(isNamed));
    const missing: string[] = [];
    for (const { key, required } of spec.fields)
      if (required === true && !has(key)) missing.push(key);
    for (const group of spec.oneOf ?? []) if (!group.some(has)) missing.push(group[0] ?? '');
    const figures = new Set(
      spec.fields
        .filter(({ type }) => type === 'amount' || type === 'signed' || type === 'quantity')
        .map(({ key }) => key),
    );
    const needed = new Set([
      ...spec.fields.filter(({ required }) => required === true).map(({ key }) => key),
      ...(spec.figures ? figures : []),
    ]);
    const loose = columns.flatMap(({ field, strength }) =>
      field !== null && needed.has(field) && (strength === 'weak' || strength === 'near')
        ? [field]
        : [],
    );
    let score = -NOT_THERE * missing.length;
    for (const use of columns) {
      if (use.strength === 'given') score += 1;
      else if (use.field !== null && use.strength !== null) {
        const field = bookField(kind, use.field);
        const contents = this.contentsOf(use.column);
        const fitting = field !== undefined && fits(field, contents, true, this.context);
        // A coded value bears its field out only when it is on the list.
        use.bears =
          fitting &&
          (field.type !== 'term' || fits(field, contents, false, this.context)) &&
          contents.filled > 0;
        // What any list of work has speaks for no kind, and against it where it is known of another.
        if (field?.common !== true) score += WEIGHT[use.strength] * (fitting ? 1 : 0.4);
        else if (isOfPipeline(use.column.heading)) score += LEFT_OUT_HERE;
        else if (knownHeading(use.column.heading) === 'certain') score -= NOT_KNOWN_HERE;
      } else if ((use.unknown === true || use.settled === true) && use.column.heading.text !== '') {
        if (knownHeading(use.column.heading) === 'certain') score -= NOT_KNOWN_HERE;
      } else if (use.reason !== null) score += LEFT_OUT_HERE;
    }
    if (kind === 'commitment') score += this.fundsAmong(columns);
    if (kind === 'client_commitment') score += this.clientsAmong(columns);
    const outright = SAID_OUTRIGHT[kind];
    const isSaid = outright === undefined || columns.some(outright);
    const shown =
      (isSaid &&
        SHOWS[kind].every(gives) &&
        !(kind === 'exchange_rate' && this.isConverted(columns))) ||
      (SHOWS_TOO[kind]?.every(gives) ?? false) ||
      // A fund we look at is a deal too, and only how far it is tells it from one we are in.
      (kind === 'deal' && has('fund') && gives(SHOWS.deal[1] ?? []) && this.isInPipeline(columns));
    // The labels of a page stand in any order, and each has one value.
    const names =
      this.context.page === true
        ? 'of the rows'
        : namesAre(kind, columns, ({ column }) => this.contentsOf(column));
    const possible = shown && names === 'of the rows';
    const whenNamed =
      (shown && names !== 'labels') || (SHOWS_WHEN_NAMED[kind]?.every(gives) ?? false);
    return { kind, columns, missing, loose, score, possible, whenNamed, notes: [] };
  }

  /** Whether figures stand beside the rates: then those are what the figures were converted at. */
  private isConverted(columns: readonly ColumnUse[]): boolean {
    return columns.some(({ column, field, unknown }) => {
      if (field !== null || unknown !== true) return false;
      const { numbers, filled } = this.contentsOf(column);
      return filled > 0 && numbers * 2 >= filled;
    });
  }

  /** Whether the rows say how far each deal is, and no more of them are closed than are not. */
  isInPipeline(columns: readonly ColumnUse[]): boolean {
    const use = columns.find(({ field }) => field === 'stage');
    if (use === undefined) return false;
    const texts = [...cellsUnder(this.table, use.column)].flatMap(({ text }) => text.trim() || []);
    return isInPipeline(texts, this.context, use.strength === 'strong');
  }

  /** What the names say of a list of commitments whose heading is only "Investment": funds, or companies. */
  private fundsAmong(columns: readonly ColumnUse[]): number {
    const use = columns.find(({ field }) => field === 'fund');
    if (use?.strength !== 'weak') return 0;
    const names = [...this.contentsOf(use.column).texts];
    const areFunds = names.map((name) => isFundLike(name) && !isClientLike(name));
    const funds = areFunds.filter(Boolean).length;
    if (funds * 2 > names.length) return 0.4;
    return funds > 0 ? -0.4 : -2;
  }

  /** What names with nothing over them say of commitments of clients: that they are theirs, or are not. */
  private clientsAmong(columns: readonly ColumnUse[]): number {
    const use = columns.find(({ field }) => field === 'client');
    if (use === undefined || use.strength === 'given' || use.column.heading.text !== '') return 0;
    const form = formOf(this.contentsOf(use.column).texts);
    if (form === null) return 0;
    return form === 'client' ? 0.6 : -2;
  }
}

/** Why a column is not read whose heading means a field that its cells are not. */
const noneOf = (kind: BookKind, { label }: BookField): string =>
  `its cells are not what ${withArticle(kind)} keeps as ${inSentence(label)}`;
/** "holdings", "sponsor funds", in the middle of a sentence. */
const manyOf = (kind: BookKind): string => BOOK_KIND_SPECS[kind].plural.toLowerCase();

/* ---- Between the kinds ---- */

const IS_CHECK = /^(?:checks?|control totals?|reconciliations?|recon|tie ?outs?)$/i;
/** What is said of a check that is all its file has. */
const CHECK_ALONE = 'It checks figures against each other and holds no records.';
/** What stands over the difference of two figures, or over whether they are the same. */
const COMPARES =
  /^(?:diff(?:erence|s)?|delta|variance|results?|ok|match(?:es)?|ties?(?: out)?|pass(?:ed)?)\??$/i;

/** Sheets that say themselves they hold no records. Some say it of the other sheets, and mean nothing without them. */
const NO_RECORDS: readonly (readonly [RegExp, string, 'of others'?])[] = [
  [
    /^(?:instructions?|read ?me|cover|contents|table of contents|toc|index|glossary|definitions?|disclaimers?|legend|field guide|input map|guide|help|about(?: this file)?|how to .*|(?:change|version|revision) (?:log|history))$/i,
    'It explains the workbook and holds no records.',
  ],
  [
    /^(?:lists?|look ?ups?|drop ?downs?|validations?|(?:data )?validation lists?|reference(?: data)?|parameters?|settings?|config(?:uration)?|taxonomy|mappings?)$/i,
    'It is a list the other sheets look things up in, and holds no records.',
  ],
  [/\bpivot\b/i, PIVOT_OF_OTHERS, 'of others'],
  [IS_CHECK, 'It checks the other sheets and holds no records of its own.', 'of others'],
];

/** What stands over a list of sheets, files and rows, and over no list of investments. */
const ABOUT_THE_FILE = new Set(
  (
    'sheet|sheet name|tab|worksheet|entry sheet|source sheet|source tab|goes to|file|file name|' +
    'source file|workbook|row|rows|row count|rows read|rows in the source|source rows|source row|' +
    'number of rows|count|records|cell|column|missing field|question|issue|why it was left out|' +
    'reason|explanation'
  )
    .split('|')
    .map(headingKey),
);
/** Whether a sheet lists what was done with files and sheets: a count of rows, what was left out. */
const isAboutTheFile = ({ columns }: GridTable): boolean =>
  columns.filter(({ heading }) => ABOUT_THE_FILE.has(headingKey(heading.text))).length >= 2;
const ABOUT_REASON = 'It is about the files and the sheets, and holds no records of its own.';

/** Why a sheet holds no records, by its name; null when its name does not say so. */
export function noRecordsReason(sheetName: string, isAlone = false): string | null {
  const name = sheetName.trim();
  const said = NO_RECORDS.find(
    ([words, , of]) => words.test(name) && !(isAlone && of === 'of others'),
  );
  return said?.[1] ?? null;
}

/**
 * Why the sheet of a table holds no records. A check of two figures is one in whatever file it
 * stands, and an IRR worked out by hand has its payments by day (decision 0041, D51).
 */
export function noRecordsOf(table: GridTable, { alone }: SheetContext): string | null {
  const name = table.grid.name.trim();
  const isAlone =
    alone === true &&
    IS_CHECK.test(name) &&
    table.columns.some(({ heading }) => COMPARES.test(heading.text.trim())) &&
    ![...contentsOf(table).values()].some(({ dates, filled }) => dates * 2 > filled);
  return noRecordsReason(name, alone) ?? (isAlone ? CHECK_ALONE : null);
}

/** Whether a sheet is a check, so that "Expected | Actual" over its figures asks for no day. */
export const isCheck = (table: GridTable, context: SheetContext): boolean =>
  context.kind === undefined &&
  IS_CHECK.test(table.grid.name.trim()) &&
  noRecordsOf(table, context) !== null;

/** What the words around a table say it holds: the sheet's name, a title, then the file's own name. */
export function namedKinds(
  table: GridTable,
  { titles, fileName, only }: SheetContext,
): BookKind | null {
  // "Sample Beach Fund of Funds IV, L.P." says whose the rows are, and not that they are funds.
  const kindOf = (name: string): BookKind | null => {
    const kind = kindNamed(name, kindOfSheetName(name));
    return (kind === 'fund' || kind === 'vehicle') && isOneVehicle(name) ? null : kind;
  };
  const own = kindOf(table.grid.name);
  // A second table on a sheet is what its own title says, whatever the sheet is called.
  const isSecond = table.top > 0 || table.name !== table.grid.name;
  const names = [...titles, ...(only ? [fileName.replace(/\.[a-z]{2,5}$/i, '')] : [])];
  const fromTitles = names.map(kindOf).find((kind) => kind !== null) ?? null;
  return isSecond ? (fromTitles ?? own) : (own ?? fromTitles);
}

/** Whether one name stands on several rows with different dates: a history, not a list. */
function isHistory(table: GridTable, { columns }: Try): boolean {
  const at = (...fields: string[]): number[] =>
    columns
      .filter(({ field }) => field !== null && fields.includes(field))
      .map(({ column }) => column.index);
  const [name] = at('company', 'fund', 'investmentNumber');
  const [date] = at('asOf');
  if (name === undefined || date === undefined) return false;
  return comesBack(datedRows(table, date, [name, ...at('vehicle')]));
}

/** Fields of a holding that say more than what it is worth. */
const MORE_THAN_VALUE = [
  'cost',
  'paidIn',
  'committed',
  'distributions',
  'unfunded',
  'ownership',
  'dealType',
  'entryDate',
  'exitDate',
  'sector',
  'geography',
  'sponsor',
  'statedMultiple',
  'statedIrr',
];

const has = ({ columns }: Try, ...fields: string[]): boolean =>
  columns.some(({ field }) => field !== null && fields.includes(field));

interface Around {
  table: GridTable;
  trial: Trial;
  named: BookKind | null;
  dates: boolean;
  ofFunds: boolean;
  titles: readonly string[];
}

/** The kind of the two it is, 'ask' when only a person can say, or null to let the headings decide. */
type Rule = (first: Try, second: Try, around: Around) => BookKind | 'ask' | null;

const SAYS_OF_A_PERIOD = ['opening', ...OF_A_PERIOD];
/** What an investment cost, returned or is worth to us: no deal has it yet, and no company at all. */
const OF_WHAT_IS_HELD = ['cost', 'paidIn', 'value', 'distributions', 'unfunded'];
/** An account's movements over a period. A lone "Prior quarter NAV" is no more than a column to compare with. */
const isAccount = (statement: Try): boolean =>
  SAYS_OF_A_PERIOD.filter((field) => has(statement, field)).length >= 2;

/** Pairs of kinds with much the same headings, and what tells the two apart. */
const TOLD_APART: readonly (readonly [BookKind, BookKind, Rule])[] = [
  [
    'holding',
    'mark',
    (holding, mark, { table, named, dates }) => {
      const says = holding.columns.filter(({ field }) => MORE_THAN_VALUE.includes(field ?? ''));
      // "Date" alone says no more than when, once a company comes back at another one.
      const onlyWhen = says.every(
        ({ field, strength }) => field === 'entryDate' && strength === 'weak',
      );
      if (says.length > 0 && !(onlyWhen && isHistory(table, mark))) return 'holding';
      if (dates || has(mark, 'method') || isHistory(table, mark)) return 'mark';
      if (named === 'mark' || named === 'holding') return named;
      if (!has(holding, 'company')) return 'mark';
      return has(holding, 'vehicle') ? 'holding' : 'ask';
    },
  ],
  // One line can have our position and the figures of the company. What the first reading leaves is
  // read after it (`second-kind.ts`), so where neither fits better our position is the first.
  ...(['holding', 'mark'] as const).map((ours): readonly [BookKind, BookKind, Rule] => [
    ours,
    'quarter',
    (position, quarter, { table }) =>
      Math.abs(position.score - quarter.score) < CLOSE &&
      hasBothKinds(table, position.columns, quarter.columns)
        ? ours
        : null,
  ]),
  [
    'holding',
    'statement',
    (holding, statement, { dates, ofFunds }) => {
      const isOfFund = ofFunds || (dates && !has(holding, 'company') && has(statement, 'fund'));
      const onlyNumbered = !has(holding, 'company', 'cost');
      return isAccount(statement) || isOfFund || onlyNumbered ? 'statement' : 'holding';
    },
  ],
  [
    'commitment',
    'statement',
    (_, statement, { table, dates }) =>
      dates || isAccount(statement) || isHistory(table, statement) ? 'statement' : 'commitment',
  ],
  [
    'mark',
    'statement',
    (_, statement) =>
      has(statement, 'paidIn', 'distributions', 'unfunded', 'committed', ...SAYS_OF_A_PERIOD)
        ? 'statement'
        : 'mark',
  ],
  [
    'commitment',
    'holding',
    (commitment, holding, { trial }) => {
      const names = commitment.columns.find(({ field }) => field === 'fund');
      if (names?.strength !== 'weak' || !has(holding, 'company')) return null;
      const texts = [...trial.contentsOf(names.column).texts];
      if (mostAre(texts, isFundLike)) return 'commitment';
      // A deal is of a company unless its names say otherwise, and an investment can be of either.
      const isDeal = /\bdeal\b/.test(names.column.heading.key);
      return texts.some(isFundLike) && !isDeal ? 'ask' : 'holding';
    },
  ],
  ...(['statement', 'commitment', 'holding', 'mark'] as const).map(
    (other): readonly [BookKind, BookKind, Rule] => [
      'cash_flow',
      other,
      (flow, account, { table, named, trial }) => {
        if (isLedger(table, flow.columns)) return 'cash_flow';
        if (other === 'mark' && saysSharesHeld(table)) return other;
        if (other === 'holding' && listsHoldings(table, flow.columns, account.columns))
          return other;
        if (movesBalance(table, flow.columns)) return 'cash_flow';
        // What was left before a payment and what is left after it, on the day it was made.
        const isEach = trial.moved.some(({ isProven }) => isProven) && !isAccount(account);
        if (isEach && onOrdinaryDays(table, flow.columns)) return 'cash_flow';
        // Ends of quarters can be paydays too, as long as nothing on the lines is a balance.
        if (holdsBalance(flow.columns, account.columns)) return null;
        const isPaid =
          standApart(table, flow.columns) ||
          linesArePayments(table, flow.columns) ||
          fallsBack(table, flow.columns) ||
          (other === 'statement' && onOrdinaryDays(table, flow.columns));
        if (isPaid) return 'cash_flow';
        // A commitment has the day it was made on, and its sheet says that they are commitments.
        return other === 'commitment' && named === other ? other : null;
      },
    ],
  ),
  // With nothing over them, names that have no form can be those of clients and of companies.
  [
    'client_commitment',
    'holding',
    (promise, holding, { named, trial }) => {
      const names = promise.columns.find(({ field }) => field === 'client');
      // A list that names no client and says which deal each amount is of is one of holdings.
      if (names === undefined) return has(holding, 'company') ? 'holding' : null;
      if (names.strength !== 'weak' || names.column.heading.text !== '') return null;
      if (named === 'client_commitment' || named === 'holding') return named;
      const form = formOf(trial.contentsOf(names.column).texts);
      return form === null ? 'ask' : form === 'client' ? 'client_commitment' : null;
    },
  ],
  // Clients commit to vehicles of ours, and those to the funds of sponsors.
  [
    'commitment',
    'client_commitment',
    (commitment, promise, { trial }) => {
      const textsOf = ({ columns }: Try, name: string): ReadonlySet<string> =>
        new Set(
          columns.flatMap(({ field, column }) =>
            field === name ? [...trial.contentsOf(column).texts] : [],
          ),
        );
      const [funds, clients] = [textsOf(commitment, 'fund'), textsOf(promise, 'client')];
      const areApart = [...funds].every((name) => !clients.has(name));
      if (funds.size === 0 || clients.size === 0 || !areApart || mostAre(clients, isOurs))
        return null;
      return mostAre(funds, isSponsorsFund) ? null : 'client_commitment';
    },
  ],
  [
    'cash_flow',
    'client_commitment',
    (flow, promise, { table }) => {
      const isPaid =
        isLedger(table, flow.columns) ||
        (!holdsBalance(flow.columns, promise.columns) && linesArePayments(table, flow.columns));
      if (isPaid) return 'cash_flow';
      // The book has commitments of clients, and no cash flows of theirs.
      return has(flow, 'company', 'fund', 'investmentNumber') ? null : 'client_commitment';
    },
  ],
  [
    'cash_flow',
    'deal',
    (flow, deal, { table }) => {
      if (isLedger(table, flow.columns)) return 'cash_flow';
      if (has(deal, 'sponsor', 'stage', 'source', 'strategy')) return 'deal';
      return linesArePayments(table, flow.columns) ? 'cash_flow' : null;
    },
  ],
  // What a line is worth, or has called, is of the investment: its classes hold what they cost.
  ...(['holding', 'mark'] as const).map((other): readonly [BookKind, BookKind, Rule] => [
    other,
    'security',
    (schedule) => (has(schedule, 'value', 'paidIn', 'committed') ? other : 'security'),
  ]),
  // A list of sponsors can name whom to call at each. What the sheet is called says which it is.
  [
    'contact',
    'sponsor',
    (_, sponsor, { named }) => {
      if (named === 'contact') return 'contact';
      return named === 'sponsor' && has(sponsor, 'tier', 'geography', 'strategy')
        ? 'sponsor'
        : null;
    },
  ],
  // A look through a fund lists what the fund holds, with figures that are not ours. Either could
  // have a fund, a company, a cost and a value, and what we hold ourselves is the commoner sheet.
  [
    'fund_holding',
    'holding',
    (_, __, { named }) => (named === 'fund_holding' ? 'fund_holding' : 'holding'),
  ],
  // What we hold or look at can say beside it what was planned. Only by its name is it a case.
  ...(['holding', 'deal'] as const).map((other): readonly [BookKind, BookKind, Rule] => [
    'base_case',
    other,
    (_, __, { named }) => (named === 'base_case' ? 'base_case' : other),
  ]),
  // What is held or committed says so with a figure of its own, such as its cost or what was paid in.
  ...(['holding', 'commitment', 'fund', 'company'] as const).map(
    (other): readonly [BookKind, BookKind, Rule] => [
      'deal',
      other,
      (deal, held, { trial, table }) => {
        // A deal on a line for each vehicle is no list of deals, whatever it is taken for in the end.
        const split = splitIn(table, deal.columns);
        if (split !== null && (other === 'holding' || other === 'commitment'))
          return split.kind === other && !trial.isInPipeline(deal.columns) ? other : 'deal';
        const isHeld = has(held, ...OF_WHAT_IS_HELD);
        if (trial.isInPipeline(deal.columns) && !isHeld) return 'deal';
        // What a vehicle of ours put into each is held, and no sponsor's fund is called like one.
        const areInOurs = deal.columns.some(
          ({ field, column }) =>
            field === 'fund' && mostAre([...trial.contentsOf(column).texts], isOurs),
        );
        return other === 'holding' && areInOurs ? 'holding' : null;
      },
    ],
  ),
  ['holding', 'company', (holding) => (has(holding, ...OF_WHAT_IS_HELD) ? 'holding' : null)],
  // The date of a case is on no sheet of quarters.
  ['base_case_year', 'quarter', () => 'base_case_year'],
  [
    'fund',
    'vehicle',
    (fund, vehicle, { named, trial }) => {
      const strengthOf = ({ columns }: Try, name: string): Strength | null =>
        columns.find(({ field }) => field === name)?.strength ?? null;
      const isCalledSo = strengthOf(vehicle, 'vehicle') === 'strong';
      if (isCalledSo && strengthOf(fund, 'fund') === 'weak') return 'vehicle';
      const textsOf = (name: string): readonly string[] =>
        fund.columns.flatMap(({ field, column }) =>
          field === name ? [...trial.contentsOf(column).texts] : [],
        );
      // Named after the sponsors beside them they are not ours, whatever the sheet is called.
      const funds = textsOf('fund').filter((name) => !isOurs(name));
      if (areOfSponsors(funds, textsOf('sponsor'))) return 'fund';
      if (named === 'vehicle') return 'vehicle';
      if (has(fund, 'sponsor', 'sizeTarget', 'sizeHardCap', 'sizeFinal')) return 'fund';
      const type = vehicle.columns.find(({ field }) => field === 'vehicleType');
      if (has(fund, 'strategy'))
        return type?.strength === 'strong' && type.bears === true ? 'ask' : 'fund';
      return type?.bears === true ? 'vehicle' : 'ask';
    },
  ],
  // What a fund is worth to us, or has called of us, is on no list of the funds there are.
  [
    'fund',
    'commitment',
    (_, commitment) =>
      has(commitment, 'value', 'paidIn', 'unfunded', 'distributions') ? 'commitment' : null,
  ],
  ...(['fund', 'vehicle'] as const).map((other): readonly [BookKind, BookKind, Rule] => [
    'mark',
    other,
    (mark, listed, { table, titles }) => {
      // With more to say of each fund than its value the list is one of funds, as its headings have it.
      const isClose = Math.abs(mark.score - listed.score) < CLOSE;
      return isClose && areWorthOfFunds(table, mark.columns, listed.columns, titles)
        ? 'mark'
        : null;
    },
  ]),
  ['client', 'client_commitment', () => 'client_commitment'],
  [
    'cash_flow',
    'notice',
    (flow, notice, { named }) => {
      const of = ({ columns }: Try, key: string): ColumnUse | undefined =>
        columns.find(({ field }) => field === key);
      const [issued, due] = [of(notice, 'issueDate'), of(notice, 'dueDate')];
      if (issued !== undefined && due !== undefined) {
        // "Date" beside "Settlement date" says when the money moved, and of no notice.
        const isPaid = !/\bdue\b/.test(due.column.heading.key) && issued.strength === 'weak';
        return isPaid && named !== 'notice' ? 'cash_flow' : 'notice';
      }
      // A day on which money is due is not a day on which it moved.
      return named === 'notice' && of(flow, 'date')?.strength === 'weak' ? 'notice' : null;
    },
  ],
];

/** Settles two kinds: one of them, 'ask', or null when no rule is written for the two. */
function tellApart(a: Try, b: Try, around: Around): BookKind | 'ask' | null {
  for (const [first, second, rule] of TOLD_APART) {
    if (a.kind === first && b.kind === second) return rule(a, b, around);
    if (a.kind === second && b.kind === first) return rule(b, a, around);
  }
  return null;
}

/** What the sheet's name adds to a kind it names. */
function forItsName({ columns }: Try): number {
  const bare = columns.some(({ field, column }) => field !== null && column.heading.key === NAME);
  return bare ? NAMED_SO_ALONE : NAMED_SO;
}

/** The kinds that could be, the best first. */
function rank(tries: readonly Try[], named: BookKind | null): Try[] {
  return tries
    .filter((found) => found.possible || (found.kind === named && found.whenNamed))
    .map((found) =>
      found.kind === named ? { ...found, score: found.score + forItsName(found) } : found,
    )
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);
}

/** The facts of an investment that a list without figures can add to it. */
const DETAILS = [
  'vehicle',
  'dealType',
  'entryDate',
  'exitDate',
  'fund',
  'sponsor',
  'investmentNumber',
];

/** Whether a table lists investments with facts about them and no figure at all. */
function isDetails(holding: Try, best: Try | undefined, schedule: boolean): boolean {
  if (!has(holding, 'company', 'investmentNumber') || holding.possible) return false;
  const says = DETAILS.filter((field) => has(holding, field)).length;
  // Beside the schedule one fact of the investment is enough: a list of companies has no place for it.
  if (says < (schedule ? 1 : 2) || !has(holding, 'vehicle', 'dealType', 'entryDate')) return false;
  const isPlain = holding.columns.some(
    ({ field, strength }) => DETAILS.includes(field ?? '') && strength !== 'weak',
  );
  // What it lacks is known: the figures and their day. Neither counts against it here.
  const score = holding.score + NOT_THERE * holding.missing.length;
  if (best === undefined || score > best.score) return true;
  return schedule && isPlain && best.kind === 'company' && score === best.score;
}

/** What a table adds its figures up by, when it has no line for an investment: "vehicle". */
function addedUpBy(holding: Try, contents: ReadonlyMap<number, Contents>): string | null {
  if (has(holding, 'company', 'investmentNumber') || !has(holding, 'cost', 'paidIn', 'value'))
    return null;
  const isVintage = ({ column: { heading, index } }: ColumnUse): boolean => {
    const { filled = 0, years = 0 } = contents.get(index) ?? {};
    return /\bvintage\b/i.test(heading.text) && years > 0 && years * 2 > filled;
  };
  if (holding.columns.some(isVintage) && !has(holding, 'vehicle', 'fund')) return 'vintage';
  const by = ['vehicle', 'sponsor', 'fund', 'sector', 'geography', 'dealType'];
  const field = by.find((key) => has(holding, key));
  if (field === undefined) return null;
  // "Held for | Investments | Cost" is by the time held, whatever its first word is like.
  const use = holding.columns.find((one) => one.field === field);
  if (use !== undefined && (use.strength !== 'strong' || / for$/i.test(use.column.heading.text)))
    return `"${use.column.heading.text}"`;
  return bookField('holding', field)?.label.toLowerCase() ?? null;
}

const addsUpBy = (by: string): BookFinding =>
  say(
    'added_up',
    'note',
    `It adds the figures up by ${by}, without a line for each investment, so there is nothing to record from it.`,
  );

/** Amounts of an investment that a cut of the book adds up. */
const ADDED_UP: ReadonlySet<string> = new Set([
  'committed',
  'cost',
  'paidIn',
  'distributions',
  'value',
]);
/** Kinds with a name in every cut of the book, which are known by it alone. */
const NAMED_IN_CUTS: ReadonlySet<BookKind> = new Set<BookKind>(['vehicle', 'sponsor']);

/** Why a table is a cut of the book, when nothing fits it or it would be read for its names alone. */
function cutOf(
  table: GridTable,
  context: SheetContext,
  holding: Try,
  best: Try | undefined,
): BookFinding | null {
  const read = best?.columns.filter(({ field }) => field !== null) ?? [];
  const names = read.filter(
    ({ field, column }) =>
      IDENTITY[best?.kind ?? 'holding'].includes(field ?? '') && !listsAddedUp(table, column),
  );
  if (best !== undefined && names.length > 0 && !NAMED_IN_CUTS.has(best.kind)) return null;
  const figures = holding.columns.filter(({ field }) => field !== null && ADDED_UP.has(field));
  const columns = (uses: readonly ColumnUse[]): TableColumn[] => uses.map(({ column }) => column);
  return cutOfBook(
    table,
    columns(figures),
    best === undefined ? null : { names: columns(names), saysMore: read.length > names.length },
    context,
    context.fileName,
  );
}

/** The day the figures are of, from the headings over the ones that are read. */
function datedBy(columns: readonly ColumnUse[]): Recognition['dated'] {
  let latest: Recognition['dated'] = null;
  for (const { field, column } of columns) {
    const value = column.heading.period;
    if (field === null || value === null) continue;
    if (latest === null || value > latest.value) latest = { value, cell: column.cell };
  }
  return latest;
}

const confidenceOf = ({ missing, loose }: Try): 'sure' | 'likely' =>
  missing.length === 0 && loose.length === 0 ? 'sure' : 'likely';

/** Kinds with a company on each row and a figure of whoever holds it. */
const LISTS_OF_COMPANIES: ReadonlySet<BookKind> = new Set<BookKind>([
  'holding',
  'mark',
  'fund_holding',
]);

/** Kinds with a fund on each row and what we have in it. */
const ACCOUNTS: ReadonlySet<BookKind> = new Set<BookKind>(['statement', 'commitment', 'mark']);

/** Why a list of payments is not read: they are the bank's, no column gives their day, or none says which way they went. */
function noFlowOfOurs(
  choice: Try,
  tries: readonly Try[],
  { table, context, words }: { table: GridTable; context: SheetContext; words: readonly string[] },
): { kind: BookKind; finding: BookFinding } | null {
  const { kind, columns } = choice;
  const ofBank = movedAtBank(table, choice);
  if (ofBank !== null) return { kind, finding: ofBank };
  const way = kind === 'cash_flow' ? whichWay(columns) : null;
  if (way !== null) return { kind, finding: way };
  const flow = tries.find((found) => found.kind === 'cash_flow');
  if (flow === undefined || !isLooselyCalled(kind, columns)) return null;
  const types = wordsOfList(context, bookField('cash_flow', 'flowType')?.domain ?? '');
  const { fileName } = context;
  const finding = paidOnNoDay(table, kind, flow.columns, { names: words, types, fileName });
  return finding === null ? null : { kind: 'cash_flow', finding };
}

/** Says what a table holds and which of its columns is what. */
export function recognize(table: GridTable, context: SheetContext): Recognition {
  const trial = new Trial(table, context);
  const taken = (found: Try, change: Partial<Recognition> = {}): Recognition => ({
    kind: found.kind,
    confidence: confidenceOf(found),
    use: true,
    columns:
      context.entry === undefined
        ? withCurrencies(found.kind, table, found.columns)
        : found.columns,
    missing: found.missing,
    loose: found.loose,
    dated: datedBy(found.columns),
    finding: null,
    ...(found.notes.length === 0 ? {} : { notes: found.notes }),
    ...change,
  });
  if (context.kind !== undefined) return taken(trial.of(context.kind));

  const dates = context.dates === true;
  const tries = (dates ? DATED_KINDS : READ_KINDS).map((kind) => trial.of(kind));
  const holding = tries.find(({ kind }) => kind === 'holding');
  const whose = holding === undefined ? null : whoseFund(table, holding.columns, context);
  const called = namedKinds(table, context);
  const named =
    whose?.is === 'theirs'
      ? 'fund_holding'
      : whose?.is === 'ours' && called === 'fund_holding'
        ? 'holding'
        : called;
  // What one of our own vehicles holds is no fund of a sponsor's, whatever else the list says of it.
  const [best, ...others] = rank(
    whose?.is === 'ours' ? tries.filter(({ kind }) => kind !== 'fund_holding') : tries,
    named,
  );
  // A sponsor's fund has a place for the fees of our own vehicles, and a vehicle has none.
  const vehicle = tries.find(({ kind }) => kind === 'vehicle');
  if (best?.kind === 'fund' && vehicle?.possible === true)
    if (!others.some(({ kind }) => kind === 'vehicle')) others.push(vehicle);
  const nothing = (confidence: 'sure' | 'unsure', finding: BookFinding): Recognition => ({
    kind: null,
    confidence,
    use: false,
    columns: table.columns.map((column) => ({
      column,
      field: null,
      strength: null,
      reason: null,
    })),
    missing: [],
    loose: [],
    dated: null,
    finding,
  });
  if (isPivot(table)) return nothing('sure', leavePivot(table, context));
  // "List" beside other sheets is where they look things up, and alone in its file it is the list.
  const isList = context.only && best !== undefined && /^lists?$/i.test(table.grid.name.trim());
  const reason = isList ? null : noRecordsOf(table, context);
  if (reason !== null && (best === undefined || best.score < NAMED_SO * 3))
    return nothing('sure', say('no_records', 'note', reason));
  if (whose?.is === 'theirs' && best !== undefined) {
    if (best.kind === 'quarter') return nothing('sure', RESULTS_OF_THEIRS);
    if (LISTS_OF_COMPANIES.has(best.kind))
      return whose.finding === null
        ? taken(trial.of('fund_holding'))
        : nothing('sure', whose.finding);
  }
  if (!dates && holding !== undefined && isDetails(holding, best, context.schedule === true))
    return taken(holding, { confidence: 'likely', details: true });
  const cut = dates || holding === undefined ? null : cutOf(table, context, holding, best);
  if (cut !== null) return nothing('sure', cut);
  if (best === undefined) {
    const by = holding === undefined ? null : addedUpBy(holding, contentsOf(table));
    if (by !== null) return nothing('sure', addsUpBy(by));
    if (isAboutTheFile(table)) return nothing('sure', say('no_records', 'note', ABOUT_REASON));
    const rates = otherRates(tries.find(({ kind }) => kind === 'exchange_rate')?.columns ?? []);
    if (rates !== undefined) return nothing('sure', say('other_rates', 'warning', rates));
    return nothing(
      'unsure',
      say(
        'not_recognized',
        'warning',
        'The headings do not say what the rows are, so nothing on this sheet is read. Say what they are to have them read.',
      ),
    );
  }
  if (ACCOUNTS.has(best.kind) && has(best, 'fund') && isBesideFunds(table, context.titles))
    return nothing('sure', addsUpBy('sponsor fund'));
  const fund = tries.find(({ kind, possible }) => kind === 'fund' && possible);
  if (fund !== undefined && ACCOUNTS.has(best.kind))
    if (isSponsorsRecord(table, best.columns, context.titles)) return taken(fund);
  const { ofFunds = false, titles } = context;
  const around: Around = { table, trial, named, dates, ofFunds, titles };
  let choice = best;
  // Whose the companies are comes before what is said of them.
  const unlessOpen = (found: Try): Recognition | null =>
    whose?.is === 'open' && LISTS_OF_COMPANIES.has(found.kind)
      ? taken(found, { confidence: 'unsure', use: false, finding: askWhoseFund(whose, found.kind) })
      : null;
  for (const other of others) {
    const told = tellApart(choice, other, around);
    if (told === null && choice.score - other.score >= CLOSE) continue;
    if (told === null || told === 'ask') {
      const open = unlessOpen(choice);
      if (open !== null) return open;
      return taken(choice, {
        confidence: 'unsure',
        use: false,
        or: other.kind,
        finding: say(
          'which_kind',
          'warning',
          `The rows could be ${manyOf(choice.kind)} or ${manyOf(other.kind)}, and nothing on the sheet settles which. Say what they are to have them read. If they are neither, leave the sheet out.`,
        ),
      });
    }
    // A rule outweighs the headings, so what it chose stands against the rest with the better score.
    if (told === other.kind) choice = { ...other, score: Math.max(choice.score, other.score) };
  }
  const words = [...context.titles, table.grid.name, ...(context.only ? [context.fileName] : [])];
  const none = noFlowOfOurs(choice, tries, { table, context, words });
  if (none !== null)
    return taken(choice, {
      kind: none.kind,
      confidence: 'sure',
      use: false,
      finding: none.finding,
    });
  if (choice.kind === 'contact' && !has(choice, 'email'))
    return taken(choice, {
      confidence: 'sure',
      use: false,
      finding: say(
        'no_email',
        'warning',
        'It lists people without their email addresses, and a contact needs one. Add a column with them to have this sheet read.',
      ),
    });
  const stake = ACCOUNTS.has(choice.kind)
    ? stakeOfFund(table, choice.columns, context.fileName)
    : null;
  if (stake !== null) return nothing('sure', stake);
  const where =
    choice.kind === 'client_commitment' ? overVehicles(table, choice.columns, context) : null;
  if (where !== null) {
    const clients = trial.of('client');
    leaveTotals(clients.columns, choice.columns, where);
    return taken(clients);
  }
  const split =
    choice.kind === 'client_commitment' ? splitOf(table, choice.columns, context) : null;
  if (split !== null) {
    const ahead = notClosed(context.titles, context.today);
    if (ahead !== null) return nothing('sure', ahead);
    const parts = trial.of(split);
    if (split === 'holding') takePartsOfOne(table, parts.columns);
    return taken(parts);
  }
  const parts = choice.kind === 'deal' ? splitIn(table, choice.columns) : null;
  if (parts !== null)
    return trial.isInPipeline(choice.columns)
      ? nothing('sure', splitAhead())
      : taken(trial.of(parts.kind));
  return unlessOpen(choice) ?? taken(choice);
}
