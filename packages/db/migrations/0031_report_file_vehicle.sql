-- 0031 A kept file may be a Word document or a deck, and may be for one vehicle of its package
-- (docs/04 M14, docs/11 F6, decision 0031 D22 and "As built: S21"; SEC-2.1, SEC-5.3, SEC-5.5).
-- An approved client package keeps, beside its workbook, one Word document for each vehicle of
-- its content, and later a summary deck. The format check of migrations 0028 and 0030 named the
-- two formats a writer existed for then; it now names the four. A file of one vehicle records
-- which: vehicle_ref, the vehicle's place among the vehicles of the content the file was made
-- from, counted from 1 in the order the content's lines first name each. The content hash on
-- the row fixes that content, so the place fixes the vehicle. It is a place and never a name:
-- a vehicle held for one client alone may be named after that client, and the row, the route
-- and the file name stay free of it. A file of the whole package names none, and so does a file
-- of a weekly issue. A package now keeps one file of a code, a vehicle and an approval, with
-- "no vehicle" as one value. No policy and no guard changes: a document is kept, read and never
-- changed exactly as a workbook is.
-- Rollback note: delete no row; drop index rpt.report_file_package_code_vehicle, the checks
-- report_file_vehicle_ref_check and report_file_issue_no_vehicle and the column vehicle_ref
-- once no kept file names a vehicle; add unique (package_id, code, locked_at) again; drop the
-- format check and add it again with ('xlsx', 'pdf') once no kept file is a document or a deck.

alter table rpt.report_file drop constraint report_file_format_check;
alter table rpt.report_file
  add constraint report_file_format_check check (format in ('xlsx', 'pdf', 'docx', 'pptx'));

alter table rpt.report_file add column vehicle_ref text;
alter table rpt.report_file
  add constraint report_file_vehicle_ref_check check (vehicle_ref ~ '^[1-9][0-9]*$');
-- A file per vehicle is a file of a package: an issue is of the whole portfolio.
alter table rpt.report_file
  add constraint report_file_issue_no_vehicle
  check (weekly_issue_id is null or vehicle_ref is null);

-- One file of a code, a vehicle and an approval for a package; a file of the whole package
-- (no vehicle) once. A file of an issue keeps its own rule (report_file_issue_code).
alter table rpt.report_file drop constraint report_file_package_id_code_locked_at_key;
create unique index report_file_package_code_vehicle
  on rpt.report_file (package_id, code, vehicle_ref, locked_at) nulls not distinct
  where package_id is not null;
