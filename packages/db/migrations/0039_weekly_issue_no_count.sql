-- 0039 An issue keeps no count of the positions on record (docs/04 M12, docs/18 section 23,
-- decision 0031, D29 as amended on 2026-12-10; SEC-2.1, SEC-5.3).
-- The count was the system actor's: every position held on the as-of date, walled or not. Shown
-- to a reader outside a wall, beside the count the issue holds, it said that a position they may
-- not read exists. Each reader is now told, when they read an issue, how many of the positions
-- they can read on its as-of date it holds, counted under their own row-level security, so an
-- issue made from this migration keeps no count on record (null). An issue made before keeps its
-- count unchanged: the files of version 1 and 2 of the weekly templates it kept print it, and
-- ops/runbooks/verify_report_files makes them again from it, byte for byte. No answer, page or
-- audit event shows it again. The check that a count is not below the positions held stays for
-- those rows and holds for a row with none. The column takes the table's class (restricted MNPI).
-- The data layer keeps the rule as the API does (SEC-5.1): the role every request runs as
-- (pb_app: a sign-in's and the system actor's alike, packages/db/src/context.ts) cannot keep a
-- count on a new issue. Only the owner of the database, which no request runs as, writes a row
-- with one: a restore of an issue made before this migration, and the test fixtures that stand
-- for such issues.
-- Rollback note: drop trigger no_count_on_record on rpt.weekly_issue and function
-- rpt.refuse_weekly_issue_count(), then set positions_on_record not null again, which first
-- needs a count for every issue made since: the system actor's count of the positions held on
-- each one's as-of date, which this migration stopped keeping.

alter table rpt.weekly_issue alter column positions_on_record drop not null;

create function rpt.refuse_weekly_issue_count() returns trigger
language plpgsql as $$
begin
  if new.positions_on_record is not null and current_user = 'pb_app' then
    raise exception 'a weekly issue keeps no count of the positions on record: the count is of the whole book, and a reader of the issue may not read all of it'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger no_count_on_record before insert on rpt.weekly_issue
  for each row execute function rpt.refuse_weekly_issue_count();
