import type { BookKind, BookParty } from '@pb/contracts';

/*
 * The one list of what the team can record and which facts each kind holds (decision 0041). The
 * file reader maps headings onto these fields, the staging checks and writes them, and the forms
 * draw them, so a field is described here and nowhere else (CLAUDE.md rule 7). The words a
 * heading may use for a field are in headings.ts; what a value may look like is in values.ts.
 *
 * Values travel as canonical text by field key: an amount as '1234.50', a share as a decimal
 * ('0.125' is 12.5%), a date as '2026-09-30', a coded value as its code ('sector.software'), and
 * null where the source gives nothing. A gap is never a zero (CLAUDE.md rule 10).
 */

export type BookFieldType =
  /** Free text. */
  | 'text'
  /** The name of a record, kept as written and compared without case, accents and punctuation. */
  | 'name'
  /** Money that cannot be negative. */
  | 'amount'
  /** Money that may be negative. */
  | 'signed'
  /** A share or a rate, kept as a decimal. */
  | 'percent'
  /** 1.8x, kept as '1.8'. */
  | 'multiple'
  | 'count'
  | 'year'
  | 'date'
  /** The last day of a calendar quarter. */
  | 'quarter_end'
  /** A three-letter currency code. */
  | 'currency'
  /** A country's two-letter code. */
  | 'country'
  | 'flag'
  /** One value of a list in core.taxonomy_term. */
  | 'term'
  | 'email';

export interface BookField {
  key: string;
  /** The words a form and a finding use. */
  label: string;
  type: BookFieldType;
  /** The row cannot be taken in without it. */
  required?: true;
  /** The list a 'term' field takes its values from (core.taxonomy_term.domain). */
  domain?: string;
  /** The record a 'name' field names. */
  party?: BookParty;
  /** One line under the field in a form, when the label is not enough. */
  help?: string;
}

export interface BookKindSpec {
  kind: BookKind;
  /** "Holding", as a form's title says it. */
  label: string;
  /** "Holdings", as a list's title says it. */
  plural: string;
  /** What one row says, in one sentence. */
  says: string;
  /** True when a row carries a number a client could see (CLAUDE.md rules 5 and 6). */
  figures: boolean;
  /** At least one field of each group must be given, beyond the required ones. */
  oneOf?: readonly (readonly string[])[];
  fields: readonly BookField[];
}

const vehicle: BookField = {
  key: 'vehicle',
  label: 'Vehicle',
  type: 'name',
  party: 'vehicle',
  help: 'Our fund or account that holds it.',
};
const sponsor: BookField = {
  key: 'sponsor',
  label: 'Sponsor',
  type: 'name',
  party: 'sponsor',
  help: 'The manager (GP) behind it.',
};
const fund: BookField = {
  key: 'fund',
  label: 'Sponsor fund',
  type: 'name',
  party: 'fund',
  help: "The manager's fund.",
};
const company: BookField = { key: 'company', label: 'Company', type: 'name', party: 'company' };
const client: BookField = { key: 'client', label: 'Client', type: 'name', party: 'client' };
const investmentNumber: BookField = {
  key: 'investmentNumber',
  label: 'Investment number',
  type: 'text',
  help: 'Your own number or code for it. One is given when you have none.',
};
const currency: BookField = { key: 'currency', label: 'Currency', type: 'currency' };
const note: BookField = { key: 'note', label: 'Note', type: 'text' };
const investmentPeriodEnd: BookField = {
  key: 'investmentPeriodEnd',
  label: 'Investment period end',
  type: 'date',
  help: 'The last day it can make new investments.',
};
const termEnd: BookField = {
  key: 'termEnd',
  label: 'Term end',
  type: 'date',
  help: 'The day it ends, without extensions.',
};

const need = (field: BookField): BookField => ({ ...field, required: true });
const as = (field: BookField, change: Partial<BookField>): BookField => ({ ...field, ...change });

export const BOOK_KIND_SPECS: Readonly<Record<BookKind, BookKindSpec>> = {
  holding: {
    kind: 'holding',
    label: 'Holding',
    plural: 'Holdings',
    says: 'What one of our investments cost, paid back and is worth at a date.',
    figures: true,
    fields: [
      investmentNumber,
      need(company),
      need(vehicle),
      sponsor,
      fund,
      { key: 'dealType', label: 'Deal type', type: 'term', domain: 'deal_type' },
      { key: 'entryDate', label: 'Investment date', type: 'date' },
      {
        key: 'exitDate',
        label: 'Exit date',
        type: 'date',
        help: 'The day it was sold. Give what is still owed for it as a value on that day or later.',
      },
      { key: 'sector', label: 'Sector', type: 'term', domain: 'sector' },
      { key: 'geography', label: 'Geography', type: 'term', domain: 'geography' },
      currency,
      need({ key: 'asOf', label: 'As of', type: 'date' }),
      { key: 'committed', label: 'Commitment', type: 'amount' },
      {
        key: 'cost',
        label: 'Cost',
        type: 'amount',
        help: 'What is still invested at the date, at cost.',
      },
      {
        key: 'paidIn',
        label: 'Paid in to date',
        type: 'amount',
        help: 'Everything paid in since the start.',
      },
      { key: 'distributions', label: 'Distributions to date', type: 'amount' },
      { key: 'unfunded', label: 'Unfunded', type: 'amount' },
      { key: 'value', label: 'Value', type: 'signed', help: 'Fair value at the date.' },
      { key: 'ownership', label: 'Ownership', type: 'percent' },
      { key: 'statedMultiple', label: 'Stated multiple', type: 'multiple' },
      { key: 'statedIrr', label: 'Stated IRR', type: 'percent' },
      note,
    ],
    oneOf: [['cost', 'paidIn', 'value', 'committed']],
  },
  commitment: {
    kind: 'commitment',
    label: 'Fund commitment',
    plural: 'Fund commitments',
    says: "What one of our vehicles committed to a sponsor's fund and, when given, how it stands at a date.",
    figures: true,
    fields: [
      need(vehicle),
      need(fund),
      sponsor,
      as(client, { help: 'Only when the commitment belongs to one client.' }),
      need({ key: 'committed', label: 'Commitment', type: 'amount' }),
      currency,
      { key: 'commitmentDate', label: 'Commitment date', type: 'date' },
      { key: 'vintage', label: 'Vintage', type: 'year' },
      { key: 'strategy', label: 'Strategy', type: 'term', domain: 'strategy' },
      { key: 'asOf', label: 'As of', type: 'date' },
      { key: 'paidIn', label: 'Paid in to date', type: 'amount' },
      { key: 'distributions', label: 'Distributions to date', type: 'amount' },
      { key: 'recallable', label: 'Recallable distributions to date', type: 'amount' },
      { key: 'unfunded', label: 'Unfunded', type: 'amount' },
      { key: 'value', label: 'Value', type: 'signed', help: 'Our capital account at the date.' },
      { key: 'statedMultiple', label: 'Stated multiple', type: 'multiple' },
      { key: 'statedIrr', label: 'Stated IRR', type: 'percent' },
      note,
    ],
  },
  cash_flow: {
    kind: 'cash_flow',
    label: 'Cash flow',
    plural: 'Cash flows',
    says: 'Money that moved between one of our vehicles and an investment or a fund on a day.',
    figures: true,
    fields: [
      need({ key: 'date', label: 'Date', type: 'date' }),
      investmentNumber,
      company,
      fund,
      vehicle,
      client,
      {
        key: 'flowType',
        label: 'Type',
        type: 'term',
        domain: 'flow_type',
        help: 'Needed when one column holds every amount.',
      },
      {
        key: 'amount',
        label: 'Amount',
        type: 'signed',
        help: 'With a type, the sign is not needed. Without one, money out is negative.',
      },
      { key: 'contribution', label: 'Contribution', type: 'signed' },
      { key: 'distribution', label: 'Distribution', type: 'signed' },
      { key: 'recallable', label: 'Recallable distribution', type: 'signed' },
      { key: 'fee', label: 'Fee', type: 'signed' },
      { key: 'expense', label: 'Expense', type: 'signed' },
      currency,
      note,
    ],
    oneOf: [
      ['investmentNumber', 'company', 'fund'],
      ['amount', 'contribution', 'distribution', 'recallable', 'fee', 'expense'],
    ],
  },
  quarter: {
    kind: 'quarter',
    label: 'Company quarter',
    plural: 'Company quarters',
    says: "A company's own figures for one quarter.",
    figures: true,
    fields: [
      investmentNumber,
      company,
      as(vehicle, { help: 'Leave it out to record the quarter for every vehicle that holds it.' }),
      need({ key: 'periodEnd', label: 'Quarter end', type: 'quarter_end' }),
      { key: 'revenueLtm', label: 'Revenue, last twelve months', type: 'amount' },
      { key: 'ebitdaLtm', label: 'EBITDA, last twelve months', type: 'signed' },
      { key: 'ev', label: 'Enterprise value', type: 'amount' },
      { key: 'netDebt', label: 'Net debt', type: 'signed' },
      { key: 'cash', label: 'Cash', type: 'amount' },
      { key: 'totalEquity', label: 'Total equity value', type: 'signed' },
      currency,
      { key: 'commentary', label: 'Commentary', type: 'text' },
      {
        key: 'atEntry',
        label: 'At entry',
        type: 'flag',
        help: 'Yes for the one quarter the investment is measured from.',
      },
    ],
    oneOf: [
      ['investmentNumber', 'company'],
      ['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt', 'cash', 'totalEquity', 'commentary'],
    ],
  },
  mark: {
    kind: 'mark',
    label: 'Value',
    plural: 'Values',
    says: 'What an investment or a fund holding is worth at a date.',
    figures: true,
    fields: [
      investmentNumber,
      company,
      fund,
      vehicle,
      need({ key: 'asOf', label: 'As of', type: 'date' }),
      need({ key: 'value', label: 'Value', type: 'signed' }),
      currency,
      { key: 'method', label: 'Method', type: 'term', domain: 'valuation_method' },
      note,
    ],
    oneOf: [['investmentNumber', 'company', 'fund']],
  },
  statement: {
    kind: 'statement',
    label: 'Capital account statement',
    plural: 'Capital account statements',
    says: "What a fund's administrator states about our account for a period (a PCAP).",
    figures: true,
    fields: [
      investmentNumber,
      fund,
      company,
      vehicle,
      client,
      need({ key: 'asOf', label: 'Period end', type: 'date' }),
      { key: 'periodStart', label: 'Period start', type: 'date' },
      currency,
      { key: 'opening', label: 'Opening balance', type: 'signed' },
      { key: 'contributionsInPeriod', label: 'Contributions in the period', type: 'signed' },
      { key: 'distributionsInPeriod', label: 'Distributions in the period', type: 'signed' },
      { key: 'feesInPeriod', label: 'Fees and expenses in the period', type: 'signed' },
      { key: 'gainInPeriod', label: 'Net gain or loss in the period', type: 'signed' },
      { key: 'value', label: 'Closing balance', type: 'signed' },
      { key: 'committed', label: 'Commitment', type: 'amount' },
      { key: 'paidIn', label: 'Contributions to date', type: 'amount' },
      { key: 'distributions', label: 'Distributions to date', type: 'amount' },
      { key: 'recallable', label: 'Recallable distributions to date', type: 'amount' },
      { key: 'unfunded', label: 'Unfunded', type: 'amount' },
      { key: 'statedMultiple', label: 'Stated multiple', type: 'multiple' },
      { key: 'statedIrr', label: 'Stated IRR', type: 'percent' },
      note,
    ],
    oneOf: [
      ['investmentNumber', 'fund', 'company'],
      ['value', 'paidIn', 'distributions', 'unfunded', 'opening'],
    ],
  },
  notice: {
    kind: 'notice',
    label: 'Capital notice',
    plural: 'Capital notices',
    says: 'A capital call or a distribution a sponsor gave notice of.',
    figures: true,
    fields: [
      need({ key: 'noticeType', label: 'Type', type: 'term', domain: 'notice_type' }),
      investmentNumber,
      fund,
      company,
      need(vehicle),
      need({ key: 'issueDate', label: 'Notice date', type: 'date' }),
      need({ key: 'dueDate', label: 'Due date', type: 'date' }),
      need({ key: 'amount', label: 'Amount', type: 'amount' }),
      currency,
      note,
    ],
    oneOf: [['investmentNumber', 'fund', 'company']],
  },
  vehicle: {
    kind: 'vehicle',
    label: 'Vehicle',
    plural: 'Vehicles',
    says: 'One of our own funds or accounts.',
    figures: false,
    fields: [
      need({ key: 'vehicle', label: 'Name', type: 'name', party: 'vehicle' }),
      { key: 'vehicleType', label: 'Type', type: 'term', domain: 'vehicle_type' },
      { key: 'vintage', label: 'Vintage', type: 'year' },
      currency,
      { key: 'finalCloseDate', label: 'Final close', type: 'date' },
      investmentPeriodEnd,
      termEnd,
    ],
  },
  sponsor: {
    kind: 'sponsor',
    label: 'Sponsor',
    plural: 'Sponsors',
    says: 'A private equity manager we invest with.',
    figures: false,
    fields: [
      need({ key: 'sponsor', label: 'Name', type: 'name', party: 'sponsor' }),
      { key: 'tier', label: 'Tier', type: 'term', domain: 'sponsor_tier' },
      { key: 'geography', label: 'Headquarters region', type: 'term', domain: 'geography' },
      { key: 'description', label: 'Description', type: 'text' },
    ],
  },
  fund: {
    kind: 'fund',
    label: 'Sponsor fund',
    plural: 'Sponsor funds',
    says: "One of a sponsor's funds.",
    figures: false,
    fields: [
      need({ key: 'fund', label: 'Name', type: 'name', party: 'fund' }),
      need(sponsor),
      { key: 'vintage', label: 'Vintage', type: 'year' },
      { key: 'strategy', label: 'Strategy', type: 'term', domain: 'strategy' },
      { key: 'sizeTarget', label: 'Target size', type: 'amount' },
      { key: 'sizeHardCap', label: 'Hard cap', type: 'amount' },
      { key: 'sizeFinal', label: 'Final size', type: 'amount' },
      currency,
      {
        key: 'managementFee',
        label: 'Management fee',
        type: 'percent',
        help: "Each year, as the fund's documents state it.",
      },
      {
        key: 'carriedInterest',
        label: 'Carried interest',
        type: 'percent',
        help: "The manager's share of the profit.",
      },
      {
        key: 'preferredReturn',
        label: 'Preferred return',
        type: 'percent',
        help: 'What investors earn each year before the manager shares in the profit.',
      },
      investmentPeriodEnd,
      termEnd,
    ],
  },
  company: {
    kind: 'company',
    label: 'Company',
    plural: 'Companies',
    says: 'A company we hold, directly or through a fund.',
    figures: false,
    fields: [
      need({ key: 'company', label: 'Name', type: 'name', party: 'company' }),
      { key: 'sector', label: 'Sector', type: 'term', domain: 'sector' },
      { key: 'geography', label: 'Geography', type: 'term', domain: 'geography' },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'alsoKnownAs', label: 'Also known as', type: 'text', help: 'Another name files use.' },
      {
        key: 'headOfficeCity',
        label: 'Head office city',
        type: 'text',
        help: 'Its city on the map. Where a country has two of the name, add the region: Columbus, Ohio.',
      },
      { key: 'headOfficeCountry', label: 'Head office country', type: 'country' },
    ],
  },
  client: {
    kind: 'client',
    label: 'Client',
    plural: 'Clients',
    says: 'An investor in our vehicles.',
    figures: false,
    fields: [need({ key: 'client', label: 'Name', type: 'name', party: 'client' })],
  },
  client_commitment: {
    kind: 'client_commitment',
    label: 'Client commitment',
    plural: 'Client commitments',
    says: 'What a client committed to one of our vehicles.',
    figures: true,
    fields: [
      need(client),
      need(vehicle),
      need({ key: 'committed', label: 'Commitment', type: 'amount' }),
      currency,
      { key: 'commitmentDate', label: 'Commitment date', type: 'date' },
      { key: 'closingNumber', label: 'Closing', type: 'count' },
      {
        key: 'ownership',
        label: 'Share of the vehicle',
        type: 'percent',
        help: "Leave it out until the vehicle's final close.",
      },
    ],
  },
  contact: {
    kind: 'contact',
    label: 'Contact',
    plural: 'Contacts',
    says: 'A person at a sponsor.',
    figures: false,
    fields: [
      need({ key: 'fullName', label: 'Name', type: 'text' }),
      need(sponsor),
      need({ key: 'email', label: 'Email', type: 'email' }),
      { key: 'title', label: 'Title', type: 'text' },
    ],
  },
  deal: {
    kind: 'deal',
    label: 'Deal',
    plural: 'Deals',
    says: 'An opportunity in the pipeline.',
    figures: false,
    fields: [
      need({ key: 'name', label: 'Deal name', type: 'text' }),
      as(company, { party: 'company' }),
      need(sponsor),
      fund,
      { key: 'dealType', label: 'Deal type', type: 'term', domain: 'deal_type' },
      { key: 'sector', label: 'Sector', type: 'term', domain: 'sector' },
      { key: 'geography', label: 'Geography', type: 'term', domain: 'geography' },
      { key: 'receivedDate', label: 'Date received', type: 'date' },
      { key: 'targetCommitment', label: 'Target commitment', type: 'amount' },
      currency,
      { key: 'source', label: 'Source', type: 'text' },
      {
        key: 'stage',
        label: 'Stage',
        type: 'term',
        domain: 'deal_stage',
        help: 'Where the deal stands when it is brought in. From there it moves in the pipeline.',
      },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        help: 'Kept with that stage. For a deal that was passed, say why.',
      },
    ],
  },
  fund_holding: {
    kind: 'fund_holding',
    label: 'Fund holding',
    plural: 'Fund holdings',
    says: "A company a sponsor's fund holds.",
    figures: true,
    fields: [
      need(fund),
      need(company),
      sponsor,
      { key: 'sector', label: 'Sector', type: 'term', domain: 'sector' },
      { key: 'geography', label: 'Geography', type: 'term', domain: 'geography' },
      {
        key: 'asOf',
        label: 'As of',
        type: 'date',
        help: 'The date of the three figures below. Needed with any of them.',
      },
      {
        key: 'cost',
        label: "Fund's cost",
        type: 'amount',
        help: 'What the whole fund invested in the company, not our part of it.',
      },
      {
        key: 'value',
        label: "Fund's value",
        type: 'signed',
        help: "What the whole fund's stake is worth at that date.",
      },
      {
        key: 'ownership',
        label: "Fund's ownership",
        type: 'percent',
        help: "The fund's share of the company.",
      },
      currency,
    ],
  },
  // The case and its years are written as one draft, which a second person confirms (docs/18 section 13).
  base_case: {
    kind: 'base_case',
    label: 'Base case',
    plural: 'Base cases',
    says: 'What the sponsor planned for one investment when we made it, up to the planned exit.',
    figures: true,
    fields: [
      investmentNumber,
      need(company),
      vehicle,
      need({ key: 'caseDate', label: 'Case date', type: 'date', help: 'The date it was made.' }),
      need({
        key: 'plannedExit',
        label: 'Planned exit',
        type: 'date',
        help: 'The exit date in the case.',
      }),
      need({
        key: 'exitMultiple',
        label: 'Exit multiple',
        type: 'multiple',
        help: 'Enterprise value over EBITDA at the planned exit.',
      }),
      need({
        key: 'moic',
        label: 'Gross multiple',
        type: 'multiple',
        help: 'The multiple of our money in the case, before fees.',
      }),
      need({
        key: 'irr',
        label: 'Gross IRR',
        type: 'percent',
        help: 'The IRR in the case, before fees.',
      }),
      currency,
      as(note, { help: 'Where the case is kept, or why it takes the place of one on record.' }),
    ],
  },
  base_case_year: {
    kind: 'base_case_year',
    label: 'Base case year',
    plural: 'Base case years',
    says: 'One date of a base case: what the company was planned to earn and owe by then.',
    figures: true,
    fields: [
      investmentNumber,
      need(company),
      vehicle,
      need({
        key: 'caseDate',
        label: 'Case date',
        type: 'date',
        help: 'The date of the case it belongs to.',
      }),
      need({
        key: 'periodEnd',
        label: 'Period end',
        type: 'date',
        help: 'The date the plan is for, normally a year end.',
      }),
      { key: 'revenueLtm', label: 'Revenue, last twelve months', type: 'amount' },
      { key: 'ebitdaLtm', label: 'EBITDA, last twelve months', type: 'signed' },
      { key: 'netDebt', label: 'Net debt', type: 'signed' },
      currency,
    ],
    oneOf: [['revenueLtm', 'ebitdaLtm', 'netDebt']],
  },
  commitment_plan: {
    kind: 'commitment_plan',
    label: 'Commitment plan',
    plural: 'Commitment plan',
    says: 'How much a vehicle plans to commit to funds of one vintage year.',
    figures: true,
    fields: [
      need(vehicle),
      need({ key: 'year', label: 'Year', type: 'year', help: 'The vintage year.' }),
      need({
        key: 'planned',
        label: 'Planned commitments',
        type: 'amount',
        help: 'The plan for that year. 0 when nothing is planned.',
      }),
      currency,
    ],
  },
};

/** The kinds in the order a new book is filled: what others name comes first. */
export const BOOK_KIND_ORDER: readonly BookKind[] = [
  'vehicle',
  'client',
  'sponsor',
  'fund',
  'company',
  'client_commitment',
  'commitment',
  'holding',
  'fund_holding',
  'cash_flow',
  'mark',
  'statement',
  'quarter',
  'notice',
  'contact',
  'deal',
  'base_case',
  'base_case_year',
  'commitment_plan',
];

export const bookFieldsOf = (kind: BookKind): readonly BookField[] => BOOK_KIND_SPECS[kind].fields;

const FIGURE_TYPES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
]);
/** What a holding says of the investment itself and no heading over a group of rows does. */
const OF_THE_INVESTMENT = ['investmentNumber', 'entryDate', 'exitDate'] as const;

/** Whether a row gives any amount, share or multiple, by what it gives. */
export const statesFigure = (kind: BookKind, gives: (field: string) => boolean): boolean =>
  bookFieldsOf(kind).some(({ key, type }) => FIGURE_TYPES.has(type) && gives(key));

/**
 * A holding that states no figure opens the investment alone: what was paid in and what it is
 * worth stand on other rows, or come later (decision 0041, D8). It then needs no date and no
 * figure, and has to say something of the investment beside its names.
 */
export const opensAlone = (kind: BookKind, gives: (field: string) => boolean): boolean =>
  kind === 'holding' && OF_THE_INVESTMENT.some(gives) && !statesFigure(kind, gives);

/** The same of a form for a new one. A list may have its date in every row; a form's is there for a figure. */
export const opensAloneInForm: typeof opensAlone = (kind, gives) =>
  !gives('asOf') && opensAlone(kind, gives);

export function bookField(kind: BookKind, key: string): BookField | undefined {
  return BOOK_KIND_SPECS[kind].fields.find((field) => field.key === key);
}
