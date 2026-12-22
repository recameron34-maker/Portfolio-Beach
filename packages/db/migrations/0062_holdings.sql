-- 0062 Securities held in a company: our holdings, our share of a vehicle, and who said that the
-- classes on record are all there are (decision 0035, slice S8; decision 0041, D21; docs/03
-- "Securities held in a company", docs/18 section 24, docs/08 rules 15.5, 15.7 and 15.10).
-- mon.holding_movement is each change to what a position holds of one class (a purchase, PIK shares,
-- a conversion in or out, a split, an exercise, a transfer, a sale, a redemption or a
-- cancellation), with signed shares and signed cost, one row per version; mon.vehicle_interest is
-- our share of the vehicle a position holds its shares through, on a date, one row per version (D4,
-- D5). Nothing derived is stored: our shares on a date are the sum of the Current movements to it,
-- times the latest Current share of the vehicle when they are held through one, and the cost
-- relieved on a disposal is entered from the fund accounting record, never computed. A cost nobody
-- gave is null, never zero.
--
-- Both are versioned records with the life of migration 0060 (mon.check_security_record_insert and
-- mon.check_security_record_update): every row carries the position it was entered through and
-- that position's company, comes from a staged row about that position, starts Current, is corrected
-- by its next version in the same transaction and withdrawn by an approver with a reason, and is
-- never edited or deleted (SEC-9.2, SEC-9.3, SEC-9.4). A movement names a class of its own
-- position, and when one is on record, the company event it belongs to (a capital event of the same
-- position, by its record key) and the approved cash flow of the same position that a sale, a
-- redemption or cash in lieu produced; the cash itself stays in mon.cash_flow. The sign of the
-- shares and of the cost follows the kind of movement.
--
-- The refusal of docs/18 section 24 that migration 0061 began now covers a holding too: the Current
-- version of a class that a Current movement names is not withdrawn, and a new version corrects it.
--
-- Access as in migrations 0060 and 0061 (SEC-5.1, SEC-5.3, SEC-5.4): operations, the deal team,
-- approvers, auditors and the system actor read a row inside the wall of its position; a viewer,
-- investor relations and a platform admin read none, and no history of one; the history is no
-- wider than the table. The system actor alone inserts and supersedes; an approver withdraws, and
-- so does the system a movement that a correction of its form leaves nothing of, on the command of
-- whoever sends it.
--
-- mon.class_list_statement is a person's word that the classes recorded through a position are all
-- the company has, or that they are not, with who said it and when. It is what the counts of a row
-- at a time cannot say of themselves, and what the waterfall needs (rule 15.7). It names the
-- classes on record when it was said, so a class recorded later ends it. It is no figure: whoever
-- may approve a row of the book says it in their own name, and says it again to change it.
--
-- Rollback note: recreate mon.security_class_named_by as migration 0061 defines it (a Current
-- capitalization table and a Current right); drop mon.class_list_statement, mon.vehicle_interest and
-- mon.holding_movement with their history tables; drop the functions mon.guard_class_list_statement,
-- mon.guard_vehicle_interest and mon.guard_holding_movement.

----------------------------------------------------------------------------------------------
-- mon.holding_movement: a change to what the position holds of one class (D4; docs/08 rules 15.5
-- and 15.10). Held through a vehicle, it records the vehicle's shares and cost, and our share of
-- the vehicle is a record of its own (D5). Which fields each kind needs beyond the signs is a
-- staging finding, not a database check.
----------------------------------------------------------------------------------------------
create table mon.holding_movement (
  id uuid primary key default gen_random_uuid(),
  -- The id of the record's first version: a correction keeps it.
  record_key uuid not null references mon.holding_movement (id),
  version integer not null check (version >= 1),
  state mon.security_record_state not null default 'Current',
  revision_reason text check (char_length(btrim(revision_reason)) between 1 and 500),
  withdrawn_reason text check (char_length(btrim(withdrawn_reason)) between 3 and 500),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  -- A class entered through the same position (the guard below).
  security_class_id uuid not null references mon.security_class (id),
  movement_date date not null,
  movement_kind text not null references core.taxonomy_term (code) check (movement_kind like 'movement_kind.%'),
  -- Held directly, or through a vehicle whose shares and cost these are.
  held_via text not null references core.taxonomy_term (code) check (held_via like 'held_via.%'),
  -- The signed change to the shares held: a sign that follows the kind (the check below).
  shares numeric(24,8) not null check (shares <> 0),
  -- The signed change to the cost: added, relieved, or none for PIK shares and a split; null when
  -- the source does not say what the shares cost.
  cost numeric(20,2),
  currency char(3) not null default 'USD' check (currency = 'USD'),
  -- The approved cash flow of the same position that a sale, a redemption or cash in lieu
  -- produced, when one is on record (the guard below).
  cash_flow_id uuid references mon.cash_flow (id),
  -- The company event the movement belongs to: the record key of a capital event of the same
  -- position (the guard below).
  capital_event_key uuid references mon.capital_event (id),
  -- Where it was read (SEC-9.4), the staged row it was promoted from, and the reading of a term
  -- document when it came from one.
  source_document_id uuid references doc.document (id),
  source_page integer check (source_page >= 1),
  source_locator text check (char_length(source_locator) <= 200),
  source_note text check (char_length(btrim(source_note)) between 1 and 4000),
  intake_row_id uuid not null references stg.intake_row (id),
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
  -- A row of the book states what is held from a day on, so a row for an earlier day also changes
  -- what the movement after it adds: one version of each record it touches, and one record of its
  -- own at most (the index below).
  unique (intake_row_id, record_key),
  -- Every figure is a number: NaN orders above every number, so the sign checks alone pass it.
  constraint figures_are_numbers check ('NaN'::numeric <> all (array[shares, cost])),
  constraint first_version_is_its_record_key check ((version = 1) = (record_key = id)),
  constraint revision_reason_from_version_2 check (version = 1 or revision_reason is not null),
  constraint withdrawn_reason_when_withdrawn check ((state = 'Withdrawn') = (withdrawn_reason is not null)),
  -- Shares come in on a purchase, PIK shares, a conversion in, an exercise in and a transfer in, go
  -- out on the outs, a sale, a redemption and a cancellation, and either way on a split. A kind in
  -- neither list is refused until this check names it.
  constraint sign_of_shares_follows_kind check (
    movement_kind = 'movement_kind.split'
    or (movement_kind in ('movement_kind.purchase', 'movement_kind.pik_shares', 'movement_kind.conversion_in',
          'movement_kind.exercise_in', 'movement_kind.transfer_in') and shares > 0)
    or (movement_kind in ('movement_kind.conversion_out', 'movement_kind.exercise_out', 'movement_kind.transfer_out',
          'movement_kind.sale', 'movement_kind.redemption', 'movement_kind.cancellation') and shares < 0)),
  -- Cost is added when shares come in and relieved when they go out, and PIK shares and a split
  -- carry none. Zero is allowed on the others: shares carried at no cost (PIK shares converted,
  -- transferred or sold later) add or relieve none.
  constraint sign_of_cost_follows_kind check (
    (movement_kind in ('movement_kind.pik_shares', 'movement_kind.split') and cost is not distinct from 0)
    or (movement_kind in ('movement_kind.purchase', 'movement_kind.conversion_in', 'movement_kind.exercise_in',
          'movement_kind.transfer_in') and cost >= 0)
    or (movement_kind in ('movement_kind.conversion_out', 'movement_kind.exercise_out', 'movement_kind.transfer_out',
          'movement_kind.sale', 'movement_kind.redemption', 'movement_kind.cancellation') and cost <= 0)),
  constraint document_or_note check (source_document_id is not null or source_note is not null),
  constraint reading_all_or_none
    check ((extraction_run_id is null) = (prompt_version is null) and (extraction_run_id is null) = (model_id is null)),
  constraint changed_by_names_people check (array_position(changed_by, null) is null)
);
-- One Current version per record, and one new record per staged row.
create unique index holding_movement_current_record_idx on mon.holding_movement (record_key) where state = 'Current';
create unique index holding_movement_new_record_idx on mon.holding_movement (intake_row_id) where version = 1;
create index holding_movement_investment_idx on mon.holding_movement (investment_id, movement_date);
create index holding_movement_class_idx on mon.holding_movement (security_class_id);
call pb.add_standard_columns_trigger('mon.holding_movement');

-- What a movement names is of its own position: its class, the company event it belongs to (named
-- by its record key, the first version, as the issue behind an adjustment is) and the cash flow
-- (approved when the movement is written). Read under the caller's own policies, like every check
-- of migrations 0060 and 0061: a row the caller cannot read is passed over and left to the
-- policies, which refuse the write, and a row that does not exist to the foreign key.
create or replace function mon.guard_holding_movement() returns trigger
language plpgsql as $$
declare
  event_position uuid;
  event_version integer;
  flow_position uuid;
  flow_status text;
begin
  if tg_op = 'UPDATE' then
    perform mon.check_security_record_update('holding movement', to_jsonb(old), to_jsonb(new));
    return new;
  end if;
  perform mon.check_security_record_insert('holding movement', tg_relid::regclass, to_jsonb(new));
  perform mon.check_security_class_position(new.security_class_id, new.investment_id, 'the class of a holding movement');
  if new.capital_event_key is not null then
    select e.investment_id, e.version into event_position, event_version
    from mon.capital_event e where e.id = new.capital_event_key;
    if found and (event_version <> 1 or event_position <> new.investment_id) then
      raise exception 'the company event a movement belongs to is a capital event of the same position, named by its record key'
        using errcode = 'P0001';
    end if;
  end if;
  if new.cash_flow_id is not null then
    select f.investment_id, f.status into flow_position, flow_status
    from mon.cash_flow f where f.id = new.cash_flow_id;
    if found and flow_position is distinct from new.investment_id then
      raise exception 'a movement names a cash flow of the position it is entered through' using errcode = 'P0001';
    end if;
    if found and flow_status <> 'record_status.approved' then
      raise exception 'a movement names an approved cash flow, not a % one', replace(flow_status, 'record_status.', '')
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger guard_movement before insert or update on mon.holding_movement
  for each row execute function mon.guard_holding_movement();
create constraint trigger taken_in after insert on mon.holding_movement
  deferrable initially deferred for each row execute function mon.check_security_taken_in();
create trigger no_delete before delete on mon.holding_movement
  for each row execute function pb.reject_mutation();
create constraint trigger superseded_by_later_version after update on mon.holding_movement
  deferrable initially deferred
  for each row when (new.state = 'Superseded' and old.state <> 'Superseded')
  execute function mon.check_security_record_superseded('holding movement');

----------------------------------------------------------------------------------------------
-- mon.vehicle_interest: our share of the vehicle a position holds its shares through, on a date
-- (D5). Where an approved capital account statement states our share for the same date, the two
-- are compared at staging and a difference is a finding; neither is copied into the other.
----------------------------------------------------------------------------------------------
create table mon.vehicle_interest (
  id uuid primary key default gen_random_uuid(),
  -- The id of the record's first version: a correction keeps it.
  record_key uuid not null references mon.vehicle_interest (id),
  version integer not null check (version >= 1),
  state mon.security_record_state not null default 'Current',
  revision_reason text check (char_length(btrim(revision_reason)) between 1 and 500),
  withdrawn_reason text check (char_length(btrim(withdrawn_reason)) between 3 and 500),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  as_of_date date not null,
  -- Our share of the vehicle, above zero and at most the whole of it.
  share_of_vehicle numeric(12,8) not null check (share_of_vehicle > 0 and share_of_vehicle <= 1),
  -- Where it was read (SEC-9.4), the staged row it was promoted from, and the reading of a term
  -- document when it came from one.
  source_document_id uuid references doc.document (id),
  source_page integer check (source_page >= 1),
  source_locator text check (char_length(source_locator) <= 200),
  source_note text check (char_length(btrim(source_note)) between 1 and 4000),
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
  -- The share is a number (its range check refuses NaN too; this check holds every table to it).
  constraint figures_are_numbers check ('NaN'::numeric <> all (array[share_of_vehicle])),
  constraint first_version_is_its_record_key check ((version = 1) = (record_key = id)),
  constraint revision_reason_from_version_2 check (version = 1 or revision_reason is not null),
  constraint withdrawn_reason_when_withdrawn check ((state = 'Withdrawn') = (withdrawn_reason is not null)),
  constraint document_or_note check (source_document_id is not null or source_note is not null),
  constraint reading_all_or_none
    check ((extraction_run_id is null) = (prompt_version is null) and (extraction_run_id is null) = (model_id is null)),
  constraint changed_by_names_people check (array_position(changed_by, null) is null)
);
-- One Current version per record, and one Current share per position and date.
create unique index vehicle_interest_current_record_idx on mon.vehicle_interest (record_key) where state = 'Current';
create unique index vehicle_interest_current_date_idx on mon.vehicle_interest (investment_id, as_of_date)
  where state = 'Current';
call pb.add_standard_columns_trigger('mon.vehicle_interest');

create or replace function mon.guard_vehicle_interest() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform mon.check_security_record_insert('share of the vehicle', tg_relid::regclass, to_jsonb(new));
    return new;
  end if;
  perform mon.check_security_record_update('share of the vehicle', to_jsonb(old), to_jsonb(new));
  return new;
end $$;
create trigger guard_vehicle_interest before insert or update on mon.vehicle_interest
  for each row execute function mon.guard_vehicle_interest();
create constraint trigger taken_in after insert on mon.vehicle_interest
  deferrable initially deferred for each row execute function mon.check_security_taken_in();
create trigger no_delete before delete on mon.vehicle_interest
  for each row execute function pb.reject_mutation();
create constraint trigger superseded_by_later_version after update on mon.vehicle_interest
  deferrable initially deferred
  for each row when (new.state = 'Superseded' and old.state <> 'Superseded')
  execute function mon.check_security_record_superseded('share of the vehicle');

----------------------------------------------------------------------------------------------
-- mon.class_list_statement: whether the classes on record are all the company has, as a person
-- said it. Insert only; the latest of a position counts, and it is in force while every class on
-- record is one it names (rule 15.7 reads it with the counts).
----------------------------------------------------------------------------------------------
create table mon.class_list_statement (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  is_complete boolean not null,
  -- The classes on record when it was said.
  class_ids uuid[] not null check (cardinality(class_ids) >= 1),
  stated_by uuid not null references core.app_user (id),
  stated_at timestamptz not null,
  -- The order in which the statements of a position were made.
  sequence integer not null check (sequence >= 1),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (investment_id, sequence)
);
call pb.add_standard_columns_trigger('mon.class_list_statement');

-- Checked once the row is written, so the policies refuse whoever may not say it before this does:
-- everyone they let through reads the classes of the position.
create or replace function mon.guard_class_list_statement() returns trigger
language plpgsql as $$
begin
  perform mon.check_security_position(new.investment_id, new.portfolio_company_id);
  if exists (
      select 1 from unnest(new.class_ids) as named(class_id)
      where not exists (
        select 1 from mon.security_class c where c.id = named.class_id and c.investment_id = new.investment_id)) then
    raise exception 'a list of classes names classes of the position it is about' using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger guard_statement after insert on mon.class_list_statement
  for each row execute function mon.guard_class_list_statement();
create trigger no_update before update on mon.class_list_statement
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on mon.class_list_statement
  for each row execute function pb.reject_mutation();

----------------------------------------------------------------------------------------------
-- A class in use keeps its Current versions (docs/18 section 24): the Current version of a class
-- that a Current capitalization table, a Current right or a Current holding movement names is not
-- withdrawn; a new version corrects it. The trigger of migration 0061 (mon.keep_class_in_use)
-- asks this function, under the caller's own policies; what it named before it names first.
----------------------------------------------------------------------------------------------
create or replace function mon.security_class_named_by(named_class uuid) returns text
language sql stable as $$
  select case
    when exists (
      select 1 from mon.capital_table_line l join mon.capital_table t on t.id = l.capital_table_id
      where l.security_class_id = named_class and t.state = 'Current')
      then 'a Current capitalization table'
    when exists (
      select 1 from mon.security_right r where r.security_class_id = named_class and r.state = 'Current')
      then 'a Current right'
    when exists (
      select 1 from mon.holding_movement m where m.security_class_id = named_class and m.state = 'Current')
      then 'a Current holding movement'
  end
$$;

----------------------------------------------------------------------------------------------
-- History, grants and policies, as for the records of migrations 0060 and 0061.
----------------------------------------------------------------------------------------------
call audit.add_history('mon.holding_movement');
call audit.add_history('mon.vehicle_interest');
call audit.add_history('mon.class_list_statement');

-- Exactly what the policies allow: rows are inserted whole and never deleted, and a version takes
-- only the columns of its two moves.
grant select, insert on mon.holding_movement, mon.vehicle_interest, mon.class_list_statement to pb_app;
grant update (state, withdrawn_reason) on mon.holding_movement, mon.vehicle_interest to pb_app;

alter table mon.holding_movement enable row level security;
alter table mon.holding_movement force row level security;
alter table mon.vehicle_interest enable row level security;
alter table mon.vehicle_interest force row level security;
alter table mon.class_list_statement enable row level security;
alter table mon.class_list_statement force row level security;

-- A row follows the position it was entered through, and of those who can open the position only
-- the working roles and the system actor read it (SEC-5.4). Two update policies: an approver
-- withdraws and never supersedes, and the system actor corrects, which for a movement that nothing
-- is left of is to withdraw it (decision 0041, D21).
create policy read_working_roles on mon.holding_movement for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.holding_movement for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
create policy correct_service on mon.holding_movement for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id)
    and state in ('Superseded', 'Withdrawn'));
create policy withdraw_approver on mon.holding_movement for update to pb_app
  using (pb.has_role('approver') and pb.investment_visible(investment_id))
  with check (pb.has_role('approver') and pb.investment_visible(investment_id) and state = 'Withdrawn');

create policy read_working_roles on mon.vehicle_interest for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.vehicle_interest for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
create policy supersede_service on mon.vehicle_interest for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id) and state = 'Superseded');
create policy withdraw_approver on mon.vehicle_interest for update to pb_app
  using (pb.has_role('approver') and pb.investment_visible(investment_id))
  with check (pb.has_role('approver') and pb.investment_visible(investment_id) and state = 'Withdrawn');

-- The three roles that may approve a row of the book say whether the list is whole, in their own
-- name and inside the wall.
create policy read_working_roles on mon.class_list_statement for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_own on mon.class_list_statement for insert to pb_app
  with check (pb.has_any_role(array['operations', 'deal_team', 'approver'])
    and pb.investment_visible(investment_id) and stated_by = pb.current_user_id());

-- The history is no wider than the table (the pattern of migrations 0027, 0060 and 0061): the three
-- roles that read history, inside the wall of the position each image names.
drop policy history_read on mon.holding_movement_history;
create policy history_read on mon.holding_movement_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
drop policy history_read on mon.vehicle_interest_history;
create policy history_read on mon.vehicle_interest_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
drop policy history_read on mon.class_list_statement_history;
create policy history_read on mon.class_list_statement_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
