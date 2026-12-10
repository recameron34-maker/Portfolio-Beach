-- 0038 The distribution log (docs/04 M19, docs/18 section 18, decision 0031 D27 and "As built:
-- Group E, S29 and S30"; SEC-2.1, SEC-5.1, SEC-5.2, SEC-5.3, SEC-11.1, SEC-11.4).
-- The product sends nothing: a person records here that a file of a Released package was sent
-- to someone on a day. A record names the package and the file served for it, the one of its
-- current approval (its content hash and approval time are the package's), and keeps the
-- package's version and the file's SHA-256 as the guard reads them from the package and the
-- file, whatever the insert gives. A file is not sent before the day its package was released
-- (in UTC, as the API's clock counts days); that the day is not after the clock's day is judged
-- by the service on its clock (docs/18 section 18). The recipient is a short free-text name,
-- personal data. Investor relations entitled to the client, or operations, record in their own
-- name; a record is read as its package and is never changed or deleted. It has no history
-- table: a record never changes, and the service audits each one with its ids alone.
-- Rollback note: drop table rpt.distribution_log, then function rpt.guard_distribution_log().

create table rpt.distribution_log (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references rpt.package (id),
  file_id uuid not null references rpt.report_file (id),
  -- The package's version and the file's SHA-256, as the guard below reads them.
  version integer not null check (version >= 1),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  -- Who the file was sent to: a short name, never blank.
  recipient text not null check (length(btrim(recipient)) between 1 and 120),
  sent_on date not null,
  note text check (length(btrim(note)) between 1 and 500),
  recorded_by uuid not null references core.app_user (id),
  recorded_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
call pb.add_standard_columns_trigger('rpt.distribution_log');
create index distribution_log_package_idx on rpt.distribution_log (package_id, sent_on);

-- A record names the file its Released package serves, is not sent before the package's release
-- day, and keeps the version and the hash the package and the file hold. A package the recorder
-- does not read is left to the insert policy and the foreign key: whoever may record reads it.
create or replace function rpt.guard_distribution_log() returns trigger
language plpgsql as $$
declare
  package record;
  kept record;
begin
  select p.state, p.version, p.content_hash, p.approved_at, p.released_at into package
    from rpt.package p where p.id = new.package_id;
  if not found then
    return new;
  end if;
  if package.state <> 'Released' then
    raise exception 'a distribution is recorded only for a Released package: package % is %', new.package_id, package.state
      using errcode = 'P0001';
  end if;
  select f.sha256 into kept from rpt.report_file f
    where f.id = new.file_id and f.package_id = new.package_id
      and f.content_hash = package.content_hash and f.locked_at = package.approved_at;
  if not found then
    raise exception 'a distribution names the file its package serves: file % is not the one served for package %', new.file_id, new.package_id
      using errcode = 'P0001';
  end if;
  if new.sent_on < (package.released_at at time zone 'UTC')::date then
    raise exception 'a file is not sent before its package was released: % is before %', new.sent_on, (package.released_at at time zone 'UTC')::date
      using errcode = 'P0001';
  end if;
  new.version := package.version;
  new.file_sha256 := kept.sha256;
  return new;
end $$;
create trigger guard_distribution before insert on rpt.distribution_log
  for each row execute function rpt.guard_distribution_log();
create trigger no_update before update on rpt.distribution_log
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on rpt.distribution_log
  for each row execute function pb.reject_mutation();

-- No update and no delete is granted to anyone.
grant select, insert on rpt.distribution_log to pb_app;

alter table rpt.distribution_log enable row level security;
alter table rpt.distribution_log force row level security;

-- Read as its package and no wider (SEC-5.2, SEC-5.3): whoever reads the package and every
-- position in it.
create policy read_visible on rpt.distribution_log for select to pb_app
  using (pb.package_visible(package_id));
-- Recorded in the recorder's own name, for a package they read, by operations or by investor
-- relations entitled to its client, whatever second role lets them read it (SEC-5.2).
create policy record_distribution on rpt.distribution_log for insert to pb_app
  with check (recorded_by = pb.current_user_id()
    and pb.package_visible(package_id)
    and (pb.has_role('operations')
      or (pb.has_role('investor_relations') and exists (
        select 1 from rpt.package p
        where p.id = distribution_log.package_id and pb.entitled_client(p.client_id)))));
