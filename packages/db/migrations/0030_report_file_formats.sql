-- 0030 A kept file may be a PDF as well as a workbook (docs/04 M12, decision 0031 D29).
-- The weekly report is issued as a workbook and a PDF, both made at the issue and kept in
-- rpt.report_file. The format check of migration 0028 named the workbook alone, the one format
-- a writer existed for then; it now names the two. No column is added, no policy and no guard
-- changes: a PDF is kept, read and never changed exactly as a workbook is (SEC-5.3, SEC-5.5).
-- Rollback note: delete no row; drop the check and add it again with ('xlsx') once no kept file
-- is a PDF.

alter table rpt.report_file drop constraint report_file_format_check;
alter table rpt.report_file
  add constraint report_file_format_check check (format in ('xlsx', 'pdf'));
