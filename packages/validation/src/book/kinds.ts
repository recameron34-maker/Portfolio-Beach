import { RELATION_KINDS, isRelationKind } from '@pb/contracts';
import type { AppRole, BookKind, BookParty, RelationKind } from '@pb/contracts';
import { CLIENT_SHEETS, isTermList } from './client-sheets.js';
import type { ClientColumn, ClientSheetName } from './client-sheets.js';
import { FIELD_TEXTS, LATER_COLUMNS, LATER_SHEETS } from './guide.js';
import {
  CLAIM_TYPES,
  CONVERTING_TYPES,
  ISSUED_TYPES,
  NOTE_TYPES,
  SECURITY_TYPE,
  TYPES_OVER_A_CLASS,
  VOTING_TYPES,
} from './security-terms.js';

/*
 * The one list of what the team can record and which facts each kind holds (decision 0041). The
 * file reader maps headings onto these fields, the staging checks and writes them, and the forms
 * draw them, so a field is described here and nowhere else (CLAUDE.md rule 7). The words a
 * heading may use for a field are in headings.ts; what a value may look like is in values.ts; what
 * a field is, in one line with an example, is in guide.ts and put on it below.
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
  /** A number that is no money and no share of anything: shares, or what `counts` says. */
  | 'quantity'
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
  /**
   * What a 'quantity' counts when it is not shares: what one share costs, shares for one share
   * ("2:1"), or what one unit of a currency was worth in US dollars.
   */
  counts?: 'price' | 'ratio' | 'rate';
  /** The workbook given out on 2026-12-22 has no column for it: in a workbook it stands behind the ones that has. */
  added?: true;
  /**
   * Any list of work has a column for it, an owner or a next step, so it says nothing of what the
   * rows are, and its heading means it only over cells that can be it. Its words stand in the cells
   * of other lists as well, so they make no row of headings.
   */
  common?: true;
  /**
   * Known by its heading in the workbook of investor relations alone: a list of the team's own is
   * not read for it, and the entry workbook has no column for it.
   */
  byName?: true;
  /** A text that is kept whole or not at all: an approved answer without its end is another answer. */
  whole?: true;
  /** The types of its record it says something of (BookKindSpec.typeField); left out, it does of all of them. */
  forTypes?: readonly string[];
  /** One line under the field in a form, when the label is not enough. */
  help?: string;
  /** One line beside the column that holds it, where a file has more than one way to say it. */
  inFile?: string;
  /** What it is, in one line: the field guide of the entry workbook, and the foot of a form. */
  means?: string;
  /** How that is written in a workbook. Every name in an example is made up. */
  example?: string;
}

/** Some of the fields of a kind that has many, under one heading. */
export interface BookFormPart {
  label: string;
  /** By key; a form asks for them in the order of the kind's own list. */
  fields: readonly string[];
  /** Most records go without it: a form folds it away while nothing stands in it. */
  folded?: true;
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
  /** The 'term' field that gives the type of a record, where the other fields differ by it. */
  typeField?: string;
  fields: readonly BookField[];
  /** Every field in one part, when there are too many to be read as one list. */
  parts?: readonly BookFormPart[];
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
/** What can still be called: below zero once more was called than was committed. */
const unfunded: BookField = {
  key: 'unfunded',
  label: 'Unfunded',
  type: 'signed',
  help: 'Below zero once more was called than was committed.',
};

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

const securityClass: BookField = {
  key: 'securityClass',
  label: 'Class',
  type: 'text',
  help: 'As its documents call it, such as Series B Preferred.',
};

const PREFERRED: readonly string[] = [SECURITY_TYPE.preferred];
/** The classes that become, or buy, shares of another one. */
const INTO_A_CLASS: readonly string[] = [...CONVERTING_TYPES, ...TYPES_OVER_A_CLASS];

const need = (field: BookField): BookField => ({ ...field, required: true });
const as = (field: BookField, change: Partial<BookField>): BookField => ({ ...field, ...change });
const part = (label: string, fields: string): BookFormPart => ({
  label,
  fields: fields.split('|'),
});
const folded = (label: string, fields: string): BookFormPart => ({
  ...part(label, fields),
  folded: true,
});

/** The columns of a sheet of investor relations as the fields of a record (client-sheets.ts). */
function fieldsOfSheet(name: ClientSheetName): BookField[] {
  const columns: readonly ClientColumn[] =
    CLIENT_SHEETS.find((sheet) => sheet.name === name)?.columns ?? [];
  return columns.map(({ key, label, type, list, needed, whole, says, example }) => ({
    key,
    label,
    type,
    ...(needed === true ? { required: true } : {}),
    ...(whole === true ? { whole } : {}),
    ...(isTermList(list) ? { domain: list } : {}),
    // Our vehicles are named in words (`about`): a talk about one that is still to come opens none.
    ...(key === 'client' ? { party: 'client' } : {}),
    means: says,
    ...(example === undefined ? {} : { example }),
  }));
}
/** A kind of record that investor relations keeps: what one row of its sheet is. */
const ofRelations = (
  kind: RelationKind,
  plural: ClientSheetName,
  label: string,
  says: string,
): BookKindSpec => ({ kind, label, plural, says, figures: false, fields: fieldsOfSheet(plural) });

const SPECS: Readonly<Record<BookKind, BookKindSpec>> = {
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
      unfunded,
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
      unfunded,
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
        help: 'Contribution is money we paid, distribution money we received.',
        inFile: 'Needed when one column holds every amount.',
      },
      {
        key: 'amount',
        label: 'Amount',
        type: 'signed',
        help: 'No sign is needed: the type says which way it went.',
        inFile: 'With a type, the sign is not needed. Without one, money out is negative.',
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
      unfunded,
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
      {
        key: 'nextRaise',
        label: 'Expected to raise next',
        type: 'date',
        help: 'The day its manager should be in the market again, as near as anybody knows.',
        added: true,
        common: true,
      },
      {
        key: 'investedShare',
        label: 'Share invested',
        type: 'percent',
        help: 'How much of the fund is invested.',
        added: true,
        common: true,
      },
      { key: 'investedAsOf', label: 'Invested as of', type: 'date', added: true, common: true },
      {
        key: 'decidedBy',
        label: 'Who decided last time',
        type: 'text',
        help: 'Who took the decision on this fund here.',
        added: true,
        common: true,
      },
      {
        key: 'wantedToSee',
        label: 'What they wanted to see',
        type: 'text',
        help: 'What has to have happened before the next fund.',
        added: true,
        common: true,
      },
    ],
    parts: [
      part(
        'The fund',
        'fund|sponsor|vintage|strategy|sizeTarget|sizeHardCap|sizeFinal|currency|managementFee|carriedInterest|preferredReturn|investmentPeriodEnd|termEnd',
      ),
      folded(
        'When its manager comes back',
        'nextRaise|investedShare|investedAsOf|decidedBy|wantedToSee',
      ),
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
    fields: [
      need({ key: 'client', label: 'Name', type: 'name', party: 'client' }),
      // What investor relations knows beside the name. Its workbook asks for a status; a list that has none is one of clients.
      ...fieldsOfSheet('Clients')
        .slice(1)
        .map(({ required: _needed, ...field }): BookField => ({ ...field, byName: true })),
    ],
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
      {
        key: 'answerBy',
        label: 'Answer by',
        type: 'date',
        help: 'The day the sponsor wants to hear from us.',
        added: true,
        common: true,
      },
      { key: 'expectedClose', label: 'Expected close', type: 'date', added: true },
      {
        key: 'nextStep',
        label: 'Next step',
        type: 'text',
        help: 'What happens next, in a few words.',
        added: true,
        common: true,
      },
      {
        key: 'owner',
        label: 'Deal lead',
        type: 'text',
        help: 'Somebody of the team, by the name this portal shows. Whoever adds a deal leads it until then.',
        added: true,
        common: true,
      },
      {
        key: 'parkedUntil',
        label: 'Parked until',
        type: 'date',
        help: 'It stands last on the board until that day.',
        added: true,
        common: true,
      },
      {
        key: 'strategy',
        label: 'Strategy',
        type: 'term',
        domain: 'strategy',
        added: true,
        common: true,
      },
      {
        key: 'roundSize',
        label: 'Size of the round',
        type: 'amount',
        help: 'The whole round, or the whole fund.',
        added: true,
      },
      {
        key: 'offeredAmount',
        label: 'Offered to us',
        type: 'amount',
        help: 'How much of it we may take.',
        added: true,
      },
      {
        key: 'offeredFee',
        label: 'Fee offered',
        type: 'percent',
        help: 'The management fee each year. A deal without one has 0.',
        added: true,
        common: true,
      },
      {
        key: 'offeredCarry',
        label: 'Carry offered',
        type: 'percent',
        help: "The manager's share of our profit. A deal without one has 0.",
        added: true,
        common: true,
      },
      {
        key: 'offeredCostShare',
        label: 'Our share of costs',
        type: 'percent',
        help: "How much of the deal's costs we would carry.",
        added: true,
      },
      {
        key: 'termsFrom',
        label: 'Terms from',
        type: 'text',
        help: 'The letter or the paper that says so, with its date.',
        added: true,
        common: true,
      },
      {
        key: 'previousFund',
        label: 'Fund before it',
        type: 'text',
        help: "For a new fund: the same manager's fund before this one.",
        added: true,
        common: true,
      },
      {
        key: 'outcome',
        label: 'Outcome',
        type: 'term',
        domain: 'deal_outcome',
        help: 'Only for a deal from before this portal, which is over: taken or passed.',
        added: true,
        common: true,
      },
      { key: 'decidedOn', label: 'Decision date', type: 'date', added: true, common: true },
      {
        key: 'passReason',
        label: 'Pass reason',
        type: 'term',
        domain: 'pass_reason',
        help: 'The nearest of the list. The note says it in your own words.',
        added: true,
      },
      { key: 'askedAmount', label: 'Amount asked for', type: 'amount', added: true, common: true },
      {
        key: 'receivedAmount',
        label: 'Amount received',
        type: 'amount',
        help: 'What we were given of it.',
        added: true,
        common: true,
      },
    ],
    parts: [
      part(
        'The deal',
        'name|company|sponsor|fund|dealType|sector|geography|receivedDate|targetCommitment|currency|source|stage|note',
      ),
      folded('What comes next', 'answerBy|expectedClose|nextStep|owner|parkedUntil'),
      folded(
        'What is offered',
        'strategy|roundSize|offeredAmount|offeredFee|offeredCarry|offeredCostShare|termsFrom|previousFund',
      ),
      folded('How it ended', 'outcome|decidedOn|passReason|askedAmount|receivedAmount'),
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
  // The rate is a quantity and no amount: the currency beside it is what it is of, and not what it is in.
  exchange_rate: {
    kind: 'exchange_rate',
    label: 'Exchange rate',
    plural: 'Exchange rates',
    says: 'What one unit of a currency was worth in US dollars on a day. Only for holdings in other currencies.',
    figures: true,
    fields: [
      need({
        key: 'date',
        label: 'Date',
        type: 'date',
        help: 'The day of the rate: a quarter end, or the day of a payment.',
      }),
      need(as(currency, { help: 'The other currency, such as EUR. US dollars need no rate.' })),
      need({
        key: 'dollars',
        label: 'US dollars for one unit',
        type: 'quantity',
        counts: 'rate',
        help: '1.0832 for a euro worth 1.0832 US dollars that day.',
      }),
      note,
    ],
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
  security: {
    kind: 'security',
    label: 'Security',
    plural: 'Securities',
    says: 'One class of shares or notes of a company, what we hold of it and what it entitles to.',
    figures: true,
    typeField: 'securityType',
    fields: [
      investmentNumber,
      company,
      vehicle,
      need(securityClass),
      need({ key: 'securityType', label: 'Type', type: 'term', domain: 'security_type' }),
      {
        key: 'termsFrom',
        label: 'Terms from',
        type: 'date',
        help: 'The date these terms took effect. The investment date is used when you leave it out.',
      },
      {
        key: 'sharesHeld',
        label: 'Shares held',
        type: 'quantity',
        help: 'Ours, on that date. For a note, its face amount.',
      },
      { key: 'cost', label: 'Cost', type: 'amount', help: 'What we paid for them in total.' },
      {
        key: 'costPerShare',
        label: 'Cost per share',
        type: 'quantity',
        counts: 'price',
        help: 'Worked out when you give the shares and the cost.',
      },
      {
        key: 'issuePrice',
        label: 'Issue price',
        type: 'quantity',
        counts: 'price',
        help: 'What the company sold each share for. For a note, its face amount: 1 when the shares held are the amount itself.',
        forTypes: ISSUED_TYPES,
      },
      {
        key: 'seniorityRank',
        label: 'Rank in a sale',
        type: 'count',
        help: '1 is paid first. Classes paid side by side share a number.',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'preferenceMultiple',
        label: 'Liquidation preference',
        type: 'multiple',
        help: 'How many times its base the class gets back first: 1 for 1x.',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'preferenceBase',
        label: 'Preference on',
        type: 'term',
        domain: 'preference_base',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'statedAmount',
        label: 'Stated amount',
        type: 'quantity',
        counts: 'price',
        help: 'For each share, when the preference is on an amount the documents state.',
        added: true,
        forTypes: PREFERRED,
      },
      {
        key: 'accruedInPreference',
        label: 'Unpaid dividends in the preference',
        type: 'flag',
        help: 'Whether dividends that have built up are paid with the preference.',
        added: true,
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'participation',
        label: 'Participation',
        type: 'term',
        domain: 'participation',
        forTypes: PREFERRED,
      },
      {
        key: 'participationCap',
        label: 'Participation cap',
        type: 'multiple',
        help: 'The cap, as a multiple of the issue price.',
        forTypes: PREFERRED,
      },
      {
        key: 'capCounts',
        label: 'What the cap counts',
        type: 'term',
        domain: 'cap_basis',
        added: true,
        forTypes: PREFERRED,
      },
      {
        key: 'dividendRate',
        label: 'Dividend or interest rate',
        type: 'percent',
        help: 'A year. 0 when there is none.',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'cumulative',
        label: 'Cumulative',
        type: 'flag',
        help: 'Whether a dividend that is not paid stays owed.',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'dividendForm',
        label: 'Dividend form',
        type: 'term',
        domain: 'dividend_form',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'formUnlessChosen',
        label: 'Form when nobody chooses',
        type: 'term',
        domain: 'dividend_form',
        help: 'For a dividend that is paid in cash or in kind, as chosen each time.',
        added: true,
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'compounding',
        label: 'Compounding',
        type: 'term',
        domain: 'compounding',
        forTypes: CLAIM_TYPES,
      },
      {
        key: 'dayCount',
        label: 'Day count',
        type: 'term',
        domain: 'day_count',
        added: true,
        forTypes: CLAIM_TYPES,
      },
      { key: 'accruesFrom', label: 'Accrues from', type: 'date', forTypes: CLAIM_TYPES },
      {
        key: 'firstCompounding',
        label: 'First compounding date',
        type: 'date',
        help: 'The first day on which what has built up is added.',
        added: true,
        forTypes: CLAIM_TYPES,
      },
      { key: 'convertible', label: 'Convertible', type: 'flag', forTypes: INTO_A_CLASS },
      {
        key: 'conversionPrice',
        label: 'Conversion price',
        type: 'quantity',
        counts: 'price',
        help: 'Give this or the ratio, not both.',
        forTypes: CONVERTING_TYPES,
      },
      {
        key: 'conversionRatio',
        label: 'Conversion ratio',
        type: 'quantity',
        counts: 'ratio',
        help: 'Common shares for one share: 2 for 2:1.',
        forTypes: CONVERTING_TYPES,
      },
      {
        key: 'convertsInto',
        label: 'Converts into',
        type: 'text',
        help: 'The class it becomes, or that a warrant or an option buys. Needed when there are several common classes.',
        added: true,
        forTypes: INTO_A_CLASS,
      },
      {
        key: 'accruedOnConversion',
        label: 'Accrued on conversion',
        type: 'term',
        domain: 'accrued_on_conversion',
        forTypes: CONVERTING_TYPES,
      },
      {
        key: 'antiDilution',
        label: 'Anti-dilution',
        type: 'term',
        domain: 'anti_dilution',
        forTypes: INTO_A_CLASS,
      },
      {
        key: 'exercisePrice',
        label: 'Exercise price',
        type: 'quantity',
        counts: 'price',
        help: 'For an option or a warrant.',
        forTypes: TYPES_OVER_A_CLASS,
      },
      {
        key: 'expiryDate',
        label: 'Expiry',
        type: 'date',
        help: 'For an option or a warrant.',
        forTypes: TYPES_OVER_A_CLASS,
      },
      {
        key: 'maturityDate',
        label: 'Maturity',
        type: 'date',
        help: 'For a note.',
        forTypes: NOTE_TYPES,
      },
      {
        key: 'votesPerShare',
        label: 'Votes per share',
        type: 'quantity',
        help: '0 when it does not vote.',
        forTypes: VOTING_TYPES,
      },
      {
        key: 'sharesOutstanding',
        label: 'Shares outstanding',
        type: 'quantity',
        help: 'All shares of the class, not only ours.',
      },
      currency,
      as(note, { help: 'Where the terms stand: the document, the section and the page.' }),
    ],
    oneOf: [['investmentNumber', 'company']],
    parts: [
      part(
        'The class',
        'investmentNumber|company|vehicle|securityClass|securityType|termsFrom|issuePrice|sharesOutstanding|votesPerShare|currency',
      ),
      part('What we hold', 'sharesHeld|cost|costPerShare'),
      part(
        'In a sale',
        'seniorityRank|preferenceMultiple|preferenceBase|statedAmount|accruedInPreference|participation|participationCap|capCounts',
      ),
      part(
        'Dividend or interest',
        'dividendRate|cumulative|dividendForm|formUnlessChosen|compounding|dayCount|accruesFrom|firstCompounding|maturityDate',
      ),
      part(
        'Conversion or exercise',
        'convertible|conversionPrice|conversionRatio|convertsInto|accruedOnConversion|antiDilution|exercisePrice|expiryDate',
      ),
      part('Where it stands', 'note'),
    ],
  },
  security_right: {
    kind: 'security_right',
    label: 'Security right',
    plural: 'Security rights',
    says: 'One right that comes with a class of shares, in the words of the document.',
    figures: false,
    fields: [
      investmentNumber,
      company,
      vehicle,
      need(as(securityClass, { help: 'The class it belongs to, as it is on record.' })),
      need({ key: 'rightType', label: 'Right', type: 'term', domain: 'right_type' }),
      need({
        key: 'summary',
        label: 'Summary',
        type: 'text',
        help: 'What the holders may do, and when.',
      }),
      {
        key: 'affectsWaterfall',
        label: 'Changes who is paid what',
        type: 'flag',
        help: 'Yes when it changes what a class receives in a sale.',
      },
      as(note, { help: 'Where it stands: the document and the page.' }),
    ],
    oneOf: [['investmentNumber', 'company']],
  },
  client_person: ofRelations(
    'client_person',
    'Client people',
    'Person at a client',
    'A person we deal with at a client, a prospect or their consultant.',
  ),
  client_meeting: ofRelations(
    'client_meeting',
    'Meetings and calls',
    'Meeting or call',
    'What was said with a client on a day, and what comes next.',
  ),
  client_request: ofRelations(
    'client_request',
    'Requests',
    'Request',
    'What a client asked us for, by when, and whether it was answered.',
  ),
  client_report: ofRelations(
    'client_report',
    'Reporting needs',
    'Reporting need',
    'What a client gets from us again and again.',
  ),
  client_term: ofRelations(
    'client_term',
    'Special terms',
    'Special term',
    'What was agreed with one client apart from the others.',
  ),
  client_interest: ofRelations(
    'client_interest',
    'Interest',
    'Interest',
    'How far a client or a prospect is with a vehicle we talk about.',
  ),
  client_date: ofRelations(
    'client_date',
    'Key dates',
    'Key date',
    'A date of a client to keep in mind.',
  ),
  client_answer: ofRelations(
    'client_answer',
    'Questions and answers',
    'Question and answer',
    'A question investors ask again and again, with the answer our firm has approved.',
  ),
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
        common: true,
      }),
      {
        key: 'startsOn',
        label: 'From',
        type: 'date',
        help: 'Leave it out when it always was.',
        common: true,
      },
      {
        key: 'endsOn',
        label: 'To',
        type: 'date',
        help: 'The last day it holds, if there is one.',
        common: true,
      },
    ],
  },
};

/** What a field is. One that was a column of the workbook before it was a field says what that said. */
function wordsOf({ kind, plural }: BookKindSpec, { key, label }: BookField): Partial<BookField> {
  const [means, example] = FIELD_TEXTS[kind]?.[key] ?? [];
  if (means !== undefined) return example === undefined ? { means } : { means, example };
  const columns = LATER_COLUMNS[kind] ?? LATER_SHEETS.find(({ name }) => name === plural)?.columns;
  const column = columns?.find((one) => one.label === label);
  if (column === undefined) return {};
  const { means: said, example: shown } = column;
  return shown === undefined ? { means: said } : { means: said, example: shown };
}

const withWords = (spec: BookKindSpec): BookKindSpec => ({
  ...spec,
  fields: spec.fields.map((field) => ({ ...field, ...wordsOf(spec, field) })),
});

export const BOOK_KIND_SPECS: Readonly<Record<BookKind, BookKindSpec>> = Object.fromEntries(
  Object.entries(SPECS).map(([kind, spec]) => [kind, withWords(spec)]),
  // The entries are those of a record of every kind, which the types of fromEntries lose.
) as Record<BookKind, BookKindSpec>;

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
  'exchange_rate',
  'security',
  'security_right',
  ...RELATION_KINDS,
  'restricted_name',
];

/**
 * The kinds a file of the team's own is read for. What investor relations keeps comes from its own
 * workbook: a list of notes or of dates would be taken for one of them far too easily.
 */
export const READ_KINDS: readonly BookKind[] = BOOK_KIND_ORDER.filter(
  (kind) => !isRelationKind(kind),
);
/** The fields a heading of a team's own can mean. */
export const readFieldsOf = (kind: BookKind): readonly BookField[] =>
  BOOK_KIND_SPECS[kind].fields.filter(({ byName }) => byName !== true);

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
