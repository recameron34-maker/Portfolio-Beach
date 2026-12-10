-- 0033 The wall on a deal is the wall on every weekly issue that names it (docs/04 M12, docs/18
-- section 23, decision 0031 "As built: S38"; SEC-5.3, SEC-5.5).
-- From content version 2 an issue's report holds the pipeline section: the deals its issuer
-- read on the as-of date, live ones as lines and settled ones as moves. The content lists every
-- deal its pipeline names, by id, under "opportunities", as it lists its positions under
-- "lines" and its commitments under "commitments". Whoever reads the issue reads each of them,
-- under their own row-level security on deal.opportunity (roles and the wall on a deal), so a
-- reader outside the wall on one deal of the issue gets 404 for the issue and for its files,
-- which are read as their issue (pb.weekly_issue_visible, unchanged). The insert guard refuses
-- a content whose pipeline names a deal it does not list, a content of version 2 with no
-- pipeline section, and a version no reader is written for. A content of version 1 names no
-- deal and has no "opportunities" key: it is read exactly as before. The system actor reads
-- every deal (migration 0008), so it still reads every issue. No column is added.
-- Rollback note: delete no row. While an issue of version 2 is kept, rolling back opens it to
-- readers outside the wall on a deal it names, so stop issuing first. Then create the policies
-- read_lines and issue_report of rpt.weekly_issue again as migration 0029 wrote them, create
-- rpt.guard_weekly_issue() again as migration 0029 wrote it, and drop function
-- pb.content_opportunities_visible(jsonb).

-- True when every deal a content lists is one the caller reads. The clause runs under the
-- caller's own row-level security on deal.opportunity, so roles and the wall on a deal apply
-- once, in one place, as pb.content_commitments_visible does for commitments. A content of
-- version 1 with no list names no deal. Anything else fails closed: no list, a list that is not
-- one, an id that is no deal the caller reads.
create or replace function pb.content_opportunities_visible(content jsonb) returns boolean
language sql stable as $$
  select case
    when content is null then false
    when content->'contentVersion' = '1'::jsonb and content->'opportunities' is null then true
    when jsonb_typeof(content->'opportunities') is distinct from 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(content->'opportunities') as named
      where not exists (
        select 1 from deal.opportunity o where o.id::text = named #>> '{}'))
  end
$$;

-- The checks of migration 0029, then the deals: a content that names one, or that is of version
-- 2, lists them, and holds the pipeline section that names them.
create or replace function rpt.guard_weekly_issue() returns trigger
language plpgsql as $$
begin
  if new.content->'lines' is null or jsonb_typeof(new.content->'lines') <> 'array' then
    raise exception 'a weekly issue lists its positions: the content has no lines'
      using errcode = 'P0001';
  end if;
  if new.content #>> '{report,asOf}' is distinct from new.as_of::text
      or new.content #>> '{report,periodEnd}' is distinct from new.period_end::text then
    raise exception 'a weekly issue is the report of its own dates: the content does not name the as-of date and the period end of the row'
      using errcode = 'P0001';
  end if;
  if new.positions_held <> (
      select count(*) from jsonb_array_elements(new.content->'lines') as line
      where line->'held' = 'true'::jsonb) then
    raise exception 'a weekly issue holds as many positions as its content lists as held'
      using errcode = 'P0001';
  end if;
  -- A notice names a position, which is a line, or is read through a commitment; one that
  -- names a commitment's fund shows what that commitment holds. Either way the commitment is
  -- listed, so the read policy asks it of every reader (SEC-5.2, SEC-5.4).
  if new.content->'commitments' is null
      or jsonb_typeof(new.content->'commitments') <> 'array' then
    raise exception 'a weekly issue lists the commitments its notices are read through: the content has no commitments'
      using errcode = 'P0001';
  end if;
  if new.content #> '{report,capitalActivity}' is not null and (
      jsonb_typeof(new.content #> '{report,capitalActivity}') <> 'array'
      or exists (
        select 1 from jsonb_array_elements(new.content #> '{report,capitalActivity}') as notice
        where (notice->>'investmentNumber' is null or notice->>'sponsorFundName' is not null)
          and (notice->>'commitmentId' is null
            or not (new.content->'commitments') ? (notice->>'commitmentId')))) then
    raise exception 'a weekly issue lists the commitments its notices are read through: a notice in the content is read through a commitment it does not list'
      using errcode = 'P0001';
  end if;
  -- A deal the pipeline names, as a live line or as a move, is listed, so the read policy asks
  -- it of every reader (SEC-5.3).
  if new.content->'contentVersion' is distinct from '1'::jsonb
      or new.content->'opportunities' is not null
      or new.content #> '{report,pipeline}' is not null then
    if jsonb_typeof(new.content->'opportunities') is distinct from 'array' then
      raise exception 'a weekly issue lists the opportunities its pipeline names: the content has no opportunities'
        using errcode = 'P0001';
    end if;
    if jsonb_typeof(new.content #> '{report,pipeline,opportunities}') is distinct from 'array'
        or jsonb_typeof(new.content #> '{report,pipeline,moves}') is distinct from 'array' then
      raise exception 'a weekly issue of content version 2 holds its pipeline section: the content has none'
        using errcode = 'P0001';
    end if;
    if exists (
        select 1
        from (
          select jsonb_array_elements(new.content #> '{report,pipeline,opportunities}')
          union all
          select jsonb_array_elements(new.content #> '{report,pipeline,moves}')) as named (deal)
        where deal->>'opportunityId' is null
          or not (new.content->'opportunities') ? (deal->>'opportunityId')) then
      raise exception 'a weekly issue lists the opportunities its pipeline names: a deal in the pipeline is not listed'
        using errcode = 'P0001';
    end if;
  end if;
  if new.content->'contentVersion' is distinct from '1'::jsonb
      and new.content->'contentVersion' is distinct from '2'::jsonb then
    raise exception 'a weekly issue is of content version 1 or 2'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Read by whoever reads every position in it, every deal it names (SEC-5.3) and every
-- commitment a notice in it is read through (SEC-5.2, SEC-5.4), signed in under any role. The
-- system actor reads every deal, as it reads every position.
drop policy read_lines on rpt.weekly_issue;
create policy read_lines on rpt.weekly_issue for select to pb_app
  using (pb.current_user_id() is not null and pb.content_lines_visible(content)
    and pb.content_opportunities_visible(content)
    and (pb.has_role('service') or pb.content_commitments_visible(content)));
-- Issued by operations, in the issuer's own name, holding only what the issuer reads.
drop policy issue_report on rpt.weekly_issue;
create policy issue_report on rpt.weekly_issue for insert to pb_app
  with check (pb.has_role('operations') and issued_by = pb.current_user_id()
    and pb.content_lines_visible(content) and pb.content_commitments_visible(content)
    and pb.content_opportunities_visible(content));
