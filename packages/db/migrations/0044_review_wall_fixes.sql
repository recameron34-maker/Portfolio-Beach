-- 0044 The findings of the review of merged work on the walls around a package and a weekly
-- issue (issue 67; docs/05 SEC-5.1, SEC-5.3, SEC-5.5; decision 0031, D17 as amended).
--
-- 1. The wall on a sponsor is the wall on its positions, in a package and in a weekly issue.
-- A wall can sit on a sponsor (core.walled_record, entity 'sponsor'). The row of a position asks
-- only the position's own wall (core.investment, migration 0006), and every screen reads a
-- position with its company, its sponsor and its vehicle (loadInvestmentRows, apps/api), so a
-- reader outside the wall of a sponsor is shown none of that sponsor's positions: not in the
-- grid, not in the detail, not in the live weekly report. A package and a weekly issue asked
-- core.investment alone (pb.content_lines_visible, migration 0027), so both showed such a
-- position, with its company, its sponsor's name and its figures, to readers whom every screen
-- refuses it. From here a content is read by whoever reads each of its positions as the screens
-- read one: the position, and its company, its sponsor and its vehicle, each under the reader's
-- own row-level security (pb.position_readable). One function gates both tables, the history of
-- a package, and what an operator may issue; a file is read as its package or its issue
-- (pb.package_visible, pb.weekly_issue_visible), so it follows. No column is added, and a
-- content already kept needs no new version: the rule reads the numbers it always held.
-- Rollback note: create pb.content_lines_visible(jsonb) again as migration 0027 wrote it, then
-- drop function pb.position_readable(text). While a package or an issue that holds a position
-- of a walled sponsor is kept, rolling back opens it to readers outside that wall.

-- True when the caller reads the position of this number as the screens read one: its row and
-- the rows of its company, its sponsor and its vehicle, each under the caller's own row-level
-- security, so the wall on a position and the wall on a sponsor apply once, in one place (the
-- joins are those of loadInvestmentRows in apps/api/src/portfolio/loaders.ts: a parent joined
-- there is asked here). A number that is no position, or no number, is not readable.
create or replace function pb.position_readable(ref text) returns boolean
language sql stable as $$
  select exists (
    select 1
    from core.investment i
    join core.portfolio_company c on c.id = i.portfolio_company_id
    join core.sponsor s on s.id = i.sponsor_id
    join core.vehicle v on v.id = i.vehicle_id
    where i.investment_number = ref)
$$;

-- As migration 0027 wrote it, with pb.position_readable where it asked core.investment alone:
-- every line of a content, and every position its prior release is keyed by, is a position the
-- caller reads with its sponsor. A content with no lines and no prior release hides nothing;
-- anything else fails closed.
create or replace function pb.content_lines_visible(content jsonb) returns boolean
language sql stable as $$
  select (case
    when content is null or content->'lines' is null then true
    when jsonb_typeof(content->'lines') <> 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(content->'lines') as line
      where not coalesce(pb.position_readable(line->>'ref'), false))
  end) and (case
    when content is null or content #> '{priorRelease,endNav}' is null then true
    when jsonb_typeof(content #> '{priorRelease,endNav}') <> 'object' then false
    else not exists (
      select 1
      from jsonb_object_keys(content #> '{priorRelease,endNav}') as prior_ref
      where not coalesce(pb.position_readable(prior_ref), false))
  end)
$$;
