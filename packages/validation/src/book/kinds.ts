import type { AppRole, BookKind, BookParty } from '@pb/contracts';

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
  /** The part of a long record it belongs to, by its title: a form folds each part away until it is wanted. */
  part?: string;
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
  /**
   * The only roles that read it, when not everyone who keeps the book does. A row of it that
   * somebody else brings waits for an approver, and they are not told what is on record.
   */
  readBy?: readonly AppRole[];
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

/** The parts of a deal, and of a fund, beyond who and what it is (decision 0041, D33). */
const NEXT = 'What comes next';
const OFFER = 'What is offered';
const ENDED = 'How it ended';
const COMING_BACK = 'When its manager comes back';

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
      { key: 'exitDate', label: 'Exit date', type: 'date' },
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
        key: 'nextRaise',
        label: 'Expected to raise next',
        type: 'date',
        part: COMING_BACK,
        help: 'The day its manager should be in the market again, as near as anybody knows.',
      },
      {
        key: 'investedShare',
        label: 'Share invested',
        type: 'percent',
        part: COMING_BACK,
        help: 'How much of the fund is invested.',
      },
      { key: 'investedAsOf', label: 'Invested as of', type: 'date', part: COMING_BACK },
      {
        key: 'decidedBy',
        label: 'Who decided last time',
        type: 'text',
        part: COMING_BACK,
        help: 'Who took the decision on this fund here.',
      },
      {
        key: 'wantedToSee',
        label: 'What they wanted to see',
        type: 'text',
        part: COMING_BACK,
        help: 'What has to have happened before the next fund.',
      },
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
        key: 'answerBy',
        label: 'Answer by',
        type: 'date',
        part: NEXT,
        help: 'The day the sponsor wants to hear from us.',
      },
      { key: 'expectedClose', label: 'Expected close', type: 'date', part: NEXT },
      {
        key: 'nextStep',
        label: 'Next step',
        type: 'text',
        part: NEXT,
        help: 'What happens next, in a few words.',
      },
      {
        key: 'owner',
        label: 'Deal lead',
        type: 'text',
        part: NEXT,
        help: 'Somebody of the team, by the name this portal shows. Whoever adds a deal leads it until then.',
      },
      {
        key: 'parkedUntil',
        label: 'Parked until',
        type: 'date',
        part: NEXT,
        help: 'It stands last on the board until that day.',
      },
      {
        key: 'strategy',
        label: 'Strategy',
        type: 'term',
        domain: 'strategy',
        part: OFFER,
      },
      {
        key: 'roundSize',
        label: 'Size of the round',
        type: 'amount',
        part: OFFER,
        help: 'The whole round, or the whole fund.',
      },
      {
        key: 'offeredAmount',
        label: 'Offered to us',
        type: 'amount',
        part: OFFER,
        help: 'How much of it we may take.',
      },
      {
        key: 'offeredFee',
        label: 'Fee offered',
        type: 'percent',
        part: OFFER,
        help: 'The management fee each year. A deal without one has 0.',
      },
      {
        key: 'offeredCarry',
        label: 'Carry offered',
        type: 'percent',
        part: OFFER,
        help: "The manager's share of our profit. A deal without one has 0.",
      },
      {
        key: 'offeredCostShare',
        label: 'Our share of costs',
        type: 'percent',
        part: OFFER,
        help: "How much of the deal's costs we would carry.",
      },
      {
        key: 'termsFrom',
        label: 'Terms from',
        type: 'text',
        part: OFFER,
        help: 'The letter or the paper that says so, with its date.',
      },
      {
        key: 'previousFund',
        label: 'Fund before it',
        type: 'text',
        help: "For a new fund: the same manager's fund before this one.",
      },
      {
        key: 'outcome',
        label: 'Outcome',
        type: 'term',
        domain: 'deal_outcome',
        part: ENDED,
        help: 'Only for a deal from before this portal, which is over: taken or passed.',
      },
      { key: 'decidedOn', label: 'Decision date', type: 'date', part: ENDED },
      { key: 'passReason', label: 'Pass reason', type: 'term', domain: 'pass_reason', part: ENDED },
      { key: 'askedAmount', label: 'Amount asked for', type: 'amount', part: ENDED },
      {
        key: 'receivedAmount',
        label: 'Amount received',
        type: 'amount',
        part: ENDED,
        help: 'What we were given of it.',
      },
    ],
  },
  fund_holding: {
    kind: 'fund_holding',
    label: 'Fund holding',
    plural: 'Fund holdings',
    says: "A company a sponsor's fund holds.",
    figures: false,
    fields: [
      need(fund),
      need(company),
      sponsor,
      { key: 'sector', label: 'Sector', type: 'term', domain: 'sector' },
      { key: 'geography', label: 'Geography', type: 'term', domain: 'geography' },
    ],
  },
  restricted_name: {
    kind: 'restricted_name',
    label: 'Restricted name',
    plural: 'Restricted names',
    says: 'A name we may not invest in before somebody has looked at it.',
    figures: false,
    readBy: ['approver', 'auditor'],
    fields: [
      need({
        key: 'name',
        label: 'Name',
        type: 'text',
        help: 'A company, a manager or a fund, as a deal would name it. Every new deal is compared with it.',
      }),
      need({
        key: 'reason',
        label: 'Reason',
        type: 'text',
        help: 'Why it is restricted, in a few words.',
      }),
      { key: 'startsOn', label: 'From', type: 'date', help: 'Leave it out when it always was.' },
      { key: 'endsOn', label: 'To', type: 'date', help: 'The last day it holds, if there is one.' },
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
  'restricted_name',
];

export const bookFieldsOf = (kind: BookKind): readonly BookField[] => BOOK_KIND_SPECS[kind].fields;

export function bookField(kind: BookKind, key: string): BookField | undefined {
  return BOOK_KIND_SPECS[kind].fields.find((field) => field.key === key);
}
