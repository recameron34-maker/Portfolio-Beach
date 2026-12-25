import {
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { approvalColumns, lineageColumns, standardColumns, takenOut } from './columns.js';

export const core = pgSchema('core');

export const appUser = core.table('app_user', {
  id: uuid('id').primaryKey().defaultRandom(),
  externalId: text('external_id').notNull().unique(),
  displayName: text('display_name').notNull(),
  email: text('email').notNull().unique(),
  isActive: boolean('is_active').notNull().default(true),
  ...standardColumns,
});

export const taxonomyTerm = core.table('taxonomy_term', {
  domain: text('domain').notNull(),
  code: text('code').primaryKey(),
  label: text('label').notNull(),
  parentCode: text('parent_code'),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  /** What the code means in plain words (migration 0060); null for the domains before it. */
  plainWords: text('plain_words'),
  ...standardColumns,
});

export const sponsor = core.table('sponsor', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  canonicalName: text('canonical_name').notNull().unique(),
  tier: text('tier').notNull(),
  hqGeography: text('hq_geography'),
  description: text('description'),
  ...takenOut,
  ...standardColumns,
});

export const sponsorFund = core.table('sponsor_fund', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorId: uuid('sponsor_id').notNull(),
  name: text('name').notNull(),
  canonicalName: text('canonical_name').notNull().unique(),
  vintage: integer('vintage'),
  strategy: text('strategy'),
  sizeTarget: numeric('size_target', { precision: 20, scale: 2 }),
  sizeHardCap: numeric('size_hard_cap', { precision: 20, scale: 2 }),
  sizeFinal: numeric('size_final', { precision: 20, scale: 2 }),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  /** The fund's terms (migration 0057): shares of one, and the two dates without extensions. */
  managementFee: numeric('management_fee', { precision: 12, scale: 8 }),
  carriedInterest: numeric('carried_interest', { precision: 12, scale: 8 }),
  preferredReturn: numeric('preferred_return', { precision: 12, scale: 8 }),
  investmentPeriodEnd: date('investment_period_end'),
  termEnd: date('term_end'),
  /** The day its manager is expected to raise the next one. */
  nextRaiseOn: date('next_raise_on'),
  /** How much of the fund was invested, and on which day that was so. */
  investedShare: numeric('invested_share', { precision: 12, scale: 8 }),
  investedAsOf: date('invested_as_of'),
  /** Who decided on it last time, and what they wanted to see before the next. */
  decidedBy: text('decided_by'),
  wantedToSee: text('wanted_to_see'),
  ...takenOut,
  ...standardColumns,
});

export const fundAlias = core.table('fund_alias', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorFundId: uuid('sponsor_fund_id').notNull(),
  alias: text('alias').notNull().unique(),
  ...takenOut,
  ...standardColumns,
});

export const portfolioCompany = core.table('portfolio_company', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  canonicalName: text('canonical_name').notNull().unique(),
  sector: text('sector'),
  geography: text('geography'),
  description: text('description'),
  /**
   * Head office (migrations 0018 and 0057): the city and the country as somebody gave them, and
   * the coordinates of a city the list knows. The co-investment map draws from the four.
   */
  hqCity: text('hq_city'),
  hqCountry: char('hq_country', { length: 2 }),
  hqLatitude: numeric('hq_latitude', { precision: 8, scale: 5 }),
  hqLongitude: numeric('hq_longitude', { precision: 8, scale: 5 }),
  ...takenOut,
  ...standardColumns,
});

/** A name a portfolio company is also known by; matched exactly, never fuzzily (docs/03 section 5). */
export const companyAlias = core.table('company_alias', {
  id: uuid('id').primaryKey().defaultRandom(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  alias: text('alias').notNull().unique(),
  ...takenOut,
  ...standardColumns,
});

/**
 * Another name of a vehicle, a sponsor or a client (exactly one of the three, migration 0055);
 * companies and funds keep their own tables. Matched exactly, never fuzzily.
 */
export const recordAlias = core.table('record_alias', {
  id: uuid('id').primaryKey().defaultRandom(),
  vehicleId: uuid('vehicle_id'),
  sponsorId: uuid('sponsor_id'),
  clientId: uuid('client_id'),
  alias: text('alias').notNull(),
  ...takenOut,
  ...standardColumns,
});

export const fundHolding = core.table('fund_holding', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorFundId: uuid('sponsor_fund_id').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  ...takenOut,
  ...standardColumns,
});

export const vehicle = core.table('vehicle', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  vehicleType: text('vehicle_type').notNull(),
  vintage: integer('vintage'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  closingCount: integer('closing_count').notNull().default(0),
  finalCloseDate: date('final_close_date'),
  /** The last day it can make new investments, and the day it ends without extensions (migration 0057). */
  investmentPeriodEnd: date('investment_period_end'),
  termEnd: date('term_end'),
  ...takenOut,
  ...standardColumns,
});

export const investment = core.table('investment', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentNumber: text('investment_number').notNull().unique(),
  vehicleId: uuid('vehicle_id').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  sponsorFundId: uuid('sponsor_fund_id'),
  sponsorId: uuid('sponsor_id').notNull(),
  dealType: text('deal_type').notNull(),
  entryDate: date('entry_date').notNull(),
  /** 'stated', or 'first_on_record' when no one gave the date (migration 0055). */
  entryDateBasis: text('entry_date_basis').notNull().default('stated'),
  exitDate: date('exit_date'),
  isActive: boolean('is_active').notNull().default(true),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  ...takenOut,
  ...standardColumns,
});

export const client = core.table('client', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  reportingBases: jsonb('reporting_bases').notNull().default([]),
  reportingCadence: text('reporting_cadence').notNull().default('quarterly'),
  /** Client, prospect or former client (migration 0102). Null: nobody said, so a client. */
  statusCode: text('status_code'),
  investorType: text('investor_type'),
  city: text('city'),
  country: text('country'),
  /** Who on our team looks after them and who stands in, by name. */
  lookedAfterBy: text('looked_after_by'),
  standIn: text('stand_in'),
  consultant: text('consultant'),
  fiscalYearEnd: text('fiscal_year_end'),
  reportingCurrency: char('reporting_currency', { length: 3 }),
  smallestCommitment: numeric('smallest_commitment', { precision: 20, scale: 2 }),
  largestCommitment: numeric('largest_commitment', { precision: 20, scale: 2 }),
  investsIn: text('invests_in'),
  howTheyDecide: text('how_they_decide'),
  noMarketing: boolean('no_marketing'),
  note: text('note'),
  source: text('source'),
  ...takenOut,
  ...standardColumns,
});

export const commitment = core.table('commitment', {
  id: uuid('id').primaryKey().defaultRandom(),
  vehicleId: uuid('vehicle_id').notNull(),
  sponsorFundId: uuid('sponsor_fund_id').notNull(),
  clientId: uuid('client_id'),
  amount: numeric('amount', { precision: 20, scale: 2 }).notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  commitmentDate: date('commitment_date').notNull(),
  /** 'stated', or 'first_on_record' when no one gave the date (migration 0055). */
  dateBasis: text('date_basis').notNull().default('stated'),
  sideLetterFlags: jsonb('side_letter_flags').notNull().default({}),
  /** The position that carries the mark of a pooled commitment (migration 0025); null when it has none. One commitment at most names a position. */
  positionId: uuid('position_id').unique(),
  ...takenOut,
  ...standardColumns,
});

export const lpCommitment = core.table('lp_commitment', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull(),
  vehicleId: uuid('vehicle_id').notNull(),
  amount: numeric('amount', { precision: 20, scale: 2 }).notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  commitmentDate: date('commitment_date').notNull(),
  closingNumber: integer('closing_number').notNull().default(1),
  ownershipPct: numeric('ownership_pct', { precision: 12, scale: 8 }),
  sideLetterFlags: jsonb('side_letter_flags').notNull().default({}),
  ...takenOut,
  ...standardColumns,
});

/**
 * What one unit of a currency was in US dollars on a day (migration 0101, docs/08 section 19, decision
 * 0041 D26). The dollar has no row. A corrected rate supersedes the row, which stays readable.
 */
export const exchangeRate = core.table('exchange_rate', {
  id: uuid('id').primaryKey().defaultRandom(),
  rateDate: date('rate_date').notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  dollars: numeric('dollars', { precision: 20, scale: 8 }).notNull(),
  /** Who published it or where it was read. */
  note: text('note'),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
  ...takenOut,
});

export const matchGuard = core.table('match_guard', {
  id: uuid('id').primaryKey().defaultRandom(),
  nameA: text('name_a').notNull(),
  nameB: text('name_b').notNull(),
  reason: text('reason').notNull(),
  ...standardColumns,
});

/**
 * A request to take back what a file or a form wrote (migration 0092, docs/18 section 28), to join
 * two records that are one, or to undo that (migration 0095), with the second person who decided and
 * what came of it. A row it took out of the book names it in taken_out_by.
 */
export const bookCorrection = core.table('book_correction', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull().default('take_back'),
  /** What is taken back; empty for a pair of records. */
  intakeFileId: uuid('intake_file_id'),
  restOnly: boolean('rest_only').notNull().default(false),
  state: text('state').notNull().default('Asked'),
  reason: text('reason').notNull(),
  shown: text('shown').notNull(),
  askedBy: uuid('asked_by').notNull(),
  askedAt: timestamp('asked_at', { withTimezone: true }).notNull(),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionReason: text('decision_reason'),
  result: jsonb('result'),
  /** A pair: which kind of record, the one that stays and the one that closes. */
  recordKind: text('record_kind'),
  staysId: uuid('stays_id'),
  leavesId: uuid('leaves_id'),
  /** The fields the one that stays takes from the other although it has a value itself. */
  takes: text('takes').array().notNull().default([]),
  /** What a join did, by table and id, so that it can be undone. */
  moved: jsonb('moved'),
  /** The join that is undone. */
  undoes: uuid('undoes'),
  /** Said of the pair: they are two. */
  apart: boolean('apart').notNull().default(false),
  ...standardColumns,
});

export const wall = core.table('wall', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  description: text('description'),
  ...standardColumns,
});

export const wallMember = core.table(
  'wall_member',
  {
    wallId: uuid('wall_id').notNull(),
    userId: uuid('user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (t) => [primaryKey({ columns: [t.wallId, t.userId] })],
);

export const walledRecord = core.table(
  'walled_record',
  {
    wallId: uuid('wall_id').notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (t) => [primaryKey({ columns: [t.entity, t.entityId, t.wallId] })],
);

/**
 * A name nobody may invest in unasked (docs/18 section 4.1, migration 0108). Read by those who
 * clear a conflict and by auditors only: that a name is here is itself something to know.
 */
export const restrictedName = core.table('restricted_name', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  reason: text('reason').notNull(),
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  ...takenOut,
  ...standardColumns,
});
