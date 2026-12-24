import type { BookFinding, BookKind } from '@pb/contracts';
import { columnWords } from './columns.js';
import { contentsOf, isCompanyLike, isFundLike, isNumbered, isOurs, mostAre } from './contents.js';
import { areCounted, isHowMany } from './cuts.js';
import { fieldsOfHeading, headingKey, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { lineOver } from './line-over.js';
import { pairInside } from './labels.js';
import { houseOf, isOneHouse } from './names.js';
import type { FileNames } from './names.js';
import type { ColumnUse } from './recognize.js';
import { isTotalName } from './rows.js';
import { listed, say, upper } from './say.js';
import { factsAround } from './sheet-facts.js';
import type { Fact } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * Whose investments the companies of a list are (decision 0041, D51). A look through a sponsor's
 * fund, its schedule of investments and its track record have the headings of our own schedule, and
 * the figures of the whole fund. So a name that has the form of a fund and of no vehicle of ours is
 * looked into: the file says that the fund is a sponsor's, or that it is ours, or it is asked.
 */

/** Words that say the companies are inside the funds of sponsors. */
const INSIDE_FUNDS: readonly RegExp[] = [
  /\bunderlying (?:portfolio )?(?:company|companies|holdings?|investments?|assets?|positions?|portfolios?|exposures?)\b/i,
  /\b(?:look|see)[- ]?through\b/i,
  /\bfunds? (?:that )?we(?:'re| are)? (?:in|invested in|invest in|committed to)\b/i,
  /\b(?:inside|within) (?:the |our |each |all )?(?:sponsors?'? |managers?'? )?funds?\b/i,
];
/** Words that say the figures are the whole of a fund's, whoever is in it. */
const OF_THE_WHOLE: readonly RegExp[] = [
  /\b(?:whole|entire|full) fund\b/i,
  /\b100 ?% (?:of (?:the |each |all )?(?:underlying )?funds?|basis)\b/i,
  /\bat 100 ?%/i,
  /\bfund[- ]level\b/i,
];
/** Words that call them ours. */
const CALLED_OURS =
  /\bour (?:own )?(?:co-?\s?invest(?:ments?)?|investments?|holdings?|positions?|portfolio|book|share|stakes?|exposure)\b/i;
/** Words over a list of what was sold. */
const SOLD =
  /\b(?:exits?|exited|sold|sales|disposals?|divestments?|realizations?|realisations?)\b/i;
/** Our own vehicle that is in the funds of others, so that companies under its name can be theirs. */
const FUND_OF_FUNDS = /\b(?:fund of funds|fofs?|primar(?:y|ies))\b/i;
/** Over what only our own list says of an investment: how we value it, and on which day we did. */
const OF_OUR_MARKS =
  /^(?:valuation|valued|(?:valuation )?(?:method|methodology|technique|approach|basis))\b/i;
/** Over the names of those a loan was made to. */
const OF_LOANS = new Set(['borrower', 'borrower name', 'obligor'].map(headingKey));

const quoted = (names: readonly string[]): string => listed(names.map((name) => `"${name}"`));
const NAMES_SHOWN = 2;

export type WhoseFund =
  /** They are ours: a column headed "Vehicle" says of each who holds it. */
  | { is: 'ours' }
  /** A sponsor's fund holds them, with the reason where nothing of it is recorded. */
  | { is: 'theirs'; finding: BookFinding | null }
  /** Only a person can tell. */
  | OpenFund;
interface OpenFund {
  is: 'open';
  /** What the sheet says, and how many funds it names. */
  says: string;
  count: number;
  cell: string | null;
  /** The column of the funds where the figures beside them are said to be ours: "Our cost". */
  beside: string | null;
}

/** The names that stand alone over groups of rows. */
function namesOver({ grid, header, end }: GridTable, column: number): string[] {
  const names: string[] = [];
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const text = cells[column]?.text ?? '';
    const isAlone = cells.filter(({ kind }) => kind !== 'empty').length === 1;
    if (isAlone && text !== '' && !isTotalName(text)) names.push(lineOver(text).name);
  }
  return names;
}

/** Whether the label of a name says that it is a vehicle of ours: "Vehicle: Sample Fund II". */
function isLabelledOurs({ value, from }: Fact, titles: readonly string[]): boolean {
  const inOneCell = titles.map(pairInside).find((pair) => pair?.value.includes(value) === true);
  const label = /beside "([^"]*)"/.exec(from)?.[1] ?? inOneCell?.label;
  if (label === undefined) return false;
  const [first] = fieldsOfHeading('holding', readHeading(label));
  return first?.field === 'vehicle' && first.strength === 'strong';
}

/** How many houses some names are of. */
function housesOf(names: Iterable<string>): string[] {
  const houses: string[] = [];
  for (const name of names) {
    const own = houseOf(name);
    if (!houses.some((house) => isOneHouse(house, own))) houses.push(own);
  }
  return houses;
}

/** Whether some funds have the name of a sponsor that stands beside them. */
export const areOfSponsors = (funds: Iterable<string>, sponsors: Iterable<string>): boolean => {
  const houses = housesOf(sponsors);
  return mostAre(funds, (fund) => houses.some((house) => isOneHouse(house, houseOf(fund))));
};

/** The question whose fund it is, for a list that would be read as `kind` if it is ours. */
export function askWhoseFund({ says, count, cell, beside }: OpenFund, kind: BookKind): BookFinding {
  const own = kind === 'fund_holding' ? 'holding' : kind;
  const holds = `say that the sheet holds "${BOOK_KIND_SPECS[own].plural}"`;
  const [which, ours, theirs] =
    count === 1
      ? ["that is a vehicle of ours or a sponsor's fund", 'it is ours', "it is a sponsor's fund"]
      : [
          "those are vehicles of ours or sponsors' funds",
          'they are ours',
          "they are sponsors' funds",
        ];
  const answers =
    beside === null
      ? `If ${ours}, ${holds}. If ${theirs}, say "${BOOK_KIND_SPECS.fund_holding.plural}", which keeps the figures as those of the whole fund.`
      : `${upper(holds)}, and if ${theirs}, choose "${bookField(own, 'fund')?.label ?? ''}" for ${beside}.`;
  const message = `${says}, and nothing says whether ${which}, so nothing on this sheet is read. ${answers}`;
  return say('which_kind', 'warning', message, null, cell);
}

/** Why the results of the companies in a sponsor's fund are not recorded. */
export const RESULTS_OF_THEIRS: BookFinding = say(
  'held_by_funds',
  'warning',
  `It gives the results of companies that sponsors' funds hold, and the portal keeps those of our own investments, so nothing on it is read. If we hold them ourselves, say that the sheet holds "${BOOK_KIND_SPECS.quarter.plural}".`,
);

/** What a page says of a fund and of no list of ours: its fee, its carried interest, how long it runs. */
const TERMS = [
  'managementFee',
  'carriedInterest',
  'preferredReturn',
  'investmentPeriodEnd',
  'termEnd',
];
function givesTerms(table: GridTable, fileName: string): boolean {
  const { labelled } = factsAround(table, 'fund', fileName);
  return TERMS.filter((term) => labelled.has(term)).length >= 2;
}

/** Whether a label says what we have promised a fund: "Our commitment", "Unfunded". */
export const isCommitment = (heading: Heading): boolean =>
  fieldsOfHeading('commitment', heading).some(
    ({ field, strength }) =>
      strength === 'strong' && (field === 'committed' || field === 'unfunded'),
  );

/** What is known of the file around the table. */
export interface AroundTheList {
  titles: readonly string[];
  fileName: string;
  /** What the other sheets call their names; not known before they have been read. */
  known?: FileNames | undefined;
}

/**
 * Whose the companies of a list are, or null when nothing speaks against that they are ours. `uses`
 * says what each column is when the list is read as our own.
 */
export function whoseFund(
  table: GridTable,
  uses: readonly ColumnUse[],
  { titles, fileName, known }: AroundTheList,
): WhoseFund | null {
  const contents = contentsOf(table);
  const countsFunds = ({ heading, index }: TableColumn): boolean => {
    const cells = contents.get(index);
    if (cells === undefined) return false;
    return areCounted(cells) || (/\bfunds?\b/i.test(heading.text) && isHowMany(heading, cells));
  };
  const at = (field: string): ColumnUse | undefined => uses.find((use) => use.field === field);
  const textsOf = (use: ColumnUse | undefined): string[] =>
    use === undefined
      ? []
      : [...(contents.get(use.column.index)?.texts ?? [])].filter((text) => !isTotalName(text));
  const company = at('company');
  const [vehicle, fund] = [at('vehicle'), at('fund')];
  if (company === undefined || (vehicle !== undefined && fund !== undefined)) return null;
  const isSure = ({ strength }: ColumnUse): boolean =>
    strength === 'strong' || strength === 'given';
  // What a fund of funds is in has companies under it that are the funds' and not ours.
  if (vehicle !== undefined && isSure(vehicle)) {
    const holders = textsOf(vehicle);
    const isInFunds = holders.some((name) => FUND_OF_FUNDS.test(name));
    return holders.every(isOurs) && !isInFunds ? { is: 'ours' } : null;
  }

  const isVehicle = (name: string): boolean => isOurs(name) || known?.has('vehicle', name) === true;
  // "Co-investments alongside our funds" has a word of our vehicles and is the name of none.
  const isNamedOurs = (name: string): boolean =>
    isVehicle(name) && (houseOf(name) !== '' || isNumbered(name));
  const said = [...titles, table.grid.name];
  const isSaid = (words: readonly RegExp[]): boolean =>
    said.some((text) => words.some((word) => word.test(text)));
  const theirs = (): WhoseFund =>
    at('value') === undefined && said.some((text) => SOLD.test(text))
      ? {
          is: 'theirs',
          finding: say(
            'sold_by_funds',
            'note',
            "It lists what sponsors' funds have sold. The portal keeps what such a fund holds and what we sold ourselves, so there is nothing to record from it.",
          ),
        }
      : { is: 'theirs', finding: null };

  const facts = factsAround(table, 'holding', fileName);
  const labelled = facts.labelled.get('vehicle') ?? facts.labelled.get('fund');
  const over: Fact[] = [...(labelled === undefined ? [] : [labelled]), ...facts.names];
  const isOverOurs = over.some(({ value }) => isNamedOurs(value));

  // Who holds each of them, by a column or by the lines over groups of rows.
  const holder = vehicle ?? fund;
  const named = holder === undefined ? namesOver(table, company.column.index) : textsOf(holder);
  if (named.some(isVehicle)) return null;
  if (mostAre(named, isFundLike)) {
    if (isSaid(INSIDE_FUNDS) || isSaid(OF_THE_WHOLE)) return theirs();
    const isBesideSponsor = areOfSponsors(named, textsOf(at('sponsor')));
    const isKnown = known !== undefined && mostAre(named, (name) => known.has('fund', name));
    if (isOverOurs || (fund !== undefined && isSure(fund))) return null;
    if (table.columns.some(({ heading }) => OF_OUR_MARKS.test(heading.text))) return null;
    if (housesOf(named).length < 2 && !isBesideSponsor && !isKnown) return null;
    const shown = quoted([...new Set(named)].slice(0, NAMES_SHOWN));
    const { column } = holder ?? company;
    const isInColumn = holder !== undefined && column.isMadeUp !== true;
    const where = isInColumn
      ? `Column ${column.letter}, "${column.heading.text}", names`
      : holder === undefined
        ? 'The headings over the rows name'
        : 'The names over the columns are';
    const { cell } = column;
    const isOurFigure = uses.some(
      ({ field, column: { heading } }) =>
        (field === 'cost' || field === 'value') && /^our\b/i.test(heading.text),
    );
    const beside = isOurFigure && isInColumn ? `column ${column.letter}` : null;
    return { is: 'open', says: `${where} ${shown}`, count: new Set(named).size, cell, beside };
  }
  if (holder !== undefined) return null;
  if (isSaid(INSIDE_FUNDS) && table.columns.some(countsFunds))
    return {
      is: 'theirs',
      finding: say(
        'added_up',
        'note',
        'It adds up what several funds hold of each company, without a line for each fund, so there is nothing to record from it.',
      ),
    };

  // One name over them all. The page of a fund has its terms on it, and beside them our part of it.
  const isOfAFund = facts.names.some(
    ({ value }) => isFundLike(value) && houseOf(value) !== '' && !isVehicle(value),
  );
  if (isOfAFund && givesTerms(table, fileName)) return theirs();
  // "Our vehicle" and "Our commitment" under the name of a fund are of our account with it.
  if (labelled !== undefined && isLabelledOurs(labelled, titles))
    return isOfAFund && titles.some((text) => isCommitment(readHeading(text))) ? theirs() : null;
  if (isOverOurs) {
    const isInFunds = over.some(({ value }) => FUND_OF_FUNDS.test(value));
    return isInFunds && isSaid(INSIDE_FUNDS) ? theirs() : null;
  }
  const isOfLoans = OF_LOANS.has(company.column.heading.key);
  const name = over.find(({ value }) => isFundLike(value) || (isOfLoans && isNumbered(value)));
  if (name === undefined) return null;
  if (isSaid(INSIDE_FUNDS)) return theirs();
  // "Fund II" alone is what a firm calls its own: a sponsor's fund goes by the sponsor's name.
  if (houseOf(name.value) === '') return null;
  if (known?.hasHouse('vehicle', name.value) === true) return null;
  if (known?.has('fund', name.value) === true) return theirs();
  const sponsors = [
    ...textsOf(at('sponsor')),
    ...[facts.labelled.get('sponsor')].flatMap((fact) => fact?.value ?? []),
  ];
  const isOfOthers = sponsors.length > 0 && !areOfSponsors([name.value], sponsors);
  const isCommitted = ['committed', 'unfunded', 'investmentNumber'].some((field) => at(field));
  if (isOfOthers || (isCommitted && !isOfLoans) || said.some((text) => CALLED_OURS.test(text)))
    return null;
  const cell = /\b[A-Z]{1,3}\d+\b/.exec(name.from)?.[0] ?? null;
  const says = `${upper(name.from)} says "${name.value}"`;
  return { is: 'open', says, count: 1, cell, beside: null };
}

/** Over a figure that a company has and a fund does not: "EV / EBITDA used", "Revenue". */
const OF_A_COMPANY =
  /\bebitda\b|\b(?:ev|tev|enterprise value)\b|\b(?:revenues?|turnover|net debt)\b/i;
/**
 * Why values by date under the name of a sponsor's fund are not read where a figure of a company
 * stands beside them: they are what the whole stake of that fund in the company is worth.
 */
export function stakeOfFund(
  table: GridTable,
  uses: readonly ColumnUse[],
  fileName: string,
): BookFinding | null {
  const figure = table.columns.find(({ heading }) => OF_A_COMPANY.test(heading.text));
  if (figure === undefined || uses.some(({ field }) => field === 'company' || field === 'fund'))
    return null;
  const { names, labelled } = factsAround(table, 'mark', fileName);
  const [name] = names;
  if (name === undefined || labelled.has('company')) return null;
  if (!isFundLike(name.value) || isOurs(name.value)) return null;
  if (names.some(({ value }) => isCompanyLike(value))) return null;
  return say(
    'held_by_funds',
    'warning',
    `${upper(columnWords(figure))} is a figure of a company, and ${name.from} names ${name.value}, so these are the values of the whole stake which that fund has in one, and nothing on it is read. If they are ours, say that the sheet holds "${BOOK_KIND_SPECS.mark.plural}" and name the company.`,
    null,
    figure.cell,
  );
}

/** Fields that only an account of ours in a fund gives. */
const OF_OUR_ACCOUNT: ReadonlySet<string> = new Set([
  'committed',
  'paidIn',
  'distributions',
  'unfunded',
  'opening',
  'contributionsInPeriod',
  'distributionsInPeriod',
  'feesInPeriod',
  'gainInPeriod',
  'vehicle',
  'client',
]);
/**
 * Whether a list of funds is what a sponsor says of them as a whole: how many deals each made, how
 * much it invested and what that is worth, before the costs of the fund. `uses` says what each
 * column is when the rows are read as our accounts with the funds, of which such a list has nothing.
 */
export function isSponsorsRecord(
  table: GridTable,
  uses: readonly ColumnUse[],
  titles: readonly string[],
): boolean {
  if (!uses.some(({ field }) => field === 'fund')) return false;
  const isRecord = [...titles, table.grid.name].some((text) => /\btrack record\b/i.test(text));
  const isGross = table.columns.some(({ heading }) =>
    /\bgross (?:moic|irr|multiple|tvpi|return)/i.test(heading.text),
  );
  const isOurs = ({ field, strength }: ColumnUse): boolean =>
    field !== null &&
    (OF_OUR_ACCOUNT.has(field) ||
      // A track record gives its returns before costs, and its "NAV" is that of the whole fund.
      (field === 'value' &&
        (strength === 'given' || (strength === 'strong' && !(isRecord && isGross)))));
  if (uses.some(isOurs)) return false;
  const contents = contentsOf(table);
  const isCounted = table.columns.some(
    ({ heading, index }) =>
      !/^(?:#|no)/i.test(heading.text) && isHowMany(heading, contents.get(index)),
  );
  return isRecord || (isGross && isCounted);
}
