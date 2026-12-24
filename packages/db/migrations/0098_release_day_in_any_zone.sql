-- 0098 The day a package was released, wherever its people are (issue 86, docs/18 section 18,
-- decision 0041 D47).
-- The guard of the distribution log refuses a file sent before the day its package was released,
-- and it counted that day in UTC. At eight in the evening in Chicago that is already tomorrow, so
-- a file sent the same evening was refused. The API knows the zone the portal is set to and judges
-- the day by it, in a sentence that names both days. The database does not know it, so it refuses
-- what is wrong in every zone: a day before the release day twelve hours behind UTC, which is as
-- far behind as a zone goes. Its name in the zone database has the sign the other way round.
-- The function of migration 0038 with that one check changed; its trigger stays as it is.
-- Rollback note: create or replace the function from migration 0038.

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
  if new.sent_on < (package.released_at at time zone 'Etc/GMT+12')::date then
    raise exception 'a file is not sent before its package was released: % is before %', new.sent_on, (package.released_at at time zone 'Etc/GMT+12')::date
      using errcode = 'P0001';
  end if;
  new.version := package.version;
  new.file_sha256 := kept.sha256;
  return new;
end $$;
