-- 0057 Terms of our vehicles and of the funds we are in, a head office without its coordinates, the
-- stages of a deal as a list, what a fund holds at a date, and the change history of the four
-- records every other one names (docs/03 sections 1 to 3, docs/05 SEC-2.1, SEC-5.1 to SEC-5.3,
-- SEC-9.1 and SEC-9.2, docs/18 sections 2 and 4, decision 0041 D22).
-- No table and no column that exists is renamed, dropped or retyped, and no policy or function that
-- exists is made again: a book saved before this migration takes it after every other. One
-- constraint is made again to let more in: portfolio_company_hq_whole.
-- Rollback note: drop mon.fund_holding_value_history and mon.fund_holding_value, then function
-- pb.fund_visible(uuid); drop the trigger record_history and the history table of core.vehicle,
-- core.sponsor, core.sponsor_fund and core.portfolio_company; delete the terms of the domain
-- deal_stage; empty the head offices that have no coordinates and add the constraint
-- portfolio_company_hq_whole as migration 0018 wrote it; drop the two columns of core.vehicle and
-- the five of core.sponsor_fund. What was recorded in them is lost.

----------------------------------------------------------------------------------------------
-- The terms of a vehicle and of a sponsor's fund, each null until somebody gives it. A fee, a share
-- of the profit and a return are shares of one, as every rate here is (0.0175 is 1.75%). The two
-- dates are the last day new investments can be made and the day the fund ends, without
-- extensions; a term that ends before the investment period does is a slip, so the table refuses it.
----------------------------------------------------------------------------------------------
alter table core.vehicle
  add column investment_period_end date,
  add column term_end date,
  add constraint vehicle_term_order check (term_end >= investment_period_end);
comment on column core.vehicle.investment_period_end is 'The last day the vehicle can make new investments.';
comment on column core.vehicle.term_end is 'The day the vehicle ends, without extensions.';

alter table core.sponsor_fund
  add column management_fee numeric(12,8) check (management_fee between 0 and 1),
  add column carried_interest numeric(12,8) check (carried_interest between 0 and 1),
  add column preferred_return numeric(12,8) check (preferred_return between 0 and 1),
  add column investment_period_end date,
  add column term_end date,
  add constraint sponsor_fund_term_order check (term_end >= investment_period_end);
comment on column core.sponsor_fund.management_fee is 'The yearly management fee as a share, as the fund''s documents state it.';
comment on column core.sponsor_fund.carried_interest is 'The manager''s share of the profit, as the fund''s documents state it.';
comment on column core.sponsor_fund.preferred_return is 'The yearly return investors get before the manager shares in the profit, as the fund''s documents state it.';
comment on column core.sponsor_fund.investment_period_end is 'The last day the fund can make new investments.';
comment on column core.sponsor_fund.term_end is 'The day the fund ends, without extensions.';

----------------------------------------------------------------------------------------------
-- A head office may be a city and a country and nothing else, or one of the two: they are kept as
-- somebody gave them. Coordinates still come as a pair and still never without both, so no point on
-- the map is without its name (decision 0017, as amended by decision 0041 D22).
----------------------------------------------------------------------------------------------
alter table core.portfolio_company drop constraint portfolio_company_hq_whole;
alter table core.portfolio_company add constraint portfolio_company_hq_whole check (
  num_nonnulls(hq_latitude, hq_longitude) in (0, 2)
  and (hq_latitude is null or num_nonnulls(hq_city, hq_country) = 2));

----------------------------------------------------------------------------------------------
-- The stages of a deal as a list, so that a file and a form can name the one a new deal is at. The
-- stages themselves stay the enum deal.stage and the transition table of docs/18 section 4; which
-- of them a deal may be brought in at is the rule of that section and not of this list.
----------------------------------------------------------------------------------------------
insert into core.taxonomy_term (domain, code, label, sort_order) values
  ('deal_stage', 'deal_stage.sourced', 'Sourced', 1),
  ('deal_stage', 'deal_stage.screening', 'Screening', 2),
  ('deal_stage', 'deal_stage.prescreen', 'Prescreen', 3),
  ('deal_stage', 'deal_stage.diligence', 'Diligence', 4),
  ('deal_stage', 'deal_stage.ic', 'IC', 5),
  ('deal_stage', 'deal_stage.approved', 'Approved', 6),
  ('deal_stage', 'deal_stage.closing', 'Closing', 7),
  ('deal_stage', 'deal_stage.closed', 'Closed', 8),
  ('deal_stage', 'deal_stage.passed', 'Passed', 9);

----------------------------------------------------------------------------------------------
-- What is kept of a fund follows the wall of its sponsor. The subquery runs under core.sponsor's own
-- policy, so the wall applies once, in one place, as pb.investment_visible does for a position.
----------------------------------------------------------------------------------------------
create or replace function pb.fund_visible(fund uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from core.sponsor_fund f join core.sponsor s on s.id = f.sponsor_id where f.id = fund)
$$;

----------------------------------------------------------------------------------------------
-- mon.fund_holding_value: what a sponsor's fund holds in one company at a date, as the fund states
-- it: what the whole fund invested, what its whole stake is worth, and its share of the company.
-- They are the fund's figures and never ours: our share of them is worked out where it is shown.
-- core.fund_holding stays the link that says the fund holds the company at all. A figure nobody
-- stated is null, never zero.
----------------------------------------------------------------------------------------------
create table mon.fund_holding_value (
  id uuid primary key default gen_random_uuid(),
  sponsor_fund_id uuid not null references core.sponsor_fund (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  as_of date not null,
  currency char(3) not null default 'USD',
  cost numeric(20,2) check (cost >= 0),
  value numeric(20,2),
  ownership numeric(12,8) check (ownership between 0 and 1),
  status text not null default 'record_status.draft' references core.taxonomy_term (code) check (status like 'record_status.%'),
  source_document_id uuid, source_page integer, source_locator text, extraction_run_id uuid, prompt_version text, model_id text,
  approved_by uuid references core.app_user (id), approved_at timestamptz, approval_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint fund_holding_value_states_something check (num_nonnulls(cost, value, ownership) > 0)
);
-- One row in force for a fund, a company and a date. A restatement supersedes it, and it stays
-- readable.
create unique index fund_holding_value_one_approved
  on mon.fund_holding_value (sponsor_fund_id, portfolio_company_id, as_of)
  where status = 'record_status.approved';
create index fund_holding_value_company_idx on mon.fund_holding_value (portfolio_company_id, as_of desc);

comment on table mon.fund_holding_value is
  'What a sponsor''s fund states of one company it holds at a date: the fund''s cost, value and share, kept as stated. A restatement supersedes the earlier row, which stays readable.';

-- The rule of what somebody stated is one rule, so its guard is the one of mon.position_statement
-- (migration 0055): an approved row never changes but to be superseded, and a superseded one is
-- read-only.
create trigger fund_holding_value_guard before update on mon.fund_holding_value
  for each row execute function mon.guard_position_statement();
create trigger fund_holding_value_no_delete before delete on mon.fund_holding_value
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('mon.fund_holding_value');
call audit.add_history('mon.fund_holding_value');

-- Written by whoever writes a cash flow or a statement, inside the wall of the fund's sponsor.
grant select, insert, update on mon.fund_holding_value to pb_app;
alter table mon.fund_holding_value enable row level security;
alter table mon.fund_holding_value force row level security;
create policy read_visible on mon.fund_holding_value for select to pb_app
  using (pb.is_authenticated() and pb.fund_visible(sponsor_fund_id));
call pb.add_write_policies('mon.fund_holding_value', array['operations', 'service'],
  'pb.fund_visible(sponsor_fund_id)');

-- The history is no wider than the table.
drop policy history_read on mon.fund_holding_value_history;
create policy history_read on mon.fund_holding_value_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.fund_visible((row_image->>'sponsor_fund_id')::uuid));

----------------------------------------------------------------------------------------------
-- The change history of the records every other one names (SEC-9.2). A position, a commitment and a
-- client had one; a vehicle, a sponsor, a fund and a company had only their audit events. The rows
-- on record when it begins each give the image they have, dated when they last changed, so that the
-- first change after it has something to be held against.
----------------------------------------------------------------------------------------------
call audit.add_history('core.vehicle');
call audit.add_history('core.sponsor');
call audit.add_history('core.sponsor_fund');
call audit.add_history('core.portfolio_company');

insert into core.vehicle_history (row_id, op, actor_id, at, row_image)
  select id, 'INSERT', updated_by, updated_at, to_jsonb(v) from core.vehicle v;
insert into core.sponsor_history (row_id, op, actor_id, at, row_image)
  select id, 'INSERT', updated_by, updated_at, to_jsonb(s) from core.sponsor s;
insert into core.sponsor_fund_history (row_id, op, actor_id, at, row_image)
  select id, 'INSERT', updated_by, updated_at, to_jsonb(f) from core.sponsor_fund f;
insert into core.portfolio_company_history (row_id, op, actor_id, at, row_image)
  select id, 'INSERT', updated_by, updated_at, to_jsonb(c) from core.portfolio_company c;

-- A sponsor's past, and the past of its funds with their terms, stay inside the sponsor's wall.
drop policy history_read on core.sponsor_history;
create policy history_read on core.sponsor_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.can_see_walled('sponsor', row_id));
drop policy history_read on core.sponsor_fund_history;
create policy history_read on core.sponsor_fund_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.can_see_walled('sponsor', (row_image->>'sponsor_id')::uuid));
