-- 0035 Every position or no package: the count of a client's positions on a date (docs/18
-- section 5, decision 0031 "As built: S11 and S26"; SEC-5.1, SEC-5.3).
-- A package of a client holds every position of the vehicles the client is committed to that is
-- held in its quarter. A preparer outside a deal wall reads fewer of them, and the package was
-- built from what the preparer read, so it could leave a position out without anyone knowing.
-- pb.client_position_counts gives the number a package of the client holds on a date, counted
-- as the book is (walled positions too), and the generate step compares it with the positions
-- the preparer's own read returned, both in one snapshot: unless they are equal, the package is
-- not generated.
-- It is the selection rule of the package snapshot (packages/report-engine, buildPackageSnapshot
-- after snapshotRequestOf): a position of a vehicle the client is committed to, entered on or
-- before the date, and not exited on or before the end of the quarter before it.
-- It answers a caller entitled to the client as a package's own read policy decides it (the
-- system actor, a role that sees every client, or an entitlement to the client) and null to
-- anyone else. It returns one number: never a row, a name, a figure or which positions are
-- walled. Security definer with the pinned search path, as pb.can_see_walled and
-- pb.user_inside_wall are; execute is granted as for every pb function, by default.
-- The function's owner, the migration role, reads core.investment and core.lp_commitment. With
-- row-level security forced on them that owner, neither a superuser nor bypassrls outside the
-- test harness, would be bound by policies written for pb_app only, read no row and answer zero,
-- and the control would refuse every preparer of a client that holds a position. Enabled, not
-- forced, as for the wall tables (migration 0009): pb_app stays bound by every policy on both
-- tables.
-- Rollback note: drop function pb.client_position_counts(uuid, date); then force row-level
-- security on core.investment and core.lp_commitment again. Nothing is stored, so nothing is
-- lost.

alter table core.investment no force row level security;
alter table core.lp_commitment no force row level security;

create or replace function pb.client_position_counts(client uuid, on_date date) returns integer
language sql stable security definer set search_path = pg_catalog, public as $$
  select case
    when pb.has_role('service') or pb.sees_all_clients()
      or pb.entitled_client(client_position_counts.client) then (
      select count(*)::integer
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
