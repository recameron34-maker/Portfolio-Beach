import type { DoubleKind } from '@pb/contracts';
import type { NamedKind } from '../audit/records.js';
import { mayBeTakenOut, tableOf } from '../take-back/tables.js';

/*
 * What joining two records touches (decision 0041 D39, migration 0095): the table of each kind, the
 * columns that name such a record and are given the other one, the keys two rows can meet on, and
 * the fields the record that stays may take from the one that closes. A row that names the record in
 * a column that is not here stops the join, by name (plan.ts asks the database for every one).
 */

export const RECORD_TABLE: Readonly<Record<DoubleKind, NamedKind>> = {
  sponsor: 'core.sponsor',
  fund: 'core.sponsor_fund',
  company: 'core.portfolio_company',
  client: 'core.client',
  contact: 'rel.contact',
};

/** A table and the column of it that names a record of the kind. */
export interface Link {
  table: string;
  column: string;
}
const link = (name: string): Link => {
  const at = name.lastIndexOf('.');
  return { table: name.slice(0, at), column: name.slice(at + 1) };
};
export const linkName = ({ table, column }: Link): string => `${table}.${column}`;

/** What is noted about any record: a task, a comment, an entry of the schedule, what is open about its data. */
const NOTED = [
  'ops.task.regarding_id',
  'ops.comment.entity_id',
  'ops.schedule_entry.regarding_id',
  'ops.data_exception.entity_id',
];
const LINKS: Readonly<Record<DoubleKind, readonly string[]>> = {
  sponsor: [
    'core.sponsor_fund.sponsor_id',
    'core.investment.sponsor_id',
    'core.record_alias.sponsor_id',
    'deal.opportunity.sponsor_id',
    'doc.document.sponsor_id',
    'doc.expected_reminder.sponsor_id',
    'rel.contact.sponsor_id',
    'rel.interaction.sponsor_id',
    'rel.interaction_attendee.sponsor_id',
  ],
  fund: [
    'core.commitment.sponsor_fund_id',
    'core.fund_alias.sponsor_fund_id',
    'core.fund_holding.sponsor_fund_id',
    'core.investment.sponsor_fund_id',
    'deal.opportunity.sponsor_fund_id',
    'deal.opportunity.previous_fund_id',
    'doc.document.sponsor_fund_id',
    'doc.expected_document.sponsor_fund_id',
    'doc.expected_reminder.sponsor_fund_id',
    'mon.fund_holding_value.sponsor_fund_id',
  ],
  company: [
    'core.company_alias.portfolio_company_id',
    'core.fund_holding.portfolio_company_id',
    'core.investment.portfolio_company_id',
    'deal.opportunity.portfolio_company_id',
    'mon.capital_event.portfolio_company_id',
    'mon.capital_table.portfolio_company_id',
    'mon.capital_table_line.portfolio_company_id',
    'mon.class_list_statement.portfolio_company_id',
    'mon.fund_holding_value.portfolio_company_id',
    'mon.holding_movement.portfolio_company_id',
    'mon.security_class.portfolio_company_id',
    'mon.security_class_version.portfolio_company_id',
    'mon.security_right.portfolio_company_id',
    'mon.vehicle_interest.portfolio_company_id',
  ],
  client: [
    'core.commitment.client_id',
    'core.lp_commitment.client_id',
    'core.record_alias.client_id',
    'deal.allocation.client_id',
    'rel.client_person.client_id',
    'rel.client_record.client_id',
  ],
  contact: [
    'deal.background_check.contact_id',
    'doc.expected_reminder.contact_id',
    'rel.interaction_attendee.contact_id',
  ],
};
export const linksOf = (kind: DoubleKind): Link[] => [...LINKS[kind], ...NOTED].map(link);

/**
 * Where two rows can meet once both name one record: the columns beside the link that make them the
 * same thing, and what then becomes of them. `alike`: the row of the one that closes leaves the book
 * when both say the same. `one`: it leaves whatever it says, for it says only that something is
 * expected or held. `never`: the two are two, and the join waits until a person has settled which is
 * right. `stays`: it is left with the record that closes, where no reader finds it.
 */
export interface Meeting {
  table: string;
  beside: readonly string[];
  then: 'alike' | 'one' | 'never' | 'stays';
  /** Only rows of this kind can meet. */
  where?: string;
}
export const MEETINGS: Readonly<Record<DoubleKind, readonly Meeting[]>> = {
  sponsor: [],
  fund: [
    { table: 'core.commitment', beside: ['vehicle_id', 'client_id'], then: 'never' },
    { table: 'core.fund_holding', beside: ['portfolio_company_id'], then: 'one' },
    {
      table: 'doc.expected_document',
      beside: ['vehicle_id', 'period_end', 'doc_type'],
      then: 'one',
    },
    {
      table: 'mon.fund_holding_value',
      beside: ['portfolio_company_id', 'as_of'],
      then: 'alike',
      where: "status = 'record_status.approved'",
    },
  ],
  company: [
    { table: 'core.fund_holding', beside: ['sponsor_fund_id'], then: 'one' },
    {
      table: 'mon.fund_holding_value',
      beside: ['sponsor_fund_id', 'as_of'],
      then: 'alike',
      where: "status = 'record_status.approved'",
    },
  ],
  client: [
    { table: 'core.commitment', beside: ['vehicle_id', 'sponsor_fund_id'], then: 'never' },
    { table: 'core.lp_commitment', beside: ['vehicle_id'], then: 'never' },
    // A share is of a deal, of the investment it became, or of both while it is on its way.
    {
      table: 'deal.allocation',
      beside: ['opportunity_id', 'vehicle_id'],
      then: 'never',
      where: 'opportunity_id is not null',
    },
    {
      table: 'deal.allocation',
      beside: ['investment_id', 'vehicle_id'],
      then: 'never',
      where: 'investment_id is not null',
    },
    // One address is one person of a client.
    {
      table: 'rel.client_person',
      beside: ['email'],
      then: 'alike',
      where: 'email is not null',
    },
  ],
  contact: [
    // Two checks on one person for one deal, both on their way: a person settles which one is made.
    {
      table: 'deal.background_check',
      beside: ['opportunity_id'],
      then: 'never',
      where: "state = 'Open'",
    },
    { table: 'rel.interaction_attendee', beside: ['interaction_id'], then: 'stays' },
  ],
};
/** What two rows have to say alike to be one: the same figure, or the same person. */
export const SAYS: Readonly<Record<string, readonly string[]>> = {
  'mon.fund_holding_value': ['currency', 'cost', 'value', 'ownership'],
  'rel.client_person': [
    'full_name',
    'firm',
    'title',
    'role_code',
    'phone',
    'city',
    'advisory_committees',
    'prefers',
    'still_there',
    'left_on',
    'note',
  ],
};

/** A table that keeps the other names of a kind. */
export const NAMES_IN: Readonly<Record<DoubleKind, Link | null>> = {
  sponsor: link('core.record_alias.sponsor_id'),
  fund: link('core.fund_alias.sponsor_fund_id'),
  company: link('core.company_alias.portfolio_company_id'),
  client: link('core.record_alias.client_id'),
  // A person's other name says nothing a list is matched by: people are known by their address.
  contact: null,
};

/**
 * The fields the record that stays may take, by the keys its form uses, each with its columns. The
 * ones named together are one choice: a city without its country, or a size without its currency,
 * would be a figure nobody gave.
 */
export interface FieldGroup {
  /** The key the choice goes by. */
  choice: string;
  fields: Readonly<Record<string, readonly string[]>>;
  /** The columns of two days of which the second is never before the first: each is a choice by itself, unless those of the two records cross. */
  inOrder?: readonly [first: string, second: string];
}
const each = (fields: Readonly<Record<string, string>>): FieldGroup[] =>
  Object.entries(fields).map(([field, column]) => ({
    choice: field,
    fields: { [field]: [column] },
  }));
export const FIELDS: Readonly<Record<DoubleKind, readonly FieldGroup[]>> = {
  sponsor: each({ tier: 'tier', geography: 'hq_geography', description: 'description' }),
  fund: [
    ...each({ vintage: 'vintage', strategy: 'strategy' }),
    {
      choice: 'sizeTarget',
      fields: {
        currency: ['currency'],
        sizeTarget: ['size_target'],
        sizeHardCap: ['size_hard_cap'],
        sizeFinal: ['size_final'],
      },
    },
    ...each({
      managementFee: 'management_fee',
      carriedInterest: 'carried_interest',
      preferredReturn: 'preferred_return',
    }),
    {
      choice: 'termEnd',
      fields: { investmentPeriodEnd: ['investment_period_end'], termEnd: ['term_end'] },
      inOrder: ['investment_period_end', 'term_end'],
    },
    // A share without the day it was told of would be a figure of today.
    {
      choice: 'investedShare',
      fields: { investedShare: ['invested_share'], investedAsOf: ['invested_as_of'] },
    },
    ...each({
      nextRaise: 'next_raise_on',
      decidedBy: 'decided_by',
      wantedToSee: 'wanted_to_see',
    }),
  ],
  company: [
    ...each({ sector: 'sector', geography: 'geography', description: 'description' }),
    {
      choice: 'headOfficeCity',
      fields: {
        headOfficeCity: ['hq_city', 'hq_latitude', 'hq_longitude'],
        headOfficeCountry: ['hq_country'],
      },
    },
  ],
  client: [
    ...each({
      status: 'status_code',
      investorType: 'investor_type',
      lookedAfterBy: 'looked_after_by',
      standIn: 'stand_in',
      consultant: 'consultant',
      fiscalYearEnd: 'fiscal_year_end',
      investsIn: 'invests_in',
      howTheyDecide: 'how_they_decide',
      noMarketing: 'no_marketing',
      note: 'note',
      source: 'source',
    }),
    { choice: 'city', fields: { city: ['city'], country: ['country'] } },
    {
      choice: 'smallestCommitment',
      fields: {
        reportingCurrency: ['reporting_currency'],
        smallestCommitment: ['smallest_commitment'],
        largestCommitment: ['largest_commitment'],
      },
    },
  ],
  contact: each({ title: 'title' }),
};
/** Never empty, so they say nothing of whether the record has the rest of its group. */
export const NEVER_EMPTY: ReadonlySet<string> = new Set(['currency']);

/** What the rows of the tables a file never writes are called, for one and for many; null for a part of another. */
const CALLED: Readonly<Record<string, readonly [string, string] | null>> = {
  'deal.allocation': ['share of a deal', 'shares of deals'],
  'deal.background_check': ['background check', 'background checks'],
  'mon.capital_event': ['change to the securities', 'changes to the securities'],
  'mon.class_list_statement': ['word on the list of classes', 'words on the list of classes'],
  'mon.vehicle_interest': ["vehicle's share", "vehicles' shares"],
  'mon.wire_instruction': ['set of payment details', 'sets of payment details'],
  'rel.interaction': ['call, meeting or note', 'calls, meetings and notes'],
  'rel.interaction_attendee': null,
  'rpt.package': ['client package', 'client packages'],
};
/** The words for the rows of a table; null when they are part of another record. */
export function calledIn(table: string): readonly [string, string] | null {
  if (mayBeTakenOut(table)) return tableOf(table).called;
  const words = CALLED[table];
  return words === undefined ? ['other record', 'other records'] : words;
}
