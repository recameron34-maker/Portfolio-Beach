-- 0096 My work: a task about any record or about none, comments on a record, what a quarter waits
-- for from each manager, and that a manager was reminded (docs/03 sections 4 and 6, docs/05
-- SEC-5.2 and SEC-5.3, docs/18 sections 6 and 26, decision 0041 D32).
--
-- A saved book takes the migrations it lacks in the order of their numbers, whichever it has. So no
-- policy and no function of another migration is made again here: what narrows a read is a policy
-- of its own that must hold beside the ones there are ("as restrictive"). One check and one index of
-- doc.expected_document are made again to let more in, and each says from where; and note_wall of
-- migration 0064 goes, because follows_record on ops.task asks the same of a note as of every record.
-- The read rules are written as migration 0068 says: what is the same for every row is asked once,
-- and a child is read by whoever reads its parent, asked of the parent's table. Where a rule asks a
-- table whose own rule asks others, the question ends in "offset 0": the planner works out two
-- plans for an "exists" without it, one for a few rows and one for many, and two for each of those
-- inside it. A name in a comment is four of them deep, and took seconds to plan and nothing to
-- answer. With it there is one plan, by the index: these tables are asked about a few rows.
--
-- Rollback note: drop the policies follows_record and finish_own and the columns asked_by, asked_on,
-- closing_note, closed_by and closed_at of ops.task, and create the policy note_wall as migration
-- 0064 wrote it; drop doc.expected_reminder, ops.comment_mention and ops.comment; delete the rows of
-- doc.expected_document that name a commitment or a vehicle, drop its policy follows_record and those
-- two columns, and make the check and the index expected_document_sponsor_fund_key again as migration
-- 0011 wrote them; drop the functions pb.book_since, pb.comment_readable, pb.record_visible,
-- pb.person_inside and pb.company_open, and force row level security on deal.opportunity and
-- core.commitment again. The term strategy.fund_of_funds stays while a fund names it. Every comment,
-- every record of a reminder and what was noted on a task is lost with them.

----------------------------------------------------------------------------------------------
-- pb.company_open: a company is reference data and everyone reads its name, but what is said about
-- it is not said to everyone when all that is known of it is behind a wall. True for a company with
-- no position and no deal, and for one the person has at least one of. Security definer with the
-- pinned search path, for the reason pb.can_see_walled is: whoever is outside the walls does not
-- see that there is a position to ask about. It answers yes or no and nothing else. The application
-- role stays bound to deal.opportunity by enable, as migration 0035 left core.investment: force
-- would bind the owner the function reads as, and every company with only a walled deal would open.
----------------------------------------------------------------------------------------------
alter table deal.opportunity no force row level security;

create function pb.company_open(company uuid, person uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  with held as (
    select 'investment' as entity, i.id, i.sponsor_id from core.investment i where i.portfolio_company_id = company
    union all
    select 'opportunity', o.id, o.sponsor_id from deal.opportunity o where o.portfolio_company_id = company
  )
  select pb.is_authenticated() and (pb.has_role('service')
    or not exists (select 1 from held)
    or exists (select 1 from held
      where pb.user_inside_wall(held.entity, held.id, person)
        and pb.user_inside_wall('sponsor', held.sponsor_id, person)))
$$;
revoke execute on function pb.company_open(uuid, uuid) from public;
grant execute on function pb.company_open(uuid, uuid) to pb_app;

----------------------------------------------------------------------------------------------
-- pb.person_inside: the same question of the walls alone about a person who is not the caller, asked
-- before a task is given to them or they are named in a comment, so nobody is given what they cannot
-- open (as pb.user_inside_wall is asked for the owner of a change request). It reads as the caller,
-- who reads the record. The roles and the clients of another person are not in the database, so it
-- cannot answer for those; a record it knows no wall of is answered yes, and the policies below
-- decide what the person is shown.
----------------------------------------------------------------------------------------------
create function pb.person_inside(entity text, record uuid, person uuid) returns boolean
language sql stable as $$
  select coalesce(case entity
    when 'core.portfolio_company' then pb.company_open(record, person)
    when 'core.sponsor' then pb.user_inside_wall('sponsor', record, person)
    when 'core.sponsor_fund' then (
      select pb.user_inside_wall('sponsor', r.sponsor_id, person) from core.sponsor_fund r where r.id = record)
    when 'core.investment' then (
      select pb.user_inside_wall('investment', r.id, person) and pb.user_inside_wall('sponsor', r.sponsor_id, person)
      from core.investment r where r.id = record)
    when 'core.commitment' then (
      select pb.person_inside('core.sponsor_fund', r.sponsor_fund_id, person)
        and (r.position_id is null or pb.person_inside('core.investment', r.position_id, person))
      from core.commitment r where r.id = record)
    when 'deal.opportunity' then (
      select pb.user_inside_wall('opportunity', r.id, person) and pb.user_inside_wall('sponsor', r.sponsor_id, person)
      from deal.opportunity r where r.id = record)
    when 'deal.diligence_task' then (
      select pb.person_inside('deal.opportunity', r.opportunity_id, person) from deal.diligence_task r where r.id = record)
    when 'deal.closing' then (
      select (r.opportunity_id is null or pb.person_inside('deal.opportunity', r.opportunity_id, person))
        and (r.investment_id is null or pb.person_inside('core.investment', r.investment_id, person))
      from deal.closing r where r.id = record)
    when 'mon.valuation' then (
      select pb.person_inside('core.investment', r.investment_id, person) from mon.valuation r where r.id = record)
    when 'mon.capital_notice' then (
      select (r.investment_id is null or pb.person_inside('core.investment', r.investment_id, person))
        and (r.commitment_id is null or pb.person_inside('core.commitment', r.commitment_id, person))
      from mon.capital_notice r where r.id = record)
    when 'mon.deal_change_request' then (
      select pb.person_inside('core.investment', r.investment_id, person) from mon.deal_change_request r where r.id = record)
    when 'mon.underwriting_case' then (
      select pb.person_inside('core.investment', r.investment_id, person) from mon.underwriting_case r where r.id = record)
    when 'doc.document' then (
      select (r.investment_id is null or pb.person_inside('core.investment', r.investment_id, person))
        and (r.opportunity_id is null or pb.person_inside('deal.opportunity', r.opportunity_id, person))
      from doc.document r where r.id = record)
    when 'rel.interaction' then (
      select pb.person_inside('core.sponsor', r.sponsor_id, person)
        and (r.investment_id is null or pb.person_inside('core.investment', r.investment_id, person))
        and (r.opportunity_id is null or pb.person_inside('deal.opportunity', r.opportunity_id, person))
      from rel.interaction r where r.id = record)
    else true
  end, false)
$$;

----------------------------------------------------------------------------------------------
-- ops.task: every signed-in person read every task, and its title can say what the record says. A
-- task is read where its record is, a client's question by whoever reads the client. One about
-- nothing on record says 'none' and is everyone's.
----------------------------------------------------------------------------------------------
update ops.task set regarding_entity = 'none' where regarding_id is null;
alter table ops.task
  -- Who asked at the client, and when, for a question of theirs. The app holds no address of anyone.
  add column asked_by text check (char_length(btrim(asked_by)) between 1 and 200),
  add column asked_on date,
  -- What the person wrote when it was done: for a question, what was answered. It stays when the
  -- task is opened again, until it is done once more.
  add column closing_note text check (char_length(btrim(closing_note)) between 1 and 2000),
  add column closed_by uuid references core.app_user (id),
  add column closed_at timestamptz,
  add constraint task_about_one check ((regarding_entity = 'none') = (regarding_id is null)),
  add constraint task_not_about_a_task check (regarding_entity <> 'ops.task'),
  add constraint task_question check (num_nonnulls(asked_by, asked_on) = 0 or regarding_entity = 'core.client'),
  add constraint task_closed check ((closed_at is null) = (closed_by is null)
    and (closing_note is null or closed_at is not null));
comment on column ops.task.regarding_entity is
  'The table of the record the task is about (''core.vehicle''), or ''none'' for a task about nothing on record.';

-- Whoever a task is given to can say that it is done, whatever their role: a colleague who only reads
-- is given one like anybody else. What they may do with it is the table of moves (docs/18 section 26).
create policy finish_own on ops.task for update to pb_app
  using (owner_id = (select pb.current_user_id()))
  with check (owner_id = (select pb.current_user_id()));

----------------------------------------------------------------------------------------------
-- ops.comment: what the team says about a record, one table for every kind of record (decision 0040
-- D4 designed one for the tasks of a deal; the rule is kept and the table is for all). Nobody
-- changes a comment and nobody deletes one: a correction is a new comment. It is read by whoever
-- reads its record. A deal and its tasks are read by more people than may read what is said about
-- them (decision 0040 D8), so those are named role by role.
----------------------------------------------------------------------------------------------
create table ops.comment (
  id uuid primary key default gen_random_uuid(),
  entity text not null,
  entity_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000 and body = btrim(body)),
  created_at timestamptz not null default now(),
  created_by uuid not null references core.app_user (id)
);
create index comment_about_idx on ops.comment (entity, entity_id, created_at);
comment on table ops.comment is
  'What a person said about a record. Never changed and never deleted: a correction is a new comment.';
create trigger comment_stays before update or delete on ops.comment
  for each row execute function pb.reject_mutation();

grant select, insert on ops.comment to pb_app;
alter table ops.comment enable row level security;
alter table ops.comment force row level security;

----------------------------------------------------------------------------------------------
-- Whether the caller reads the record a task or a comment is about. Each kind is asked of its own
-- table under that table's own policy, so nothing here says a second time who reads what. A record
-- of a sponsor asks for the sponsor too, as pb.position_readable does. A kind that is not in the
-- list, and a record that is not there, is closed: a task among them, which nothing is said about
-- but its own words and the note it is done with. The question is written once and put into the
-- rules of both tables, where the planner can work it out for the whole query, and into
-- pb.record_visible, which asks it of one record; pb.comment_readable asks of one record whether
-- the caller reads what is said about it.
----------------------------------------------------------------------------------------------
do $$
declare
  -- %1$s is the kind of the record and %2$s its id.
  of_position constant text := 'join core.investment i on i.id = r.investment_id join core.sponsor s on s.id = i.sponsor_id where r.id = %2$s offset 0)';
  reads constant text := $rule$
    when 'core.vehicle' then exists (select 1 from core.vehicle r where r.id = %2$s offset 0)
    when 'core.client' then exists (select 1 from core.client r where r.id = %2$s offset 0)
    when 'core.portfolio_company' then exists (select 1 from core.portfolio_company r where r.id = %2$s offset 0)
      and (((select pb.sees_all_walled('investment')) and (select pb.sees_all_walled('opportunity'))
          and (select pb.sees_all_walled('sponsor')))
        or pb.company_open(%2$s, (select pb.current_user_id())))
    when 'core.sponsor' then exists (select 1 from core.sponsor r where r.id = %2$s offset 0)
    when 'core.sponsor_fund' then exists (
      select 1 from core.sponsor_fund r join core.sponsor s on s.id = r.sponsor_id where r.id = %2$s offset 0)
    when 'core.investment' then exists (
      select 1 from core.investment r join core.sponsor s on s.id = r.sponsor_id where r.id = %2$s offset 0)
    when 'core.commitment' then exists (
      select 1 from core.commitment r join core.sponsor_fund f on f.id = r.sponsor_fund_id
        join core.sponsor s on s.id = f.sponsor_id where r.id = %2$s offset 0)
    when 'deal.opportunity' then exists (
      select 1 from deal.opportunity r join core.sponsor s on s.id = r.sponsor_id where r.id = %2$s offset 0)
    when 'deal.diligence_task' then exists (
      select 1 from deal.diligence_task r join deal.opportunity o on o.id = r.opportunity_id
        join core.sponsor s on s.id = o.sponsor_id where r.id = %2$s offset 0)
    when 'deal.closing' then exists (
      select 1 from deal.closing r left join deal.opportunity o on o.id = r.opportunity_id
        left join core.investment i on i.id = r.investment_id
        join core.sponsor s on s.id = coalesce(o.sponsor_id, i.sponsor_id) where r.id = %2$s offset 0)
    when 'mon.valuation' then exists (select 1 from mon.valuation r $rule$ || of_position || $rule$
    when 'mon.deal_change_request' then exists (select 1 from mon.deal_change_request r $rule$ || of_position || $rule$
    when 'mon.underwriting_case' then exists (select 1 from mon.underwriting_case r $rule$ || of_position || $rule$
    when 'mon.capital_notice' then exists (
      select 1 from mon.capital_notice r where r.id = %2$s
        and (r.investment_id is null or exists (
          select 1 from core.investment i join core.sponsor s on s.id = i.sponsor_id where i.id = r.investment_id offset 0))
        and (r.commitment_id is null or exists (
          select 1 from core.commitment c join core.sponsor_fund f on f.id = c.sponsor_fund_id
            join core.sponsor s on s.id = f.sponsor_id where c.id = r.commitment_id offset 0)) offset 0)
    when 'doc.document' then exists (select 1 from doc.document r where r.id = %2$s offset 0)
    when 'rpt.package' then exists (select 1 from rpt.package r where r.id = %2$s offset 0)
    when 'rel.interaction' then exists (select 1 from rel.interaction r where r.id = %2$s offset 0)$rule$;
  of_task constant text := format('regarding_entity = ''none'' or case %1$s' || reads || ' else false end',
    'regarding_entity', 'task.regarding_id');
  -- Who reads what is said about a deal: %1$s is the kind of the record.
  of_deal constant text := '(%1$s not in (''deal.opportunity'', ''deal.diligence_task'')'
    || ' or (select pb.has_any_role(array[''deal_team'', ''approver'', ''auditor'', ''service''])))';
  of_comment constant text := format(of_deal || ' and case %1$s' || reads || ' else false end',
    'comment.entity', 'comment.entity_id');
begin
  execute format('create function pb.record_visible(entity text, record uuid) returns boolean language sql stable as %L',
    'select ' || format('case %1$s' || reads || ' else false end', 'record_visible.entity', 'record_visible.record'));
  execute format('create function pb.comment_readable(entity text, record uuid) returns boolean language sql stable as %L',
    'select pb.record_visible(entity, record) and ' || format(of_deal, 'entity'));
  execute format('create policy follows_record on ops.task as restrictive for all to pb_app using (%1$s) with check (%1$s)', of_task);
  execute format('create policy read_with_record on ops.comment for select to pb_app using ((select pb.is_authenticated()) and %s)', of_comment);
  execute format('create policy say_it on ops.comment for insert to pb_app with check (created_by = pb.current_user_id()'
    || ' and pb.has_any_role(array[''deal_team'', ''operations'', ''approver'', ''investor_relations'']) and %s)', of_comment);
end $$;
-- The next step of a note is a task about that note (migration 0064), and is read by the same rule.
drop policy note_wall on ops.task;

-- Who a comment names. It waits in that person's work until they open the record it is on; only
-- they say that they did, and once.
create table ops.comment_mention (
  comment_id uuid not null references ops.comment (id),
  user_id uuid not null references core.app_user (id),
  opened_at timestamptz,
  primary key (comment_id, user_id)
);
create index comment_mention_waiting_idx on ops.comment_mention (user_id) where opened_at is null;

grant select, insert on ops.comment_mention to pb_app;
grant update (opened_at) on ops.comment_mention to pb_app;
alter table ops.comment_mention enable row level security;
alter table ops.comment_mention force row level security;
create policy read_with_comment on ops.comment_mention for select to pb_app
  using (exists (select 1 from ops.comment c where c.id = comment_id offset 0));
create policy name_someone on ops.comment_mention for insert to pb_app
  with check (opened_at is null and exists (
    select 1 from ops.comment c where c.id = comment_id and c.created_by = pb.current_user_id() offset 0));
create policy open_own on ops.comment_mention for update to pb_app
  using (user_id = pb.current_user_id() and opened_at is null)
  with check (user_id = pb.current_user_id() and opened_at is not null);

----------------------------------------------------------------------------------------------
-- doc.expected_document: a fund sends one capital account statement for each commitment of ours,
-- its audited accounts once, and a tax form for each of our vehicles that is in it. So a row can
-- name the commitment, or the fund with one of our vehicles. What a quarter waits for is worked out
-- when it is read (docs/18 section 6); a stored row says that a quarter from before the book was
-- kept here is asked for too.
----------------------------------------------------------------------------------------------
alter table doc.expected_document
  add column commitment_id uuid references core.commitment (id),
  add column vehicle_id uuid references core.vehicle (id);
-- As migration 0011 wrote it: exactly one of a position and a fund. Now a commitment is a third.
alter table doc.expected_document drop constraint expected_document_check;
alter table doc.expected_document
  add constraint expected_document_from_one check (num_nonnulls(investment_id, sponsor_fund_id, commitment_id) = 1),
  add constraint expected_document_vehicle_of_fund check (vehicle_id is null or sponsor_fund_id is not null);
-- As migration 0011 wrote it, with the vehicle beside the fund.
drop index doc.expected_document_sponsor_fund_key;
create unique index expected_document_sponsor_fund_key
  on doc.expected_document (sponsor_fund_id, vehicle_id, period_end, doc_type) nulls not distinct
  where sponsor_fund_id is not null;
create unique index expected_document_commitment_key
  on doc.expected_document (commitment_id, period_end, doc_type) where commitment_id is not null;
comment on column doc.expected_document.vehicle_id is
  'The vehicle of ours a tax form is for. Null for a document the fund sends once to everyone.';

----------------------------------------------------------------------------------------------
-- pb.book_since: the day, in the zone of the portal, on which the first position or commitment was
-- recorded here. Every quarter from the one that had last ended then is followed without anybody
-- opening it (docs/18 section 6). Security
-- definer with the pinned search path: the day is the same for everyone, whoever may read that first
-- record, and it is a day and nothing else. The application role stays bound to core.commitment by
-- enable, as it is to core.investment (migration 0035).
----------------------------------------------------------------------------------------------
alter table core.commitment no force row level security;

create function pb.book_since(zone text) returns date
language sql stable security definer set search_path = pg_catalog, public as $$
  select (least(
    (select min(i.created_at) from core.investment i),
    (select min(c.created_at) from core.commitment c)
  ) at time zone zone)::date
  where pb.is_authenticated()
$$;
revoke execute on function pb.book_since(text) from public;
grant execute on function pb.book_since(text) to pb_app;

----------------------------------------------------------------------------------------------
-- doc.expected_reminder: that a manager was reminded of a document, by whom and on which day. A
-- person sends the text from their own mail; the app sends nothing and keeps no text and no address.
-- One text can ask for several documents, one row for each, under one sending.
----------------------------------------------------------------------------------------------
create table doc.expected_reminder (
  id uuid primary key default gen_random_uuid(),
  sending_id uuid not null,
  sponsor_id uuid not null references core.sponsor (id),
  contact_id uuid references rel.contact (id),
  investment_id uuid references core.investment (id),
  sponsor_fund_id uuid references core.sponsor_fund (id),
  commitment_id uuid references core.commitment (id),
  vehicle_id uuid references core.vehicle (id),
  period_end date not null,
  doc_type text not null references core.taxonomy_term (code) check (doc_type like 'doc_type.%'),
  sent_on date not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references core.app_user (id),
  constraint expected_reminder_from_one check (num_nonnulls(investment_id, sponsor_fund_id, commitment_id) = 1),
  constraint expected_reminder_vehicle_of_fund check (vehicle_id is null or sponsor_fund_id is not null)
);
create index expected_reminder_sponsor_idx on doc.expected_reminder (sponsor_id, sent_on desc);
create index expected_reminder_period_idx on doc.expected_reminder (period_end);
comment on table doc.expected_reminder is
  'That a person reminded a manager of a document: who and on which day. The app sends nothing.';
create trigger expected_reminder_stays before update or delete on doc.expected_reminder
  for each row execute function pb.reject_mutation();

grant select, insert on doc.expected_reminder to pb_app;
alter table doc.expected_reminder enable row level security;
alter table doc.expected_reminder force row level security;
create policy record_own on doc.expected_reminder for insert to pb_app
  with check (created_by = pb.current_user_id() and pb.has_any_role(array['operations', 'deal_team']));

-- What is asked of a manager, and that it was, is read where its manager and what it is of are read.
do $$
declare
  a_manager constant text := '(%1$s.sponsor_id is null or exists (select 1 from core.sponsor s where s.id = %1$s.sponsor_id))';
  what constant text := $rule$
    (%1$s.investment_id is null or exists (
      select 1 from core.investment i join core.sponsor s on s.id = i.sponsor_id where i.id = %1$s.investment_id))
    and (%1$s.sponsor_fund_id is null or exists (
      select 1 from core.sponsor_fund f join core.sponsor s on s.id = f.sponsor_id where f.id = %1$s.sponsor_fund_id))
    and (%1$s.commitment_id is null or exists (
      select 1 from core.commitment c join core.sponsor_fund f on f.id = c.sponsor_fund_id
        join core.sponsor s on s.id = f.sponsor_id where c.id = %1$s.commitment_id))$rule$;
  of_paper constant text := format(what, 'expected_document');
  of_reminder constant text := format(a_manager || ' and ' || what, 'expected_reminder');
begin
  execute format('create policy follows_record on doc.expected_document as restrictive for all to pb_app using (%1$s) with check (%1$s)', of_paper);
  execute format('create policy read_with_record on doc.expected_reminder for select to pb_app using ((select pb.is_authenticated()) and %s)', of_reminder);
  execute format('create policy follows_record on doc.expected_reminder as restrictive for insert to pb_app with check (%s)', of_reminder);
end $$;

----------------------------------------------------------------------------------------------
-- A fund of funds waits for the reports of the funds it holds, so its own come later (docs/18
-- section 6). A fund on record can now say that it is one.
----------------------------------------------------------------------------------------------
insert into core.taxonomy_term (domain, code, label, sort_order)
select 'strategy', 'strategy.fund_of_funds', 'Fund of funds', coalesce(max(sort_order), 0) + 1
from core.taxonomy_term where domain = 'strategy'
on conflict do nothing;
