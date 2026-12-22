-- 0061 Securities held in a company: capitalization tables, their lines and capital events
-- (decision 0035, slice S7; docs/03 "Securities held in a company", docs/18 section 24, docs/08
-- rules 15.5 to 15.7). mon.capital_table is a company's share counts on a date as recorded through
-- one position, one row per version; mon.capital_table_line its count of one class, written with
-- one table version and immutable with it; mon.capital_event each change of a count or a term
-- between two tables, one row per version. Nothing derived is stored: the roll-forward, the
-- tie-out and the waterfall read the Current rows at read time.
--
-- Every row carries the position it was entered through (investment_id, the wall: D21) and that
-- position's company, and a version comes from an approved staged row of a securities intake of its
-- own position, as for the records of migration 0060. A record keeps one key across its versions
-- (record_key, the id of its first version). It starts Current; a correction is the record's next
-- version, which supersedes the Current one in the same transaction; an approver withdraws one
-- promoted in error, with a reason. Superseded and Withdrawn are final, a Current version changes
-- only by those two moves, and nothing is deleted (SEC-9.2, SEC-9.3). Every version names its
-- document or a note (SEC-9.4). Holder groups are counts only: no column names another holder
-- (SEC-6.4).
--
-- Two refusals of docs/18 section 24 come with these tables: a table that a later Current table of
-- its position was tied to is not withdrawn, and neither is the Current version of a class that a
-- Current table names (a new version corrects it; migration 0062 adds the holdings to what names a
-- class).
--
-- Access as in migration 0060 (SEC-5.1, SEC-5.3, SEC-5.4): operations, the deal team, approvers,
-- auditors and the system actor read a row inside the wall of its position; a viewer, investor
-- relations and a platform admin read none, and no history of one; the history is no wider than the
-- table. The system actor alone inserts and supersedes; an approver withdraws. An exception about a
-- capitalization table (ops.data_exception, entity mon.capital_table) is read only by someone who
-- reads that table, and an exception is worked only by someone who reads it.
--
-- Rollback note: recreate read_all on ops.data_exception as migration 0014 defines it (the five
-- clauses without mon.capital_table) and write_update on it as migration 0010 defines it (the role
-- check only); drop the trigger keep_class_in_use on
-- mon.security_class_version; drop mon.capital_event, mon.capital_table_line and mon.capital_table
-- with their history tables; drop the functions mon.keep_class_in_use, mon.security_class_named_by,
-- mon.guard_capital_event, mon.guard_capital_table_line, mon.keep_tied_table, mon.guard_capital_table,
-- mon.check_security_record_superseded, mon.check_security_class_position,
-- mon.check_security_record_update and mon.check_security_record_insert.

----------------------------------------------------------------------------------------------
-- The life of a versioned securities record other than a class version (docs/18 section 24),
-- shared by the tables here and by the holdings and vehicle shares of migration 0062. Like the
-- checks of migration 0060, they read under the caller's own row-level security: a row the
-- caller cannot read is passed over and left to the policies, which refuse the write, and a row
-- that does not exist to the foreign key.
----------------------------------------------------------------------------------------------
-- An insert: the record starts Current, through a position of company securities and from an
-- approved staged row of that position. Version 1 is its own record key (a table check); a later
-- version names the record's first version, through the same position, follows the highest version
-- of the record, and follows a Superseded one: a withdrawn record takes no later version.
create or replace function mon.check_security_record_insert(what text, tbl regclass, rec jsonb) returns void
language plpgsql as $$
declare
  entered_through uuid := (rec->>'investment_id')::uuid;
  company uuid := (rec->>'portfolio_company_id')::uuid;
  key_of_record uuid := (rec->>'record_key')::uuid;
  record_version integer := (rec->>'version')::integer;
  first_position uuid;
  first_company uuid;
  first_version integer;
  last_version integer;
  last_state mon.security_record_state;
begin
  if rec->>'state' <> 'Current' then
    raise exception 'a % starts Current: it exists once its staged row is promoted', what
      using errcode = 'P0001';
  end if;
  perform mon.check_security_position(entered_through, company);
  perform mon.check_security_source((rec->>'intake_row_id')::uuid, entered_through);
  if record_version = 1 then
    return;
  end if;
  execute format('select investment_id, portfolio_company_id, version from %s where id = $1', tbl)
    into first_position, first_company, first_version using key_of_record;
  if first_version is null then
    return;
  end if;
  if first_version <> 1 then
    raise exception 'a later version of a % names the first version of its record as its record key', what
      using errcode = 'P0001';
  end if;
  if first_position <> entered_through or first_company <> company then
    raise exception 'every version of a % is entered through the position of its first version', what
      using errcode = 'P0001';
  end if;
  execute format('select version, state from %s where record_key = $1 order by version desc limit 1', tbl)
    into last_version, last_state using key_of_record;
  if last_state = 'Withdrawn' then
    raise exception 'a withdrawn % takes no later version: it was promoted in error, and a new entry is a new record', what
      using errcode = 'P0001';
  end if;
  if record_version <> last_version + 1 then
    raise exception 'version % of a % follows version %', last_version + 1, what, last_version
      using errcode = 'P0001';
  end if;
end $$;

-- An update: a Current version changes only by being superseded or withdrawn, which change its state
-- and withdrawn reason and nothing else; Superseded and Withdrawn are final. Which role takes which
-- move is the policies'; the owner connection (migrations and the local seed) is held to the same
-- life.
create or replace function mon.check_security_record_update(what text, old_rec jsonb, new_rec jsonb) returns void
language plpgsql as $$
declare
  kept constant text[] := array['state', 'withdrawn_reason', 'updated_at', 'updated_by', 'row_version'];
begin
  if old_rec->>'state' <> 'Current' then
    raise exception '% % is % and never changes', what, old_rec->>'id', old_rec->>'state'
      using errcode = 'P0001';
  end if;
  if new_rec->>'state' = 'Current' then
    raise exception 'a Current % changes only by being superseded or withdrawn; a correction is a new version', what
      using errcode = 'P0001';
  end if;
  if (new_rec - kept) is distinct from (old_rec - kept) then
    raise exception 'superseding or withdrawing a % changes its state and withdrawn reason and nothing else', what
      using errcode = 'P0001';
  end if;
end $$;

-- A version is superseded only by a later version of the same record, promoted in the same
-- transaction after it (docs/18 section 24): checked when the transaction commits, as for a class
-- version in migration 0060. The trigger's argument names the record in the message.
create or replace function mon.check_security_record_superseded() returns trigger
language plpgsql as $$
declare
  later boolean;
begin
  execute format('select exists (select 1 from %s where record_key = $1 and version > $2)', tg_relid::regclass)
    into later using new.record_key, new.version;
  if not later then
    raise exception '% % is superseded only by a later version of its record, written in the same transaction', tg_argv[0], new.id
      using errcode = 'P0001';
  end if;
  return null;
end $$;

-- A class a record names is a class entered through the same position.
create or replace function mon.check_security_class_position(named_class uuid, entered_through uuid, what text) returns void
language plpgsql as $$
begin
  if named_class is not null and exists (
      select 1 from mon.security_class c where c.id = named_class and c.investment_id <> entered_through) then
    raise exception '% is a class of the position it is entered through', what using errcode = 'P0001';
  end if;
end $$;

----------------------------------------------------------------------------------------------
-- mon.capital_table: the company's share counts on a date (docs/08 rule 15.5). Only a complete
-- table feeds the waterfall (rule 15.7); a new table must tie to the one before it, rolled forward
-- by the events between (a staging finding, rule 15.5).
----------------------------------------------------------------------------------------------
create table mon.capital_table (
  id uuid primary key default gen_random_uuid(),
  -- The id of the record's first version: a correction keeps it.
  record_key uuid not null references mon.capital_table (id),
  version integer not null check (version >= 1),
  state mon.security_record_state not null default 'Current',
  revision_reason text check (char_length(btrim(revision_reason)) between 3 and 500),
  withdrawn_reason text check (char_length(btrim(withdrawn_reason)) between 3 and 500),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  as_of_date date not null,
  -- Whether the table lists every class the company has (only a complete one feeds the waterfall).
  is_complete boolean not null,
  -- The unissued option pool on the date.
  reserved_unissued_options numeric(24,8) check (reserved_unissued_options >= 0),
  -- Where it was read (SEC-9.4), the staged row it was promoted from, and the reading of a term
  -- document when it came from one.
  source_document_id uuid references doc.document (id),
  source_page integer check (source_page >= 1),
  source_locator text check (char_length(source_locator) <= 200),
  source_note text check (char_length(btrim(source_note)) between 1 and 500),
  intake_row_id uuid not null unique references stg.intake_row (id),
  extraction_run_id uuid references doc.extraction_run (id),
  prompt_version text,
  model_id text,
  -- Who submitted the staged row, everyone who corrected it, in order, and who approved it.
  entered_by uuid not null references core.app_user (id),
  changed_by uuid[] not null default '{}',
  approved_by uuid not null references core.app_user (id),
  approved_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (record_key, version),
  -- Every figure is a number: NaN orders above every number, so a range check alone passes it.
  constraint figures_are_numbers check ('NaN'::numeric <> all (array[reserved_unissued_options])),
  constraint first_version_is_its_record_key check ((version = 1) = (record_key = id)),
  constraint revision_reason_from_version_2 check (version = 1 or revision_reason is not null),
  constraint withdrawn_reason_when_withdrawn check ((state = 'Withdrawn') = (withdrawn_reason is not null)),
  constraint document_or_note check (source_document_id is not null or source_note is not null),
  constraint reading_all_or_none
    check ((extraction_run_id is null) = (prompt_version is null) and (extraction_run_id is null) = (model_id is null)),
  -- Two people (SEC-5.6): the approver neither submitted the row nor corrected it.
  constraint changed_by_names_people check (array_position(changed_by, null) is null),
  constraint approver_is_not_maker check (approved_by <> entered_by and not (approved_by = any (changed_by)))
);
-- One Current version per record, and one Current table per position and date.
create unique index capital_table_current_record_idx on mon.capital_table (record_key) where state = 'Current';
create unique index capital_table_current_date_idx on mon.capital_table (investment_id, as_of_date)
  where state = 'Current';
call pb.add_standard_columns_trigger('mon.capital_table');

create or replace function mon.guard_capital_table() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform mon.check_security_record_insert('capitalization table', tg_relid::regclass, to_jsonb(new));
    return new;
  end if;
  perform mon.check_security_record_update('capitalization table', to_jsonb(old), to_jsonb(new));
  return new;
end $$;
create trigger guard_table before insert or update on mon.capital_table
  for each row execute function mon.guard_capital_table();

-- Staging a table rolls the Current table before it forward and ties to it (rule 15.5), so a table
-- with a later Current table of its position is the base of that tie: it is not withdrawn, and a
-- new version corrects it. Checked once the row is written, so the policies refuse a role that may
-- not withdraw before this does; read under the caller's own policies, like every check here.
create or replace function mon.keep_tied_table() returns trigger
language plpgsql as $$
begin
  if exists (
      select 1 from mon.capital_table t
      where t.investment_id = old.investment_id and t.state = 'Current' and t.as_of_date > old.as_of_date) then
    raise exception 'capitalization table % is not withdrawn: a later Current table of its position was tied to it, and a new version corrects it', old.id
      using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger keep_tied_table after update on mon.capital_table
  for each row when (old.state = 'Current' and new.state = 'Withdrawn')
  execute function mon.keep_tied_table();
create trigger no_delete before delete on mon.capital_table
  for each row execute function pb.reject_mutation();
create constraint trigger superseded_by_later_version after update on mon.capital_table
  deferrable initially deferred
  for each row when (new.state = 'Superseded' and old.state <> 'Superseded')
  execute function mon.check_security_record_superseded('capitalization table');

----------------------------------------------------------------------------------------------
-- mon.capital_table_line: one class's count in one table version, written with a Current version
-- and immutable with it. The four holder groups are counts, never names (SEC-6.4).
----------------------------------------------------------------------------------------------
create table mon.capital_table_line (
  id uuid primary key default gen_random_uuid(),
  capital_table_id uuid not null references mon.capital_table (id),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  security_class_id uuid not null references mon.security_class (id),
  outstanding numeric(24,8) not null check (outstanding >= 0),
  held_by_sponsor numeric(24,8) check (held_by_sponsor >= 0),
  held_by_management numeric(24,8) check (held_by_management >= 0),
  held_by_co_investors numeric(24,8) check (held_by_co_investors >= 0),
  held_by_others numeric(24,8) check (held_by_others >= 0),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (capital_table_id, security_class_id),
  -- Every count is a number: NaN orders above every number and equals itself, so it would pass both
  -- checks below.
  constraint figures_are_numbers check ('NaN'::numeric <> all (array[
    outstanding, held_by_sponsor, held_by_management, held_by_co_investors, held_by_others])),
  -- When all four groups are given they are the whole count, and the groups given never exceed it.
  constraint holder_groups_sum_to_outstanding check (
    held_by_sponsor is null or held_by_management is null or held_by_co_investors is null or held_by_others is null
    or held_by_sponsor + held_by_management + held_by_co_investors + held_by_others = outstanding),
  constraint holder_groups_within_outstanding check (
    coalesce(held_by_sponsor, 0) + coalesce(held_by_management, 0) + coalesce(held_by_co_investors, 0)
      + coalesce(held_by_others, 0) <= outstanding)
);
create index capital_table_line_class_idx on mon.capital_table_line (security_class_id);
call pb.add_standard_columns_trigger('mon.capital_table_line');

create or replace function mon.guard_capital_table_line() returns trigger
language plpgsql as $$
declare
  table_state mon.security_record_state;
  table_position uuid;
  table_company uuid;
begin
  select t.state, t.investment_id, t.portfolio_company_id into table_state, table_position, table_company
  from mon.capital_table t where t.id = new.capital_table_id;
  if found then
    if table_position <> new.investment_id or table_company <> new.portfolio_company_id then
      raise exception 'a line is entered through the position of its capitalization table' using errcode = 'P0001';
    end if;
    if table_state <> 'Current' then
      raise exception 'a line is written with a Current capitalization table, not a % one', table_state
        using errcode = 'P0001';
    end if;
  end if;
  perform mon.check_security_class_position(new.security_class_id, new.investment_id, 'the class of a line');
  return new;
end $$;
create trigger guard_line before insert on mon.capital_table_line
  for each row execute function mon.guard_capital_table_line();
create trigger no_update before update on mon.capital_table_line
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on mon.capital_table_line
  for each row execute function pb.reject_mutation();

----------------------------------------------------------------------------------------------
-- mon.capital_event: a change of a count or a term on a date (docs/08 rules 15.1 to 15.5). The
-- database checks are structural only: which fields each kind needs is a staging finding.
----------------------------------------------------------------------------------------------
create table mon.capital_event (
  id uuid primary key default gen_random_uuid(),
  -- The id of the record's first version: a correction keeps it.
  record_key uuid not null references mon.capital_event (id),
  version integer not null check (version >= 1),
  state mon.security_record_state not null default 'Current',
  revision_reason text check (char_length(btrim(revision_reason)) between 3 and 500),
  withdrawn_reason text check (char_length(btrim(withdrawn_reason)) between 3 and 500),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  event_date date not null,
  -- The order within a date, when the documents give one.
  sequence smallint check (sequence >= 1),
  event_kind text not null references core.taxonomy_term (code) check (event_kind like 'capital_event_kind.%'),
  security_class_id uuid references mon.security_class (id),
  -- The class received in a conversion or an exercise.
  counter_class_id uuid references mon.security_class (id),
  -- The signed change to the class outstanding; for a transfer, the count moved, which changes none.
  shares numeric(24,8),
  -- The signed change to the counter class.
  counter_shares numeric(24,8),
  -- The issue, exercise, redemption or repurchase price.
  price_per_share numeric(24,10) check (price_per_share >= 0),
  split_from numeric(24,8) check (split_from > 0),
  split_to numeric(24,8) check (split_to > 0),
  new_conversion_price numeric(24,10) check (new_conversion_price > 0),
  -- The issue behind an adjustment: the record key of another event of the position.
  triggering_event_key uuid references mon.capital_event (id),
  dividend_per_share numeric(24,10) check (dividend_per_share >= 0),
  -- The form a dividend election chose.
  election text references core.taxonomy_term (code)
    check (election like 'dividend_form.%' and election <> 'dividend_form.election'),
  -- The unissued option pool after an expiry, a forfeiture or a pool change, from the company's notice.
  pool_after numeric(24,8) check (pool_after >= 0),
  currency char(3) not null default 'USD' check (currency = 'USD'),
  reason text check (char_length(btrim(reason)) between 3 and 500),
  -- Where it was read (SEC-9.4), the staged row it was promoted from, and the reading of a term
  -- document when it came from one.
  source_document_id uuid references doc.document (id),
  source_page integer check (source_page >= 1),
  source_locator text check (char_length(source_locator) <= 200),
  source_note text check (char_length(btrim(source_note)) between 1 and 500),
  intake_row_id uuid not null unique references stg.intake_row (id),
  extraction_run_id uuid references doc.extraction_run (id),
  prompt_version text,
  model_id text,
  -- Who submitted the staged row, everyone who corrected it, in order, and who approved it.
  entered_by uuid not null references core.app_user (id),
  changed_by uuid[] not null default '{}',
  approved_by uuid not null references core.app_user (id),
  approved_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (record_key, version),
  -- Every figure is a number: NaN orders above every number, so a range check alone passes it.
  constraint figures_are_numbers check ('NaN'::numeric <> all (array[
    shares, counter_shares, price_per_share, split_from, split_to, new_conversion_price,
    dividend_per_share, pool_after])),
  constraint first_version_is_its_record_key check ((version = 1) = (record_key = id)),
  constraint revision_reason_from_version_2 check (version = 1 or revision_reason is not null),
  constraint withdrawn_reason_when_withdrawn check ((state = 'Withdrawn') = (withdrawn_reason is not null)),
  constraint class_unless_pool_change
    check (security_class_id is not null or event_kind = 'capital_event_kind.pool_change'),
  constraint counter_is_another_class check (counter_class_id <> security_class_id),
  constraint split_from_and_to_together check ((split_from is null) = (split_to is null)),
  constraint trigger_is_another_event check (triggering_event_key <> record_key),
  constraint reason_for_unexplained_and_pool_change check (
    reason is not null or event_kind not in ('capital_event_kind.unexplained_difference', 'capital_event_kind.pool_change')),
  constraint document_or_note check (source_document_id is not null or source_note is not null),
  constraint reading_all_or_none
    check ((extraction_run_id is null) = (prompt_version is null) and (extraction_run_id is null) = (model_id is null)),
  -- Two people (SEC-5.6): the approver neither submitted the row nor corrected it.
  constraint changed_by_names_people check (array_position(changed_by, null) is null),
  constraint approver_is_not_maker check (approved_by <> entered_by and not (approved_by = any (changed_by)))
);
create unique index capital_event_current_record_idx on mon.capital_event (record_key) where state = 'Current';
create index capital_event_investment_idx on mon.capital_event (investment_id, event_date);
call pb.add_standard_columns_trigger('mon.capital_event');

create or replace function mon.guard_capital_event() returns trigger
language plpgsql as $$
declare
  trigger_position uuid;
  trigger_version integer;
begin
  if tg_op = 'UPDATE' then
    perform mon.check_security_record_update('capital event', to_jsonb(old), to_jsonb(new));
    return new;
  end if;
  perform mon.check_security_record_insert('capital event', tg_relid::regclass, to_jsonb(new));
  perform mon.check_security_class_position(new.security_class_id, new.investment_id, 'the class of a capital event');
  perform mon.check_security_class_position(new.counter_class_id, new.investment_id, 'the class an event converts or exercises into');
  if new.triggering_event_key is not null then
    select e.investment_id, e.version into trigger_position, trigger_version
    from mon.capital_event e where e.id = new.triggering_event_key;
    if found and (trigger_version <> 1 or trigger_position <> new.investment_id) then
      raise exception 'the issue behind an adjustment is a capital event of the same position, named by its record key'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger guard_event before insert or update on mon.capital_event
  for each row execute function mon.guard_capital_event();
create trigger no_delete before delete on mon.capital_event
  for each row execute function pb.reject_mutation();
create constraint trigger superseded_by_later_version after update on mon.capital_event
  deferrable initially deferred
  for each row when (new.state = 'Superseded' and old.state <> 'Superseded')
  execute function mon.check_security_record_superseded('capital event');

----------------------------------------------------------------------------------------------
-- A class in use keeps its Current versions (docs/18 section 24): the Current version of a class
-- that a Current capitalization table names is not withdrawn; a new version corrects it. Checked
-- once the row is written, so the policies refuse a role that may not withdraw first. What names a
-- class is read under the caller's own policies: whoever may withdraw a version reads the tables of
-- its position. Migration 0062 adds a Current holding movement to what names a class.
----------------------------------------------------------------------------------------------
create or replace function mon.security_class_named_by(named_class uuid) returns text
language sql stable as $$
  select case when exists (
      select 1 from mon.capital_table_line l join mon.capital_table t on t.id = l.capital_table_id
      where l.security_class_id = named_class and t.state = 'Current')
    then 'a Current capitalization table' end
$$;

create or replace function mon.keep_class_in_use() returns trigger
language plpgsql as $$
declare
  named_by text := mon.security_class_named_by(old.class_id);
begin
  if named_by is not null then
    raise exception 'class version % is not withdrawn: % names its class, and a new version corrects it', old.id, named_by
      using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger keep_class_in_use after update on mon.security_class_version
  for each row when (old.state = 'Current' and new.state = 'Withdrawn')
  execute function mon.keep_class_in_use();

----------------------------------------------------------------------------------------------
-- History, grants and policies, as for the records of migration 0060.
----------------------------------------------------------------------------------------------
call audit.add_history('mon.capital_table');
call audit.add_history('mon.capital_table_line');
call audit.add_history('mon.capital_event');

-- Exactly what the policies allow: rows are inserted whole and never deleted; a line never
-- changes, and a version takes only the columns of its two moves.
grant select, insert on mon.capital_table, mon.capital_table_line, mon.capital_event to pb_app;
grant update (state, withdrawn_reason) on mon.capital_table, mon.capital_event to pb_app;

alter table mon.capital_table enable row level security;
alter table mon.capital_table force row level security;
alter table mon.capital_table_line enable row level security;
alter table mon.capital_table_line force row level security;
alter table mon.capital_event enable row level security;
alter table mon.capital_event force row level security;

-- A row follows the position it was entered through, and of those who can open the position only
-- the working roles and the system actor read it (SEC-5.4).
create policy read_working_roles on mon.capital_table for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.capital_table for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
-- Two update policies, one per move: the system actor supersedes and never withdraws, and an
-- approver withdraws and never supersedes.
create policy supersede_service on mon.capital_table for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id) and state = 'Superseded');
create policy withdraw_approver on mon.capital_table for update to pb_app
  using (pb.has_role('approver') and pb.investment_visible(investment_id))
  with check (pb.has_role('approver') and pb.investment_visible(investment_id) and state = 'Withdrawn');

create policy read_working_roles on mon.capital_table_line for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.capital_table_line for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));

create policy read_working_roles on mon.capital_event for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.capital_event for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
create policy supersede_service on mon.capital_event for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id) and state = 'Superseded');
create policy withdraw_approver on mon.capital_event for update to pb_app
  using (pb.has_role('approver') and pb.investment_visible(investment_id))
  with check (pb.has_role('approver') and pb.investment_visible(investment_id) and state = 'Withdrawn');

-- The history is no wider than the table (the pattern of migrations 0027 and 0060): the three roles
-- that read history, inside the wall of the position each image names.
drop policy history_read on mon.capital_table_history;
create policy history_read on mon.capital_table_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
drop policy history_read on mon.capital_table_line_history;
create policy history_read on mon.capital_table_line_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
drop policy history_read on mon.capital_event_history;
create policy history_read on mon.capital_event_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));

----------------------------------------------------------------------------------------------
-- ops.data_exception: migrations 0010, 0012 and 0014 wall an exception about a staged row, a
-- document, an extraction run or a change request by that record's own policy. The roll-forward of
-- docs/08 rule 15.5 opens an exception about a capitalization table when a new table does not tie;
-- the same rule now covers it, so an exception about a walled position's table stays inside the
-- wall and is read by no one who reads no table (SEC-5.3, SEC-5.4). An update with no WHERE clause
-- meets the update policy alone, so it carries the same clauses: operations works only the
-- exceptions it reads. The column grant of migration 0010 is unchanged.
----------------------------------------------------------------------------------------------
drop policy read_all on ops.data_exception;
create policy read_all on ops.data_exception for select to pb_app
  using (pb.is_authenticated()
    and (entity <> 'stg.intake_row' or exists (select 1 from stg.intake_row r where r.id = entity_id))
    and (entity <> 'stg.valuation' or exists (select 1 from stg.valuation v where v.id = entity_id))
    and (entity <> 'doc.extraction_run' or exists (select 1 from doc.extraction_run x where x.id = entity_id))
    and (entity <> 'doc.document' or exists (select 1 from doc.document d where d.id = entity_id))
    and (entity <> 'mon.deal_change_request' or exists (select 1 from mon.deal_change_request c where c.id = entity_id))
    and (entity <> 'mon.capital_table' or exists (select 1 from mon.capital_table t where t.id = entity_id)));
drop policy write_update on ops.data_exception;
create policy write_update on ops.data_exception for update to pb_app
  using (pb.has_role('operations')
    and (entity <> 'stg.intake_row' or exists (select 1 from stg.intake_row r where r.id = entity_id))
    and (entity <> 'stg.valuation' or exists (select 1 from stg.valuation v where v.id = entity_id))
    and (entity <> 'doc.extraction_run' or exists (select 1 from doc.extraction_run x where x.id = entity_id))
    and (entity <> 'doc.document' or exists (select 1 from doc.document d where d.id = entity_id))
    and (entity <> 'mon.deal_change_request' or exists (select 1 from mon.deal_change_request c where c.id = entity_id))
    and (entity <> 'mon.capital_table' or exists (select 1 from mon.capital_table t where t.id = entity_id)))
  with check (pb.has_role('operations')
    and (entity <> 'stg.intake_row' or exists (select 1 from stg.intake_row r where r.id = entity_id))
    and (entity <> 'stg.valuation' or exists (select 1 from stg.valuation v where v.id = entity_id))
    and (entity <> 'doc.extraction_run' or exists (select 1 from doc.extraction_run x where x.id = entity_id))
    and (entity <> 'doc.document' or exists (select 1 from doc.document d where d.id = entity_id))
    and (entity <> 'mon.deal_change_request' or exists (select 1 from mon.deal_change_request c where c.id = entity_id))
    and (entity <> 'mon.capital_table' or exists (select 1 from mon.capital_table t where t.id = entity_id)));
