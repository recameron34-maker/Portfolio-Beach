-- 0060 Background checks, their results and task comments (docs/04 M7 and M23, docs/18
-- section 25.1, decision 0040 D4 and D6 to D10, and its "As built" for slice S2; SEC-2.1,
-- SEC-5.1, SEC-5.3, SEC-5.6, SEC-6.4).
-- A background check is its own record on a deal, with one diligence task that closes only
-- through the check (required for IC when config says so, the default). Its subject is named by kind and id (a contact of the deal's sponsor,
-- the sponsor, or the deal's company), never by a free-text name. Its result is a table of its
-- own in the class restricted_personal, read by approvers, auditors and the system actor only,
-- and so is the reason a review gives (it describes findings).
-- The check and the task comments are read by the deal team, approvers, auditors and the system
-- actor inside the deal's wall, named role by role: the deal's wall alone (pb.opportunity_visible)
-- admits the viewer and investor relations, who must not learn who is being checked. Comments
-- are append-only. The moves are the machine's (packages/workflows, front-office.ts); the
-- policies hold, as migrations 0034 and 0037 do, which role may leave a check in which state,
-- and the triggers what a check's task may become.
-- Rollback note: drop the tables deal.diligence_comment, deal.background_check_review_reason,
-- deal.background_check_result and deal.background_check_history, the triggers on
-- deal.diligence_task with the function deal.guard_background_check_task(), the column
-- deal.diligence_task.background_check_id with its constraints, the table deal.background_check,
-- the type deal.background_check_state, the function deal.guard_background_check() and the
-- taxonomy row diligence_workstream.background_check.

insert into core.taxonomy_term (domain, code, label, sort_order) values
  ('diligence_workstream', 'diligence_workstream.background_check', 'Background check', 9);

create type deal.background_check_state as enum
  ('requested', 'submitted', 'in_progress', 'failed', 'complete', 'reviewed', 'cancelled');

----------------------------------------------------------------------------------------------
-- deal.background_check
----------------------------------------------------------------------------------------------
create table deal.background_check (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  subject_kind text not null check (subject_kind in ('contact', 'sponsor', 'company')),
  -- A contact, a sponsor or a portfolio company, by kind; the service checks it belongs to the
  -- deal (decision 0040, D7).
  subject_id uuid not null,
  -- The connection key of the provider (config/connections.json).
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{0,63}$'),
  provider_ref text check (length(provider_ref) between 1 and 200),
  state deal.background_check_state not null default 'requested',
  outcome text,
  -- The reason a check was cancelled, by whoever cancelled it. The reason a review gives
  -- describes findings, so it is not here: deal.background_check_review_reason.
  cancel_reason text,
  requested_by uuid not null references core.app_user (id),
  reviewed_by uuid references core.app_user (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  -- The key a linked task names with its own deal, so a task links only a check of its deal.
  constraint background_check_id_opportunity unique (id, opportunity_id),
  constraint background_check_outcome check (
    (outcome is null or outcome in ('clear', 'accepted_with_conditions', 'not_accepted'))
    and ((state = 'reviewed') = (outcome is not null))),
  constraint background_check_review check (
    (state = 'reviewed') = (reviewed_by is not null) and (state = 'reviewed') = (reviewed_at is not null)),
  constraint background_check_cancel_reason check (
    (state = 'cancelled') = (cancel_reason is not null)
    and (cancel_reason is null or length(btrim(cancel_reason)) between 1 and 2000)),
  -- SEC-5.6: whoever requested a check does not review it.
  constraint background_check_reviewer check (reviewed_by is null or reviewed_by <> requested_by)
);
call pb.add_standard_columns_trigger('deal.background_check');
create index background_check_opportunity_idx on deal.background_check (opportunity_id, state);
-- One open check per deal and subject (decision 0040, As built, amendment 3).
create unique index background_check_one_open on deal.background_check (opportunity_id, subject_kind, subject_id)
  where state in ('requested', 'submitted', 'in_progress', 'failed', 'complete');

-- A check keeps its deal, its subject and its requester, nothing changes once it is reviewed or
-- cancelled (both terminal, docs/18 section 25.1), and a review that is not clear gives its
-- reason first (read here as the reviewing approver, who reads that table).
create or replace function deal.guard_background_check() returns trigger
language plpgsql as $$
begin
  if old.state in ('reviewed', 'cancelled') then
    raise exception 'background check % is closed (%)', old.id, old.state using errcode = 'P0001';
  end if;
  if new.opportunity_id <> old.opportunity_id or new.subject_kind <> old.subject_kind
     or new.subject_id <> old.subject_id or new.requested_by <> old.requested_by then
    raise exception 'a background check keeps its deal, subject and requester' using errcode = 'P0001';
  end if;
  if new.state = 'reviewed' and new.outcome in ('accepted_with_conditions', 'not_accepted') and not exists (
       select 1 from deal.background_check_review_reason r where r.check_id = new.id) then
    raise exception 'a review that is not clear gives its reason (background check %)', new.id
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger no_delete before delete on deal.background_check
  for each row execute function pb.reject_mutation();

----------------------------------------------------------------------------------------------
-- deal.background_check_result: restricted_personal. Written once, by the system actor, in the
-- step that completes its check; never changed or deleted. No history table: it never changes.
----------------------------------------------------------------------------------------------
create table deal.background_check_result (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null unique references deal.background_check (id),
  received_at timestamptz not null,
  -- A list of { category, severity, reference }: the provider's findings as given.
  findings jsonb not null default '[]'::jsonb check (jsonb_typeof(findings) = 'array'),
  report_blob_key text check (length(report_blob_key) between 1 and 300),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
call pb.add_standard_columns_trigger('deal.background_check_result');
create trigger no_update before update on deal.background_check_result
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on deal.background_check_result
  for each row execute function pb.reject_mutation();

----------------------------------------------------------------------------------------------
-- deal.background_check_review_reason: restricted_personal. The reason an approver gives for a
-- review that is not clear describes findings (D8: the deal team reads the outcome word, never
-- the findings), so it is not a column of the check. Written once by the approver, while the
-- check is complete, before the review in the same transaction; never changed or deleted.
----------------------------------------------------------------------------------------------
create table deal.background_check_review_reason (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null unique references deal.background_check (id),
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
call pb.add_standard_columns_trigger('deal.background_check_review_reason');
create trigger no_update before update on deal.background_check_review_reason
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on deal.background_check_review_reason
  for each row execute function pb.reject_mutation();

create trigger guard_background_check before update on deal.background_check
  for each row execute function deal.guard_background_check();

----------------------------------------------------------------------------------------------
-- deal.diligence_task: the task a check made (one per check). Its title names the subject's
-- kind only, never a person (D6, and As built amendment 4), and it is the only task in its
-- workstream, so no task titled freely sits there. Every reader of the deal reads its tasks, so
-- a cancelled check's task is waived with fixed words; the reason stays on the check.
----------------------------------------------------------------------------------------------
alter table deal.diligence_task
  add column background_check_id uuid unique references deal.background_check (id),
  add constraint diligence_task_background_check_deal foreign key (background_check_id, opportunity_id)
    references deal.background_check (id, opportunity_id),
  add constraint diligence_task_background_check_title check (
    (workstream = 'diligence_workstream.background_check') = (background_check_id is not null)
    and (background_check_id is null
      or title in ('Background check: sponsor contact', 'Background check: sponsor', 'Background check: company'))),
  add constraint diligence_task_background_check_waiver check (
    background_check_id is null or status <> 'waived' or waived_reason = 'Background check cancelled');

-- A check's task keeps its check, title, workstream and place in the IC gate, is never deleted,
-- is made open, and closes only through its check (D6, D10): done once the check is reviewed
-- clear or accepted with conditions, waived once it is cancelled. The check moves first, then
-- its task, in one transaction; the check is read as the person moving the task.
create or replace function deal.guard_background_check_task() returns trigger
language plpgsql as $$
declare
  c record;
begin
  if tg_op = 'DELETE' then
    if old.background_check_id is not null then
      raise exception 'a background check''s task keeps its check and is never deleted' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.background_check_id is not null and new.status <> 'open' then
      raise exception 'a background check''s task is made open and closes only through its check'
        using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.background_check_id is distinct from old.background_check_id
     or (old.background_check_id is not null and (new.title <> old.title or new.workstream <> old.workstream
       or new.required_for_ic <> old.required_for_ic)) then
    raise exception 'a background check''s task keeps its check, title, workstream and place in the IC gate'
      using errcode = 'P0001';
  end if;
  if old.background_check_id is not null and new.status <> old.status then
    select state, outcome into c from deal.background_check where id = old.background_check_id;
    if not ((new.status = 'done' and c.state = 'reviewed' and c.outcome in ('clear', 'accepted_with_conditions'))
         or (new.status = 'waived' and c.state = 'cancelled')) then
      raise exception 'a background check''s task closes only through its check' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger guard_background_check_task before insert or update or delete on deal.diligence_task
  for each row execute function deal.guard_background_check_task();

----------------------------------------------------------------------------------------------
-- deal.diligence_comment: append-only (D4). A correction is a new comment.
----------------------------------------------------------------------------------------------
create table deal.diligence_comment (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references deal.diligence_task (id),
  author_id uuid not null references core.app_user (id),
  body text not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint diligence_comment_body check (length(btrim(body)) >= 1 and length(body) <= 2000)
);
call pb.add_standard_columns_trigger('deal.diligence_comment');
create index diligence_comment_task_idx on deal.diligence_comment (task_id, created_at);
create trigger no_update before update on deal.diligence_comment
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on deal.diligence_comment
  for each row execute function pb.reject_mutation();

----------------------------------------------------------------------------------------------
-- History, grants and row-level security.
----------------------------------------------------------------------------------------------
call audit.add_history('deal.background_check');
-- The history is no wider than the check: approvers and auditors inside the deal's wall; never
-- operations, who read no check.
drop policy history_read on deal.background_check_history;
create policy history_read on deal.background_check_history for select to pb_app
  using (pb.has_any_role(array['approver', 'auditor'])
    and pb.opportunity_visible((row_image->>'opportunity_id')::uuid));

grant select, insert, update on deal.background_check to pb_app;
grant select, insert on deal.background_check_result, deal.background_check_review_reason,
  deal.diligence_comment to pb_app;

alter table deal.background_check enable row level security;
alter table deal.background_check force row level security;
alter table deal.background_check_result enable row level security;
alter table deal.background_check_result force row level security;
alter table deal.background_check_review_reason enable row level security;
alter table deal.background_check_review_reason force row level security;
alter table deal.diligence_comment enable row level security;
alter table deal.diligence_comment force row level security;

create policy read_named_roles on deal.background_check for select to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'auditor', 'service'])
    and pb.opportunity_visible(opportunity_id));
-- Requested by the deal team or an approver in their own name, as requested and nothing else
-- (25.1; the constraints keep a requested check without an outcome or a reviewer).
create policy request_check on deal.background_check for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver'])
    and requested_by = pb.current_user_id()
    and state = 'requested'
    and pb.opportunity_visible(opportunity_id));
-- Who may leave a check in each state (25.1's "Who"): reviewed by an approver in their own name;
-- cancelled by the deal team or an approver; submitted by the system actor, or resubmitted by
-- the deal team or an approver; every other state (the provider's steps) by the system actor.
-- Which move leads there is the machine's.
create policy move_check on deal.background_check for update to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'service'])
    and pb.opportunity_visible(opportunity_id))
  with check (pb.opportunity_visible(opportunity_id) and case state
    when 'reviewed' then pb.has_role('approver') and reviewed_by = pb.current_user_id()
    when 'cancelled' then pb.has_any_role(array['deal_team', 'approver'])
    when 'submitted' then pb.has_any_role(array['deal_team', 'approver', 'service'])
    else pb.has_role('service') end);

-- restricted_personal: approvers, auditors and the system actor, inside the deal's wall. The
-- check row is read through its own policy, so the wall and the roles both hold.
create policy read_restricted on deal.background_check_result for select to pb_app
  using (pb.has_any_role(array['approver', 'auditor', 'service'])
    and exists (select 1 from deal.background_check c where c.id = check_id));
create policy write_result on deal.background_check_result for insert to pb_app
  with check (pb.has_role('service')
    and exists (select 1 from deal.background_check c where c.id = check_id));

-- A review's reason: read as the result is; written by an approver on a complete check.
create policy read_restricted on deal.background_check_review_reason for select to pb_app
  using (pb.has_any_role(array['approver', 'auditor', 'service'])
    and exists (select 1 from deal.background_check c where c.id = check_id));
create policy write_reason on deal.background_check_review_reason for insert to pb_app
  with check (pb.has_role('approver')
    and exists (select 1 from deal.background_check c where c.id = check_id and c.state = 'complete'));

-- A comment is read as its task's deal, by the named roles; written by the deal team and
-- approvers in their own name.
create policy read_named_roles on deal.diligence_comment for select to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'auditor', 'service'])
    and exists (select 1 from deal.diligence_task t where t.id = task_id));
create policy write_comment on deal.diligence_comment for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver'])
    and author_id = pb.current_user_id()
    and exists (select 1 from deal.diligence_task t where t.id = task_id));
