-- 0050 The check log of the connections, and the switch rows the registry names (decision 0028,
-- D7, D9 and D10; specification section 4.2; docs/05 SEC-10.8, SEC-15.4; docs/18 section 16).
--
-- 1. ops.connection_check: one row per check of a connection, append-only. Which connection and
-- implementation, the outcome, a reason from a closed list, how long it took, what started it
-- (a person, the schedule, the start of the API, the canary), who asked when a person did, and
-- for a folder the time of its newest file. No text from the other system is ever stored: there
-- is no free text, no address and no path in the table by construction. The time of the check
-- has no default: the API writes it from its injected clock, so a test or a recording on a fixed
-- clock stamps and ages its checks on the same clock (D9).
--
-- 2. Four switch rows, so that every switch the registry names, or will name, has one:
-- adapter.identity (sign-in), adapter.benchmarks, adapter.ai (the AI endpoint, beside the feature
-- switches ai.*, D7) and adapter.teams (seeded off: Teams is not published until IT does it).
-- The eleven rows already there are not changed. A switch's description is its name only; what
-- stops when it is off is the registry's whenOff line.
--
-- No existing table, policy or role is altered, and no table the accounting import or export
-- depends on is touched.
-- Rollback note: drop table ops.connection_check, and delete the four flag rows by key. Nothing
-- else reads them before the guard of slice S8 and the routes of slice S11 do.

create table ops.connection_check (
  id uuid primary key default gen_random_uuid(),
  connection_key text not null check (connection_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  implementation text not null check (implementation ~ '^[a-z][a-z0-9_]{1,40}$'),
  outcome text not null check (outcome in ('passed', 'failed', 'skipped')),
  reason text not null check (reason in ('ok', 'timeout', 'refused', 'not_found', 'unreachable',
    'misconfigured', 'switched_off', 'not_connected', 'error')),
  latency_ms integer check (latency_ms is null or latency_ms between 0 and 600000),
  trigger text not null check (trigger in ('manual', 'scheduled', 'startup', 'canary')),
  requested_by uuid references core.app_user (id),
  request_id text check (request_id is null or length(request_id) <= 80),
  newest_item_at timestamptz,
  checked_at timestamptz not null,
  -- A check passes exactly when its reason is ok, and is skipped exactly when the connection is
  -- off or has nothing connected; a person asked for it exactly when it is manual.
  constraint connection_check_passed_is_ok check ((outcome = 'passed') = (reason = 'ok')),
  constraint connection_check_skipped_reason check
    ((outcome = 'skipped') = (reason in ('switched_off', 'not_connected'))),
  constraint connection_check_manual_has_person check
    ((trigger = 'manual') = (requested_by is not null))
);
create index connection_check_latest on ops.connection_check (connection_key, checked_at desc);

-- Append-only, like audit.event: no update or delete grant and no policy for either.
grant select, insert on ops.connection_check to pb_app;
alter table ops.connection_check enable row level security;
alter table ops.connection_check force row level security;

create policy connection_check_read on ops.connection_check for select to pb_app
  using (pb.has_any_role(array['platform_admin', 'auditor', 'service']));
-- The system actor records the scheduled, start and canary checks, never one a person asked for.
create policy connection_check_insert_service on ops.connection_check for insert to pb_app
  with check (pb.has_role('service') and trigger <> 'manual');
-- A platform admin records the check they asked for, in their own name and no one else's.
create policy connection_check_insert_manual on ops.connection_check for insert to pb_app
  with check (pb.has_role('platform_admin') and trigger = 'manual'
    and requested_by = pb.current_user_id());

insert into ops.feature_flag (key, enabled, description) values
  ('adapter.identity', true, 'Sign-in'),
  ('adapter.benchmarks', true, 'Benchmark index source'),
  ('adapter.ai', true, 'AI model endpoint'),
  ('adapter.teams', false, 'Portfolio Beach inside Teams');
