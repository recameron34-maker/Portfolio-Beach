-- 0032 A reporting package sent back to Draft, with a reason, and the read rule of its kept files
-- (docs/18 section 5, decision 0031 D18 and "As built: Group B"; SEC-2.1, SEC-5.1, SEC-5.2,
-- SEC-9.3, SEC-11.1).
-- A package found wrong at QA passed, In review or Approved returns to Draft with a reason
-- (reportingPackageMachine, command sendBack). The submitter, the reviewer, the approval time
-- and the content hash are cleared, and the history table keeps the row as it stood. The reason
-- goes to the audit trail and to send_backs, a list on the package of each send back (when, who,
-- the state it left and the reason), so the package's page shows it to everyone who reads the
-- package: the audit trail and the history are not theirs to read. It is client data, as the
-- package's other columns are. The change log keeps generation runs only, so a person who sends
-- a package back is never counted among its preparers.
-- A file kept at an approval that was later sent back stays as a record (evidence is not
-- deleted) and is no longer listed or served: a person reads a file of a package only while its
-- content hash and its approval time are the package's. The system actor still reads every kept
-- file, as it reads every package, so a verification of kept files reaches the records too.
-- The files of a weekly issue keep the rule of migration 0029. Who keeps a file is unchanged.
-- Rollback note: delete no row; restore the read_visible policy of migration 0029 on
-- rpt.report_file, drop function pb.package_file_current(uuid, text, timestamptz), then drop
-- the column send_backs of rpt.package once no package was ever sent back.

alter table rpt.package
  add column send_backs jsonb not null default '[]'::jsonb
    check (jsonb_typeof(send_backs) = 'array');

-- True when the file's content hash and approval time are those its package holds now. The
-- package is read under the caller's own policy, so a package not theirs is never current. The
-- arguments are named apart from the package's columns, which an unqualified name would mean.
create or replace function pb.package_file_current(
  file_package_id uuid, file_content_hash text, file_locked_at timestamptz
) returns boolean
language sql stable as $$
  select exists (
    select 1 from rpt.package p
    where p.id = file_package_id
      and p.content_hash = file_content_hash
      and p.approved_at = file_locked_at
  )
$$;

drop policy read_visible on rpt.report_file;
create policy read_visible on rpt.report_file for select to pb_app
  using (case when package_id is not null
    then pb.package_visible(package_id)
      and (pb.has_role('service') or pb.package_file_current(package_id, content_hash, locked_at))
    else pb.weekly_issue_visible(weekly_issue_id) end);
