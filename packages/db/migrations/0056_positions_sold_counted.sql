-- 0056 A sold position counts among the positions of a client (issue 86; docs/08 sections 2 and 7,
-- docs/05 SEC-5.1 and SEC-5.3, decision 0031 S11, decision 0041 D16).
--
-- A package is generated only by someone who reads every position it is built from (decision 0031
-- S11): pb.client_position_counts compares the caller's own count with the count on record. Both
-- left out a position sold before the quarter, as a package had no line for one. From here a
-- package has a line for it when something was still owed at the start of the quarter or came in
-- during it, and only the record of the position says whether it did. So both count every position
-- of the client's vehicles entered by the date, sold since or not (packagePositionCount,
-- packages/report-engine), and a preparer outside the wall of one sold long ago is refused, as for
-- one still held: they cannot tell whether the package should name it.
-- Nothing else of the function changes: its arguments, its answer, who is answered, its owner and
-- its grants (migration 0044) stay as they are.
-- Rollback note: create the function again as migration 0044 wrote it. Nothing is stored, so
-- nothing is lost; while a package shows what was still owed for a walled sale, rolling back lets a
-- preparer outside that wall generate the next one without it.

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
          where l.client_id = client_position_counts.client)
        and i.entry_date <= client_position_counts.on_date)
  end
$$;
