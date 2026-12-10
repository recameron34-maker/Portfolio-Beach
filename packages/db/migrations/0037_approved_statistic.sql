-- 0037 The approved statistics register (docs/04 M19, docs/18 section 21, decision 0031 D26 and
-- "As built: Group E, S29 and S30"; SEC-2.1, SEC-5.3, SEC-5.6, SEC-9.1).
-- A statistic is a number a client document states about the firm, such as how many
-- co-investments it has completed. Each row names a statistic of the closed register in
-- @pb/contracts and the code of its rule, and keeps the value that rule gave at the row's as-of
-- date, a quarter end, computed by the service when the statistic was proposed: nobody types a
-- value. Investor relations propose a statistic in their own name; an approver who did not
-- propose it approves it in their own name; an approver withdraws a Proposed or Approved one,
-- in their own name and with a reason. The name, rule, value, unit, as-of date, expiry and
-- proposer never change, in any state: a new figure is a new statistic. Nothing moves out of
-- Withdrawn and nothing is deleted. Two statistics of one name and as-of date are never live at
-- once; a Withdrawn one leaves its date to a new proposal. Whether a statistic has expired, and
-- whether an as-of date is past the day, are judged by the service on its clock (docs/18
-- section 21); the table keeps the expiry after the as-of date.
-- Rollback note: drop table rpt.approved_statistic_history, then table rpt.approved_statistic,
-- then function rpt.guard_approved_statistic(), then type rpt.statistic_state.

create type rpt.statistic_state as enum ('Proposed', 'Approved', 'Withdrawn');

create table rpt.approved_statistic (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '^[a-z][a-z0-9_]*$'),
  query_code text not null check (query_code ~ '^[a-z][a-z0-9_]*$'),
  value numeric not null check (value <> 'NaN'),
  unit text not null check (unit ~ '^[a-z][a-z0-9_]*$'),
  -- The quarter end the value was computed at, and the last day a document may cite it.
  as_of date not null
    check (as_of = (date_trunc('quarter', as_of::timestamp) + interval '3 months - 1 day')::date),
  expires_at date not null,
  state rpt.statistic_state not null default 'Proposed',
  proposed_by uuid not null references core.app_user (id),
  proposed_at timestamptz not null,
  approver_id uuid references core.app_user (id),
  approved_at timestamptz,
  withdrawn_by uuid references core.app_user (id),
  withdrawn_at timestamptz,
  withdraw_reason text check (length(btrim(withdraw_reason)) > 0),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint expires_after_as_of check (expires_at > as_of),
  -- SEC-5.6: whoever proposed a statistic does not approve it.
  constraint approver_is_not_proposer check (approver_id <> proposed_by),
  -- A Proposed statistic has no approver yet and an Approved one has one, approved at a time;
  -- a Withdrawn one keeps whatever approval it had.
  constraint proposed_has_no_approver check (state <> 'Proposed' or approver_id is null),
  constraint approved_has_approver check (state <> 'Approved' or approver_id is not null),
  constraint approval_has_time check ((approver_id is null) = (approved_at is null)),
  -- Only a withdrawal names a withdrawer, and it gives a time and a reason.
  constraint withdrawn_has_withdrawal check ((state = 'Withdrawn') = (withdrawn_by is not null)),
  constraint withdrawal_complete check (
    (withdrawn_by is null) = (withdrawn_at is null)
    and (withdrawn_by is null) = (withdraw_reason is null))
);
call pb.add_standard_columns_trigger('rpt.approved_statistic');

-- One live statistic of a name for a quarter end, so a document's citation finds one at most.
create unique index approved_statistic_live on rpt.approved_statistic (name, as_of)
  where state <> 'Withdrawn';

-- The moves of docs/18 section 21, and the figure that never changes. A Proposed statistic
-- moves to Approved in its approver's own name, or to Withdrawn; an Approved one moves to
-- Withdrawn and keeps its approval; a withdrawal is in its withdrawer's own name; nothing moves
-- out of Withdrawn. The owner connection, which seeds the register, is held to the same moves.
create or replace function rpt.guard_approved_statistic() returns trigger
language plpgsql as $$
begin
  if old.state = 'Withdrawn' then
    raise exception 'statistic % as of % is Withdrawn: nothing moves out of Withdrawn', old.name, old.as_of
      using errcode = 'P0001';
  end if;
  if new.name is distinct from old.name or new.query_code is distinct from old.query_code
      or new.value is distinct from old.value or new.unit is distinct from old.unit
      or new.as_of is distinct from old.as_of or new.expires_at is distinct from old.expires_at
      or new.proposed_by is distinct from old.proposed_by
      or new.proposed_at is distinct from old.proposed_at then
    raise exception 'the name, rule, value, unit, as-of date, expiry and proposer of a statistic never change: a new figure is a new statistic'
      using errcode = 'P0001';
  end if;
  if new.state = 'Withdrawn' then
    if new.approver_id is distinct from old.approver_id or new.approved_at is distinct from old.approved_at then
      raise exception 'the approval of a statistic never changes' using errcode = 'P0001';
    end if;
    if pb.current_user_id() is not null and new.withdrawn_by is distinct from pb.current_user_id() then
      raise exception 'a statistic is withdrawn in its approver''s own name' using errcode = 'P0001';
    end if;
  elsif old.state = 'Approved' then
    raise exception 'an Approved statistic only moves to Withdrawn' using errcode = 'P0001';
  elsif new.state <> 'Approved' then
    raise exception 'a Proposed statistic only moves to Approved or Withdrawn' using errcode = 'P0001';
  elsif pb.current_user_id() is not null and new.approver_id is distinct from pb.current_user_id() then
    raise exception 'a statistic is approved in its approver''s own name' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_approved_statistic before update on rpt.approved_statistic
  for each row execute function rpt.guard_approved_statistic();
create trigger no_delete before delete on rpt.approved_statistic
  for each row execute function pb.reject_mutation();

-- An update names only a move's columns; the figure and the proposer take no update grant at
-- all. No delete is granted.
grant select, insert on rpt.approved_statistic to pb_app;
grant update (state, approver_id, approved_at, withdrawn_by, withdrawn_at, withdraw_reason)
  on rpt.approved_statistic to pb_app;

alter table rpt.approved_statistic enable row level security;
alter table rpt.approved_statistic force row level security;

-- Read by investor relations, who propose, approvers, who approve and withdraw, operations and
-- the auditor (decision 0031, "As built: Group E, S29 and S30"); by nobody else.
create policy read_register on rpt.approved_statistic for select to pb_app
  using (pb.has_any_role(array['investor_relations', 'approver', 'operations', 'auditor']));
-- Investor relations propose a statistic in their own name, and in no other state.
create policy propose on rpt.approved_statistic for insert to pb_app
  with check (pb.has_role('investor_relations') and state = 'Proposed'
    and proposed_by = pb.current_user_id() and approver_id is null and approved_at is null
    and withdrawn_by is null and withdrawn_at is null and withdraw_reason is null);
-- An approver approves a Proposed statistic, or withdraws a Proposed or Approved one.
create policy approve_or_withdraw on rpt.approved_statistic for update to pb_app
  using (pb.has_role('approver') and state in ('Proposed', 'Approved'))
  with check (pb.has_role('approver') and state in ('Approved', 'Withdrawn'));

-- The history reads like every history table (operations, approvers and the auditor), no wider
-- than the table itself.
call audit.add_history('rpt.approved_statistic');
