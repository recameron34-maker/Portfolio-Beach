-- Contacts, interactions and the capture opt-in (docs/04 M6, docs/03, docs/05 SEC-13,
-- docs/handoff/spec-relationships.md).
-- rel.contact is a person at a sponsor. rel.interaction is one message captured from the mailbox
-- of a person who opted in (rel.capture_optin), with the people on it (rel.interaction_attendee).
-- Only metadata and the summary are kept: there is no column for a body, a subject, a sender line
-- or a recipient line (rule 4, SEC-6.4). No existing table changes, so the accounting import and
-- export are untouched.
--
-- Access (SEC-5.1, SEC-5.3, SEC-5.4, SEC-13.1, SEC-13.2): personal data is role-gated. The deal
-- team, approvers, operations, the auditor and the system actor read; a viewer, investor
-- relations and a platform admin read nothing. Everything follows the wall of its sponsor. An
-- interaction is written only by the person who captured it, who has opted in, and is removed
-- only by that person; a removed interaction keeps its message id so it is never captured again.
--
-- Rollback note: drop rel.interaction_attendee, rel.interaction, rel.capture_optin and
-- rel.contact, and the functions rel.guard_interaction and pb.reads_relationships.

create table rel.contact (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references core.sponsor (id),
  full_name text not null check (length(btrim(full_name)) > 0),
  -- The natural key (docs/03 section 1): lowercased, so one address is one person.
  email text not null unique check (email = lower(btrim(email)) and position('@' in email) > 1),
  title text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  -- What an attendee row points at, so an attendee is always a contact of the interaction's sponsor.
  unique (id, sponsor_id)
);
create index contact_sponsor_idx on rel.contact (sponsor_id);
call pb.add_standard_columns_trigger('rel.contact');

-- One row per person who has opted in (SEC-13.1). Opting out deletes the row.
create table rel.capture_optin (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references core.app_user (id),
  scopes text[] not null check (cardinality(scopes) >= 1 and scopes <@ array['mail', 'calendar']::text[]),
  opted_in_at timestamptz not null default now(),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
call pb.add_standard_columns_trigger('rel.capture_optin');

create table rel.interaction (
  id uuid primary key default gen_random_uuid(),
  -- One sponsor per interaction: the wall rule is this column.
  sponsor_id uuid not null references core.sponsor (id),
  type text not null check (type in ('email', 'meeting', 'call', 'event')),
  occurred_at timestamptz not null,
  -- SHA-256 of the normalized subject, never the subject.
  subject_hash text check (subject_hash is null or subject_hash ~ '^[0-9a-f]{64}$'),
  ai_summary text check (ai_summary is null or char_length(ai_summary) between 1 and 1000),
  captured_by uuid not null references core.app_user (id),
  -- The adapter's id of the message: the dedupe key.
  source_message_id text not null unique check (length(source_message_id) between 1 and 512),
  -- The prompt and the model that wrote the summary (SEC-8.9): ids, never text.
  prompt_id text,
  prompt_version text,
  model_id text,
  removed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (id, sponsor_id),
  -- A removed interaction keeps neither its summary nor its subject hash; a live one has a hash.
  check (removed_at is not null or subject_hash is not null),
  check (removed_at is null or (ai_summary is null and subject_hash is null)),
  check (ai_summary is null or (prompt_id is not null and prompt_version is not null and model_id is not null))
);
create index interaction_sponsor_idx on rel.interaction (sponsor_id, occurred_at desc);
call pb.add_standard_columns_trigger('rel.interaction');

-- An interaction changes in one way only: the person who captured it removes it, once.
create or replace function rel.guard_interaction() returns trigger
language plpgsql as $$
begin
  if old.removed_at is not null then
    raise exception 'interaction % was removed and cannot change', old.id using errcode = 'P0001';
  end if;
  if new.removed_at is null or new.id <> old.id or new.sponsor_id <> old.sponsor_id
     or new.type <> old.type or new.occurred_at <> old.occurred_at
     or new.captured_by <> old.captured_by or new.source_message_id <> old.source_message_id then
    raise exception 'an interaction changes only by being removed' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_interaction before update on rel.interaction
  for each row execute function rel.guard_interaction();

create table rel.interaction_attendee (
  id uuid primary key default gen_random_uuid(),
  interaction_id uuid not null,
  sponsor_id uuid not null,
  contact_id uuid,
  user_id uuid references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  foreign key (interaction_id, sponsor_id) references rel.interaction (id, sponsor_id) on delete cascade,
  foreign key (contact_id, sponsor_id) references rel.contact (id, sponsor_id),
  -- A contact of the sponsor, or one of us: exactly one.
  check ((contact_id is null) <> (user_id is null)),
  unique (interaction_id, contact_id),
  unique (interaction_id, user_id)
);
create index interaction_attendee_contact_idx on rel.interaction_attendee (contact_id);
call pb.add_standard_columns_trigger('rel.interaction_attendee');

-- Grants: exactly what the policies allow. An interaction is never deleted (removal is an update
-- that keeps the message id); its attendees are deleted when it is removed.
grant select, insert, update, delete on rel.contact, rel.capture_optin to pb_app;
grant select, insert, update on rel.interaction to pb_app;
grant select, insert, delete on rel.interaction_attendee to pb_app;

alter table rel.contact enable row level security;
alter table rel.contact force row level security;
alter table rel.capture_optin enable row level security;
alter table rel.capture_optin force row level security;
alter table rel.interaction enable row level security;
alter table rel.interaction force row level security;
alter table rel.interaction_attendee enable row level security;
alter table rel.interaction_attendee force row level security;

-- The roles that read contacts and interactions (docs/05 section 2: personal data, role-gated).
create or replace function pb.reads_relationships() returns boolean
language sql stable as $$
  select pb.has_any_role(array['deal_team', 'approver', 'operations', 'auditor', 'service'])
$$;

create policy read_visible on rel.contact for select to pb_app
  using (pb.reads_relationships() and pb.can_see_walled('sponsor', sponsor_id));
call pb.add_write_policies('rel.contact', array['deal_team', 'operations', 'service'], 'pb.can_see_walled(''sponsor'', sponsor_id)');

-- An opt-in is the person's own: nobody opts another person in, and nobody but the auditor and
-- the system actor reads who has.
create policy read_own on rel.capture_optin for select to pb_app
  using (user_id = pb.current_user_id() or pb.has_any_role(array['auditor', 'service']));
create policy opt_in on rel.capture_optin for insert to pb_app
  with check (user_id = pb.current_user_id() and pb.has_any_role(array['deal_team', 'approver', 'operations']));
create policy change_own on rel.capture_optin for update to pb_app
  using (user_id = pb.current_user_id())
  with check (user_id = pb.current_user_id() and pb.has_any_role(array['deal_team', 'approver', 'operations']));
create policy opt_out on rel.capture_optin for delete to pb_app
  using (user_id = pb.current_user_id());

-- A removed interaction is read by the person who removed it and by the system actor (which
-- looks a message id up before anything is summarized) and by nobody else.
create policy read_visible on rel.interaction for select to pb_app
  using (pb.reads_relationships() and pb.can_see_walled('sponsor', sponsor_id)
    and (removed_at is null or captured_by = pb.current_user_id() or pb.has_role('service')));
-- Capture is the person's own act, and only after opting in (SEC-13.1). The system actor never
-- captures: there is no capture without a signed-in person (decision 0028, D28).
create policy capture_own on rel.interaction for insert to pb_app
  with check (captured_by = pb.current_user_id()
    and pb.has_any_role(array['deal_team', 'approver', 'operations'])
    and pb.can_see_walled('sponsor', sponsor_id)
    and exists (select 1 from rel.capture_optin o where o.user_id = pb.current_user_id()));
create policy remove_own on rel.interaction for update to pb_app
  using (captured_by = pb.current_user_id())
  with check (captured_by = pb.current_user_id());

-- The attendees follow their interaction.
create policy read_visible on rel.interaction_attendee for select to pb_app
  using (exists (select 1 from rel.interaction i where i.id = interaction_id));
create policy write_own on rel.interaction_attendee for insert to pb_app
  with check (exists (select 1 from rel.interaction i
    where i.id = interaction_id and i.captured_by = pb.current_user_id() and i.removed_at is null));
create policy remove_own on rel.interaction_attendee for delete to pb_app
  using (exists (select 1 from rel.interaction i
    where i.id = interaction_id and i.captured_by = pb.current_user_id()));
