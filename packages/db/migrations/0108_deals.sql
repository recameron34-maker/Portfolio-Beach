-- 0108 Deals from the first word to the decision, and what we learn from them (docs/03 section 2b,
-- docs/04 M5, M7, M8 and M22, docs/05 SEC-2.1, SEC-5.1 to SEC-5.6, SEC-9.1 and SEC-9.2, docs/18
-- sections 4 and 12, decision 0041 D33; the background check follows decision 0040 D6 to D10).
-- What a deal needs next and what is offered, the answer of a deal that was finished before it
-- came here, what became of one we passed on, when a manager raises again, a committee that
-- votes, the names nobody may invest in unasked, a split by a policy, that a background check was
-- made, papers kept as they were sent, and the closings a person confirmed.
-- Everything here is added. Two checks are made again to let more in: a deal is Closed with its
-- position, or because it was brought in as taken, and Passed with its reason, or because it was
-- brought in as passed. The policies of the tables that exist stay as they are; stg.intake_row
-- and audit.event get one more each that only narrows them. A deal that was brought in as passed
-- before now gets its answer where the ones brought in from now on have it; nobody's words are
-- changed. The pass log is the page Decisions now, and the views kept of it go there.
-- The read rules are written as migration 0068 says: what is the same for every row is asked once,
-- and a child is read by whoever reads its parent, asked of the parent's table. Each such question
-- ends in "offset 0", for the reason migration 0096 gives: without it the planner works out two
-- plans for it, and two for each question of the rule behind it. What is asked of a write is asked
-- of one row, through the functions that ask it of one.
-- A restricted name comes with a file or a form, so it can be taken back with it (0092); the fund a
-- deal comes after and the person a background check is on follow when two records are joined (0095).
-- Rollback note: drop the policies restricted_names on stg.intake_row and audit.event; drop the
-- views of the page /pipeline/decisions; drop the columns added to
-- deal.opportunity, deal.diligence_task, deal.ic_decision, deal.closing_item and
-- core.sponsor_fund with their checks, and give deal.opportunity its two checks of migration 0013
-- again and deal.ic_decision its one decision a day (where a committee decided twice on one, that
-- no longer fits); drop the tables below in reverse order, then the functions deal.guard_split(),
-- pb.restricted_name_readable() and pb.named_record_visible(text, uuid), and the taxonomy rows
-- of the domain deal_outcome. What they held is lost with them; a deal that was brought in as
-- passed without a reason needs one again first (pass_reason.other), or its check does not hold.

----------------------------------------------------------------------------------------------
-- Lists: what became of an offer, and the workstream a background check is a task of.
----------------------------------------------------------------------------------------------
insert into core.taxonomy_term (domain, code, label, sort_order) values
  ('deal_outcome', 'deal_outcome.taken', 'Taken', 1),
  ('deal_outcome', 'deal_outcome.passed', 'Passed', 2),
  ('diligence_workstream', 'diligence_workstream.background_check', 'Background check', 9)
on conflict (code) do nothing;

----------------------------------------------------------------------------------------------
-- core.sponsor_fund: coming back to market. When the manager is expected to raise next, how much
-- of the fund was invested on a day, and who decided last time and what they wanted to see. What
-- nobody said is null.
----------------------------------------------------------------------------------------------
alter table core.sponsor_fund
  add column next_raise_on date,
  add column invested_share numeric(12,8) check (invested_share >= 0),
  add column invested_as_of date,
  add column decided_by text check (length(btrim(decided_by)) between 1 and 300),
  add column wanted_to_see text check (length(btrim(wanted_to_see)) between 1 and 2000);

----------------------------------------------------------------------------------------------
-- deal.opportunity: its next step (answer by, expected close, in words, parked until), what is
-- offered and where each term was read, the fund before the one the deal is for, and the answer
-- of a deal that was finished before it was brought in. expected_close is what somebody expects:
-- the close date itself stays in deal.closing alone (docs/04 M8).
----------------------------------------------------------------------------------------------
alter table deal.opportunity
  add column answer_by date,
  add column expected_close date,
  add column parked_until date,
  add column next_step text check (length(btrim(next_step)) between 1 and 500),
  add column strategy text references core.taxonomy_term (code) check (strategy like 'strategy.%'),
  add column round_size numeric(20,2) check (round_size >= 0),
  add column offered_amount numeric(20,2) check (offered_amount >= 0),
  add column offered_fee numeric(12,8) check (offered_fee between 0 and 1),
  add column offered_carry numeric(12,8) check (offered_carry between 0 and 1),
  add column offered_cost_share numeric(12,8) check (offered_cost_share between 0 and 1),
  -- Where the terms were read, in the words last given; and for each term, where it came from.
  add column terms_from text check (length(btrim(terms_from)) between 1 and 300),
  add column term_sources jsonb not null default '{}'::jsonb check (jsonb_typeof(term_sources) = 'object'),
  add column previous_fund_id uuid references core.sponsor_fund (id),
  -- Set only on a deal brought in with its answer; one answered here has its stage history.
  add column outcome text references core.taxonomy_term (code) check (outcome like 'deal_outcome.%'),
  add column decided_on date,
  add column asked_amount numeric(20,2) check (asked_amount >= 0),
  add column received_amount numeric(20,2) check (received_amount >= 0);

-- A deal is Closed with the position it became and Passed with its reason (migration 0013), or
-- because it was brought in with that answer: which position it was, or why it was passed on, is
-- then for a person to say. A gap stays a gap; nothing is guessed to fill it.
do $$
declare found record;
begin
  for found in
    select conname from pg_constraint
    where conrelid = 'deal.opportunity'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%investment_id IS NOT NULL%'
        or pg_get_constraintdef(oid) like '%pass_reason_code IS NOT NULL%')
  loop
    execute format('alter table deal.opportunity drop constraint %I', found.conname);
  end loop;
end $$;
alter table deal.opportunity
  add constraint opportunity_closed_with_position check (
    stage <> 'Closed' or investment_id is not null
    or outcome is not distinct from 'deal_outcome.taken'),
  add constraint opportunity_passed_with_reason check (
    stage <> 'Passed' or pass_reason_code is not null
    or outcome is not distinct from 'deal_outcome.passed'),
  add constraint opportunity_outcome_is_its_stage check (
    outcome is null
    or (outcome = 'deal_outcome.taken' and stage = 'Closed')
    or (outcome = 'deal_outcome.passed' and stage = 'Passed')),
  add constraint opportunity_decided_with_outcome check (
    outcome is not null or num_nonnulls(decided_on, asked_amount, received_amount) = 0);
create index opportunity_answer_by_idx on deal.opportunity (answer_by) where answer_by is not null;

-- A deal brought in as Passed before now was kept with the reason "other" and, where nobody had
-- said why, with words of the program in the place of theirs (decision 0041 D22). It was answered
-- before it came here like the ones that are brought in from now on, so its answer is its outcome,
-- and what nobody said is empty and can be filled. One that was passed here has the step on which
-- it was, from the stage it stood at, and is left alone. The line of its history stays as it is.
update deal.opportunity o
  set outcome = 'deal_outcome.passed',
    pass_reason_code = case when o.pass_note = 'Passed before it was recorded here' then null else o.pass_reason_code end,
    pass_note = nullif(o.pass_note, 'Passed before it was recorded here')
  where o.stage = 'Passed' and o.outcome is null
    and exists (select 1 from deal.opportunity_stage_history h
      where h.opportunity_id = o.id and h.from_stage is null and h.to_stage = 'Passed')
    and not exists (select 1 from deal.opportunity_stage_history h
      where h.opportunity_id = o.id and h.from_stage is not null);

----------------------------------------------------------------------------------------------
-- deal.pass_follow_up: what became of a deal we passed on, when somebody records it: a line, where
-- it was read, and the day it was known. Append-only: what turns out later is a later row.
----------------------------------------------------------------------------------------------
create table deal.pass_follow_up (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  known_on date not null,
  what text not null check (length(btrim(what)) between 1 and 500),
  source text not null check (length(btrim(source)) between 1 and 300),
  recorded_by uuid not null references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
create index pass_follow_up_opportunity_idx on deal.pass_follow_up (opportunity_id, known_on desc);

----------------------------------------------------------------------------------------------
-- core.restricted_name: a name nobody may invest in unasked, why, and between which days. Read by
-- those who clear a conflict and by auditors, never by the desk: that a name is on it is itself
-- something to know.
----------------------------------------------------------------------------------------------
create table core.restricted_name (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 300),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint restricted_name_days check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

create or replace function pb.restricted_name_readable() returns boolean
language sql stable as $$
  select pb.has_any_role(array['approver', 'auditor', 'service'])
$$;

----------------------------------------------------------------------------------------------
-- deal.conflict_check: what an approver who does not lead the deal said of a conflict, once its
-- names were compared (docs/18 section 4.1). Never changed: a later look is a later row. It keeps
-- what was looked at, so a deal that is called otherwise since is looked at anew. Each match that
-- approver had before them is a row of deal.conflict_match, read only by whoever may read the
-- record it names, so a deal, a position or a restricted name behind a wall is not given away.
----------------------------------------------------------------------------------------------
create table deal.conflict_check (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  -- The company as the deal named it, or the fund it is into once that is on record. No reference,
  -- as with a match: two entries of one fund may be joined, and this row stays as it is.
  company_name text,
  sponsor_fund_id uuid,
  result text not null check (result in ('none', 'cleared_with_conditions', 'not_cleared')),
  conditions text check (length(btrim(conditions)) between 1 and 1000),
  note text check (length(btrim(note)) between 1 and 1000),
  checked_by uuid not null references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint conflict_check_of check (num_nonnulls(company_name, sponsor_fund_id) = 1),
  constraint conflict_check_conditions check ((result = 'cleared_with_conditions') = (conditions is not null)),
  constraint conflict_check_reason check (result <> 'not_cleared' or note is not null)
);
create index conflict_check_opportunity_idx on deal.conflict_check (opportunity_id, created_at desc);

create table deal.conflict_match (
  id uuid primary key default gen_random_uuid(),
  conflict_check_id uuid not null references deal.conflict_check (id),
  -- What the record is: one of our positions, another deal, what a fund holds, or a restricted name.
  entity text not null check (entity in ('investment', 'opportunity', 'fund_holding', 'restricted_name')),
  entity_id uuid not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (conflict_check_id, entity, entity_id)
);

----------------------------------------------------------------------------------------------
-- deal.background_check: that a check was made, on whom, by whom, when, and its outcome in one word
-- (decision 0040 D6 to D10). There is no column for what was found and none for a file, so neither
-- can be kept here. Its task on the deal closes through it alone.
----------------------------------------------------------------------------------------------
create table deal.background_check (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  -- The sponsor of the deal, its company, or one person at the sponsor.
  subject_kind text not null check (subject_kind in ('contact', 'sponsor', 'company')),
  contact_id uuid references rel.contact (id),
  -- The company as the deal named it when the check was asked for: it may be called otherwise since.
  company_name text,
  state text not null default 'Open' check (state in ('Open', 'Recorded', 'Cancelled')),
  made_by text check (length(btrim(made_by)) between 1 and 200),
  made_on date,
  outcome text check (outcome in ('clear', 'accepted_with_conditions', 'not_accepted')),
  requested_by uuid not null references core.app_user (id),
  reviewed_by uuid references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint background_check_contact check ((subject_kind = 'contact') = (contact_id is not null)),
  constraint background_check_company check ((subject_kind = 'company') = (company_name is not null)),
  constraint background_check_recorded check (
    num_nonnulls(made_by, made_on, outcome, reviewed_by) = case when state = 'Recorded' then 4 else 0 end),
  constraint background_check_second_person check (reviewed_by is null or reviewed_by <> requested_by)
);
-- One check on its way for a deal and a subject.
create unique index background_check_one_open
  on deal.background_check (opportunity_id, subject_kind, contact_id, company_name) nulls not distinct
  where state = 'Open';

alter table deal.diligence_task
  add column background_check_id uuid references deal.background_check (id);
-- One task waits for a check, among those in the book (migration 0092).
create unique index diligence_task_background_check_key
  on deal.diligence_task (background_check_id) where taken_out_by is null;

----------------------------------------------------------------------------------------------
-- deal.paper_part and deal.paper: the papers of a deal. A part is what a person writes where the
-- record cannot (docs/04 M7), one text for each part. A paper is a file as it was sent: its content,
-- its bytes and their SHA-256. It is never changed; a later one is the next version. It says what
-- else it names (its sponsor, positions of ours, other deals), and whoever may not read one of
-- them does not read the paper: a wall that goes up later closes the papers sent before it.
----------------------------------------------------------------------------------------------
create table deal.paper_part (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  -- A part of config/deal_papers.json.
  part text not null check (part ~ '^[a-z][a-z_]{1,59}$'),
  words text not null check (length(words) <= 20000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (opportunity_id, part)
);

create table deal.paper (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  kind text not null check (kind in ('committee', 'first_look')),
  version integer not null check (version >= 1),
  file_name text not null,
  media_type text not null,
  byte_size integer not null check (byte_size > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content jsonb not null,
  -- A list of {"entity", "id"}.
  names jsonb not null check (jsonb_typeof(names) = 'array'),
  bytes bytea not null,
  sent_by uuid not null references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (opportunity_id, kind, version),
  constraint paper_size check (octet_length(bytes) = byte_size)
);

----------------------------------------------------------------------------------------------
-- deal.committee and deal.ic_vote: who decides, and what each of them said (docs/18 section 4.2).
-- The newest row of deal.committee is in force; with no row, or with nobody in it, one recorded
-- decision is the rule, as it was. A vote is a row of its own and never changes: a member's later
-- vote takes the place of the earlier one, which stays readable.
----------------------------------------------------------------------------------------------
create table deal.committee (
  id uuid primary key default gen_random_uuid(),
  members uuid[] not null,
  quorum integer not null,
  set_by uuid not null references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint committee_members check (array_position(members, null) is null),
  constraint committee_quorum check (quorum between least(1, cardinality(members)) and cardinality(members))
);

create table deal.ic_vote (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  member_id uuid not null references core.app_user (id),
  -- Aside is a member with a conflict of their own: not counted among those present.
  vote text not null check (vote in ('for', 'against', 'abstain', 'aside')),
  comment text not null check (length(btrim(comment)) between 1 and 2000),
  -- The committee paper that was in force when they voted; null when none was sent.
  paper_id uuid references deal.paper (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
create index ic_vote_opportunity_idx on deal.ic_vote (opportunity_id, created_at);

-- One recorded decision a day, as before. A committee may defer a deal and decide it on the same
-- day, and a decision put right keeps its day: where members vote, the one recorded last counts.
alter table deal.ic_decision
  add column paper_id uuid references deal.paper (id),
  -- The votes it stands on: the rule as it was and the row of each member. Null without a committee.
  add column tally jsonb check (jsonb_typeof(tally) = 'object'),
  drop constraint ic_decision_opportunity_id_decision_date_key;
create index ic_decision_opportunity_idx on deal.ic_decision (opportunity_id, created_at);
create unique index ic_decision_one_a_day
  on deal.ic_decision (opportunity_id, decision_date) where tally is null;

----------------------------------------------------------------------------------------------
-- deal.split and deal.split_line: how a deal is shared between our vehicles by the policy of
-- config/definitions.json, every version kept (docs/18 section 4.3). A split that is not the
-- policy's says why and is approved by somebody other than the person who prepared it. The lines in
-- force are still those of deal.allocation: a split writes them only once it is approved.
----------------------------------------------------------------------------------------------
create table deal.split (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references deal.opportunity (id),
  version integer not null check (version >= 1),
  -- What is shared out: the lines add up to it. All of them are in the currency of the deal.
  amount numeric(20,2) not null check (amount > 0),
  currency char(3) not null default 'USD',
  -- What the policy worked it out from; null where the policy could give no shares.
  basis text check (basis in ('capital_left', 'asked')),
  follows_policy boolean not null,
  reason text check (length(btrim(reason)) between 1 and 1000),
  state text not null check (state in ('Sent', 'Approved', 'Returned', 'Withdrawn')),
  prepared_by uuid not null references core.app_user (id),
  decided_by uuid references core.app_user (id),
  decided_at timestamptz,
  decision_note text check (length(btrim(decision_note)) between 1 and 1000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (opportunity_id, version),
  constraint split_reason check (follows_policy or reason is not null),
  constraint split_policy_has_a_basis check (not follows_policy or basis is not null),
  constraint split_second_person check (
    (state <> 'Approved' or follows_policy or decided_by is not null)
    and (state = 'Withdrawn' or decided_by is null or decided_by <> prepared_by)),
  constraint split_returned_with_a_word check (state <> 'Returned' or (decided_by is not null and decision_note is not null))
);
-- One split on its way for a deal.
create unique index split_one_sent on deal.split (opportunity_id) where state = 'Sent';

create table deal.split_line (
  id uuid primary key default gen_random_uuid(),
  split_id uuid not null references deal.split (id),
  vehicle_id uuid not null references core.vehicle (id),
  asked numeric(20,2) not null check (asked >= 0),
  -- What it had left to invest that day, where that was on record.
  capital_left numeric(20,2),
  -- What the policy gives the vehicle, null where it could give none; and what this version gives it.
  proposed numeric(20,2) check (proposed >= 0),
  amount numeric(20,2) not null check (amount >= 0),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (split_id, vehicle_id)
);

-- A split on its way is answered once; nothing else of it ever changes.
create or replace function deal.guard_split() returns trigger
language plpgsql as $$
declare
  answer constant text[] := array['state', 'decided_by', 'decided_at', 'decision_note', 'updated_at', 'updated_by', 'row_version'];
begin
  if old.state <> 'Sent' or new.state = 'Sent' or (to_jsonb(new) - answer) <> (to_jsonb(old) - answer) then
    raise exception 'split % is % and kept as it is; send a new version', old.id, old.state using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_split before update on deal.split
  for each row execute function deal.guard_split();

----------------------------------------------------------------------------------------------
-- Closing: who signed a paper and on which day, and that a person looked at a closing in the list
-- of its month and found its date and its amount right. closed_on is the date they confirmed.
----------------------------------------------------------------------------------------------
alter table deal.closing_item
  add column signed_by text check (length(btrim(signed_by)) between 1 and 200),
  add column signed_on date;

create table deal.closing_confirmation (
  id uuid primary key default gen_random_uuid(),
  closing_id uuid not null references deal.closing (id),
  closed_on date not null,
  commitment_amount numeric(20,2) not null check (commitment_amount > 0),
  confirmed_by uuid not null references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
create index closing_confirmation_closing_idx on deal.closing_confirmation (closing_id, created_at desc);

----------------------------------------------------------------------------------------------
-- What never changes, what keeps its history, and who may ask at all.
----------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'deal.pass_follow_up', 'core.restricted_name', 'deal.conflict_check', 'deal.conflict_match',
    'deal.background_check', 'deal.paper_part', 'deal.paper', 'deal.committee', 'deal.ic_vote',
    'deal.split', 'deal.split_line', 'deal.closing_confirmation']
  loop
    execute format('call pb.add_standard_columns_trigger(%L)', t);
    execute format('alter table %s enable row level security', t);
    execute format('alter table %s force row level security', t);
    execute format('grant select, insert on %s to pb_app', t);
    execute format('create trigger no_delete before delete on %s for each row execute function pb.reject_mutation()', t);
  end loop;
  foreach t in array array[
    'deal.pass_follow_up', 'deal.conflict_check', 'deal.conflict_match', 'deal.paper',
    'deal.committee', 'deal.ic_vote', 'deal.split_line', 'deal.closing_confirmation']
  loop
    execute format('create trigger no_update before update on %s for each row execute function pb.reject_mutation()', t);
  end loop;
end $$;
grant update on core.restricted_name, deal.paper_part, deal.split to pb_app;
-- Whom a check is on and for which deal stands from the first day: only its answer comes later.
grant update (state, made_by, made_on, outcome, reviewed_by) on deal.background_check to pb_app;

-- The history of a register is no wider than the register, and that of a deal's child follows it.
call audit.add_history('core.restricted_name');
alter policy history_read on core.restricted_name_history
  using ((select pb.has_any_role(array['approver', 'auditor'])));
call audit.add_history('deal.paper_part');
alter policy history_read on deal.paper_part_history
  using ((select pb.has_any_role(array['approver', 'auditor']))
    and exists (select 1 from deal.opportunity o
      where o.id = (paper_part_history.row_image->>'opportunity_id')::uuid));
call audit.add_history('deal.background_check');
alter policy history_read on deal.background_check_history
  using ((select pb.has_any_role(array['approver', 'auditor']))
    and exists (select 1 from deal.opportunity o
      where o.id = (background_check_history.row_image->>'opportunity_id')::uuid));

----------------------------------------------------------------------------------------------
-- Row-level security. A child of a deal is behind the deal's wall; whoever says something says it
-- in their own name.
----------------------------------------------------------------------------------------------
create policy read_visible on deal.pass_follow_up for select to pb_app
  using (exists (select 1 from deal.opportunity o where o.id = pass_follow_up.opportunity_id offset 0));
create policy record_it on deal.pass_follow_up for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver', 'service'])
    and recorded_by = pb.current_user_id() and pb.opportunity_visible(opportunity_id));

create policy read_register on core.restricted_name for select to pb_app
  using ((select pb.restricted_name_readable()));
call pb.add_write_policies('core.restricted_name', array['approver', 'service'], 'true');
-- A name waiting to be taken in is no wider than the register it goes to. Restrictive: it narrows
-- what the policies of the table let through, whatever they are. It stands without (select ...):
-- only a row of the register comes to the question, and a rule of the rows with a query in it is
-- refused wherever the rules of their files ask about them in the open, as before migration 0068.
create policy restricted_names on stg.intake_row as restrictive for select to pb_app
  using (target_entity <> 'core.restricted_name' or pb.restricted_name_readable());
-- Nor is what the trail says of the register itself: that a name went onto it, changed or left it.
-- That somebody sent a form, who and when, is the event of the form's own file, which its readers
-- see as before. A correction reads every event, as migration 0092 has it.
create policy restricted_names on audit.event as restrictive for select to pb_app
  using (entity <> 'core.restricted_name' or (select pb.restricted_name_readable())
    or (select pb.in_correction()));

create policy read_visible on deal.conflict_check for select to pb_app
  using (exists (select 1 from deal.opportunity o where o.id = conflict_check.opportunity_id offset 0));
create policy clear_it on deal.conflict_check for insert to pb_app
  with check (pb.has_any_role(array['approver', 'service'])
    and checked_by = pb.current_user_id()
    and exists (select 1 from deal.opportunity o
      where o.id = conflict_check.opportunity_id and o.owner_id is distinct from pb.current_user_id()));

create policy read_inside on deal.background_check for select to pb_app
  using ((select pb.has_any_role(array['deal_team', 'approver', 'auditor', 'service']))
    and exists (select 1 from deal.opportunity o where o.id = background_check.opportunity_id offset 0));
create policy request_check on deal.background_check for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver', 'service'])
    and state = 'Open' and requested_by = pb.current_user_id() and pb.opportunity_visible(opportunity_id));
create policy record_check on deal.background_check for update to pb_app
  using (pb.has_any_role(array['deal_team', 'approver', 'service']) and pb.opportunity_visible(opportunity_id))
  with check (pb.has_any_role(array['deal_team', 'approver', 'service']) and pb.opportunity_visible(opportunity_id));

create policy read_visible on deal.paper_part for select to pb_app
  using (exists (select 1 from deal.opportunity o where o.id = paper_part.opportunity_id offset 0));
call pb.add_write_policies('deal.paper_part', array['deal_team', 'approver', 'service'], 'pb.opportunity_visible(opportunity_id)');

----------------------------------------------------------------------------------------------
-- A match and a paper name other records, and each is read by whoever may read what it names. The
-- question is written once, asked of each record's own table under that table's own rule, and put
-- into both rules and into pb.named_record_visible, which asks it of one record when a match is
-- written. A record of a manager asks for the manager too, as migration 0096 has it. Where a manager
-- is named itself and no row of it is shown, its walls answer alone: two entries of one manager may
-- be joined later, the one that closes is then shown to nobody, and a paper that names it stays open
-- to whoever may read the one that stays. The kinds go by the names the walls have for them
-- (core.walled_record).
----------------------------------------------------------------------------------------------
do $$
declare
  -- %1$s is the kind of the record and %2$s its id.
  reads constant text := $rule$case %1$s
    when 'investment' then exists (
      select 1 from core.investment r join core.sponsor s on s.id = r.sponsor_id where r.id = %2$s offset 0)
    when 'opportunity' then exists (
      select 1 from deal.opportunity r join core.sponsor s on s.id = r.sponsor_id where r.id = %2$s offset 0)
    when 'sponsor' then exists (select 1 from core.sponsor r where r.id = %2$s offset 0)
      or pb.can_see_walled('sponsor', %2$s)
    when 'fund_holding' then exists (
      select 1 from core.fund_holding r join core.sponsor_fund f on f.id = r.sponsor_fund_id
        join core.sponsor s on s.id = f.sponsor_id where r.id = %2$s offset 0)
    when 'restricted_name' then exists (select 1 from core.restricted_name r where r.id = %2$s offset 0)
    else false end$rule$;
begin
  execute format('create function pb.named_record_visible(entity text, record uuid) returns boolean language sql stable as %L',
    'select ' || format(reads, 'named_record_visible.entity', 'named_record_visible.record'));
  execute 'create policy read_visible on deal.conflict_match for select to pb_app'
    || ' using (exists (select 1 from deal.conflict_check c where c.id = conflict_match.conflict_check_id offset 0)'
    || ' and ' || format(reads, 'conflict_match.entity', 'conflict_match.entity_id') || ')';
  execute 'create policy read_visible on deal.paper for select to pb_app'
    || ' using (exists (select 1 from deal.opportunity o where o.id = paper.opportunity_id offset 0)'
    || ' and not exists (select 1 from jsonb_to_recordset(paper.names) as named (entity text, id uuid)'
    || ' where not ' || format(reads, 'named.entity', 'named.id') || '))';
end $$;
create policy clear_it on deal.conflict_match for insert to pb_app
  with check (pb.has_any_role(array['approver', 'service'])
    and exists (select 1 from deal.conflict_check c
      where c.id = conflict_match.conflict_check_id and c.checked_by = pb.current_user_id())
    and pb.named_record_visible(entity, entity_id));
create policy send_paper on deal.paper for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'approver', 'service'])
    and sent_by = pb.current_user_id() and pb.opportunity_visible(opportunity_id));

create policy read_all on deal.committee for select to pb_app using ((select pb.is_authenticated()));
create policy set_committee on deal.committee for insert to pb_app
  with check (pb.has_any_role(array['approver', 'service']) and set_by = pb.current_user_id());
create policy read_visible on deal.ic_vote for select to pb_app
  using (exists (select 1 from deal.opportunity o where o.id = ic_vote.opportunity_id offset 0));
create policy vote on deal.ic_vote for insert to pb_app
  with check (pb.is_authenticated() and member_id = pb.current_user_id()
    and exists (select 1 from deal.opportunity o where o.id = ic_vote.opportunity_id and o.stage = 'IC'));

create policy read_visible on deal.split for select to pb_app
  using (exists (select 1 from deal.opportunity o where o.id = split.opportunity_id offset 0));
create policy send_split on deal.split for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'operations', 'service'])
    and prepared_by = pb.current_user_id() and pb.opportunity_visible(opportunity_id)
    and (state = 'Sent' or (state = 'Approved' and follows_policy)));
create policy answer_split on deal.split for update to pb_app
  using (pb.has_any_role(array['deal_team', 'operations', 'approver', 'service']) and pb.opportunity_visible(opportunity_id))
  with check (pb.opportunity_visible(opportunity_id)
    and (pb.has_any_role(array['approver', 'service'])
      or (state = 'Withdrawn' and prepared_by = pb.current_user_id())));
create policy read_visible on deal.split_line for select to pb_app
  using (exists (select 1 from deal.split p where p.id = split_line.split_id offset 0));
create policy send_split on deal.split_line for insert to pb_app
  with check (exists (select 1 from deal.split p where p.id = split_line.split_id and p.prepared_by = pb.current_user_id()));

create policy read_visible on deal.closing_confirmation for select to pb_app
  using (exists (select 1 from deal.closing c where c.id = closing_confirmation.closing_id offset 0));
create policy confirm_it on deal.closing_confirmation for insert to pb_app
  with check (pb.has_any_role(array['operations', 'approver', 'service'])
    and confirmed_by = pb.current_user_id() and pb.closing_visible(closing_id));

----------------------------------------------------------------------------------------------
-- Taking back and joining (decision 0041 D39, docs/18 section 28): the one table here that an
-- approval of the book writes, and the two links here to a record that can be joined with another.
-- What a look for a conflict had before it stays as it was written, whatever is joined since.
----------------------------------------------------------------------------------------------
call pb.may_be_taken_out('core.restricted_name');
call pb.may_be_moved('deal.opportunity', 'previous_fund_id');
call pb.may_be_moved('deal.background_check', 'contact_id');

----------------------------------------------------------------------------------------------
-- The views kept of the pass log (0100). It stood below the board, with its filters in the address
-- of the pipeline, and is the page Decisions now. A view that narrowed it goes along under its
-- name: with the words it had, which are the search of the new page, and with the passed deals
-- only, since the page holds the other decisions too. Whoever had the page of the pipeline open on
-- it has the new page open on it. One that narrowed the board as well stays there with that part,
-- and the rest of it goes along.
----------------------------------------------------------------------------------------------
alter table ops.kept_view no force row level security;
alter table ops.first_view no force row level security;
do $$
declare
  of_the_log constant text[] := array['passed', 'sponsor', 'reason', 'from', 'to'];
  kept record;
  readers uuid[];
  moved uuid;
begin
  for kept in
    select v.id, v.owner_id, v.name, v.is_shared, v.filters - of_the_log as of_the_board,
      jsonb_strip_nulls(jsonb_build_object('decision', 'passed', 'q', v.filters->'passed',
        'sponsor', v.filters->'sponsor', 'reason', v.filters->'reason',
        'from', v.filters->'from', 'to', v.filters->'to')) as decisions
      from ops.kept_view v where v.page = '/pipeline' and v.filters ?| of_the_log
  loop
    select coalesce(array_agg(f.user_id), '{}') into readers
      from ops.first_view f where f.view_id = kept.id;
    if kept.of_the_board = '{}' then
      delete from ops.first_view where view_id = kept.id;
      update ops.kept_view set page = '/pipeline/decisions', filters = kept.decisions
        where id = kept.id;
      moved := kept.id;
    else
      update ops.kept_view set filters = kept.of_the_board where id = kept.id;
      insert into ops.kept_view (owner_id, page, name, filters, is_shared)
        values (kept.owner_id, '/pipeline/decisions', kept.name, kept.decisions, kept.is_shared)
        returning id into moved;
    end if;
    insert into ops.first_view (user_id, page, view_id)
      select reader, '/pipeline/decisions', moved from unnest(readers) as reader;
  end loop;
end $$;
alter table ops.kept_view force row level security;
alter table ops.first_view force row level security;
