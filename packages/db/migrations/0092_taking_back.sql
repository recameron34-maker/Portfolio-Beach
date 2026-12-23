-- 0092 Taking back what a file or a form wrote (docs/03 section 1 "What was taken out of the book",
-- docs/05 SEC-5.1 to SEC-5.3, SEC-5.6, SEC-9.1 and SEC-9.2, docs/18 section 28, decision 0041 D39).
-- A wrong file, a test file or the same file twice: what it wrote is taken back, and the book reads
-- as if the file had never come. Nothing is deleted. A row it added stays where it is with the
-- correction that took it out (taken_out_by), and no reader is shown it any more; a row it changed
-- is given the values it had before, which its history holds, by one more change of its own.
--
-- core.book_correction is the request, its reason and the decision of a second person. It is the
-- only key to a row out of the book: the mark is set, and what is final goes back to what it was,
-- only by the system actor in the step of a correction that was approved and is not finished
-- (pb.corrects()). Even then a row takes the mark or values its own history holds, and nothing else
-- (pb.guard_put_back()).
--
-- A table that an approval of the book writes joins with pb.may_be_taken_out(table): the column,
-- the rule that leaves such rows out for every reader, and the two guards. A table where records are
-- kept that the system actor does not read by the rule it has joins with
-- pb.read_while_correcting(table), so that what it says of a record is found before the record
-- leaves; packages/db/src/rls/taking-back.test.ts names such a table. A later migration calls them
-- for a table of its own.
-- The unique keys of a table that rows leave are made again over the rows that are in the book, under
-- the names they had, so that the right file may write the same names, numbers and versions.
--
-- Access. No person reads one row more than before, and no page is shown a row that was taken out.
-- The audit trail alone asks what such a record was called (pb.reads_what_left()), and is told what
-- its reader could read while the record was in the book: every other rule of the table is asked as
-- before, the walls and the clients among them. The system actor reads every table where records
-- are kept, the histories and the audit trail whole while a correction is worked out or carried out
-- (pb.in_correction()), the records of clients among them: what a file wrote is found by the time it
-- was written and what rests on it by what names it, and a row that is not seen would be left behind
-- or passed over without a word. What a person is told of it is held against what they read
-- themselves. The request itself is read by whoever reads staged files.
--
-- Made again from their newest form: the rules of stg.intake_row (0068), so that the rows of a file
-- stay on its page when their position or deal is taken out, each behind the wall it had;
-- pb.client_position_counts (0056), which runs as its owner and has to leave out what the rules
-- leave out for everyone else; the read rule of rpt.qa_result (0019), for speed and with the same
-- readers; and the guards of final records (0004, 0021, 0023, 0025, 0055, 0059 to 0062), whose
-- functions stay as they are and are not asked in the step of a correction.
--
-- Rollback note: nothing may stand taken out (core.book_correction in the state Done). Then for each
-- table below drop the policies in_the_book, corrected and read_in_correction and the triggers
-- mark_never_new, mark_by_a_correction and put_back_only, make the unique keys again without
-- "taken_out_by is null", drop the column; give the triggers of the guards their form without WHEN,
-- the rules of stg.intake_row the words of 0068, the read rule of rpt.qa_result those of 0019 and
-- pb.client_position_counts those of 0056; drop the columns set_aside_at, set_aside_by and
-- replaced_by_file_id of stg.intake_file, core.book_correction with its history, and the functions
-- made here.

----------------------------------------------------------------------------------------------
-- core.book_correction: one request to take back what a file, or a form, wrote.
----------------------------------------------------------------------------------------------
create table core.book_correction (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'take_back' check (kind in ('take_back')),
  intake_file_id uuid not null references stg.intake_file (id),
  -- What later work rests on stays; without it nothing is taken back while anything rests on it.
  rest_only boolean not null default false,
  state text not null default 'Asked' check (state in ('Asked', 'Approved', 'Done', 'Refused', 'Withdrawn')),
  reason text not null check (btrim(reason) <> ''),
  -- What the person who asked was shown, as one short sum: the approval is for that and nothing else.
  shown text not null check (btrim(shown) <> ''),
  asked_by uuid not null references core.app_user (id),
  asked_at timestamptz not null,
  decided_by uuid references core.app_user (id),
  decided_at timestamptz,
  decision_reason text,
  -- How many records of each kind left the book, went back and stayed, with why. No name is kept here.
  result jsonb,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint book_correction_second_person check (state = 'Withdrawn' or decided_by is distinct from asked_by),
  constraint book_correction_decided check ((state = 'Asked') = (decided_by is null) and (decided_by is null) = (decided_at is null)),
  constraint book_correction_refused_for_a_reason check (state <> 'Refused' or btrim(coalesce(decision_reason, '')) <> ''),
  constraint book_correction_result check ((state = 'Done') = (result is not null))
);
create unique index book_correction_one_open_idx on core.book_correction (intake_file_id) where state in ('Asked', 'Approved');
create index book_correction_file_idx on core.book_correction (intake_file_id, asked_at desc);
comment on table core.book_correction is
  'A request to take back what a file or a form wrote, with its reason, the second person who decided and what came of it. A row it took out of the book names it in taken_out_by.';

-- What was asked never changes, and a decision is final (docs/18 section 28).
create function core.guard_book_correction() returns trigger
language plpgsql as $$
declare
  decided constant text[] := array['state', 'decided_by', 'decided_at', 'decision_reason', 'result',
    'updated_at', 'updated_by', 'row_version'];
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
create trigger guard_correction before insert or update on core.book_correction
  for each row execute function core.guard_book_correction();
create trigger no_delete before delete on core.book_correction
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('core.book_correction');
call audit.add_history('core.book_correction');

-- Read by whoever reads staged files. Asked for by the roles that decide on their rows, each in their
-- own name; decided by an approver who did not ask; taken back by the one who asked; finished by the
-- system actor.
grant select, insert, update on core.book_correction to pb_app;
alter table core.book_correction enable row level security;
alter table core.book_correction force row level security;
create policy read_review on core.book_correction for select to pb_app
  using ((select pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])));
create policy ask on core.book_correction for insert to pb_app
  with check (pb.has_any_role(array['operations', 'deal_team', 'approver'])
    and state = 'Asked' and asked_by = pb.current_user_id());
create policy decide on core.book_correction for update to pb_app
  using (state = 'Asked' and pb.has_role('approver') and asked_by <> pb.current_user_id())
  with check (state in ('Approved', 'Refused') and pb.has_role('approver')
    and asked_by <> pb.current_user_id() and decided_by = pb.current_user_id());
create policy withdraw on core.book_correction for update to pb_app
  using (state = 'Asked' and asked_by = pb.current_user_id())
  with check (state = 'Withdrawn' and asked_by = pb.current_user_id() and decided_by = pb.current_user_id());
create policy finish on core.book_correction for update to pb_app
  using (state = 'Approved' and pb.has_role('service'))
  with check (state = 'Done' and pb.has_role('service'));

----------------------------------------------------------------------------------------------
-- pb.in_correction: the system actor works out or carries out a correction, and reads what was taken
-- out before, what a row was and when it was written. pb.corrects: it carries out one that a second
-- person approved a moment ago in this transaction. Both are asked once for a query.
----------------------------------------------------------------------------------------------
create function pb.in_correction() returns boolean
language sql stable as $$
  select pb.has_role('service') and coalesce(current_setting('app.correcting', true), '') = 'on'
$$;

create function pb.corrects() returns boolean
language sql stable as $$
  select case
    when coalesce(current_setting('app.correction', true), '') = '' then false
    else pb.has_role('service') and exists (
      select 1 from core.book_correction c
      where c.id = nullif(current_setting('app.correction', true), '')::uuid and c.state = 'Approved')
  end
$$;

-- pb.reads_what_left: who is shown a row that was taken out: the system actor in a correction, and
-- the audit trail when it asks what such a record was called, so that it says what was taken out and
-- not an id. It opens the mark alone: every other rule still asks. The rule that asks it stands on
-- every table of the book, and a statement plans it once for each table it names: written this way
-- the planner does not take it apart each time.
create function pb.reads_what_left() returns boolean
language plpgsql stable as $$
begin
  return pb.in_correction() or coalesce(current_setting('app.what_left', true), '') = 'on';
end $$;

create function pb.refuse_mark() returns trigger
language plpgsql as $$
begin
  raise exception 'a row of % leaves the book only by a correction that was approved', tg_table_name
    using errcode = 'P0001';
end $$;

-- In the step of a correction a row takes the mark, or values that its own history holds: each column
-- a value it had before. An image older than a column says nothing of it, so it is not held to it.
create function pb.guard_put_back() returns trigger
language plpgsql as $$
declare
  bookkeeping constant text[] := array['taken_out_by', 'updated_at', 'updated_by', 'row_version'];
  was_so boolean;
begin
  if (to_jsonb(new) - bookkeeping) = (to_jsonb(old) - bookkeeping) then
    return new;
  end if;
  execute format('select not exists (
      select 1 from jsonb_each($2) as now_is
      where now_is.value is distinct from ($3 -> now_is.key) and not exists (
        select 1 from %I.%I h
        where h.row_id = $1 and (not h.row_image ? now_is.key or h.row_image -> now_is.key = now_is.value)))',
    tg_table_schema, tg_table_name || '_history')
    into was_so using old.id, to_jsonb(new) - bookkeeping, to_jsonb(old);
  if not was_so then
    raise exception 'a correction gives % % what it was before, and nothing else', tg_table_name, old.id
      using errcode = 'P0001';
  end if;
  return new;
end $$;

-- What rests on a record is looked for in every table where records are kept, also in those that no
-- row leaves: one that the system actor does not read would be passed over without a word. Most it
-- reads by the rule they have: it stands inside every wall, and what hangs on a record is read by
-- whoever reads the record. This rule is for the others. It is never put beside one that asks another
-- table: two rules that each let somebody read are joined by "or", and that table would then be asked
-- for each row and no longer once for all of them (0068, docs/05 SEC-5.3).
create procedure pb.read_while_correcting(target regclass)
language plpgsql as $$
begin
  execute format('create policy read_in_correction on %s for select to pb_app using ((select pb.in_correction()))', target);
end $$;

create procedure pb.may_be_taken_out(target regclass)
language plpgsql as $$
declare
  history text;
begin
  select format('%I.%I', n.nspname, c.relname || '_history') into history
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = target;
  execute format('alter table %s add column taken_out_by uuid references core.book_correction (id)', target);
  execute format('create policy in_the_book on %s as restrictive for select to pb_app using (taken_out_by is null or (select pb.reads_what_left()))', target);
  execute format('create policy corrected on %s for update to pb_app using ((select pb.corrects())) with check ((select pb.corrects()))', target);
  execute format('create trigger mark_never_new before insert on %s for each row when (new.taken_out_by is not null) execute function pb.refuse_mark()', target);
  execute format('create trigger mark_by_a_correction before update of taken_out_by on %s for each row when (new.taken_out_by is distinct from old.taken_out_by and not pb.corrects()) execute function pb.refuse_mark()', target);
  if to_regclass(history) is not null then
    call pb.read_while_correcting(history::regclass);
    execute format('create trigger put_back_only before update on %s for each row when (pb.corrects()) execute function pb.guard_put_back()', target);
  end if;
end $$;

-- The unique keys of a table, each made again as it is when this is called and over the rows in the
-- book alone: another part may have given one of them a column since. A key that is a constraint of
-- its table is left as it is.
create procedure pb.keys_count_the_book(target regclass)
language plpgsql as $$
declare
  key record;
begin
  for key in
    select x.indexrelid::regclass as name, pg_get_indexdef(x.indexrelid) as says, x.indpred is null as is_whole
    from pg_index x
    where x.indrelid = target and x.indisunique and not x.indisprimary
      and pg_get_indexdef(x.indexrelid) !~ 'taken_out_by'
      and not exists (select 1 from pg_constraint c where c.conindid = x.indexrelid)
  loop
    execute format('drop index %s', key.name);
    execute key.says || case when key.is_whole then ' where ' else ' and ' end || 'taken_out_by is null';
  end loop;
end $$;

----------------------------------------------------------------------------------------------
-- The tables an approval of the book writes.
----------------------------------------------------------------------------------------------
call pb.may_be_taken_out('core.vehicle');
call pb.may_be_taken_out('core.client');
call pb.may_be_taken_out('core.sponsor');
call pb.may_be_taken_out('core.sponsor_fund');
call pb.may_be_taken_out('core.portfolio_company');
call pb.may_be_taken_out('core.company_alias');
call pb.may_be_taken_out('core.fund_alias');
call pb.may_be_taken_out('core.record_alias');
call pb.may_be_taken_out('core.lp_commitment');
call pb.may_be_taken_out('core.fund_holding');
call pb.may_be_taken_out('core.commitment');
call pb.may_be_taken_out('core.investment');
call pb.may_be_taken_out('rel.contact');
call pb.may_be_taken_out('deal.opportunity');
call pb.may_be_taken_out('deal.opportunity_stage_history');
call pb.may_be_taken_out('deal.diligence_task');
call pb.may_be_taken_out('mon.cash_flow');
call pb.may_be_taken_out('mon.capital_notice');
call pb.may_be_taken_out('mon.trade_ticket');
call pb.may_be_taken_out('mon.quarterly_performance');
call pb.may_be_taken_out('mon.valuation');
call pb.may_be_taken_out('mon.valuation_approval');
call pb.may_be_taken_out('mon.valuation_suggestion');
call pb.may_be_taken_out('mon.position_statement');
call pb.may_be_taken_out('mon.fund_holding_value');
call pb.may_be_taken_out('mon.pacing_plan');
call pb.may_be_taken_out('mon.security_class');
call pb.may_be_taken_out('mon.security_class_version');
call pb.may_be_taken_out('mon.security_right');
call pb.may_be_taken_out('mon.capital_table');
call pb.may_be_taken_out('mon.capital_table_line');
call pb.may_be_taken_out('mon.holding_movement');
call pb.may_be_taken_out('mon.underwriting_case');
call pb.may_be_taken_out('mon.underwriting_case_point');
call pb.may_be_taken_out('doc.document');
call pb.may_be_taken_out('doc.expected_document');
call pb.may_be_taken_out('ops.task');
call pb.may_be_taken_out('ops.data_exception');

-- What belongs to a client, what is open to roles the system actor has not, and an issue, which is
-- read by what stands in it.
call pb.read_while_correcting('core.client');
call pb.read_while_correcting('core.commitment');
call pb.read_while_correcting('core.lp_commitment');
call pb.read_while_correcting('core.record_alias');
call pb.read_while_correcting('rpt.approved_statistic');
call pb.read_while_correcting('rpt.disclosure');
call pb.read_while_correcting('rpt.weekly_issue');

-- A finding is read by whoever reads its package, as before. Many hang on one package, whose own rule
-- looks at every position in it: that is asked once for a package and no longer once for each finding.
alter policy read_visible on rpt.qa_result using (package_id in (select p.id from rpt.package p));

-- Tables of which pb_app may change some columns, or none: the mark is one more.
grant update (taken_out_by) on deal.opportunity_stage_history, mon.valuation_approval,
  mon.valuation_suggestion, mon.security_class, mon.security_class_version, mon.security_right,
  mon.capital_table, mon.capital_table_line, mon.holding_movement, ops.data_exception to pb_app;
-- A plan year that a file took out of a draft comes back from the history of the plan.
create policy put_back on mon.underwriting_case_point for insert to pb_app with check ((select pb.corrects()));
-- When each row was written, and what was written with it.
create policy read_in_correction on audit.event for select to pb_app using ((select pb.in_correction()));

----------------------------------------------------------------------------------------------
-- One name, one number, one version, one figure in force: among the rows that are in the book. Each
-- key keeps its name.
----------------------------------------------------------------------------------------------
alter table core.vehicle drop constraint vehicle_name_key;
create unique index vehicle_name_key on core.vehicle (name) where taken_out_by is null;
alter table core.client drop constraint client_name_key;
create unique index client_name_key on core.client (name) where taken_out_by is null;
alter table core.sponsor drop constraint sponsor_canonical_name_key;
create unique index sponsor_canonical_name_key on core.sponsor (canonical_name) where taken_out_by is null;
alter table core.sponsor_fund drop constraint sponsor_fund_canonical_name_key;
create unique index sponsor_fund_canonical_name_key on core.sponsor_fund (canonical_name) where taken_out_by is null;
alter table core.portfolio_company drop constraint portfolio_company_canonical_name_key;
create unique index portfolio_company_canonical_name_key on core.portfolio_company (canonical_name) where taken_out_by is null;

alter table core.company_alias drop constraint company_alias_alias_key;
create unique index company_alias_alias_key on core.company_alias (alias) where taken_out_by is null;
drop index core.company_alias_normalized_key;
create unique index company_alias_normalized_key
  on core.company_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where taken_out_by is null;
alter table core.fund_alias drop constraint fund_alias_alias_key;
create unique index fund_alias_alias_key on core.fund_alias (alias) where taken_out_by is null;
drop index core.record_alias_vehicle_key;
create unique index record_alias_vehicle_key
  on core.record_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where vehicle_id is not null and taken_out_by is null;
drop index core.record_alias_sponsor_key;
create unique index record_alias_sponsor_key
  on core.record_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where sponsor_id is not null and taken_out_by is null;
drop index core.record_alias_client_key;
create unique index record_alias_client_key
  on core.record_alias (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) where client_id is not null and taken_out_by is null;

alter table core.lp_commitment drop constraint lp_commitment_client_id_vehicle_id_key;
create unique index lp_commitment_client_id_vehicle_id_key on core.lp_commitment (client_id, vehicle_id) where taken_out_by is null;
alter table core.fund_holding drop constraint fund_holding_sponsor_fund_id_portfolio_company_id_key;
create unique index fund_holding_sponsor_fund_id_portfolio_company_id_key
  on core.fund_holding (sponsor_fund_id, portfolio_company_id) where taken_out_by is null;
alter table core.commitment drop constraint commitment_vehicle_id_sponsor_fund_id_client_id_key;
create unique index commitment_vehicle_id_sponsor_fund_id_client_id_key
  on core.commitment (vehicle_id, sponsor_fund_id, client_id) nulls not distinct where taken_out_by is null;
alter table core.commitment drop constraint commitment_position_id_key;
create unique index commitment_position_id_key on core.commitment (position_id) where taken_out_by is null;
alter table core.investment drop constraint investment_investment_number_key;
create unique index investment_investment_number_key on core.investment (investment_number) where taken_out_by is null;
alter table rel.contact drop constraint contact_email_key;
create unique index contact_email_key on rel.contact (email) where taken_out_by is null;
alter table deal.opportunity drop constraint opportunity_investment_id_key;
create unique index opportunity_investment_id_key on deal.opportunity (investment_id) where taken_out_by is null;

alter table mon.trade_ticket drop constraint trade_ticket_capital_notice_id_key;
create unique index trade_ticket_capital_notice_id_key on mon.trade_ticket (capital_notice_id) where taken_out_by is null;
alter table mon.quarterly_performance drop constraint quarterly_performance_investment_id_period_end_key;
create unique index quarterly_performance_investment_id_period_end_key
  on mon.quarterly_performance (investment_id, period_end) where taken_out_by is null;
drop index mon.quarterly_performance_entry_idx;
create unique index quarterly_performance_entry_idx
  on mon.quarterly_performance (investment_id) where is_entry_snapshot and taken_out_by is null;
alter table mon.valuation drop constraint valuation_investment_id_period_end_version_key;
create unique index valuation_investment_id_period_end_version_key
  on mon.valuation (investment_id, period_end, version) where taken_out_by is null;
drop index mon.valuation_one_locked_idx;
create unique index valuation_one_locked_idx
  on mon.valuation (investment_id, period_end) where state = 'Locked' and taken_out_by is null;
drop index mon.valuation_suggestion_one_open_idx;
create unique index valuation_suggestion_one_open_idx
  on mon.valuation_suggestion (investment_id, period_end) where state = 'Open' and taken_out_by is null;
drop index mon.position_statement_one_approved;
create unique index position_statement_one_approved
  on mon.position_statement (investment_id, commitment_id, as_of, source_kind) nulls not distinct
  where status = 'record_status.approved' and taken_out_by is null;
drop index mon.fund_holding_value_one_approved;
create unique index fund_holding_value_one_approved
  on mon.fund_holding_value (sponsor_fund_id, portfolio_company_id, as_of)
  where status = 'record_status.approved' and taken_out_by is null;
drop index mon.pacing_plan_one_approved;
create unique index pacing_plan_one_approved
  on mon.pacing_plan (vehicle_id, year) where status = 'record_status.approved' and taken_out_by is null;

drop index mon.security_class_name_idx;
create unique index security_class_name_idx on mon.security_class
  (investment_id, lower(regexp_replace(replace(short_name, '+', 'plus'), '[[:space:][:punct:]]+', '', 'g'))) where taken_out_by is null;
alter table mon.security_class_version drop constraint security_class_version_class_id_version_key;
create unique index security_class_version_class_id_version_key
  on mon.security_class_version (class_id, version) where taken_out_by is null;
drop index mon.security_class_version_current_idx;
create unique index security_class_version_current_idx
  on mon.security_class_version (class_id, effective_from) where state = 'Current' and taken_out_by is null;
alter table mon.security_right drop constraint security_right_record_key_version_key;
create unique index security_right_record_key_version_key
  on mon.security_right (record_key, version) where taken_out_by is null;
drop index mon.security_right_current_record_idx;
create unique index security_right_current_record_idx
  on mon.security_right (record_key) where state = 'Current' and taken_out_by is null;
alter table mon.capital_table drop constraint capital_table_record_key_version_key;
create unique index capital_table_record_key_version_key
  on mon.capital_table (record_key, version) where taken_out_by is null;
drop index mon.capital_table_current_record_idx;
create unique index capital_table_current_record_idx
  on mon.capital_table (record_key) where state = 'Current' and taken_out_by is null;
alter table mon.holding_movement drop constraint holding_movement_record_key_version_key;
create unique index holding_movement_record_key_version_key
  on mon.holding_movement (record_key, version) where taken_out_by is null;
drop index mon.holding_movement_current_record_idx;
create unique index holding_movement_current_record_idx
  on mon.holding_movement (record_key) where state = 'Current' and taken_out_by is null;

alter table mon.underwriting_case drop constraint underwriting_case_investment_id_version_key;
create unique index underwriting_case_investment_id_version_key
  on mon.underwriting_case (investment_id, version) where taken_out_by is null;
drop index mon.underwriting_case_one_draft_idx;
create unique index underwriting_case_one_draft_idx
  on mon.underwriting_case (investment_id) where state = 'Draft' and taken_out_by is null;
drop index mon.underwriting_case_confirmed_date_idx;
create unique index underwriting_case_confirmed_date_idx
  on mon.underwriting_case (investment_id, case_date) where state = 'Confirmed' and taken_out_by is null;
alter table mon.underwriting_case_point drop constraint underwriting_case_point_case_id_period_end_key;
create unique index underwriting_case_point_case_id_period_end_key
  on mon.underwriting_case_point (case_id, period_end) where taken_out_by is null;

drop index doc.document_source_item_key;
create unique index document_source_item_key
  on doc.document (source_system, source_item_id, opportunity_id) nulls not distinct where taken_out_by is null;
call pb.keys_count_the_book('doc.expected_document');

----------------------------------------------------------------------------------------------
-- The guards of final records are not asked in the step of a correction: pb.guard_put_back() holds
-- it to what the record was. Outside it each asks what it asked.
----------------------------------------------------------------------------------------------
create or replace trigger guard_locked before update on mon.valuation
  for each row when (not pb.corrects()) execute function mon.guard_locked_valuation();
create or replace trigger guard_suggestion before insert or update on mon.valuation_suggestion
  for each row when (not pb.corrects()) execute function mon.guard_valuation_suggestion();
create or replace trigger position_statement_guard before update on mon.position_statement
  for each row when (not pb.corrects()) execute function mon.guard_position_statement();
create or replace trigger fund_holding_value_guard before update on mon.fund_holding_value
  for each row when (not pb.corrects()) execute function mon.guard_position_statement();
create or replace trigger pacing_plan_guard before update on mon.pacing_plan
  for each row when (not pb.corrects()) execute function mon.guard_position_statement();
create or replace trigger guard_class before insert or update on mon.security_class
  for each row when (not pb.corrects()) execute function mon.guard_security_class();
create or replace trigger guard_class_version before insert or update on mon.security_class_version
  for each row when (not pb.corrects()) execute function mon.guard_security_class_version();
create or replace trigger guard_right before insert or update on mon.security_right
  for each row when (not pb.corrects()) execute function mon.guard_security_right();
create or replace trigger guard_table before insert or update on mon.capital_table
  for each row when (not pb.corrects()) execute function mon.guard_capital_table();
create or replace trigger no_update before update on mon.capital_table_line
  for each row when (not pb.corrects()) execute function pb.reject_mutation();
create or replace trigger guard_movement before insert or update on mon.holding_movement
  for each row when (not pb.corrects()) execute function mon.guard_holding_movement();
create or replace trigger guard_case before insert or update on mon.underwriting_case
  for each row when (not pb.corrects()) execute function mon.guard_underwriting_case();
create or replace trigger guard_point before insert or update or delete on mon.underwriting_case_point
  for each row when (not pb.corrects()) execute function mon.guard_underwriting_case_point();
create or replace trigger commitment_position_guard
  before insert or update of position_id, client_id, vehicle_id, sponsor_fund_id on core.commitment
  for each row when (not pb.corrects()) execute function core.commitment_position_guard();
create or replace trigger investment_commitment_guard
  before update of deal_type, vehicle_id, sponsor_fund_id on core.investment
  for each row when (not pb.corrects()) execute function core.investment_commitment_guard();

----------------------------------------------------------------------------------------------
-- Staged files and their rows stay readable: the page of a file says what became of it. A file that
-- was taken back, or that a newer reading of it took the place of while it waited, does not stand in
-- the way of the same file again.
----------------------------------------------------------------------------------------------
alter table stg.intake_file
  add column taken_out_by uuid references core.book_correction (id),
  add column set_aside_at timestamptz,
  add column set_aside_by uuid references core.app_user (id),
  add column replaced_by_file_id uuid references stg.intake_file (id),
  add constraint intake_file_set_aside check ((set_aside_at is null) = (set_aside_by is null)
    and (replaced_by_file_id is null or set_aside_at is not null) and replaced_by_file_id is distinct from id);
alter table stg.intake_row add column taken_out_by uuid references core.book_correction (id);
create trigger mark_never_new before insert on stg.intake_file
  for each row when (new.taken_out_by is not null) execute function pb.refuse_mark();
create trigger mark_by_a_correction before update of taken_out_by on stg.intake_file
  for each row when (new.taken_out_by is distinct from old.taken_out_by and not pb.corrects()) execute function pb.refuse_mark();
create trigger mark_never_new before insert on stg.intake_row
  for each row when (new.taken_out_by is not null) execute function pb.refuse_mark();
create trigger mark_by_a_correction before update of taken_out_by on stg.intake_row
  for each row when (new.taken_out_by is distinct from old.taken_out_by and not pb.corrects()) execute function pb.refuse_mark();
alter table stg.intake_file drop constraint intake_file_source_content_hash_key;
create unique index intake_file_source_content_hash_key
  on stg.intake_file (source, content_hash) where taken_out_by is null and set_aside_at is null;

-- Whether a position or a deal was taken out. Yes or no, and nothing of the record: a security
-- definer for the reason pb.can_see_walled is one, because no rule shows the row.
create function pb.taken_out(entity_name text, record_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select case entity_name
    when 'investment' then exists (select 1 from core.investment i where i.id = record_id and i.taken_out_by is not null)
    when 'opportunity' then exists (select 1 from deal.opportunity o where o.id = record_id and o.taken_out_by is not null)
    else false
  end
$$;
revoke execute on function pb.taken_out(text, uuid) from public;
grant execute on function pb.taken_out(text, uuid) to pb_app;
-- The function reads the two tables as their owner, whom no rule names: the rules bind the
-- application role through enable, as migration 0035 has it for positions and clients' commitments.
alter table deal.opportunity no force row level security;

-- A staged row is read as migration 0068 has it, and also when what it is about was taken out, by
-- whoever the walls of that record let read it. Its three rules ask the same of the row.
do $$
declare
  readable constant text := $rule$(
    ((intake_row.payload->'link'->>'investmentId') is null
      or exists (select 1 from core.investment i
        where i.id = (intake_row.payload->'link'->>'investmentId')::uuid)
      or (pb.taken_out('investment', (intake_row.payload->'link'->>'investmentId')::uuid)
        and pb.can_see_walled('investment', (intake_row.payload->'link'->>'investmentId')::uuid)))
    and case
      when intake_row.payload->'about' is null then true
      when jsonb_typeof(intake_row.payload->'about') <> 'array' then false
      else not exists (
        select 1 from jsonb_array_elements(intake_row.payload->'about') as about (item)
        where not coalesce(case about.item->>'entity'
          when 'investment' then exists (select 1 from core.investment i where i.id = (about.item->>'id')::uuid)
            or (pb.taken_out('investment', (about.item->>'id')::uuid)
              and pb.can_see_walled('investment', (about.item->>'id')::uuid))
          when 'opportunity' then exists (select 1 from deal.opportunity o where o.id = (about.item->>'id')::uuid)
            or (pb.taken_out('opportunity', (about.item->>'id')::uuid)
              and pb.can_see_walled('opportunity', (about.item->>'id')::uuid))
          when 'sponsor' then exists (select 1 from core.sponsor s where s.id = (about.item->>'id')::uuid)
            or pb.can_see_walled('sponsor', (about.item->>'id')::uuid)
        end, false))
    end)$rule$;
  its_file constant text := 'exists (select 1 from stg.intake_file f where f.id = intake_row.intake_file_id)';
begin
  execute format('alter policy read_review on stg.intake_row
    using ((select pb.has_any_role(array[''operations'', ''deal_team'', ''approver'', ''auditor'', ''service''])) and %s)', readable);
  execute format('alter policy write_update on stg.intake_row
    using (pb.has_any_role(array[''operations'', ''service'']) and %1$s)
    with check (pb.has_any_role(array[''operations'', ''service'']) and %1$s
      and (pb.has_role(''service'') or %2$s))', readable, its_file);
  execute format('alter policy review_update on stg.intake_row
    using (pb.has_role(''deal_team'') and %1$s)
    with check (pb.has_role(''deal_team'') and %1$s and %2$s)', readable, its_file);
end $$;

----------------------------------------------------------------------------------------------
-- pb.client_position_counts as migration 0056 wrote it, over the positions that are in the book.
----------------------------------------------------------------------------------------------
create or replace function pb.client_position_counts(client uuid, on_date date, read integer) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select case
    when pb.has_role('service')
      or (pb.has_role('investor_relations')
        and pb.entitled_client(client_position_counts.client)) then (
      select coalesce(
        count(*) = client_position_counts.read
          and count(*) filter (
            where pb.can_see_walled('investment', i.id)
              and pb.can_see_walled('sponsor', i.sponsor_id)) = client_position_counts.read,
        false)
      from core.investment i
      where i.vehicle_id in (
          select l.vehicle_id from core.lp_commitment l
          where l.client_id = client_position_counts.client and l.taken_out_by is null)
        and i.taken_out_by is null
        and i.entry_date <= client_position_counts.on_date)
  end
$$;
