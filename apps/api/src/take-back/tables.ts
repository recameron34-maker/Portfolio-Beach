import type { BookKind } from '@pb/contracts';
import { TABLE_OF_RELATION } from '../book/client-columns.js';

/*
 * The tables an approval of the book writes (decision 0041 D39, migration 0092): what a row of each
 * is called on a page, when it was written, and what belongs together. A table that an approval
 * writes joins here and calls pb.may_be_taken_out in its own migration; the test of the database
 * and the test of a whole book hold the two lists together, and a file that wrote into a table that
 * is not here is not taken back at all (gather.ts).
 */

export interface OutTable {
  /** The words for one and for many of them; null for what is part of another record. */
  called: readonly [one: string, many: string] | null;
  /** The column that says when the row was written, created_at when none is given. */
  written?: 'changed_at';
  /** The record a row is a part of: while that stays, so does the row. */
  partOf?: readonly { column: string; table: string }[];
  /**
   * Rows that stand for one thing and take each other's place: a version and the one it replaced, a
   * payment and the notice it settled. They stay or go back together. A row with nothing in the
   * first column has none.
   */
  slot?: { of: string; columns: readonly string[] };
}

export const OUT_TABLES = {
  'core.vehicle': { called: ['vehicle', 'vehicles'] },
  'core.client': { called: ['client', 'clients'] },
  'core.sponsor': { called: ['sponsor', 'sponsors'] },
  'core.sponsor_fund': { called: ['fund', 'funds'] },
  'core.portfolio_company': { called: ['company', 'companies'] },
  'core.company_alias': {
    called: ['other name', 'other names'],
    partOf: [{ column: 'portfolio_company_id', table: 'core.portfolio_company' }],
  },
  'core.fund_alias': {
    called: ['other name', 'other names'],
    partOf: [{ column: 'sponsor_fund_id', table: 'core.sponsor_fund' }],
  },
  'core.record_alias': {
    called: ['other name', 'other names'],
    partOf: [
      { column: 'vehicle_id', table: 'core.vehicle' },
      { column: 'sponsor_id', table: 'core.sponsor' },
      { column: 'client_id', table: 'core.client' },
    ],
  },
  'core.lp_commitment': { called: ["client's commitment", "clients' commitments"] },
  'core.fund_holding': { called: ['company of a fund', 'companies of funds'] },
  // A pooled commitment and the position that carries its value are one thing (docs/03 section 2).
  'core.commitment': {
    called: ['fund commitment', 'fund commitments'],
    partOf: [{ column: 'position_id', table: 'core.investment' }],
  },
  'core.investment': { called: ['investment', 'investments'] },
  'core.restricted_name': { called: ['restricted name', 'restricted names'] },
  'core.exchange_rate': {
    called: ['exchange rate', 'exchange rates'],
    slot: { of: 'rate', columns: ['currency', 'rate_date'] },
  },
  'rel.contact': { called: ['person', 'people'] },
  'rel.client_person': { called: ['person at a client', 'people at clients'] },
  'rel.client_record': { called: ['record of a client', 'records of clients'] },
  'rel.client_answer': { called: ['answered question', 'answered questions'] },
  'deal.opportunity': { called: ['deal', 'deals'] },
  'deal.opportunity_stage_history': {
    called: null,
    written: 'changed_at',
    partOf: [{ column: 'opportunity_id', table: 'deal.opportunity' }],
  },
  'deal.diligence_task': {
    called: null,
    partOf: [{ column: 'opportunity_id', table: 'deal.opportunity' }],
  },
  'mon.cash_flow': {
    called: ['cash flow', 'cash flows'],
    slot: { of: 'notice', columns: ['source_notice_id'] },
  },
  'mon.capital_notice': {
    called: ['notice', 'notices'],
    slot: { of: 'notice', columns: ['id'] },
  },
  'mon.trade_ticket': {
    called: ['trade ticket', 'trade tickets'],
    slot: { of: 'notice', columns: ['capital_notice_id'] },
  },
  'mon.quarterly_performance': { called: ['company quarter', 'company quarters'] },
  'mon.valuation': {
    called: ['value', 'values'],
    slot: { of: 'value', columns: ['investment_id', 'period_end'] },
  },
  'mon.valuation_approval': {
    called: null,
    partOf: [{ column: 'valuation_id', table: 'mon.valuation' }],
  },
  'mon.valuation_suggestion': {
    called: ['suggested value', 'suggested values'],
    slot: { of: 'suggestion', columns: ['investment_id', 'period_end'] },
  },
  'mon.position_statement': {
    called: ['statement', 'statements'],
    slot: {
      of: 'statement',
      columns: ['as_of', 'source_kind', 'investment_id', 'commitment_id'],
    },
  },
  'mon.fund_holding_value': {
    called: ["figure of a fund's company", "figures of funds' companies"],
    slot: { of: 'held', columns: ['sponsor_fund_id', 'portfolio_company_id', 'as_of'] },
  },
  'mon.pacing_plan': {
    called: ['year of a commitment plan', 'years of commitment plans'],
    slot: { of: 'plan', columns: ['vehicle_id', 'year'] },
  },
  'mon.security_class': { called: ['class of securities', 'classes of securities'] },
  'mon.security_class_version': {
    called: ['set of terms', 'sets of terms'],
    partOf: [{ column: 'class_id', table: 'mon.security_class' }],
    slot: { of: 'terms', columns: ['class_id'] },
  },
  'mon.security_right': {
    called: ['right', 'rights'],
    slot: { of: 'right', columns: ['record_key'] },
  },
  'mon.capital_table': {
    called: ['count of shares', 'counts of shares'],
    slot: { of: 'count', columns: ['record_key'] },
  },
  'mon.capital_table_line': {
    called: null,
    partOf: [{ column: 'capital_table_id', table: 'mon.capital_table' }],
  },
  'mon.holding_movement': {
    called: ['movement of shares', 'movements of shares'],
    slot: { of: 'movement', columns: ['record_key'] },
  },
  'mon.underwriting_case': {
    called: ['base case', 'base cases'],
    slot: { of: 'case', columns: ['investment_id'] },
  },
  'mon.underwriting_case_point': {
    called: ['year of a base case', 'years of base cases'],
    partOf: [{ column: 'case_id', table: 'mon.underwriting_case' }],
  },
  'doc.document': { called: ['document', 'documents'] },
  'doc.expected_document': { called: ['expected document', 'expected documents'] },
  'doc.expected_reminder': { called: ['reminder', 'reminders'] },
  'doc.paper_pair': { called: ['note on two papers', 'notes on two papers'] },
  'ops.task': { called: ['task', 'tasks'] },
  'ops.comment': { called: ['comment', 'comments'] },
  'ops.schedule_entry': { called: ['entry of the schedule', 'entries of the schedule'] },
  'ops.data_exception': { called: ['data exception', 'data exceptions'] },
} as const satisfies Record<string, OutTable>;

export type OutTableName = keyof typeof OUT_TABLES;
export const OUT_TABLE_NAMES = Object.keys(OUT_TABLES) as OutTableName[];
export const tableOf = (name: OutTableName): OutTable => OUT_TABLES[name];
export const mayBeTakenOut = (name: string): name is OutTableName => name in OUT_TABLES;

/** The table that holds the records of a kind, by the ids their pages use. */
export const TABLE_OF: Readonly<Record<BookKind, OutTableName>> = {
  vehicle: 'core.vehicle',
  client: 'core.client',
  sponsor: 'core.sponsor',
  fund: 'core.sponsor_fund',
  company: 'core.portfolio_company',
  client_commitment: 'core.lp_commitment',
  commitment: 'core.commitment',
  holding: 'core.investment',
  fund_holding: 'core.fund_holding',
  cash_flow: 'mon.cash_flow',
  mark: 'mon.valuation',
  quarter: 'mon.quarterly_performance',
  statement: 'mon.position_statement',
  notice: 'mon.capital_notice',
  contact: 'rel.contact',
  deal: 'deal.opportunity',
  base_case: 'mon.underwriting_case',
  base_case_year: 'mon.underwriting_case_point',
  commitment_plan: 'mon.pacing_plan',
  exchange_rate: 'core.exchange_rate',
  security: 'mon.security_class',
  security_right: 'mon.security_right',
  restricted_name: 'core.restricted_name',
  ...TABLE_OF_RELATION,
};

/** Columns every table keeps about its rows, which say nothing of the record. */
export const BOOKKEEPING = [
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'row_version',
  'taken_out_by',
] as const;

/** Columns the app fills by itself once a record is there: nobody's later work. */
export const FILLED: readonly string[] = ['hq_latitude', 'hq_longitude', 'calc_version'];

/** A row of one table, as a key. */
export type RowKey = `${string}|${string}`;
export const keyOf = (table: string, id: string): RowKey => `${table}|${id}`;
export const partsOfKey = (key: RowKey): { table: string; id: string } => {
  const at = key.indexOf('|');
  return { table: key.slice(0, at), id: key.slice(at + 1) };
};
