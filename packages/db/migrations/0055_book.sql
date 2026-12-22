-- 0055 The book: what others state about a position, other names of a record, and how a first date
-- is known (docs/03 sections 1, 2 and 5, docs/05 SEC-2.1, SEC-5.1 to SEC-5.3 and SEC-9.1, docs/18
-- section 2, decision 0041 D6, D8 and D9).
-- Everything the team records, from a file or a form, is staged in stg.intake_row with the source
-- 'book' or 'entry', approved by a person and then written. The source of a staged file is text
-- with no list in the database, so the two new ones need no change here.
-- No table and no column that exists is renamed, dropped or retyped. One index is made again to let
-- more in: company_alias_normalized_key.
-- Rollback note: recreate pb.intake_row_visible(jsonb) as migration 0009 wrote it and the index
-- company_alias_normalized_key as migration 0010 did; drop the policy system_keeps_name on
-- core.company_alias; drop the column reading of stg.intake_file, the column entry_date_basis of
-- core.investment and the column date_basis of core.commitment; drop core.record_alias_history and
-- core.record_alias, then mon.position_statement_history and mon.position_statement, then function
-- mon.guard_position_statement(). What was recorded from schedules and statements, and every name
-- kept, is lost with the tables.

----------------------------------------------------------------------------------------------
-- mon.position_statement: a position as someone else states it at a date (decision 0041 D8). A
-- schedule of holdings and a capital account statement give totals to a date, not dated flows, so
-- they are kept as stated and never turned into flows. The dated flows on record are the source of
-- paid in and distributions while they hold what the latest approved statement says; where they
-- fall short of it, its totals are, with the flows since (docs/08 section 18). Paid in,
-- distributions and the amounts of a period are positive as stated;
-- a gain and a value are signed, and so is an unfunded amount, which a statement may show as
-- negative when more was called than committed. A figure nobody stated is null, never zero.
----------------------------------------------------------------------------------------------
create table mon.position_statement (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid references core.investment (id),
  commitment_id uuid references core.commitment (id),
  as_of date not null,
  -- The first day of the period the amounts "in the period" cover.
  period_start date,
  source_kind text not null check (source_kind in ('schedule', 'capital_account')),
  currency char(3) not null default 'USD',
  committed numeric(20,2) check (committed >= 0),
  cost numeric(20,2) check (cost >= 0),
  paid_in numeric(20,2) check (paid_in >= 0),
  distributions numeric(20,2) check (distributions >= 0),
  recallable numeric(20,2) check (recallable >= 0),
  unfunded numeric(20,2),
  opening numeric(20,2),
  contributions_in_period numeric(20,2) check (contributions_in_period >= 0),
  distributions_in_period numeric(20,2) check (distributions_in_period >= 0),
  fees_in_period numeric(20,2) check (fees_in_period >= 0),
  gain_in_period numeric(20,2),
  value numeric(20,2),
  ownership numeric(12,8),
  stated_multiple numeric(12,6),
  stated_irr numeric(12,8),
  note text,
  status text not null default 'record_status.draft' references core.taxonomy_term (code) check (status like 'record_status.%'),
  source_document_id uuid, source_page integer, source_locator text, extraction_run_id uuid, prompt_version text, model_id text,
  approved_by uuid references core.app_user (id), approved_at timestamptz, approval_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint position_statement_one_position check (num_nonnulls(investment_id, commitment_id) = 1),
  -- A statement with no figure states nothing: a remark alone is not kept here.
  constraint position_statement_states_something check (num_nonnulls(
    committed, cost, paid_in, distributions, recallable, unfunded, opening, contributions_in_period,
    distributions_in_period, fees_in_period, gain_in_period, value, ownership, stated_multiple, stated_irr) > 0),
  check (period_start is null or period_start <= as_of)
);
-- One statement in force for a position, a date and a source. The two sources stand side by side:
-- a schedule and a capital account statement of one date are two people's figures, both kept.
create unique index position_statement_one_approved
  on mon.position_statement (investment_id, commitment_id, as_of, source_kind) nulls not distinct
  where status = 'record_status.approved';
create index position_statement_investment_idx on mon.position_statement (investment_id, as_of desc);
create index position_statement_commitment_idx on mon.position_statement (commitment_id, as_of desc);

comment on table mon.position_statement is
  'What a schedule or a capital account statement states about one position at a date, kept as stated. A restatement supersedes the earlier row, which stays readable.';

-- An approved statement is what was stated: it never changes. A restatement supersedes it, which is
-- the only change it takes, and a superseded row is read-only.
create or replace function mon.guard_position_statement() returns trigger
language plpgsql as $$
declare
  bookkeeping constant text[] := array['status', 'updated_at', 'updated_by', 'row_version'];
begin
  if old.status = 'record_status.superseded' then
    raise exception 'statement % is superseded and read-only; record a new one', old.id using errcode = 'P0001';
  end if;
  if old.status = 'record_status.approved'
    and (new.status <> 'record_status.superseded'
      or (to_jsonb(new) - bookkeeping) <> (to_jsonb(old) - bookkeeping)) then
    raise exception 'statement % is approved: it can only be superseded, with every figure as it was', old.id
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger position_statement_guard before update on mon.position_statement
  for each row execute function mon.guard_position_statement();
create trigger position_statement_no_delete before delete on mon.position_statement
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('mon.position_statement');
call audit.add_history('mon.position_statement');

-- Read and written as mon.cash_flow is: through the position or the commitment it is about, so the
-- wall on a position and the entitlement to a client apply once, in one place.
grant select, insert, update on mon.position_statement to pb_app;
alter table mon.position_statement enable row level security;
alter table mon.position_statement force row level security;
create policy read_visible on mon.position_statement for select to pb_app
  using ((investment_id is not null and pb.investment_visible(investment_id))
    or (investment_id is null and pb.commitment_visible(commitment_id)));
call pb.add_write_policies('mon.position_statement', array['operations', 'service'],
  '(investment_id is not null and pb.investment_visible(investment_id)) or (investment_id is null and pb.commitment_visible(commitment_id))');

-- The history is no wider than the table (as migration 0027 did for a package).
drop policy history_read on mon.position_statement_history;
create policy history_read on mon.position_statement_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and case when row_image->>'investment_id' is not null
      then pb.investment_visible((row_image->>'investment_id')::uuid)
      else pb.commitment_visible((row_image->>'commitment_id')::uuid) end);

----------------------------------------------------------------------------------------------
-- core.record_alias: another name a vehicle, a sponsor or a client goes by, so a file that uses it
-- finds the record. Companies and funds keep their own tables (core.company_alias, core.fund_alias).
-- Matched exactly after normalization and never fuzzily (docs/03 section 5): unique among vehicles,
-- among sponsors and among clients, without case, spaces and punctuation, so a match is never
-- ambiguous. Letters of any script count, as they do where names are compared (@pb/validation).
-- One reference per kind of record, so the database itself refuses a name for a record that is not
-- there.
----------------------------------------------------------------------------------------------
create table core.record_alias (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references core.vehicle (id),
  sponsor_id uuid references core.sponsor (id),
  client_id uuid references core.client (id),
  alias text not null check (alias ~ '[^[:space:][:punct:]]'),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint record_alias_one_record check (num_nonnulls(vehicle_id, sponsor_id, client_id) = 1)
);
create unique index record_alias_vehicle_key
  on core.record_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where vehicle_id is not null;
create unique index record_alias_sponsor_key
  on core.record_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where sponsor_id is not null;
create unique index record_alias_client_key
  on core.record_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where client_id is not null;
call pb.add_standard_columns_trigger('core.record_alias');
call audit.add_history('core.record_alias');

-- Read by whoever reads the record and written by whoever writes it: a vehicle's and a client's by
-- operations and the system actor, a sponsor's by the deal team as well, inside its wall.
grant select, insert, update on core.record_alias to pb_app;
alter table core.record_alias enable row level security;
alter table core.record_alias force row level security;
create policy read_visible on core.record_alias for select to pb_app
  using (pb.is_authenticated() and case
    when sponsor_id is not null then pb.can_see_walled('sponsor', sponsor_id)
    when client_id is not null then pb.sees_all_clients() or pb.entitled_client(client_id)
    else true end);
call pb.add_write_policies('core.record_alias', array['deal_team', 'operations', 'service'],
  'case when sponsor_id is not null then pb.can_see_walled(''sponsor'', sponsor_id) else pb.has_any_role(array[''operations'', ''service'']) end');

drop policy history_read on core.record_alias_history;
create policy history_read on core.record_alias_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and (row_image->>'sponsor_id' is null
      or pb.can_see_walled('sponsor', (row_image->>'sponsor_id')::uuid)));

-- The name of a company is kept the same way once a person has said it is the same company and the
-- row that carries it is approved; the system actor writes it, as it writes the row. No person's
-- rights change: operations and platform admins maintain the list as before (migration 0010).
create policy system_keeps_name on core.company_alias for insert to pb_app
  with check (pb.has_role('service'));

-- The index of migration 0010 took every letter outside a to z out before it compared, so two names
-- in another script were one name to it. It keeps its name and its purpose, and tells them apart as
-- the indexes above do.
drop index core.company_alias_normalized_key;
create unique index company_alias_normalized_key
  on core.company_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g')));

----------------------------------------------------------------------------------------------
-- How a first date is known. A schedule often gives no entry date and the column takes no null, so
-- the first date on record for the position stands in for it and the record says so: 'stated' is a
-- date someone gave, 'first_on_record' the earliest date the record can prove. No figure is worked
-- out from which it is.
----------------------------------------------------------------------------------------------
alter table core.investment
  add column entry_date_basis text not null default 'stated' check (entry_date_basis in ('stated', 'first_on_record'));
alter table core.commitment
  add column date_basis text not null default 'stated' check (date_basis in ('stated', 'first_on_record'));
comment on column core.investment.entry_date_basis is
  'stated: someone gave the entry date. first_on_record: no one did, and entry_date is the earliest date on record for the position.';
comment on column core.commitment.date_basis is
  'stated: someone gave the commitment date. first_on_record: no one did, and commitment_date is the earliest date on record for the commitment.';

----------------------------------------------------------------------------------------------
-- What the reader made of a staged file (sources 'book' and 'entry'): the sheets, what each column
-- was read as, what was left out and why, and the SHA-256 of the file itself. Null for every other
-- source. It never holds a cell of a row that is behind a wall (apps/api/src/book).
----------------------------------------------------------------------------------------------
alter table stg.intake_file add column reading jsonb;

----------------------------------------------------------------------------------------------
-- A staged row of the book can be about several records that carry a wall: a holding of a position,
-- its sponsor, a deal. payload.about lists them ({"entity", "id"}), and the row is read by whoever
-- reads every one of them. A row of any other source carries payload.link alone and reads as before.
-- Anything the list holds that is not one of the three, and a list that is not a list, is closed.
----------------------------------------------------------------------------------------------
create or replace function pb.intake_row_visible(payload jsonb) returns boolean
language sql stable as $$
  select ((payload->'link'->>'investmentId') is null
      or pb.investment_visible((payload->'link'->>'investmentId')::uuid))
    and (case
      when payload->'about' is null then true
      when jsonb_typeof(payload->'about') <> 'array' then false
      else not exists (
        select 1
        from jsonb_array_elements(payload->'about') as a
        where not coalesce(case a->>'entity'
          when 'investment' then pb.investment_visible((a->>'id')::uuid)
          when 'sponsor' then pb.can_see_walled('sponsor', (a->>'id')::uuid)
          when 'opportunity' then pb.opportunity_visible((a->>'id')::uuid)
        end, false))
    end)
$$;
