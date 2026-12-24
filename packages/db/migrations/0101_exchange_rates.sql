-- 0101 Exchange rates, and records in more than one currency (docs/03 sections 2 and 3, docs/05
-- SEC-2.1 and SEC-5.1, docs/08 section 19, decision 0041 D26).
-- One table is added: core.exchange_rate, what one unit of a currency was in US dollars on a day.
-- Every amount on record keeps the currency it was given in; what stands between two of them is this
-- table and nothing else. A rate leaves the book with the file or the form that brought it, as every
-- figure on record does (migration 0092, which this one comes after). Four checks that let a table
-- hold US dollars alone let it hold any currency: every row that passed before passes now, and no
-- other column, rule or grant changes.
-- Rollback note: drop core.exchange_rate_history and core.exchange_rate (the rates are lost, and with
-- them every figure that stands on one), then give the four checks below their first form again,
-- check (currency = 'USD'), which works only once no row holds another currency.

----------------------------------------------------------------------------------------------
-- core.exchange_rate: what one unit of a currency was in US dollars on a day, as somebody read it
-- off a source (docs/08 section 19). The dollar itself has no row: it is one on every day. A rate is
-- never worked out from another and never filled in: a day nobody gave a rate for has none, and the
-- calculation says so. Eight places, so that a cent at a rate is exact at the ten places a figure
-- travels with.
----------------------------------------------------------------------------------------------
create table core.exchange_rate (
  id uuid primary key default gen_random_uuid(),
  rate_date date not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$' and currency <> 'USD'),
  -- NaN orders above every number, so the range alone would pass it.
  dollars numeric(20,8) not null check (dollars > 0 and dollars <> 'NaN'),
  -- Who published it or where it was read, in the words of whoever gave it.
  note text,
  status text not null default 'record_status.draft' references core.taxonomy_term (code) check (status like 'record_status.%'),
  source_document_id uuid, source_page integer, source_locator text, extraction_run_id uuid, prompt_version text, model_id text,
  approved_by uuid references core.app_user (id), approved_at timestamptz, approval_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);

comment on table core.exchange_rate is
  'What one unit of a currency was in US dollars on a day. A corrected rate supersedes the earlier row, which stays readable.';

-- Kept as every stated figure is, under the guard of mon.position_statement (migration 0055): an
-- approved row never changes but to be superseded, and a superseded one is read-only. In the step of
-- a correction it is not asked: there a rate goes back to what it was, and to nothing else (0092).
create trigger exchange_rate_guard before update on core.exchange_rate
  for each row when (not pb.corrects()) execute function mon.guard_position_statement();
create trigger exchange_rate_no_delete before delete on core.exchange_rate
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('core.exchange_rate');
call audit.add_history('core.exchange_rate');
-- A file that brought rates can be taken back with them (migration 0092).
call pb.may_be_taken_out('core.exchange_rate');

-- One rate in force for a currency and a day: two would let one amount be worth two things. Its
-- order is also the one the rates are read in.
create unique index exchange_rate_one_approved on core.exchange_rate (currency, rate_date)
  where status = 'record_status.approved' and taken_out_by is null;

-- A rate says nothing of any position or client, and everyone sees figures that stand on it: read by
-- everyone who is signed in, as the lists are. Written by whoever writes a cash flow. The rules have
-- the form of migration 0068: what is the same for every row is asked once.
grant select, insert, update on core.exchange_rate to pb_app;
alter table core.exchange_rate enable row level security;
alter table core.exchange_rate force row level security;
create policy read_all on core.exchange_rate for select to pb_app
  using ((select pb.is_authenticated()));
call pb.add_write_policies('core.exchange_rate', array['operations', 'service']);
alter policy history_read on core.exchange_rate_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor'])));

----------------------------------------------------------------------------------------------
-- The tables that could hold US dollars alone hold the currency a figure was given in. What is
-- added up or compared across currencies is decided in docs/08 section 19, not by a column.
----------------------------------------------------------------------------------------------
alter table mon.underwriting_case drop constraint underwriting_case_currency_check;
alter table mon.underwriting_case add constraint underwriting_case_currency_check
  check (currency ~ '^[A-Z]{3}$');
alter table mon.security_class_version drop constraint security_class_version_currency_check;
alter table mon.security_class_version add constraint security_class_version_currency_check
  check (currency ~ '^[A-Z]{3}$');
alter table mon.capital_event drop constraint capital_event_currency_check;
alter table mon.capital_event add constraint capital_event_currency_check
  check (currency ~ '^[A-Z]{3}$');
alter table mon.holding_movement drop constraint holding_movement_currency_check;
alter table mon.holding_movement add constraint holding_movement_currency_check
  check (currency ~ '^[A-Z]{3}$');
