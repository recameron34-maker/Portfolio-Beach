import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import type { BookLists } from '@pb/validation';
import { dayOnRecord, fmtDate } from '../common/dates.js';
import { fmtAmount, fmtQuantity, fmtShare } from '../common/format.js';
import { asArray } from './catalog.js';
import type { Row } from './gather.js';

/*
 * What a row is called and what its columns and values read as, on the page that says what taking a
 * file back would do. The names are read as the person may read them: one that they may not see is
 * left out, and the row is named by its day alone.
 */

/** The names of records, by their ids. */
export type NamesById = ReadonlyMap<string, string>;

/** A row of any table that keeps records: what a title is made of. */
export type Titled = Pick<Row, 'id' | 'image'> & { table: string };

/** The columns by which a row says whose it is. */
const PARTIES = [
  'investment_id',
  'position_id',
  'commitment_id',
  'client_id',
  'portfolio_company_id',
  'sponsor_fund_id',
  'sponsor_id',
  'vehicle_id',
  'opportunity_id',
  'case_id',
  'class_id',
  'later_id',
  'earlier_id',
] as const;
const A_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const A_DAY = /^\d{4}-\d{2}-\d{2}$/;
const A_FIGURE = /^-?\d+(\.\d+)?$/;

const textIn = (row: Titled, column: string): string | null => {
  const value = row.image[column];
  return typeof value === 'string' && value !== '' ? value : null;
};

/** What a row says its amounts are in; null for one that keeps none, or keeps them with another record. */
export const currencyOf = (row: Titled): string | null => textIn(row, 'currency');

/** Every record that rows or values name, by the ids in them. */
export const idsNamed = (rows: readonly Titled[], values: readonly string[]): Set<string> =>
  new Set([
    ...rows.flatMap((row) => [row.id, ...PARTIES.flatMap((party) => textIn(row, party) ?? [])]),
    ...values.filter((value) => A_UUID.test(value)),
  ]);

/**
 * The names of these records, under whichever identity is in force. A call names its sponsor as
 * every other call does: its kind and its day, in the zone given, tell it apart.
 */
export async function namesOf(tx: Tx, ids: ReadonlySet<string>, zone: string): Promise<NamesById> {
  if (ids.size === 0) return new Map();
  const found = await tx.execute<{ id: string; name: string | null }>(sql`
    with asked as materialized (select unnest(${asArray(ids)}::uuid[]) as id)
    select t.id::text as id, t.name from core.vehicle t where t.id in (select id from asked)
    union all select t.id::text, t.name from core.client t where t.id in (select id from asked)
    union all select t.id::text, t.name from core.sponsor t where t.id in (select id from asked)
    union all select t.id::text, t.name from core.sponsor_fund t where t.id in (select id from asked)
    union all select t.id::text, t.name from core.portfolio_company t where t.id in (select id from asked)
    union all select t.id::text, t.name from core.restricted_name t where t.id in (select id from asked)
    union all select t.id::text, t.display_name from core.app_user t where t.id in (select id from asked)
    union all select t.id::text, t.name from deal.opportunity t where t.id in (select id from asked)
    union all select t.id::text, t.full_name from rel.contact t where t.id in (select id from asked)
    union all select t.id::text, t.full_name from rel.client_person t where t.id in (select id from asked)
    union all select t.id::text, coalesce(t.subject, t.about) from rel.client_record t where t.id in (select id from asked)
    union all select t.id::text, t.question from rel.client_answer t where t.id in (select id from asked)
    union all select t.id::text, t.title from doc.document t where t.id in (select id from asked)
    union all select t.id::text, t.short_name from mon.security_class t where t.id in (select id from asked)
    union all select i.id::text, concat_ws(' in ', coalesce(c.name, f.name, i.investment_number), v.name)
      from core.investment i
      left join core.portfolio_company c on c.id = i.portfolio_company_id
      left join core.sponsor_fund f on f.id = i.sponsor_fund_id
      left join core.vehicle v on v.id = i.vehicle_id
     where i.id in (select id from asked)
    union all select k.id::text, concat_ws(' for ', f.name, coalesce(l.name, v.name))
      from core.commitment k
      left join core.sponsor_fund f on f.id = k.sponsor_fund_id
      left join core.client l on l.id = k.client_id
      left join core.vehicle v on v.id = k.vehicle_id
     where k.id in (select id from asked)`);
  const calls = await tx.execute<{ id: string; type: string; on: string }>(sql`
    select x.id::text as id, x.type, ${dayOnRecord(sql`x.occurred_at`, zone)} as "on"
      from rel.interaction x where x.id in (select unnest(${asArray(ids)}::uuid[]))`);
  return new Map([
    ...found.rows.flatMap(({ id, name }) => (name === null ? [] : [[id, name] as const])),
    ...calls.rows.map(
      ({ id, type, on }) =>
        [id, `${type.charAt(0).toUpperCase()}${type.slice(1)}, ${fmtDate(on)}`] as const,
    ),
  ]);
}

const DAYS = [
  'as_of',
  'period_end',
  'flow_date',
  'due_date',
  'case_date',
  'effective_from',
  'movement_date',
  'as_of_date',
] as const;

/** One line that names a row: "Example Co in Vehicle A, 30 Sep 2026". Null when nothing does. */
export function titleOfRow(row: Titled, names: NamesById): string | null {
  // As every page names a rate that is missing: "EUR on Sep 30, 2026".
  if (row.table === 'core.exchange_rate')
    return `${currencyOf(row) ?? ''} on ${fmtDate(textIn(row, 'rate_date') ?? '')}`;
  const own = names.get(row.id) ?? textIn(row, 'alias') ?? textIn(row, 'short_name');
  const title = row.table.startsWith('ops.') ? textIn(row, 'title') : own;
  if (title !== undefined && title !== null) return title;
  const nameOf = (column: string): string | undefined => names.get(textIn(row, column) ?? '');
  const [later, earlier] = [nameOf('later_id'), nameOf('earlier_id')];
  if (later !== undefined && earlier !== undefined)
    return row.image.answer === 'replaces'
      ? `${later} replaces ${earlier}`
      : `${later} and ${earlier} both count`;
  const [company, fund] = [nameOf('portfolio_company_id'), nameOf('sponsor_fund_id')];
  const whose =
    nameOf('investment_id') ??
    nameOf('commitment_id') ??
    (row.table === 'core.lp_commitment'
      ? [nameOf('client_id'), nameOf('vehicle_id')].filter(Boolean).join(' in ')
      : company !== undefined && fund !== undefined
        ? `${company} held by ${fund}`
        : (company ??
          fund ??
          nameOf('opportunity_id') ??
          nameOf('vehicle_id') ??
          nameOf('sponsor_id')));
  const day = DAYS.flatMap((column) => textIn(row, column) ?? [])[0];
  const { year } = row.image;
  const when = day === undefined ? (typeof year === 'number' ? String(year) : null) : fmtDate(day);
  const said = [whose === '' ? undefined : whose, when].filter(Boolean).join(', ');
  return said === '' ? null : said;
}

/** What a column is called where its own name does not say it well. */
const CALLED: Readonly<Record<string, string>> = {
  vehicle_type: 'Type',
  hq_geography: 'Headquarters region',
  hq_city: 'Head office city',
  hq_country: 'Head office country',
  size_target: 'Target size',
  size_hard_cap: 'Hard cap',
  size_final: 'Final size',
  next_raise_on: 'Expected to raise next',
  invested_share: 'Share invested',
  decided_by: 'Who decided last time',
  wanted_to_see: 'What they wanted to see',
  entry_date: 'Investment date',
  ownership_pct: 'Share of the vehicle',
  committed: 'Commitment',
  paid_in: 'Paid in to date',
  opening: 'Opening balance',
  revenue_ltm: 'Revenue, last twelve months',
  ebitda_ltm: 'EBITDA, last twelve months',
  ev: 'Enterprise value',
  total_equity: 'Total equity value',
  is_entry_snapshot: 'At entry',
  fair_value: 'Value',
  stated_irr: 'Stated IRR',
  gross_irr: 'Gross IRR',
  gross_moic: 'Gross multiple',
  planned_exit_date: 'Planned exit',
  target_commitments: 'Planned commitments',
  received_date: 'Date received',
  owner_id: 'Deal lead',
  round_size: 'Size of the round',
  offered_amount: 'Offered to us',
  offered_fee: 'Fee offered',
  offered_carry: 'Carry offered',
  offered_cost_share: 'Our share of costs',
  previous_fund_id: 'Fund before it',
  decided_on: 'Decision date',
  pass_reason_code: 'Pass reason',
  asked_amount: 'Amount asked for',
  received_amount: 'Amount received',
  full_name: 'Name',
  company_name: 'Company',
  portfolio_company_id: 'Company',
  sponsor_fund_id: 'Sponsor fund',
  flow_date: 'Date',
  rate_date: 'Date',
  dollars: 'US dollars for one unit',
  flow_type: 'Type',
  notice_type: 'Type',
  doc_type: 'Type',
  period_end: 'Period end',
  later_id: 'The one that counts',
  earlier_id: 'The one before it',
  answer: 'How the two stand',
};
/** How two papers about the same stand (doc.paper_pair). */
const STAND: Readonly<Record<string, string>> = {
  replaces: 'One replaces the other',
  beside: 'Both count',
};
/** Columns that say how a record is kept, not what it says: a record that differs in them alone counts again. */
const SILENT: ReadonlySet<string> = new Set([
  'state',
  'status',
  'version',
  'is_active',
  'canonical_name',
  'closing_count',
  'date_basis',
  'entry_date_basis',
  'side_letter_flags',
  'split',
  'ilpa_fields',
  'highlights',
  'term_sources',
  'inputs',
  'workings',
  'candidates',
  'lock_hash',
  'record_key',
  'source_locator',
  'source_page',
  'source_note',
  'source_document_id',
  'source_notice_id',
  'extraction_run_id',
  'intake_row_id',
  'prompt_version',
  'model_id',
  'approval_reason',
  'reopen_reason',
  'revision_reason',
  'withdrawn_reason',
  'superseded_reason',
  'superseded_by_id',
  'decision_reason',
  'review_status',
  'classification_confidence',
  'reason_code',
  'changed_by',
  'by_rule',
]);
/** Columns the team wrote, though their name ends as one that says who did something here. */
const WRITTEN: ReadonlySet<string> = new Set([
  'core.client.looked_after_by',
  'core.sponsor_fund.decided_by',
  'deal.opportunity.answer_by',
  'rel.client_answer.approved_by',
  'rel.client_record.next_step_by',
]);
export const saysNothing = (table: string, column: string): boolean =>
  SILENT.has(column) ||
  ((column.endsWith('_by') || column.endsWith('_at')) && !WRITTEN.has(`${table}.${column}`));

export function labelOf(column: string): string {
  const called = CALLED[column];
  if (called !== undefined) return called;
  const words = column.replace(/_id$/, '').replaceAll('_', ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

const SHARES =
  /^(ownership|ownership_pct|invested_share|management_fee|carried_interest|preferred_return|offered_fee|offered_carry|offered_cost_share|stated_irr|gross_irr|dividend_rate|discount_rate|minimum_return_rate|underwritten_yield|annual_loss_rate)$/;
const MULTIPLES = /(multiple|moic)$/;
const PLAIN = /^(vintage|year|closing_number|seniority_rank)$/;
/** What one share or one unit costs or is worth: it is shown with every decimal it has. */
const PRICES = /(price|amount_stated|par_value)/;
/** A figure that is not money, shown in the same way. A rate is dollars whatever currency it is of. */
const COUNTED = /(shares|ratio|numerator|places|votes)|^dollars$/;

/** The figures of a deal: its event keeps them as text. */
const KEPT_AS_TEXT =
  /^(target_commitment|round_size|(offered|asked|received)_amount|offered_(fee|carry|cost_share))$/;

/** Every code of the lists with its words. */
export const labelsIn = (lists: BookLists): ReadonlyMap<string, string> =>
  new Map([...lists.values()].flatMap((terms) => terms.map(({ code, label }) => [code, label])));

/** A value as its page shows it, from the text of its JSON. One in another currency than dollars names it. */
export function shownAs(
  column: string,
  json: string,
  names: NamesById,
  labels: ReadonlyMap<string, string>,
  currency = 'USD',
): string | null {
  // A figure is read as the text it is: a number of the language would lose its last decimals.
  if (json === 'null') return null;
  if (json === 'true') return 'Yes';
  if (json === 'false') return 'No';
  if (json.startsWith('"')) {
    const text = JSON.parse(json) as string;
    if (A_UUID.test(text)) return names.get(text) ?? null;
    if (A_DAY.test(text)) return fmtDate(text);
    if (KEPT_AS_TEXT.test(column) && A_FIGURE.test(text)) return figure(column, text, currency);
    return labels.get(text) ?? (column === 'answer' ? STAND[text] : undefined) ?? text;
  }
  return A_FIGURE.test(json) ? figure(column, json, currency) : null;
}

function figure(column: string, text: string, currency: string): string {
  if (SHARES.test(column)) return fmtShare(text);
  if (MULTIPLES.test(column)) return `${fmtQuantity(text)}x`;
  if (PLAIN.test(column)) return text;
  if (COUNTED.test(column)) return fmtQuantity(text);
  const amount = PRICES.test(column) ? fmtQuantity(text) : fmtAmount(text);
  return currency === 'USD' ? amount : amount.replace(/^-?/, `$&${currency} `);
}
