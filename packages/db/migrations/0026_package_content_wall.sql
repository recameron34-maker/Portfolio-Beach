-- 0026 The wall on reading a reporting package (docs/05 SEC-5.1, SEC-5.3, decision 0031 D17).
-- A package's content holds one line per position, with its number and its figures. Until now a
-- package was read by whoever reads its client, so a reader outside a wall read the lines of a
-- walled position that a reader inside it had prepared (decision 0024, "Still open" 1). From
-- here a package is read by whoever reads its client and every position its content holds.
-- Its findings read through pb.package_visible and follow without a change, and so does who may
-- move a package or override a finding: an update reads the row first. No column is added.
-- Rollback note: recreate read_entitled on rpt.package as migration 0019 wrote it and
-- history_read on rpt.package_history and rpt.qa_result_history as audit.add_history writes
-- it (the three history roles only), then drop function pb.content_lines_visible(jsonb).

-- True when every line of a content is a position the caller reads, and so is every position
-- its prior release is keyed by (priorRelease.endNav names positions by number, and may name
-- one that is no longer a line). The clause runs under the caller's own row-level security on
-- core.investment, so walls and roles apply once, in one place (the precedent is
-- pb.intake_row_visible of migration 0009). A content with no lines and no prior release hides
-- nothing: a Draft has no content, and the image of one in the history holds a JSON null.
-- Anything else fails closed: a number that is no position, a line with no number, lines that
-- are not a list, prior end NAVs that are not an object.
create or replace function pb.content_lines_visible(content jsonb) returns boolean
language sql stable as $$
  select (case
    when content is null or content->'lines' is null then true
    when jsonb_typeof(content->'lines') <> 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(content->'lines') as line
      where not exists (
        select 1 from core.investment i where i.investment_number = line->>'ref'))
  end) and (case
    when content is null or content #> '{priorRelease,endNav}' is null then true
    when jsonb_typeof(content #> '{priorRelease,endNav}') <> 'object' then false
    else not exists (
      select 1
      from jsonb_object_keys(content #> '{priorRelease,endNav}') as prior_ref
      where not exists (
        select 1 from core.investment i where i.investment_number = prior_ref))
  end)
$$;

-- The system actor reads every package: it runs the QA step and sees walled records (migration
-- 0008). Everyone else reads a package of a client they read whose every line they read.
drop policy read_entitled on rpt.package;
create policy read_entitled on rpt.package for select to pb_app
  using (pb.has_role('service')
    or ((pb.sees_all_clients() or pb.entitled_client(client_id))
      and pb.content_lines_visible(content)));

-- The history is no wider than the table. A package's past images hold its content, and a
-- finding's hold the figures of one position; the three roles that read history read every
-- client, so the wall is the one clause to add. A finding's image follows its package.
drop policy history_read on rpt.package_history;
create policy history_read on rpt.package_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.content_lines_visible(row_image->'content'));
drop policy history_read on rpt.qa_result_history;
create policy history_read on rpt.qa_result_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.package_visible((row_image->>'package_id')::uuid));
