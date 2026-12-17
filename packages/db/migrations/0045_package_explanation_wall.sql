-- 0045 What a package keeps beside its lines walls it as its lines do (issue 67, the review of
-- this run's fixes; docs/05 SEC-5.3; decision 0031, "Amended: D17").
--
-- 1. A tie-out explanation names a position. The preparer explains a begin NAV by the number of
-- the position (rpt.package.tie_out_explanations, migration 0020), and the content keeps the same
-- explanations under priorRelease.explanations. QA-TIE-01 asks for one on a position that is not
-- in the prior release, so a wall member can explain a walled position, and the API kept every
-- explanation across generations. When that position left the quarter, the lines named only
-- positions everyone reads, and the package opened to readers outside the wall with the
-- explanation on it, and through pb.package_visible the findings of the earlier runs that name
-- the position and its figures. From here the read rule asks every key of both maps as it asks
-- the lines (pb.position_readable, migration 0044), so a package already kept fails closed; and
-- from here a generation keeps only the explanations of the positions it holds (apps/api).
--
-- 2. The history of a package is read only while the package is. A package is created as a Draft
-- with no content, so its first image named no position and passed the read rule of an image for
-- good, as did an image of a generation before the package held a walled position: operations,
-- approvers and auditors outside the wall read an image of a package that SEC-5.3 says must be
-- absent to them. From here an image is read only while its package is read
-- (pb.package_visible(row_id), under the caller's own row-level security), and the image itself
-- must pass the same rule as before.
-- Rollback note: create pb.content_lines_visible(jsonb) and the policies read_entitled on
-- rpt.package and history_read on rpt.package_history again as migration 0044 wrote them, then
-- drop function pb.explanations_visible(jsonb). Nothing is stored, so nothing is lost; while a
-- package explains a walled position it no longer holds, rolling back opens it outside the wall.

-- True when every key of a map of explanations is a position the caller reads. No map hides
-- nothing; anything that is not an object fails closed.
create or replace function pb.explanations_visible(explanations jsonb) returns boolean
language sql stable as $$
  select case
    when explanations is null or explanations = 'null'::jsonb then true
    when jsonb_typeof(explanations) <> 'object' then false
    else not exists (
      select 1
      from jsonb_object_keys(explanations) as ref
      where not coalesce(pb.position_readable(ref), false))
  end
$$;

-- As migration 0044 wrote it, and also the positions the prior release's explanations name.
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
  end) and (content is null
    or pb.explanations_visible(content #> '{priorRelease,explanations}'))
$$;

drop policy read_entitled on rpt.package;
create policy read_entitled on rpt.package for select to pb_app
  using (pb.has_role('service')
    or ((pb.sees_all_clients() or pb.entitled_client(client_id))
      and pb.content_lines_visible(content)
      and pb.change_log_visible(change_log)
      and pb.explanations_visible(tie_out_explanations)));

-- An image is read only while its package is, and only when the image itself passes the rule.
drop policy history_read on rpt.package_history;
create policy history_read on rpt.package_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.package_visible(row_id)
    and pb.content_lines_visible(row_image->'content')
    and pb.change_log_visible(row_image->'change_log')
    and pb.explanations_visible(row_image->'tie_out_explanations'));
