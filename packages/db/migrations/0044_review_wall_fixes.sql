-- 0044 The findings of the review of merged work on the walls around a package and a weekly
-- issue, and on the count of a client's positions (issue 67; docs/05 SEC-5.1, SEC-5.3, SEC-5.5;
-- decision 0031, "Amended: D17" and "Amended: S11").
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

-- 2. An override's element in the change log walls a package as its lines do.
-- An override names a position ("realization:INV-0001", migration 0036), and the change log of
-- its package keeps one entry for each override set or withdrawn, with that element. The lines
-- of a content name the position too, so a package with an override was inside the wall of the
-- position: until a later generation no longer held it (the position left the quarter). Then
-- the lines named only positions everyone reads, and the package opened to readers outside the
-- wall with the override still on it: the position's number, the value chosen, the reason, and
-- the QA-OVR-01 finding that names the company. From here the read rule of a package asks the
-- change log as it asks the lines: every entry that names an element names a position the
-- caller reads as the screens read one. An override writes its entry in the transaction that
-- sets or withdraws it and no entry is ever taken out, so rpt.override, its history and the
-- findings follow through pb.package_visible with no policy of their own to change, and no
-- policy reads another table's policy. Row-level security applies the read rule to the new row
-- of an update as well, so nobody writes into a change log an element they do not read.
-- Rollback note: create the policies read_entitled on rpt.package and history_read on
-- rpt.package_history again as migration 0027 wrote them, then drop function
-- pb.change_log_visible(jsonb). While a package keeps an override on a walled position that its
-- lines no longer hold, rolling back opens it to readers outside that wall.

-- True when every entry of a change log that names an element names a position the caller reads
-- (pb.position_readable). An element is a kind, a colon and the number of a position, as
-- rpt.override.element_id is shaped; an entry whose element is anything else is not readable,
-- and neither is a log that is not a list. An entry of a generation run names no element.
create or replace function pb.change_log_visible(change_log jsonb) returns boolean
language sql stable as $$
  select case
    when change_log is null then true
    when jsonb_typeof(change_log) <> 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(change_log) as entry
      where jsonb_typeof(entry) <> 'object'
        or (entry ? 'elementId'
          and not coalesce(
            jsonb_typeof(entry->'elementId') = 'string'
              and pb.position_readable(
                substring(entry->>'elementId' from '^[a-z][a-z_]*:([^[:space:]/]{1,64})$')),
            false)))
  end
$$;

drop policy read_entitled on rpt.package;
create policy read_entitled on rpt.package for select to pb_app
  using (pb.has_role('service')
    or ((pb.sees_all_clients() or pb.entitled_client(client_id))
      and pb.content_lines_visible(content)
      and pb.change_log_visible(change_log)));

-- The history is no wider than the table: a past image holds the change log as it then was.
drop policy history_read on rpt.package_history;
create policy history_read on rpt.package_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.content_lines_visible(row_image->'content')
    and pb.change_log_visible(row_image->'change_log'));

-- 3. Every position or no package: the definer answers yes or no, to the two callers that ask.
-- pb.client_position_counts (migration 0035) gave the number of positions a package of a client
-- holds on a date, walled ones in it, to every role that reads every client and to anyone
-- entitled to the client, and everyone could execute it: the migration granted nothing, and a
-- function is executable by PUBLIC until that is taken away. Only one step asks, the generation
-- of a package, which runs as investor relations entitled to the client or as the system actor
-- (docs/18 section 5), and it needs one thing: whether the positions its own read returned are
-- every position on record. From here the function takes the count of the caller's read and
-- answers that question and nothing else: yes only when that count is the count on record and
-- the caller is on the wall of each of those positions and of its sponsor, as the read of a
-- package asks them (pb.position_readable above), so a caller who reads fewer is told no for
-- every count they give and the count on record cannot be found by trying. It answers null to
-- anyone else, and only the role every request runs as may execute it. A definer that reads no
-- row counts zero and answers no to every preparer of a client that holds a position, as before.
-- The generation is refused unless the answer is yes (apps/api, PackagesService.readBook).
-- The old signature is dropped, not kept beside the new one: nothing may still ask for a number.
-- Rollback note: drop function pb.client_position_counts(uuid, date, integer), then create
-- pb.client_position_counts(uuid, date) again as migration 0035 wrote it. Nothing is stored, so
-- nothing is lost; core.investment and core.lp_commitment stay enabled and not forced either way.

drop function pb.client_position_counts(uuid, date);

create function pb.client_position_counts(client uuid, on_date date, read integer) returns boolean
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
          where l.client_id = client_position_counts.client)
        and i.entry_date <= client_position_counts.on_date
        and (i.exit_date is null
          or i.exit_date > (date_trunc('quarter', client_position_counts.on_date::timestamp)
            - interval '1 day')::date))
  end
$$;

revoke execute on function pb.client_position_counts(uuid, date, integer) from public;
grant execute on function pb.client_position_counts(uuid, date, integer) to pb_app;
