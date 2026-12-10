-- 0036 Report overrides (docs/04 M14, docs/18 section 19, decision 0031 D23 and D24; SEC-2.1,
-- SEC-5.2, SEC-5.3, SEC-5.6, SEC-9.2).
-- A person's decision on one element of a package that the template lets be overridden, such
-- as the realization outlook of one position ("realization:INV-0001"), with the value chosen
-- from the element's closed list and the reason for it. Set and withdrawn by investor relations
-- entitled to the client, in their own name, while the package is Draft or QA failed; a reason
-- for both moves. One live override per package and element (a partial unique index); a
-- withdrawn override never changes again, and a new override is a new row. What was set never
-- changes: the only change a row takes is its withdrawal. Nothing is deleted. Which element
-- kinds a template marks, their closed lists and the positions of the package's content are
-- checked by the state machine before a row is written (docs/18 section 19); the table keeps
-- the shapes. Read with the package, walls included, and its history no wider.
-- docs/18 section 19 asks a reason for the withdrawal too, so withdraw_reason sits beside the
-- columns of the specification (docs/handoff/spec-report-files.md, section 4.2).
-- Rollback note: drop table rpt.override_history, then table rpt.override, then functions
-- rpt.guard_override_package(), rpt.guard_override_change() and pb.package_entitled(uuid).

create table rpt.override (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references rpt.package (id),
  -- The kind of element and the position it names, by the position's number as the package's
  -- content keys its lines: lower case letters and underscores, a colon, then the number.
  element_id text not null check (element_id ~ '^[a-z][a-z_]*:[^[:space:]/]{1,64}$'),
  -- One word of the element's closed list (config/report_templates.json).
  value text not null check (value ~ '^[a-z][a-z_]{0,31}$'),
  reason text not null check (length(btrim(reason)) > 0),
  set_by uuid not null references core.app_user (id),
  set_at timestamptz not null default now(),
  withdrawn_by uuid references core.app_user (id),
  withdrawn_at timestamptz,
  withdraw_reason text check (withdraw_reason is null or length(btrim(withdraw_reason)) > 0),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  -- A withdrawal is whole: who, when and why together, never before the override was set.
  constraint override_withdrawal_whole check (
    (withdrawn_by is null) = (withdrawn_at is null)
    and (withdrawn_at is null) = (withdraw_reason is null)),
  constraint override_withdrawn_after_set check (withdrawn_at >= set_at)
);
create unique index override_live_idx on rpt.override (package_id, element_id)
  where withdrawn_at is null;
create index override_package_idx on rpt.override (package_id, set_at);
call pb.add_standard_columns_trigger('rpt.override');

-- The only change a row takes is its withdrawal, once. The owner connection is held to it too.
create or replace function rpt.guard_override_change() returns trigger
language plpgsql as $$
begin
  if old.withdrawn_at is not null then
    raise exception 'override % was withdrawn and never changes again: a new override is a new row', old.id
      using errcode = 'P0001';
  end if;
  if new.id is distinct from old.id or new.package_id is distinct from old.package_id
      or new.element_id is distinct from old.element_id or new.value is distinct from old.value
      or new.reason is distinct from old.reason or new.set_by is distinct from old.set_by
      or new.set_at is distinct from old.set_at then
    raise exception 'the package, element, value, reason, author and time of an override never change: a new override is a new row'
      using errcode = 'P0001';
  end if;
  if new.withdrawn_at is null then
    raise exception 'a live override changes only by its withdrawal' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_change before update on rpt.override
  for each row execute function rpt.guard_override_change();
create trigger no_delete before delete on rpt.override
  for each row execute function pb.reject_mutation();

-- docs/18 section 19: nothing is set or withdrawn while the package is not Draft or QA failed.
-- Checked once the row is written, so a write row-level security refuses is refused by it
-- first. It runs as the caller, who reads the package (the policies below ask it), and a
-- package it does not find fails closed.
create or replace function rpt.guard_override_package() returns trigger
language plpgsql as $$
declare
  package_state rpt.package_state;
begin
  select p.state into package_state from rpt.package p where p.id = new.package_id;
  if package_state is null or package_state not in ('Draft', 'QAFailed') then
    raise exception 'an override is set or withdrawn only while its package is Draft or QA failed (package %, %)',
      new.package_id, coalesce(package_state::text, 'not found')
      using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger guard_package after insert or update on rpt.override
  for each row execute function rpt.guard_override_package();

-- A package the caller reads (its walls included, migration 0027) of a client the caller is
-- entitled to (SEC-5.2). It runs as the caller, under the package's own policies.
create or replace function pb.package_entitled(pkg uuid) returns boolean
language sql stable as $$
  select exists (select 1 from rpt.package p where p.id = pkg and pb.entitled_client(p.client_id))
$$;

-- An update names only the withdrawal's columns; no delete is granted.
grant select, insert on rpt.override to pb_app;
grant update (withdrawn_by, withdrawn_at, withdraw_reason) on rpt.override to pb_app;

alter table rpt.override enable row level security;
alter table rpt.override force row level security;

-- Read with the package and no wider.
create policy read_visible on rpt.override for select to pb_app
  using (pb.package_visible(package_id));
-- Set by investor relations entitled to the client, in their own name, live.
create policy set_override on rpt.override for insert to pb_app
  with check (pb.has_role('investor_relations') and pb.package_entitled(package_id)
    and set_by = pb.current_user_id()
    and withdrawn_by is null and withdrawn_at is null and withdraw_reason is null);
-- Withdrawn by the same people, in their own name; a withdrawn override is not written again.
create policy withdraw_override on rpt.override for update to pb_app
  using (pb.has_role('investor_relations') and withdrawn_at is null
    and pb.package_entitled(package_id))
  with check (pb.has_role('investor_relations') and pb.package_entitled(package_id)
    and withdrawn_by = pb.current_user_id());

call audit.add_history('rpt.override');
-- The history is no wider than the table, as the findings' (migration 0027): the images of an
-- override of a package a history reader does not read stay hidden from that reader.
drop policy history_read on rpt.override_history;
create policy history_read on rpt.override_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.package_visible((row_image->>'package_id')::uuid));
