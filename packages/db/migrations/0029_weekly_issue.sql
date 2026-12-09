-- The weekly issue (docs/04 M12, docs/18 sections 18 and 23, decision 0031 D29; SEC-2.1,
-- SEC-5.1, SEC-5.3, SEC-5.5, SEC-9.3).
-- The weekly report is each reader's own live page. An issue freezes it as its issuer read it:
-- the content, its hash, how many positions it holds of how many are on record, who issued it
-- and when. A row is never changed or deleted; a second issue of a date is a new version. It
-- is read by whoever reads every position its content lists (pb.content_lines_visible, the wall
-- of migration 0027) and every commitment a notice in it is read through
-- (pb.content_commitments_visible: a separate account follows its client, SEC-5.2, SEC-5.4),
-- whatever their role: the live page stays each reader's own. Its files are
-- kept in rpt.report_file beside a package's (one table keeps every made file), by the system
-- step alone. It has no history table: a row that cannot change has no history.
-- Rollback note: drop the issue branch of rpt.guard_report_file and of the two policies of
-- rpt.report_file as migration 0028 wrote them, drop index rpt.report_file_issue_code, the
-- check report_file_one_owner and the column weekly_issue_id, set package_id not null again,
-- then drop table rpt.weekly_issue and functions rpt.guard_weekly_issue(),
-- pb.weekly_issue_visible(uuid) and pb.content_commitments_visible(jsonb).

create table rpt.weekly_issue (
  id uuid primary key default gen_random_uuid(),
  -- The date the report was read as of, and the quarter end its figures report for.
  as_of date not null,
  period_end date not null,
  version integer not null check (version >= 1),
  -- The report as its issuer read it, with every position it names under "lines".
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  -- SHA-256 of the content's canonical JSON, hex (SEC-9.3).
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  -- The positions the issue holds, of those held on the as-of date on record.
  positions_held integer not null check (positions_held >= 0),
  positions_on_record integer not null,
  issued_by uuid not null references core.app_user (id),
  issued_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (as_of, version),
  check (period_end <= as_of),
  check (positions_on_record >= positions_held)
);
call pb.add_standard_columns_trigger('rpt.weekly_issue');

-- An issue is the report of its own dates, and says how many positions it holds: the lines of
-- its content held on the as-of date (a line a capital notice names beside them is not held).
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
  return new;
end $$;
create trigger guard_issue before insert on rpt.weekly_issue
  for each row execute function rpt.guard_weekly_issue();
create trigger no_update before update on rpt.weekly_issue
  for each row execute function pb.reject_mutation();
create trigger no_delete before delete on rpt.weekly_issue
  for each row execute function pb.reject_mutation();

-- No update and no delete is granted to anyone.
grant select, insert on rpt.weekly_issue to pb_app;

alter table rpt.weekly_issue enable row level security;
alter table rpt.weekly_issue force row level security;

-- True when every commitment a content lists is one the caller reads. The clause runs under
-- the caller's own row-level security on core.commitment, so client entitlement and the wall on
-- a commitment's position apply once, in one place, as pb.content_lines_visible does for lines.
-- Anything else fails closed: no list, a list that is not one, an id that is no commitment.
create or replace function pb.content_commitments_visible(content jsonb) returns boolean
language sql stable as $$
  select case
    when content is null or jsonb_typeof(content->'commitments') is distinct from 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(content->'commitments') as named
      where not exists (
        select 1 from core.commitment c where c.id::text = named #>> '{}'))
  end
$$;

-- Read by whoever reads every position in it (SEC-5.3) and every commitment a notice in it is
-- read through (SEC-5.2, SEC-5.4), signed in under any role. The system actor, which keeps the
-- files and numbers the versions, reads every issue: it reads walled positions (migration
-- 0008) and holds no client entitlement, as it reads every package (migration 0027).
create policy read_lines on rpt.weekly_issue for select to pb_app
  using (pb.current_user_id() is not null and pb.content_lines_visible(content)
    and (pb.has_role('service') or pb.content_commitments_visible(content)));
-- Issued by operations, in the issuer's own name, holding only what the issuer reads.
create policy issue_report on rpt.weekly_issue for insert to pb_app
  with check (pb.has_role('operations') and issued_by = pb.current_user_id()
    and pb.content_lines_visible(content) and pb.content_commitments_visible(content));

create or replace function pb.weekly_issue_visible(issue_id uuid) returns boolean
language sql stable as $$
  select exists (select 1 from rpt.weekly_issue w where w.id = issue_id)
$$;

-- A kept file belongs to an approved package or to a weekly issue, never to both.
alter table rpt.report_file alter column package_id drop not null;
alter table rpt.report_file add column weekly_issue_id uuid references rpt.weekly_issue (id);
alter table rpt.report_file add constraint report_file_one_owner
  check (num_nonnulls(package_id, weekly_issue_id) = 1);
-- An issue is issued once, so it keeps one file of a template.
create unique index report_file_issue_code on rpt.report_file (weekly_issue_id, code)
  where weekly_issue_id is not null;

-- A file of a package is kept only at its approval (migration 0028); a file of an issue only
-- for the content hash and the issue time of its issue. The hash on the row is that of the
-- row's own bytes. A package or an issue the writer does not read is left to the insert policy
-- and the foreign key: the system actor, the only writer, reads every one of them.
create or replace function rpt.guard_report_file() returns trigger
language plpgsql as $$
declare
  package record;
  issue record;
begin
  if new.package_id is not null then
    select p.state, p.content_hash, p.approved_at into package
      from rpt.package p where p.id = new.package_id;
    if found and (package.state <> 'Approved'
        or package.content_hash is distinct from new.content_hash
        or package.approved_at is distinct from new.locked_at) then
      raise exception 'a report file is kept only at the approval of its package: package % is not Approved with this content hash and approval time', new.package_id
        using errcode = 'P0001';
    end if;
  end if;
  if new.weekly_issue_id is not null then
    select w.content_hash, w.issued_at into issue
      from rpt.weekly_issue w where w.id = new.weekly_issue_id;
    if found and (issue.content_hash is distinct from new.content_hash
        or issue.issued_at is distinct from new.locked_at) then
      raise exception 'a report file is kept only at the issue of its weekly report: issue % does not hold this content hash and issue time', new.weekly_issue_id
        using errcode = 'P0001';
    end if;
  end if;
  if encode(sha256(new.bytes), 'hex') <> new.sha256 then
    raise exception 'a report file records the SHA-256 of its bytes: the hash given is not theirs'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Read as its package or its issue and no wider; written by the system step alone.
drop policy read_visible on rpt.report_file;
create policy read_visible on rpt.report_file for select to pb_app
  using (case when package_id is not null then pb.package_visible(package_id)
    else pb.weekly_issue_visible(weekly_issue_id) end);
drop policy keep_file on rpt.report_file;
create policy keep_file on rpt.report_file for insert to pb_app
  with check (pb.has_role('service')
    and case when package_id is not null then pb.package_visible(package_id)
      else pb.weekly_issue_visible(weekly_issue_id) end);
