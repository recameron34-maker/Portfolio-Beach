-- 0028 The kept file of an approved reporting package (docs/04 M14, docs/18 section 18, decision
-- 0031 D10 and D11; SEC-2.1, SEC-5.1, SEC-5.2, SEC-5.3, SEC-5.5, SEC-9.3).
-- A file is made once, by the system step of an approval, in the approval's own transaction, and
-- kept here with its bytes: what was approved is what a reader is later served, whatever the
-- writer's code is on that day. A row belongs to one approval (the package's content hash and
-- approval time at that moment), is never changed or deleted, and is read by whoever reads its
-- package and every position in it (pb.package_visible, which carries entitlement and, since
-- migration 0027, walls). It has no history table: a history row would copy the bytes as JSON,
-- and a row that cannot change has no history.
-- Rollback note: drop table rpt.report_file, then function rpt.guard_report_file().

create table rpt.report_file (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references rpt.package (id),
  -- The template the file was made from (config/report_templates.json): its code and version.
  code text not null check (code ~ '^[a-z][a-z0-9_]*$'),
  template_version integer not null check (template_version >= 1),
  format text not null check (format in ('xlsx')),
  -- The name a download is saved under: the period, the basis and the version, no client name.
  file_name text not null check (file_name ~ '^[a-z0-9][a-z0-9.-]*$'),
  media_type text not null check (length(btrim(media_type)) > 0),
  byte_size integer not null check (byte_size > 0),
  -- SHA-256 of the bytes, hex: the guard below compares it with the bytes themselves.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- The package's content hash the file was made from (SEC-9.3).
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  bytes bytea not null,
  -- The approval time of the package the file was made at: a file belongs to one approval.
  locked_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (package_id, code, locked_at),
  check (byte_size = octet_length(bytes))
);
call pb.add_standard_columns_trigger('rpt.report_file');

-- A file is kept only at the approval of its package: the package is Approved, and its content
-- hash and approval time are the row's. The hash on the row is that of the row's own bytes.
-- A package the writer does not read is left to the insert policy and the foreign key: the
-- system actor, the only writer, reads every package, so for it "not found" is no package.
create or replace function rpt.guard_report_file() returns trigger
language plpgsql as $$
declare
  package record;
begin
  select p.state, p.content_hash, p.approved_at into package
    from rpt.package p where p.id = new.package_id;
  if found and (package.state <> 'Approved'
      or package.content_hash is distinct from new.content_hash
      or package.approved_at is distinct from new.locked_at) then
    raise exception 'a report file is kept only at the approval of its package: package % is not Approved with this content hash and approval time', new.package_id
      using errcode = 'P0001';
  end if;
  if encode(sha256(new.bytes), 'hex') <> new.sha256 then
    raise exception 'a report file records the SHA-256 of its bytes: the hash given is not theirs'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_file before insert on rpt.report_file
  for each row execute function rpt.guard_report_file();
create trigger no_update before update on rpt.report_file
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on rpt.report_file
  for each row execute function pb.reject_mutation();

-- No update and no delete is granted to anyone.
grant select, insert on rpt.report_file to pb_app;

alter table rpt.report_file enable row level security;
alter table rpt.report_file force row level security;

-- Read as its package and no wider (SEC-5.2, SEC-5.3, SEC-5.5: export follows screen access).
create policy read_visible on rpt.report_file for select to pb_app
  using (pb.package_visible(package_id));
-- Written by the system step alone (docs/18 section 18): no person writes a file.
create policy keep_file on rpt.report_file for insert to pb_app
  with check (pb.has_role('service') and pb.package_visible(package_id));
