-- 0097 What the team writes on its schedule itself: a meeting, a manager's annual meeting, travel,
-- time away, something else (docs/03 section 3, docs/05 SEC-5.3, docs/18 section 26, decision 0041
-- D50). What the record names, such as a notice that falls due, is worked out when it is read and
-- stored nowhere; so are the days an entry comes again on (controls-schedule.ts of @pb/workflows).
-- Two new tables and nothing else: no table, rule or function of another migration is touched.
--
-- Rollback note: drop ops.schedule_person and ops.schedule_entry. Every entry is lost with them.

----------------------------------------------------------------------------------------------
-- ops.schedule_entry: one thing from a day to a day, once or again and again. It is about a record
-- or about none, by the two columns and the read rule of ops.task (migration 0096). Nothing is
-- deleted: one that is off is cancelled, and a day it does not take place on is left out.
----------------------------------------------------------------------------------------------
create table ops.schedule_entry (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('meeting', 'annual_meeting', 'travel', 'away', 'other')),
  -- Only time away can go without one: nobody is asked for a reason.
  title text check (char_length(btrim(title)) between 1 and 200),
  first_day date not null check (first_day >= '2000-01-01'),
  last_day date not null check (last_day < '2100-01-01'),
  -- By the clock of the portal's own place. A time is for something on one day.
  starts_at time,
  ends_at time,
  place text check (char_length(btrim(place)) between 1 and 200),
  note text check (char_length(btrim(note)) between 1 and 2000),
  regarding_entity text not null default 'none',
  regarding_id uuid,
  repeats text not null default 'never' check (repeats in ('never', 'weekly', 'two_weekly', 'monthly')),
  -- The last day it can begin again on. None: it goes on without an end.
  repeats_until date check (repeats_until < '2100-01-01'),
  -- Days it would have begun on and does not.
  left_out date[] not null default '{}' check (array_position(left_out, null) is null),
  cancelled_at timestamptz,
  cancelled_by uuid references core.app_user (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint schedule_entry_says_what check (title is not null or kind = 'away'),
  constraint schedule_entry_days check (last_day >= first_day and last_day - first_day < 366),
  constraint schedule_entry_times check ((starts_at is null or first_day = last_day)
    and (ends_at is null or (starts_at is not null and ends_at > starts_at))),
  constraint schedule_entry_about_one check ((regarding_entity = 'none') = (regarding_id is null)),
  -- Everybody sees who is away, and a record can stand behind a wall.
  constraint schedule_entry_away_alone check (kind <> 'away' or regarding_entity = 'none'),
  constraint schedule_entry_repeats check (case repeats
    when 'never' then repeats_until is null and left_out = '{}'
    when 'weekly' then last_day - first_day < 7
    when 'two_weekly' then last_day - first_day < 14
    when 'monthly' then last_day - first_day < 28
  end and (repeats_until is null or repeats_until >= first_day)),
  constraint schedule_entry_cancelled check ((cancelled_at is null) = (cancelled_by is null))
);
create index schedule_entry_days_idx on ops.schedule_entry (first_day) where cancelled_at is null;
create index schedule_entry_regarding_idx on ops.schedule_entry (regarding_entity, regarding_id);
comment on table ops.schedule_entry is
  'What the team wrote on its schedule: a meeting, a trip, time away. Cancelled, never deleted.';
comment on column ops.schedule_entry.regarding_entity is
  'The table of the record it is about (''deal.opportunity''), or ''none''. It never changes.';
call pb.add_standard_columns_trigger('ops.schedule_entry');

----------------------------------------------------------------------------------------------
-- ops.schedule_person: whom an entry is for. Nobody named: the whole team, whoever that is then.
----------------------------------------------------------------------------------------------
create table ops.schedule_person (
  entry_id uuid not null references ops.schedule_entry (id),
  user_id uuid not null references core.app_user (id),
  primary key (entry_id, user_id)
);
create index schedule_person_user_idx on ops.schedule_person (user_id);
comment on table ops.schedule_person is
  'Whom an entry of the schedule is for. None: the whole team.';

-- What an entry is about is not among the columns that can be changed: taken off its record, the
-- words of a walled one would be everybody's.
grant select, insert on ops.schedule_entry to pb_app;
grant update (kind, title, first_day, last_day, starts_at, ends_at, place, note, repeats, repeats_until,
  left_out, cancelled_at, cancelled_by) on ops.schedule_entry to pb_app;
grant select, insert, delete on ops.schedule_person to pb_app;
alter table ops.schedule_entry enable row level security;
alter table ops.schedule_entry force row level security;
alter table ops.schedule_person enable row level security;
alter table ops.schedule_person force row level security;

----------------------------------------------------------------------------------------------
-- Who reads and who writes: as for a task. Everyone signed in reads what is about no record, and
-- what is about one is read by whoever reads that record; whoever writes a task writes an entry.
-- Nobody is named who stands outside the wall of the record. A question of the entry ends in
-- offset 0, which leaves the planner one way to answer it: without it every rule under this one is
-- planned twice.
----------------------------------------------------------------------------------------------
create policy read_all on ops.schedule_entry for select to pb_app using ((select pb.is_authenticated()));
create policy write_insert on ops.schedule_entry for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'operations', 'approver', 'investor_relations']));
create policy write_update on ops.schedule_entry for update to pb_app
  using ((select pb.has_any_role(array['deal_team', 'operations', 'approver', 'investor_relations'])))
  with check (pb.has_any_role(array['deal_team', 'operations', 'approver', 'investor_relations']));
create policy follows_record on ops.schedule_entry as restrictive for all to pb_app
  using (regarding_entity = 'none' or pb.record_visible(regarding_entity, regarding_id))
  with check (regarding_entity = 'none' or pb.record_visible(regarding_entity, regarding_id));

create policy read_with_entry on ops.schedule_person for select to pb_app
  using (exists (select 1 from ops.schedule_entry e where e.id = schedule_person.entry_id offset 0));
create policy name_someone on ops.schedule_person for insert to pb_app
  with check (pb.has_any_role(array['deal_team', 'operations', 'approver', 'investor_relations'])
    and exists (select 1 from ops.schedule_entry e where e.id = schedule_person.entry_id
      and (e.regarding_entity = 'none'
        or pb.person_inside(e.regarding_entity, e.regarding_id, schedule_person.user_id)) offset 0));
create policy take_off on ops.schedule_person for delete to pb_app
  using ((select pb.has_any_role(array['deal_team', 'operations', 'approver', 'investor_relations']))
    and exists (select 1 from ops.schedule_entry e where e.id = schedule_person.entry_id offset 0));
