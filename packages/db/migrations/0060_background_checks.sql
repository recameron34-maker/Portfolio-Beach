-- 0060 Background checks, their results and task comments (docs/04 M7 and M23, docs/18
-- section 25.1, decision 0040 D4 and D6 to D10, and its "As built" for slice S2; SEC-2.1,
-- SEC-5.1, SEC-5.3, SEC-5.6, SEC-6.4).
-- A background check is its own record on a deal, with one required diligence task that closes
-- only through the check. Its subject is named by kind and id (a contact of the deal's sponsor,
-- the sponsor, or the deal's company), never by a free-text name. Its result is a table of its
-- own in the class restricted_personal, read by approvers, auditors and the system actor only.
-- The check and the task comments are read by the deal team, approvers, auditors and the system
-- actor inside the deal's wall, named role by role: the deal's wall alone (pb.opportunity_visible)
-- admits the viewer and investor relations, who must not learn who is being checked. Comments
-- are append-only. Which move each role may send is the machine's (packages/workflows,
-- front-office.ts); this migration holds what the rows must always satisfy.
-- Rollback note: drop the tables deal.diligence_comment, deal.background_check_result and
-- deal.background_check_history, the column deal.diligence_task.background_check_id with its
-- constraint, the table deal.background_check, the type deal.background_check_state, the
-- functions deal.guard_background_check() and the taxonomy row
-- diligence_workstream.background_check.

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
  review_reason text,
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
    state <> 'reviewed' or (reviewed_by is not null and reviewed_at is not null)),
  constraint background_check_review_reason check (
    outcome is null or outcome = 'clear' or length(btrim(coalesce(review_reason, ''))) between 1 and 2000),
  -- SEC-5.6: whoever requested a check does not review it.
  constraint background_check_reviewer check (reviewed_by is null or reviewed_by <> requested_by)
);
call pb.add_standard_columns_trigger('deal.background_check');
create index background_check_opportunity_idx on deal.background_check (opportunity_id, state);
-- One open check per deal and subject (decision 0040, As built, amendment 3).
create unique index background_check_one_open on deal.background_check (opportunity_id, subject_kind, subject_id)
  where state in ('requested', 'submitted', 'in_progress', 'failed', 'complete');

-- A check keeps its deal, its subject and its requester, and nothing changes once it is reviewed
-- or cancelled (both terminal, docs/18 section 25.1).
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
  return new;
end $$;
create trigger guard_background_check before update on deal.background_check
  for each row execute function deal.guard_background_check();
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
-- deal.diligence_task: the task a check made (one per check). Its title names the subject's
-- kind only, never a person (D6, and As built amendment 4).
----------------------------------------------------------------------------------------------
alter table deal.diligence_task
  add column background_check_id uuid unique references deal.background_check (id),
  add constraint diligence_task_background_check_deal foreign key (background_check_id, opportunity_id)
    references deal.background_check (id, opportunity_id),
  add constraint diligence_task_background_check_title check (
    background_check_id is null or (
      workstream = 'diligence_workstream.background_check'
      and title in ('Background check: sponsor contact', 'Background check: sponsor', 'Background check: company')));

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
grant select, insert on deal.background_check_result, deal.diligence_comment to pb_app;

alter table deal.background_check enable row level security;
alter table deal.background_check force row level security;
alter table deal.background_check_result enable row level security;
alter table deal.background_check_result force row level security;
alter table deal.diligence_comment enable row level security;
alter table deal.diligence_comment force row level security;

create policy read_named_roles on deal.background_check for select to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'auditor', 'service'])
    and pb.opportunity_visible(opportunity_id));
-- Requested by the deal team or an approver in their own name (25.1).
create policy request_check on deal.background_check for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver'])
    and requested_by = pb.current_user_id()
    and pb.opportunity_visible(opportunity_id));
-- Moved by the deal team and approvers (cancel, resubmit, review) and the system actor (the
-- provider's steps); which move each may send is the machine's.
create policy move_check on deal.background_check for update to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'service'])
    and pb.opportunity_visible(opportunity_id))
  with check (pb.has_any_role(array['deal_team', 'approver', 'service'])
    and pb.opportunity_visible(opportunity_id));

-- restricted_personal: approvers, auditors and the system actor, inside the deal's wall. The
-- check row is read through its own policy, so the wall and the roles both hold.
create policy read_restricted on deal.background_check_result for select to pb_app
  using (pb.has_any_role(array['approver', 'auditor', 'service'])
    and exists (select 1 from deal.background_check c where c.id = check_id));
create policy write_result on deal.background_check_result for insert to pb_app
  with check (pb.has_role('service')
    and exists (select 1 from deal.background_check c where c.id = check_id));

-- A comment is read as its task's deal, by the named roles; written by the deal team and
-- approvers in their own name.
create policy read_named_roles on deal.diligence_comment for select to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'auditor', 'service'])
    and exists (select 1 from deal.diligence_task t where t.id = task_id));
create policy write_comment on deal.diligence_comment for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver'])
    and author_id = pb.current_user_id()
    and exists (select 1 from deal.diligence_task t where t.id = task_id));
