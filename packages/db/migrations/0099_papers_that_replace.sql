-- 0099 The same paper twice, and the paper that corrects another (docs/03 section 1 "Two papers about
-- the same", docs/05 SEC-5.3 and SEC-9.1, decision 0041 D39).
-- A statement, a notice or a report comes again with a figure put right. Both papers are kept. That
-- the later one replaces the earlier one is found by the approval that puts its figures in the place
-- of all the earlier one gave, or said by a person; that neither replaces the other is said by a
-- person, and is not asked again. This table keeps that and nothing else: which figures changed is
-- read from what each paper gave, which its staged rows keep.
--
-- Access. A pair is read by whoever reads both papers, in the form of migration 0068: a paper behind
-- a wall tells of no other one. It is said by the roles that say what a document is (operations and
-- the deal team), of papers they may read. What an approval found is the system actor's: it goes
-- with the figures, and leaves with the file that brought them (pb.may_be_taken_out).
--
-- A step numbered between 0092 and this one may give the keys of doc.expected_document a column, and
-- makes them again without the words of 0092: they count the rows in the book alone after this one.
--
-- Rollback note: drop doc.paper_pair with its history, and the index of stg.intake_row. No other table
-- names it. The keys of doc.expected_document stay as 0092 left them.

create table doc.paper_pair (
  id uuid primary key default gen_random_uuid(),
  -- The one that counts, and the one before it. Of two that both count, the one added later.
  later_id uuid not null references doc.document (id),
  earlier_id uuid not null references doc.document (id),
  answer text not null check (answer in ('replaces', 'beside')),
  -- Found by an approval, and not said by a person.
  by_rule boolean not null default false,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint paper_pair_two_papers check (later_id <> earlier_id),
  constraint paper_pair_found_by_figures check (not by_rule or answer = 'replaces')
);
comment on table doc.paper_pair is
  'Two papers about the same: whether the later one replaces the earlier one, as an approval of its figures found or a person said. Both are kept.';
call pb.add_standard_columns_trigger('doc.paper_pair');
call audit.add_history('doc.paper_pair');
grant select, insert, update on doc.paper_pair to pb_app;
alter table doc.paper_pair enable row level security;
alter table doc.paper_pair force row level security;

create policy read_both on doc.paper_pair for select to pb_app
  using (exists (select 1 from doc.document d where d.id = paper_pair.later_id)
    and exists (select 1 from doc.document d where d.id = paper_pair.earlier_id));
create policy say on doc.paper_pair for insert to pb_app
  with check (((select pb.has_role('service'))
      or (not by_rule and (select pb.has_any_role(array['operations', 'deal_team']))))
    and exists (select 1 from doc.document d where d.id = paper_pair.later_id)
    and exists (select 1 from doc.document d where d.id = paper_pair.earlier_id));
create policy say_otherwise on doc.paper_pair for update to pb_app
  using ((select pb.has_role('service'))
    or (not by_rule and (select pb.has_any_role(array['operations', 'deal_team']))))
  with check ((select pb.has_role('service'))
    or (not by_rule and (select pb.has_any_role(array['operations', 'deal_team']))));

call pb.may_be_taken_out('doc.paper_pair');
-- Two papers are one pair, whichever of them counts.
create unique index paper_pair_once_idx
  on doc.paper_pair (least(later_id, earlier_id), greatest(later_id, earlier_id)) where taken_out_by is null;
create index paper_pair_earlier_idx on doc.paper_pair (earlier_id);
create index paper_pair_later_idx on doc.paper_pair (later_id);

-- Which other papers speak of a figure is asked by the figure a staged row is about.
create index intake_row_target_idx on stg.intake_row (target_id) where target_id is not null;

call pb.keys_count_the_book('doc.expected_document');

----------------------------------------------------------------------------------------------
-- What the steps between 0092 and this one made: comments and reminders (0096), and the schedule of
-- the team (0097). What is said or planned about a record leaves the book with it, as a task does,
-- and goes to the other record in a join. A comment and a reminder change in such a step alone. Who
-- a comment names, and whom an entry is for, is read with the comment and with the entry.
----------------------------------------------------------------------------------------------
call pb.may_be_taken_out('ops.comment');
call pb.may_be_taken_out('ops.schedule_entry');
call pb.may_be_taken_out('doc.expected_reminder');
call pb.may_be_moved('ops.comment', 'entity_id');
call pb.may_be_moved('ops.schedule_entry', 'regarding_id');
call pb.may_be_moved('doc.expected_reminder', 'sponsor_id, sponsor_fund_id, contact_id');
create or replace trigger comment_stays before update or delete on ops.comment
  for each row when (not pb.corrects()) execute function pb.reject_mutation();
create or replace trigger expected_reminder_stays before update or delete on doc.expected_reminder
  for each row when (not pb.corrects()) execute function pb.reject_mutation();
grant update (taken_out_by) on ops.comment, ops.schedule_entry, doc.expected_reminder to pb_app;

-- As migration 0096 has them, of what is in the book: both read as their owner, whom no rule filters.
create or replace function pb.company_open(company uuid, person uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  with held as (
    select 'investment' as entity, i.id, i.sponsor_id from core.investment i
     where i.portfolio_company_id = company and i.taken_out_by is null
    union all
    select 'opportunity', o.id, o.sponsor_id from deal.opportunity o
     where o.portfolio_company_id = company and o.taken_out_by is null
  )
  select pb.is_authenticated() and (pb.has_role('service')
    or not exists (select 1 from held)
    or exists (select 1 from held
      where pb.user_inside_wall(held.entity, held.id, person)
        and pb.user_inside_wall('sponsor', held.sponsor_id, person)))
$$;
create or replace function pb.book_since(zone text) returns date
language sql stable security definer set search_path = pg_catalog, public as $$
  select (least(
    (select min(i.created_at) from core.investment i where i.taken_out_by is null),
    (select min(c.created_at) from core.commitment c where c.taken_out_by is null)
  ) at time zone zone)::date
  where pb.is_authenticated()
$$;
