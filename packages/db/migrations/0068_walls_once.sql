-- 0068 The walls are asked once for a query and not once for a row (docs/05 SEC-5.2 and SEC-5.3,
-- decision 0041 D30).
-- A read rule that calls pb.investment_visible(id), or one of its kind, runs a query of its own for
-- every row it looks at. With a handful of rows nobody notices; with thousands it was most of what
-- a page took. The same question written in the rule itself is one the planner can work out once
-- for the whole query, or answer from the index when a few rows are wanted.
-- Nobody reads one row more or less: tools/synthetic/src/read-rules.test.ts reads a whole book under
-- the rules before and the rules after, as everybody, row by row. No table, column, role or grant
-- changes, no rule is added or taken away, and what a rule asks of a write stays as it was.
-- How a rule is written from here on:
--   what is the same for every row stands in "(select ...)": who is asking, their roles, and
--   whether any wall at all is between them and a kind of record;
--   a child is read by whoever reads its parent, asked of the parent's table:
--   "exists (select 1 from core.investment i where i.id = cash_flow.investment_id)";
--   pb.investment_visible and its kind stay for what is asked of one row, as most writes are.
-- A rule may not ask a table whose own rule asks back: Postgres refuses the circle. One of the two
-- asks through a function then.
-- Rollback note: give each rule below the words of the migration that last made it (0006, 0010,
-- 0011, 0013, 0017, 0021, 0025 and 0055; the plain histories are audit.add_history's) and those of
-- stg.intake_row pb.intake_row_visible(payload) again, and those of stg.intake_file the words of
-- migration 0060, then drop the functions pb.sees_all_walled(text) and pb.reads_row_of_file(uuid).

----------------------------------------------------------------------------------------------
-- pb.sees_all_walled: whether every record of one kind that stands behind a wall is open to
-- whoever is asking: there is none, they are inside each, or they are the system actor. Then no
-- record of that kind needs asking about by itself. A record behind two walls is open from inside
-- either, as pb.can_see_walled has it. Security definer with the pinned search path for the reason
-- that function is (migration 0009): it reads the wall tables as their owner. It answers yes or no
-- and never which.
----------------------------------------------------------------------------------------------
create function pb.sees_all_walled(entity_name text) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select pb.has_role('service') or not exists (
    select 1 from core.walled_record w
    where w.entity = entity_name and not exists (
      select 1 from core.walled_record same
      join core.wall_member m on m.wall_id = same.wall_id
      where same.entity = w.entity and same.entity_id = w.entity_id and m.user_id = pb.current_user_id()))
$$;
revoke execute on function pb.sees_all_walled(text) from public;
grant execute on function pb.sees_all_walled(text) to pb_app;

----------------------------------------------------------------------------------------------
-- The records that carry a wall of their own, and a commitment, which carries its position's.
----------------------------------------------------------------------------------------------
alter policy read_visible on core.investment
  using ((select pb.is_authenticated())
    and ((select pb.sees_all_walled('investment')) or pb.can_see_walled('investment', id)));
alter policy read_all on core.sponsor
  using ((select pb.is_authenticated())
    and ((select pb.sees_all_walled('sponsor')) or pb.can_see_walled('sponsor', id)));
alter policy read_visible on deal.opportunity
  using ((select pb.is_authenticated())
    and ((select pb.sees_all_walled('opportunity')) or pb.can_see_walled('opportunity', id)));
alter policy read_visible on core.commitment
  using ((select pb.is_authenticated())
    and (client_id is null or (select pb.sees_all_clients()) or pb.entitled_client(client_id))
    and (position_id is null or (select pb.sees_all_walled('investment'))
      or pb.can_see_walled('investment', position_id)));

----------------------------------------------------------------------------------------------
-- What is recorded of a position: read by whoever reads the position.
----------------------------------------------------------------------------------------------
alter policy read_visible on mon.valuation
  using (exists (select 1 from core.investment i where i.id = valuation.investment_id));
alter policy read_visible on mon.quarterly_performance
  using (exists (select 1 from core.investment i where i.id = quarterly_performance.investment_id));
alter policy read_visible on mon.credit_performance
  using (exists (select 1 from core.investment i where i.id = credit_performance.investment_id));
alter policy read_visible on mon.underwriting_case
  using (exists (select 1 from core.investment i where i.id = underwriting_case.investment_id));
alter policy read_visible on mon.underwriting_case_point
  using (exists (select 1 from mon.underwriting_case c where c.id = underwriting_case_point.case_id));

-- Of an investment, or of a commitment when it names no investment.
alter policy read_visible on mon.cash_flow
  using ((investment_id is not null
      and exists (select 1 from core.investment i where i.id = cash_flow.investment_id))
    or (investment_id is null
      and exists (select 1 from core.commitment c where c.id = cash_flow.commitment_id)));
alter policy read_visible on mon.capital_notice
  using ((investment_id is not null
      and exists (select 1 from core.investment i where i.id = capital_notice.investment_id))
    or (investment_id is null
      and exists (select 1 from core.commitment c where c.id = capital_notice.commitment_id)));
alter policy read_visible on mon.position_statement
  using ((investment_id is not null
      and exists (select 1 from core.investment i where i.id = position_statement.investment_id))
    or (investment_id is null
      and exists (select 1 from core.commitment c where c.id = position_statement.commitment_id)));

-- Their histories: the three roles, and the wall where the history has had one since it was made.
alter policy history_read on mon.valuation_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor'])));
alter policy history_read on mon.quarterly_performance_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor'])));
alter policy history_read on mon.credit_performance_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor'])));
alter policy history_read on mon.cash_flow_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor'])));
alter policy history_read on mon.capital_notice_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor'])));
alter policy history_read on mon.position_statement_history
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor']))
    and case when row_image->>'investment_id' is not null
      then exists (select 1 from core.investment i
        where i.id = (position_statement_history.row_image->>'investment_id')::uuid)
      else exists (select 1 from core.commitment c
        where c.id = (position_statement_history.row_image->>'commitment_id')::uuid) end);

----------------------------------------------------------------------------------------------
-- Documents, what is expected and what was read of them: walled like the position they are about.
-- One about no position is everybody's, and a position that is not on record keeps nothing back, so
-- the function is asked of the few whose position was not found.
----------------------------------------------------------------------------------------------
alter policy read_visible on doc.document
  using ((select pb.is_authenticated()) and (investment_id is null
    or exists (select 1 from core.investment i where i.id = document.investment_id)
    or pb.can_see_walled('investment', investment_id)));
alter policy read_visible on doc.expected_document
  using ((select pb.is_authenticated()) and (investment_id is null
    or exists (select 1 from core.investment i where i.id = expected_document.investment_id)
    or pb.can_see_walled('investment', investment_id)));
alter policy read_visible on doc.extraction_run
  using ((select pb.is_authenticated()) and (investment_id is null
    or exists (select 1 from core.investment i where i.id = extraction_run.investment_id)
    or pb.can_see_walled('investment', investment_id)));
alter policy read_visible on stg.extracted_value
  using ((select pb.is_authenticated()) and (investment_id is null
    or exists (select 1 from core.investment i where i.id = extracted_value.investment_id)
    or pb.can_see_walled('investment', investment_id)));

----------------------------------------------------------------------------------------------
-- What is recorded of a deal and of a closing: read by whoever reads the deal, or the position when
-- there is no deal.
----------------------------------------------------------------------------------------------
alter policy read_visible on deal.opportunity_stage_history
  using (exists (select 1 from deal.opportunity o where o.id = opportunity_stage_history.opportunity_id));
alter policy read_visible on deal.diligence_task
  using (exists (select 1 from deal.opportunity o where o.id = diligence_task.opportunity_id));
alter policy read_visible on deal.ic_decision
  using (exists (select 1 from deal.opportunity o where o.id = ic_decision.opportunity_id));
alter policy read_visible on deal.closing
  using ((opportunity_id is not null
      and exists (select 1 from deal.opportunity o where o.id = closing.opportunity_id))
    or (opportunity_id is null
      and exists (select 1 from core.investment i where i.id = closing.investment_id)));
alter policy read_visible on deal.closing_item
  using (exists (select 1 from deal.closing c where c.id = closing_item.closing_id));
alter policy read_visible on deal.legal_term
  using (exists (select 1 from deal.closing c where c.id = legal_term.closing_id));
alter policy read_visible on deal.allocation
  using (((opportunity_id is not null
        and exists (select 1 from deal.opportunity o where o.id = allocation.opportunity_id))
      or (opportunity_id is null
        and exists (select 1 from core.investment i where i.id = allocation.investment_id)))
    and (client_id is null or (select pb.has_role('service')) or (select pb.sees_all_clients())
      or pb.entitled_client(client_id)));

----------------------------------------------------------------------------------------------
-- Staged rows. A row of an accounting import names one position. A row of the book lists what it is
-- about (migration 0055): it is read by whoever reads each of those records, and a list that is no
-- list, a kind that carries no wall and a position or a deal that is not on record close it. The
-- update rules ask the same of the row before and of the row after, which was four fifths of
-- marking the rows of a large file as taken in, so they ask it once for the query too. Whatever
-- else a rule of this table says by now stays: only the question is put in the place of the
-- function that asked it of one row.
----------------------------------------------------------------------------------------------
-- A file of a securities source is read and changed by whoever reads a row of it, and a row goes
-- only into a file its writer reads (migration 0060). With the question of the rows in the open the
-- two would ask each other, so the file asks through a function. It runs as whoever is asking: the
-- rules of the rows hold inside it. No other source comes to it.
create function pb.reads_row_of_file(file_id uuid) returns boolean
language sql stable as $$
  select exists (select 1 from stg.intake_row r where r.intake_file_id = file_id)
$$;
alter policy read_review on stg.intake_file
  using ((select pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service']))
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or pb.reads_row_of_file(id)));
alter policy write_update on stg.intake_file
  using (pb.has_any_role(array['operations', 'service'])
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or pb.reads_row_of_file(id)))
  with check (pb.has_any_role(array['operations', 'service'])
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or pb.reads_row_of_file(id)));
alter policy review_update on stg.intake_file
  using (pb.has_role('deal_team')
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or pb.reads_row_of_file(id)))
  with check (pb.has_role('deal_team')
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or pb.reads_row_of_file(id)));

alter policy read_review on stg.valuation
  using ((select pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service']))
    and (investment_id is null
      or exists (select 1 from core.investment i where i.id = valuation.investment_id)));

do $$
declare
  one_row constant text := 'pb.intake_row_visible(payload)';
  whole_query constant text := $rule$(
    ((intake_row.payload->'link'->>'investmentId') is null
      or exists (select 1 from core.investment i
        where i.id = (intake_row.payload->'link'->>'investmentId')::uuid))
    and case
      when intake_row.payload->'about' is null then true
      when jsonb_typeof(intake_row.payload->'about') <> 'array' then false
      else not exists (
        select 1 from jsonb_array_elements(intake_row.payload->'about') as about (item)
        where not coalesce(case about.item->>'entity'
          when 'investment' then exists (select 1 from core.investment i where i.id = (about.item->>'id')::uuid)
          when 'opportunity' then exists (select 1 from deal.opportunity o where o.id = (about.item->>'id')::uuid)
          when 'sponsor' then exists (select 1 from core.sponsor s where s.id = (about.item->>'id')::uuid)
            or pb.can_see_walled('sponsor', (about.item->>'id')::uuid)
        end, false))
    end)$rule$;
  rule record;
begin
  for rule in
    select polname as name, pg_get_expr(polqual, polrelid) as reads, pg_get_expr(polwithcheck, polrelid) as writes
      from pg_policy where polrelid = 'stg.intake_row'::regclass
  loop
    if position(one_row in concat(rule.reads, rule.writes)) > 0 then
      -- A rule that asks nothing of the row before, or of the row after, goes on asking nothing.
      execute format('alter policy %I on stg.intake_row', rule.name)
        || coalesce(' using (' || replace(rule.reads, one_row, whole_query) || ')', '')
        || coalesce(' with check (' || replace(rule.writes, one_row, whole_query) || ')', '');
    end if;
  end loop;
end $$;
