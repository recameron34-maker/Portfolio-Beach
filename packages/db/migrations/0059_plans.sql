-- 0059 A base case is confirmed with the plan it has, and what a vehicle plans to commit in a year
-- (docs/03 section 2, docs/05 SEC-2.1, SEC-5.1, SEC-5.2 and SEC-9.2, docs/18 sections 2 and 13,
-- decisions 0022 and 0033, decision 0041 D22).
-- One function is made again, mon.guard_underwriting_case(), from its only form (migration 0021):
-- nothing of it changes but what the plan of an equity case must hold to be confirmed. One table is
-- added. No table and no column that exists changes, so a book saved before this migration takes it
-- after every other.
-- Rollback note: drop mon.pacing_plan_history and mon.pacing_plan (what was planned is lost), and
-- recreate mon.guard_underwriting_case() as migration 0021 writes it. A case confirmed since with
-- fewer than two plan dates, or none on its planned exit, stays Confirmed.

----------------------------------------------------------------------------------------------
-- The life of a base case (docs/18 section 13), as migration 0021 writes it but for one rule. That
-- one asked an equity case for two plan dates, the last on its planned exit, before anybody could
-- confirm it. A team that brings its cases in from a memo has the returns and the exit, and year ends
-- that stop before it. The rule would refuse those cases whole, or make somebody type a figure for
-- the exit that nobody underwrote. So a case is confirmed with the plan it has. What it does not say
-- is a gap: a comparison that needs it says it is not calculable (docs/08 section 11).
-- What stays: no plan date is after the planned exit, where the plan ends; the second person; the
-- source.
----------------------------------------------------------------------------------------------
create or replace function mon.guard_underwriting_case() returns trigger
language plpgsql as $$
declare
  actor uuid := pb.current_user_id();
  figures_changed boolean;
begin
  if tg_op = 'INSERT' then
    if new.state <> 'Draft' then
      raise exception 'a base case starts as a Draft' using errcode = 'P0001';
    end if;
    if actor is not null and new.entered_by <> actor then
      raise exception 'a base case names the person who enters it' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if old.state in ('Superseded', 'Withdrawn') then
    raise exception 'base case % is % and cannot change; record a new version', old.id, old.state
      using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.investment_id <> old.investment_id or new.version <> old.version
     or new.form <> old.form then
    raise exception 'a base case keeps its position, version and form' using errcode = 'P0001';
  end if;
  figures_changed :=
    new.case_date <> old.case_date or new.planned_exit_date <> old.planned_exit_date
    or new.exit_multiple is distinct from old.exit_multiple
    or new.gross_moic <> old.gross_moic or new.gross_irr <> old.gross_irr
    or new.underwritten_yield is distinct from old.underwritten_yield
    or new.annual_loss_rate is distinct from old.annual_loss_rate
    or new.currency <> old.currency
    or new.note is distinct from old.note
    or new.revision_reason is distinct from old.revision_reason
    or new.source_document_id is distinct from old.source_document_id
    or new.source_page is distinct from old.source_page
    or new.source_locator is distinct from old.source_locator
    or new.source_note is distinct from old.source_note
    or new.entered_by <> old.entered_by or new.entered_at <> old.entered_at;

  if old.state = 'Draft' then
    if new.state = 'Draft' then
      if actor is not null and new.entered_by <> actor then
        raise exception 'an edit of a base case names the person who made it' using errcode = 'P0001';
      end if;
    elsif new.state = 'Confirmed' then
      if figures_changed then
        raise exception 'a confirmation changes nothing but who confirmed the base case and when'
          using errcode = 'P0001';
      end if;
      if actor is not null and new.confirmed_by is distinct from actor then
        raise exception 'a confirmation names the person confirming' using errcode = 'P0001';
      end if;
      -- The plan of an equity case ends at its planned exit. It may stop before it, or be empty.
      if new.form = 'equity' and exists (
        select 1 from mon.underwriting_case_point p
        where p.case_id = new.id and p.period_end > new.planned_exit_date
      ) then
        raise exception 'an equity base case has no plan date after its planned exit'
          using errcode = 'P0001';
      end if;
    elsif new.state = 'Withdrawn' then
      if figures_changed then
        raise exception 'a withdrawal changes nothing but the state and its reason' using errcode = 'P0001';
      end if;
    else
      raise exception 'a Draft base case is confirmed or withdrawn, nothing else' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- Confirmed: only the state moves, with the reason when it is withdrawn.
  if new.state not in ('Superseded', 'Withdrawn') then
    raise exception 'base case % is Confirmed and changes only by being superseded or withdrawn', old.id
      using errcode = 'P0001';
  end if;
  if figures_changed or new.confirmed_by is distinct from old.confirmed_by
     or new.confirmed_at is distinct from old.confirmed_at then
    raise exception 'a Confirmed base case keeps its figures; record a new version instead'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

----------------------------------------------------------------------------------------------
-- mon.pacing_plan: how much a vehicle plans to commit to funds of one vintage year (docs/03, docs/08
-- section 14). A year planned at nothing is zero; a year nobody planned has no row. The target number
-- of managers and the target ranges of the exposure, which docs/03 names beside it, are not here yet:
-- the ranges stay in config/pacing.json (decision 0041 D22).
----------------------------------------------------------------------------------------------
create table mon.pacing_plan (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references core.vehicle (id),
  year integer not null check (year between 1000 and 9999),
  target_commitments numeric(20,2) not null check (target_commitments >= 0),
  currency char(3) not null default 'USD',
  status text not null default 'record_status.draft' references core.taxonomy_term (code) check (status like 'record_status.%'),
  source_document_id uuid, source_page integer, source_locator text, extraction_run_id uuid, prompt_version text, model_id text,
  approved_by uuid references core.app_user (id), approved_at timestamptz, approval_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
-- One plan in force for a vehicle and a year. A new one supersedes it, and it stays readable.
create unique index pacing_plan_one_approved on mon.pacing_plan (vehicle_id, year)
  where status = 'record_status.approved';

comment on table mon.pacing_plan is
  'What a vehicle plans to commit to funds of one vintage year. A changed plan supersedes the earlier row, which stays readable.';

-- Kept as every stated figure is, under the guard of mon.position_statement (migration 0055): an
-- approved row never changes but to be superseded, and a superseded one is read-only.
create trigger pacing_plan_guard before update on mon.pacing_plan
  for each row execute function mon.guard_position_statement();
create trigger pacing_plan_no_delete before delete on mon.pacing_plan
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('mon.pacing_plan');
call audit.add_history('mon.pacing_plan');

-- Read by whoever reads every client, and by whoever reads a commitment of the vehicle: for anyone
-- else the plan could be one client's (decision 0033, item 26). The subquery runs under the policy of
-- core.commitment, so the entitlement and the wall apply once, in one place. Written by whoever writes
-- a commitment.
grant select, insert, update on mon.pacing_plan to pb_app;
alter table mon.pacing_plan enable row level security;
alter table mon.pacing_plan force row level security;
create policy read_visible on mon.pacing_plan for select to pb_app
  using (pb.has_role('service') or pb.sees_all_clients()
    or exists (select 1 from core.commitment c where c.vehicle_id = pacing_plan.vehicle_id));
call pb.add_write_policies('mon.pacing_plan', array['operations', 'service']);
-- Its history is read by operations, approvers and the auditor, as every history is, and each of them
-- reads every client: it is no wider than the table.
