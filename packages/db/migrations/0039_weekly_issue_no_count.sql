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
-- Rollback note: set positions_on_record not null again, which first needs a count for every
-- issue made since: the system actor's count of the positions held on each one's as-of date,
-- which this migration stopped keeping.

alter table rpt.weekly_issue alter column positions_on_record drop not null;
