-- 0095 Two records that are one (docs/03 section 1 "What was taken out of the book", docs/05 SEC-5.1 to
-- SEC-5.3, SEC-5.6 and SEC-9.1 to SEC-9.3, docs/18 section 28, decision 0041 D39).
-- One sponsor, fund, company, client or person is on record twice, under two names. The two are
-- joined: everything that names the one goes to the other, its name stays as another name of the one
-- that stays, and it is closed with the join that closed it (taken_out_by), which points to the one
-- that stays. Nothing is deleted, and the join can be undone. A vehicle is ours and never joined.
--
-- core.book_correction is the one request for all three: 'take_back' as migration 0092 has it, 'join'
-- for a pair, 'part' to undo a join that was done. A person asks, a second one decides, the system
-- actor carries it out. That two likely records are two is kept here too (apart), by their ids: not
-- in core.match_guard, whose names everybody reads and which cannot hold people. Who stands outside
-- the wall of either sponsor reads nothing of the pair; that a company is held behind a wall is told
-- by its positions, and the API holds a pair of companies back by them as it does the company.
--
-- In the step of a join a link goes from the one to the other and nothing else about its row changes
-- (pb.guard_put_back), and the record that stays takes values of the one that closes, where a person
-- chose them or where it says nothing itself. The tables whose rows name such a record join with
-- pb.may_be_moved(table, columns): the application may write those columns, and the rules of the
-- table let it in the step of an approved correction alone; one it could not write before stays shut
-- outside that step (moved_by_a_correction). The guards of the four tables that never change, or only
-- by a later version, are not asked in that step, like those of migration 0092.
--
-- A person's other addresses (rel.contact.other_emails) are kept, so that a list or a mail with the
-- old one finds the person who stays and does not open them again. They are read and written by the
-- rules the address itself has. Where one of them becomes the main one the two change places: none is
-- lost, and taking that back gives each its place again.
--
-- A sponsor that was closed is read about by whoever reads the one that stands for it: a staged row, a
-- history or a request still names the old one, and a wall may be put around the other later.
--
-- Rollback note: no join may be in force (core.book_correction of kind 'join' in the state Done that
-- no 'part' undid). Then give pb.can_see_walled the words of 0008 and pb.content_sponsors_visible those
-- of 0033, drop pb.behind_the_wall_of_its_join and pb.closed_sponsor_visible and force row level
-- security on core.book_correction again; drop
-- other_emails with its trigger addresses_change_places, and the triggers moved_by_a_correction; on
-- the tables that did not have them (deal.allocation, mon.capital_event, mon.class_list_statement,
-- mon.vehicle_interest, rel.interaction, rel.interaction_attendee) the policies "corrected", the
-- triggers put_back_only and the policies read_in_correction of their histories; give the four guards
-- their form without WHEN, revoke the column grants made here, give the two functions and the read
-- rule the words of 0092 and drop the columns added to core.book_correction once no row of kind
-- 'join' or 'part' is left.

alter table core.book_correction
  alter column intake_file_id drop not null,
  drop constraint book_correction_kind_check,
  add constraint book_correction_kind_check check (kind in ('take_back', 'join', 'part')),
  add column record_kind text
    constraint book_correction_record_kind_check check (record_kind in ('sponsor', 'fund', 'company', 'client', 'contact')),
  -- The record that stays and the one that closes, in the table of their kind.
  add column stays_id uuid,
  add column leaves_id uuid,
  -- The fields the one that stays takes from the other although it has a value itself.
  add column takes text[] not null default '{}',
  -- What a join did, by table and id, so that it can be undone: no value of a person is kept in it.
  add column moved jsonb,
  add column undoes uuid references core.book_correction (id),
  -- Said of the pair: they are two. Never offered again.
  add column apart boolean not null default false,
  add constraint book_correction_about check (case when kind = 'take_back'
    then intake_file_id is not null and record_kind is null and stays_id is null and leaves_id is null
      and takes = '{}'
    else intake_file_id is null and record_kind is not null and stays_id is not null
      and leaves_id is not null and stays_id <> leaves_id and not rest_only end),
  add constraint book_correction_undoes check ((kind = 'part') = (undoes is not null)),
  add constraint book_correction_moved check ((kind = 'join' and state = 'Done') = (moved is not null)),
  add constraint book_correction_apart check (not apart or (kind = 'join' and state in ('Refused', 'Withdrawn')));
create unique index book_correction_one_open_pair_idx
  on core.book_correction (least(stays_id, leaves_id), greatest(stays_id, leaves_id))
  where state in ('Asked', 'Approved') and kind <> 'take_back';
create unique index book_correction_undone_once_idx on core.book_correction (undoes) where state = 'Done';
create index book_correction_stays_idx on core.book_correction (stays_id, asked_at desc) where kind <> 'take_back';
create index book_correction_leaves_idx on core.book_correction (leaves_id, asked_at desc) where kind <> 'take_back';
comment on table core.book_correction is
  'A request to take back what a file or a form wrote, to join two records that are one, or to undo that, with its reason, the second person who decided and what came of it. A row it took out of the book names it in taken_out_by.';

-- As migration 0092 has it, with what a join did and that two are two among what a decision adds.
create or replace function core.guard_book_correction() returns trigger
language plpgsql as $$
declare
  decided constant text[] := array['state', 'decided_by', 'decided_at', 'decision_reason', 'result',
    'moved', 'apart', 'updated_at', 'updated_by', 'row_version'];
begin
  if tg_op = 'INSERT' then
    if new.state <> 'Asked' then
      raise exception 'a correction starts as asked for, not as %', new.state using errcode = 'P0001';
    end if;
    return new;
  end if;
  if not ((old.state = 'Asked' and new.state in ('Approved', 'Refused', 'Withdrawn'))
    or (old.state = 'Approved' and new.state = 'Done')) then
    raise exception 'correction % is % and does not become %', old.id, old.state, new.state using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - decided) <> (to_jsonb(old) - decided)
    or (old.state = 'Approved' and (new.decided_by, new.decided_at, new.decision_reason)
      is distinct from (old.decided_by, old.decided_at, old.decision_reason)) then
    raise exception 'what was asked and decided in correction % does not change', old.id using errcode = 'P0001';
  end if;
  return new;
end $$;

-- A sponsor that a join closed answers as the one that stands for it, and has the walls it had itself.
-- The two functions ask core.book_correction as their owner, whom no rule names, as migration 0009 has
-- it for the walls: the read rule below asks them back. The joins are asked in a function of their own,
-- so that a read of anything but a sponsor does not even prepare that question.
create function pb.behind_the_wall_of_its_join(closed uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from core.book_correction c
    where c.kind = 'join' and c.state = 'Done' and c.leaves_id = closed
      and not exists (select 1 from core.book_correction u where u.undoes = c.id and u.state = 'Done')
      and not pb.can_see_walled('sponsor', c.stays_id))
$$;
revoke execute on function pb.behind_the_wall_of_its_join(uuid) from public;
create or replace function pb.can_see_walled(entity_name text, record_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select pb.has_role('service')
      or ((not exists (select 1 from core.walled_record w where w.entity = entity_name and w.entity_id = record_id)
          or exists (
            select 1 from core.walled_record w
            join core.wall_member m on m.wall_id = w.wall_id
            where w.entity = entity_name and w.entity_id = record_id and m.user_id = pb.current_user_id()))
        and (entity_name <> 'sponsor' or not pb.behind_the_wall_of_its_join(record_id)))
$$;
alter table core.book_correction no force row level security;

-- An issued weekly report names the sponsors of its pipeline by their ids and stays as it was issued
-- (0033), so it is still read once a join closed one of them: by whoever the walls above let read about
-- that one. Yes or no, and nothing of the join.
create function pb.closed_sponsor_visible(named text) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from core.book_correction c
    where c.kind = 'join' and c.record_kind = 'sponsor' and c.state = 'Done' and c.leaves_id::text = named
      and not exists (select 1 from core.book_correction u where u.undoes = c.id and u.state = 'Done')
      and pb.can_see_walled('sponsor', c.leaves_id))
$$;
revoke execute on function pb.closed_sponsor_visible(text) from public;
grant execute on function pb.closed_sponsor_visible(text) to pb_app;
create or replace function pb.content_sponsors_visible(content jsonb) returns boolean
language sql stable as $$
  select case
    when content is null then false
    when content->'contentVersion' = '1'::jsonb and content->'sponsors' is null then true
    when jsonb_typeof(content->'sponsors') is distinct from 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(content->'sponsors') as named
      where not exists (
        select 1 from core.sponsor s where s.id::text = named #>> '{}')
        and not pb.closed_sponsor_visible(named #>> '{}'))
  end
$$;

-- A pair is read by whoever reads both: the two sponsors behind their walls, a fund and a person with
-- their sponsor. The one that closed stands out of the book, so the one that stays is asked for.
alter policy read_review on core.book_correction
  using ((select pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service']))
    and (kind = 'take_back' or (select pb.has_role('service')) or case record_kind
      when 'sponsor' then pb.can_see_walled('sponsor', stays_id) and pb.can_see_walled('sponsor', leaves_id)
      when 'fund' then exists (select 1 from core.sponsor_fund f join core.sponsor s on s.id = f.sponsor_id
        where f.id = book_correction.stays_id)
      when 'contact' then exists (select 1 from rel.contact c where c.id = book_correction.stays_id)
      else true end));

----------------------------------------------------------------------------------------------
-- What a row may become in the step of a correction. Taken back or parted, it takes values its own
-- history holds. Joined, a link goes from the one that closes to the one that stays; parted, back.
-- The record that stays takes values of the one that closes. A position of a fund goes from the
-- company that stands for the one fund to the company that stands for the other.
----------------------------------------------------------------------------------------------
create or replace function pb.guard_put_back() returns trigger
language plpgsql as $$
declare
  bookkeeping constant text[] := array['taken_out_by', 'updated_at', 'updated_by', 'row_version'];
  stands_for_a_fund constant text := 'Stands for the fund in a fund commitment.';
  is_now constant jsonb := to_jsonb(new) - bookkeeping;
  was constant jsonb := to_jsonb(old);
  step core.book_correction%rowtype;
  wrong text[];
  other jsonb;
begin
  if is_now = (was - bookkeeping) then
    return new;
  end if;
  select c.* into step from core.book_correction c
   where c.id = nullif(current_setting('app.correction', true), '')::uuid;
  select coalesce(array_agg(n.key), '{}') into wrong from jsonb_each(is_now) as n
   where n.value is distinct from (was -> n.key)
     and not (step.kind = 'join' and coalesce(was -> n.key = to_jsonb(step.leaves_id) and n.value = to_jsonb(step.stays_id), false))
     and not (step.kind = 'part' and coalesce(was -> n.key = to_jsonb(step.stays_id) and n.value = to_jsonb(step.leaves_id), false));
  if 'portfolio_company_id' = any(wrong) and step.kind <> 'take_back' and step.record_kind = 'fund'
    and (select count(*) = 2 from core.portfolio_company c
          where c.id::text in (was ->> 'portfolio_company_id', is_now ->> 'portfolio_company_id')
            and c.description = stands_for_a_fund) then
    wrong := array_remove(wrong, 'portfolio_company_id');
  end if;
  if step.kind = 'join' then
    if wrong <> '{}' and old.id = step.stays_id then
      execute format('select to_jsonb(t) from %I.%I t where t.id = $1', tg_table_schema, tg_table_name)
        into other using step.leaves_id;
      select coalesce(array_agg(w.key), '{}') into wrong from unnest(wrong) as w (key)
       where (is_now -> w.key) is distinct from (other -> w.key);
    end if;
  elsif wrong <> '{}' then
    execute format('select coalesce(array_agg(w.key), ''{}'') from unnest($2) as w (key) where not exists (
        select 1 from %I.%I h where h.row_id = $1
          and (not h.row_image ? w.key or h.row_image -> w.key = $3 -> w.key))',
      tg_table_schema, tg_table_name || '_history')
      into wrong using old.id, wrong, is_now;
  end if;
  if wrong <> '{}' then
    raise exception 'a correction gives % % what it was before%, and nothing else', tg_table_name, old.id,
      case step.kind when 'take_back' then '' else ', or the record it is joined with' end
      using errcode = 'P0001';
  end if;
  return new;
end $$;

----------------------------------------------------------------------------------------------
-- The tables whose rows name a sponsor, a fund, a company, a client or a person.
----------------------------------------------------------------------------------------------
create function pb.refuse_move() returns trigger
language plpgsql as $$
begin
  raise exception 'a row of % names another record only by a join that was approved', tg_table_name
    using errcode = 'P0001';
end $$;

-- A column the application could not write before is opened for that step alone: the other rules of
-- the table let their roles change the row, and would let them give it to another record as well.
create procedure pb.may_be_moved(target regclass, columns text)
language plpgsql as $$
declare
  history text;
  opened text;
begin
  select format('%I.%I', n.nspname, c.relname || '_history') into history
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = target;
  select string_agg(format('new.%1$I is distinct from old.%1$I', trim(c)), ' or ') into opened
  from unnest(string_to_array(columns, ',')) as c where not has_column_privilege('pb_app', target, trim(c), 'UPDATE');
  execute format('grant update (%s) on %s to pb_app', columns, target);
  if opened is not null then
    execute format('create trigger moved_by_a_correction before update on %s for each row when ((%s) and not pb.corrects()) execute function pb.refuse_move()', target, opened);
  end if;
  if not exists (select 1 from pg_policy where polrelid = target and polname = 'corrected') then
    execute format('create policy corrected on %s for update to pb_app using ((select pb.corrects())) with check ((select pb.corrects()))', target);
  end if;
  if to_regclass(history) is not null
    and not exists (select 1 from pg_trigger where tgrelid = target and tgname = 'put_back_only') then
    call pb.read_while_correcting(history::regclass);
    execute format('create trigger put_back_only before update on %s for each row when (pb.corrects()) execute function pb.guard_put_back()', target);
  end if;
end $$;

call pb.may_be_moved('core.commitment', 'sponsor_fund_id, client_id');
call pb.may_be_moved('core.company_alias', 'portfolio_company_id');
call pb.may_be_moved('core.fund_alias', 'sponsor_fund_id');
call pb.may_be_moved('core.fund_holding', 'sponsor_fund_id, portfolio_company_id');
call pb.may_be_moved('core.investment', 'sponsor_id, sponsor_fund_id, portfolio_company_id');
call pb.may_be_moved('core.lp_commitment', 'client_id');
call pb.may_be_moved('core.record_alias', 'sponsor_id, client_id');
call pb.may_be_moved('core.sponsor_fund', 'sponsor_id');
call pb.may_be_moved('deal.allocation', 'client_id');
call pb.may_be_moved('deal.opportunity', 'sponsor_id, sponsor_fund_id, portfolio_company_id');
call pb.may_be_moved('doc.document', 'sponsor_id, sponsor_fund_id');
call pb.may_be_moved('doc.expected_document', 'sponsor_fund_id');
call pb.may_be_moved('mon.capital_event', 'portfolio_company_id');
call pb.may_be_moved('mon.capital_table', 'portfolio_company_id');
call pb.may_be_moved('mon.capital_table_line', 'portfolio_company_id');
call pb.may_be_moved('mon.class_list_statement', 'portfolio_company_id');
call pb.may_be_moved('mon.fund_holding_value', 'sponsor_fund_id, portfolio_company_id');
call pb.may_be_moved('mon.holding_movement', 'portfolio_company_id');
call pb.may_be_moved('mon.security_class', 'portfolio_company_id');
call pb.may_be_moved('mon.security_class_version', 'portfolio_company_id');
call pb.may_be_moved('mon.security_right', 'portfolio_company_id');
call pb.may_be_moved('mon.vehicle_interest', 'portfolio_company_id');
call pb.may_be_moved('ops.data_exception', 'entity_id');
call pb.may_be_moved('ops.task', 'regarding_id');
call pb.may_be_moved('rel.contact', 'sponsor_id');
call pb.may_be_moved('rel.interaction', 'sponsor_id');
call pb.may_be_moved('rel.interaction_attendee', 'sponsor_id, contact_id');

create or replace trigger guard_event before insert or update on mon.capital_event
  for each row when (not pb.corrects()) execute function mon.guard_capital_event();
create or replace trigger guard_vehicle_interest before insert or update on mon.vehicle_interest
  for each row when (not pb.corrects()) execute function mon.guard_vehicle_interest();
create or replace trigger no_update before update on mon.class_list_statement
  for each row when (not pb.corrects()) execute function pb.reject_mutation();
create or replace trigger guard_interaction before update on rel.interaction
  for each row when (not pb.corrects()) execute function rel.guard_interaction();

-- A person and a call each go to the other sponsor with who was on the call: asked at the end of the
-- step, when all three say the same one.
alter table rel.interaction_attendee
  alter constraint interaction_attendee_contact_id_sponsor_id_fkey deferrable initially immediate,
  alter constraint interaction_attendee_interaction_id_sponsor_id_fkey deferrable initially immediate;

alter table rel.contact add column other_emails text[] not null default '{}';
create function rel.addresses_change_places() returns trigger
language plpgsql as $$
begin
  new.other_emails := array_replace(new.other_emails, new.email, old.email);
  return new;
end $$;
create trigger addresses_change_places before update of email on rel.contact
  for each row when (new.email is distinct from old.email and new.email = any(new.other_emails))
  execute function rel.addresses_change_places();
