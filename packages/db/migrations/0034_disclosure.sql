-- 0034 The disclosure library (docs/04 M14 and M19, docs/18 section 20, decision 0031 D7 and D25;
-- SEC-2.1, SEC-5.6, SEC-9.1, SEC-11.1).
-- Every sentence a report prints by code is a version of a code here: written as a Draft by
-- investor relations, approved by an approver who did not write it, retired by an approver
-- with an end date. Its code, version, text, origin, author, scope and start never change: a
-- change of wording is a new version. No two Approved versions of a code are in effect on one
-- day, a Retired version counting for the days it was in effect; a trigger keeps that, as the
-- in-process database the tests run on cannot create the btree_gist extension an exclusion
-- constraint needs, and the service checks it first to answer with a sentence. The migration
-- seeds the reference wording, the note sentences of config/definitions.json as they stand
-- today (reporting.packageNotes by their codes, reporting.weeklyNotes.classification as
-- weekly_classification), as Approved version 1 of origin reference with no author. Nobody
-- writes a version of origin reference or makes a version one; a reference version is retired
-- like any other. Nothing is deleted.
-- Rollback note: drop table rpt.disclosure_history, then table rpt.disclosure, then functions
-- rpt.disclosure_in_effect(), rpt.guard_disclosure() and rpt.disclosure_scope_valid(jsonb),
-- then type rpt.disclosure_state.

create type rpt.disclosure_state as enum ('Draft', 'Approved', 'Retired');

-- What a version may be cited for: the reports (a package, the weekly report), the bases and
-- the formats of the files that print it, each a list of at least one known value, no more.
create or replace function rpt.disclosure_scope_valid(scope jsonb) returns boolean
language sql immutable as $$
  select coalesce(
    jsonb_typeof(scope) = 'object'
    and scope - array['reports', 'bases', 'formats'] = '{}'::jsonb
    and jsonb_typeof(scope->'reports') = 'array' and jsonb_array_length(scope->'reports') > 0
    and scope->'reports' <@ '["package", "weekly"]'::jsonb
    and jsonb_typeof(scope->'bases') = 'array' and jsonb_array_length(scope->'bases') > 0
    and scope->'bases' <@ '["gross", "net"]'::jsonb
    and jsonb_typeof(scope->'formats') = 'array' and jsonb_array_length(scope->'formats') > 0
    and scope->'formats' <@ '["xlsx", "docx", "pptx", "pdf"]'::jsonb,
    false)
$$;

create table rpt.disclosure (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z][a-z0-9_]*$'),
  version integer not null check (version >= 1),
  text text not null check (length(btrim(text)) > 0),
  -- In effect from this day, and to the end date a retirement gives it, both included.
  effective_from date not null,
  effective_to date,
  applies_to jsonb not null check (rpt.disclosure_scope_valid(applies_to)),
  state rpt.disclosure_state not null default 'Draft',
  origin text not null default 'written' check (origin in ('reference', 'written')),
  written_by uuid references core.app_user (id),
  approved_by uuid references core.app_user (id),
  approved_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (code, version),
  -- Only a retirement ends a version, never before its first day.
  constraint retired_has_end check ((state = 'Retired') = (effective_to is not null)),
  constraint end_after_start check (effective_to >= effective_from),
  -- SEC-5.6: whoever wrote a version does not approve it.
  constraint approver_is_not_author check (approved_by <> written_by),
  -- The reference wording has no author, and is never a Draft or approved by a person.
  constraint reference_has_no_author check ((origin = 'reference') = (written_by is null)),
  constraint reference_is_seeded check (
    origin = 'written' or (state <> 'Draft' and approved_by is null and approved_at is null)),
  -- A written version is approved by a person at a time, and a Draft by nobody yet.
  constraint written_is_approved check (
    origin = 'reference' or ((state = 'Draft') = (approved_by is null)
      and (approved_by is null) = (approved_at is null)))
);
call pb.add_standard_columns_trigger('rpt.disclosure');

-- The moves of docs/18 section 20, and the wording that never changes. A Draft moves to
-- Approved in its approver's own name; an Approved version moves to Retired and keeps its
-- approval; nothing moves out of Retired. The owner connection, which seeds the wording, is
-- held to the same moves.
create or replace function rpt.guard_disclosure() returns trigger
language plpgsql as $$
begin
  if old.state = 'Retired' then
    raise exception 'disclosure % version % is Retired: nothing moves out of Retired', old.code, old.version
      using errcode = 'P0001';
  end if;
  if new.code is distinct from old.code or new.version is distinct from old.version
      or new.text is distinct from old.text or new.origin is distinct from old.origin
      or new.written_by is distinct from old.written_by
      or new.applies_to is distinct from old.applies_to
      or new.effective_from is distinct from old.effective_from then
    raise exception 'the code, version, text, origin, author, scope and start of a disclosure version never change: a change is a new version'
      using errcode = 'P0001';
  end if;
  if old.state = 'Draft' then
    if new.state <> 'Approved' then
      raise exception 'a Draft disclosure version only moves to Approved' using errcode = 'P0001';
    end if;
    if pb.current_user_id() is not null and new.approved_by is distinct from pb.current_user_id() then
      raise exception 'a disclosure version is approved in its approver''s own name' using errcode = 'P0001';
    end if;
  elsif new.state <> 'Retired' then
    raise exception 'an Approved disclosure version only moves to Retired' using errcode = 'P0001';
  elsif new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at then
    raise exception 'the approval of a disclosure version never changes' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_disclosure before update on rpt.disclosure
  for each row execute function rpt.guard_disclosure();
create trigger no_delete before delete on rpt.disclosure
  for each row execute function pb.reject_mutation();

-- No two Approved versions of a code in effect on one day, a Retired one counting for the days
-- it was in effect (decision 0031, "As built: Group E"). Checked once the row is written, under
-- a lock on the code, so two approvals of one code wait for each other. It runs as the caller,
-- who reads every Approved and Retired version.
create or replace function rpt.disclosure_in_effect() returns trigger
language plpgsql as $$
declare
  clash integer;
begin
  if new.state = 'Draft' then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rpt.disclosure:' || new.code, 0));
  select d.version into clash from rpt.disclosure d
    where d.code = new.code and d.id <> new.id and d.state in ('Approved', 'Retired')
      and daterange(d.effective_from, d.effective_to, '[]')
        && daterange(new.effective_from, new.effective_to, '[]')
    order by d.version limit 1;
  if found then
    raise exception 'two Approved versions of disclosure % would be in effect on one day: version % and version %', new.code, clash, new.version
      using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger in_effect after insert or update on rpt.disclosure
  for each row execute function rpt.disclosure_in_effect();

-- An update names only a move's columns; the code, version, text, origin, author, scope and
-- start take no update grant at all. No delete is granted.
grant select, insert on rpt.disclosure to pb_app;
grant update (state, effective_to, approved_by, approved_at) on rpt.disclosure to pb_app;

alter table rpt.disclosure enable row level security;
alter table rpt.disclosure force row level security;

-- Every signed-in role reads the published wording, Approved and Retired (Public in docs/05);
-- a Draft is read by investor relations, who write, and approvers, who approve.
create policy read_library on rpt.disclosure for select to pb_app
  using (pb.is_authenticated()
    and (state <> 'Draft' or pb.has_any_role(array['investor_relations', 'approver'])));
-- Investor relations write a Draft of origin written, in their own name, with no end.
create policy write_draft on rpt.disclosure for insert to pb_app
  with check (pb.has_role('investor_relations') and origin = 'written' and state = 'Draft'
    and written_by = pb.current_user_id() and approved_by is null and approved_at is null
    and effective_to is null);
-- An approver approves a Draft or retires an Approved version.
create policy approve_or_retire on rpt.disclosure for update to pb_app
  using (pb.has_role('approver') and state in ('Draft', 'Approved'))
  with check (pb.has_role('approver') and state in ('Approved', 'Retired'));

call audit.add_history('rpt.disclosure');
-- The history is no wider than the table: the image of a Draft is read by approvers alone of
-- the three roles that read history.
drop policy history_read on rpt.disclosure_history;
create policy history_read on rpt.disclosure_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and (row_image->>'state' <> 'Draft' or pb.has_role('approver')));

-- The reference wording, in effect from a day before any period a report covers.
insert into rpt.disclosure (code, version, text, effective_from, applies_to, state, origin) values
  ('classification', 1, 'Highly Confidential: client data, prepared for the client named in this package.', '2000-01-01',
    '{"reports": ["package"], "bases": ["gross", "net"], "formats": ["xlsx", "docx", "pptx"]}', 'Approved', 'reference'),
  ('basis_gross', 1, 'These figures are gross of fees and carry.', '2000-01-01',
    '{"reports": ["package"], "bases": ["gross"], "formats": ["xlsx", "docx", "pptx"]}', 'Approved', 'reference'),
  ('stale_valuation', 1, 'Carried at the mark of {markDate}, rolled forward for cash flows since.', '2000-01-01',
    '{"reports": ["package"], "bases": ["gross", "net"], "formats": ["xlsx", "docx", "pptx"]}', 'Approved', 'reference'),
  ('entered_in_period', 1, 'New this quarter: the position was entered in the quarter, so it has no begin NAV.', '2000-01-01',
    '{"reports": ["package"], "bases": ["gross", "net"], "formats": ["xlsx", "docx", "pptx"]}', 'Approved', 'reference'),
  ('no_mark', 1, 'Not calculable: no locked mark on or before the end of the quarter.', '2000-01-01',
    '{"reports": ["package"], "bases": ["gross", "net"], "formats": ["xlsx", "docx", "pptx"]}', 'Approved', 'reference'),
  ('weekly_classification', 1, 'Highly Confidential: internal report, prepared for the investment team.', '2000-01-01',
    '{"reports": ["weekly"], "bases": ["gross"], "formats": ["xlsx", "pdf"]}', 'Approved', 'reference');
