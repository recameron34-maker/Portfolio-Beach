-- 0025 The position of a pooled commitment, the wall it follows and four labels
-- (docs/03 section 2, docs/05 SEC-5.3, decision 0027 "Credit funds first": D3 and D27).
-- A pooled commitment to an outside fund carries its mark as a position: a core.investment of
-- deal_type.primary_fund on the same vehicle and sponsor fund, valued like every position.
-- position_id names it. One commitment names one position at most and one position is named by
-- one commitment at most (the column is unique); a commitment with no position keeps every rule
-- it had and carries no mark.
-- The guard refuses a link that would not be that position: a client-directed commitment (a
-- client's separate account holds no pooled mark), a position that is not on record, or one of
-- another deal type, vehicle or fund. It runs with the rights of whoever writes, so a position
-- the writer may not see reads as not on record, and it is checked again when the client,
-- vehicle or fund of a commitment that names a position changes.
-- The rule holds from the position's side too: while a commitment names a position, the
-- position keeps the three facts the guard judged (its deal type, its vehicle and its fund), so
-- it cannot be turned into another kind of position, moved to another vehicle or put in another
-- fund behind the commitment. A second trigger, on core.investment, refuses that change; taking
-- the position off the record is refused by the foreign key. A commitment may still give its
-- position up, and then the position is free. That trigger also runs with the rights of the
-- writer: whoever the write policy of core.investment admits is inside the wall of the position
-- and so reads the commitment that names it (the read policy below), and a function that read as
-- its owner would read nothing, every table here being under forced row-level security.
-- The wall: a commitment that names a position is read only by whoever may see that position
-- (pb.can_see_walled; the system actor passes as everywhere, migration 0008). The read policy
-- gains that one clause and loses nothing, so no row read today is read by anyone else or hidden
-- from anyone: the clause tests the column added here. mon.capital_notice and mon.cash_flow rows
-- keyed by a commitment are read through pb.commitment_visible, which runs under this policy,
-- so they follow the wall with no policy of their own changing. Write policies are unchanged.
-- The stand-in company of a fund position (one core.portfolio_company per fund, named as the
-- fund, with the description "Stands for the fund in a fund commitment.") needs no column: a
-- fund position is known by its deal type.
-- Labels: the fund commitment is the main case and the direct loan the second, so four terms
-- are renamed. Codes do not change, so nothing that stores a code moves.
-- The new column is classified by the table default of core.commitment (restricted_mnpi,
-- books_and_records) in packages/db/src/classification.ts. core.commitment_history stores the
-- whole row as an image, so it holds the column with no change of its own.
-- Rollback note: put the four labels back ('Primary fund commitment', 'Private credit',
-- 'Private credit vehicle', 'Par plus accrued (credit)'); recreate read_visible on
-- core.commitment as migration 0006 wrote it; drop the two triggers and their functions, then
-- the column.

alter table core.commitment
  add column position_id uuid unique references core.investment (id);

comment on column core.commitment.position_id is
  'The position that carries the mark of a pooled commitment: a deal_type.primary_fund investment on the same vehicle and sponsor fund. Null on a client-directed commitment and on a commitment with no position.';

create or replace function core.commitment_position_guard() returns trigger
language plpgsql as $$
declare
  pos record;
begin
  if new.position_id is null then
    return new;
  end if;
  if new.client_id is not null then
    raise exception 'a client-directed commitment holds no position: only a pooled commitment carries a mark'
      using errcode = 'P0001';
  end if;
  -- Read with the rights of the writer: a walled position the writer may not see is not found.
  select i.deal_type, i.vehicle_id, i.sponsor_fund_id into pos
  from core.investment i
  where i.id = new.position_id;
  if not found then
    raise exception 'the position of a commitment is not on record'
      using errcode = 'P0001';
  end if;
  if pos.deal_type <> 'deal_type.primary_fund' then
    raise exception 'the position of a commitment must be a fund commitment (deal_type.primary_fund), not %', pos.deal_type
      using errcode = 'P0001';
  end if;
  if pos.vehicle_id <> new.vehicle_id then
    raise exception 'the position of a commitment must be held by the vehicle of the commitment'
      using errcode = 'P0001';
  end if;
  if pos.sponsor_fund_id is distinct from new.sponsor_fund_id then
    raise exception 'the position of a commitment must be in the fund of the commitment'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger commitment_position_guard
  before insert or update of position_id, client_id, vehicle_id, sponsor_fund_id on core.commitment
  for each row execute function core.commitment_position_guard();

create or replace function core.investment_commitment_guard() returns trigger
language plpgsql as $$
begin
  if new.deal_type is not distinct from old.deal_type
    and new.vehicle_id is not distinct from old.vehicle_id
    and new.sponsor_fund_id is not distinct from old.sponsor_fund_id then
    return new;
  end if;
  if exists (select 1 from core.commitment c where c.position_id = old.id) then
    raise exception 'a position a commitment names keeps its deal type, its vehicle and its fund'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger investment_commitment_guard
  before update of deal_type, vehicle_id, sponsor_fund_id on core.investment
  for each row execute function core.investment_commitment_guard();

drop policy read_visible on core.commitment;
create policy read_visible on core.commitment for select to pb_app
  using (pb.is_authenticated()
    and (client_id is null or pb.sees_all_clients() or pb.entitled_client(client_id))
    and (position_id is null or pb.can_see_walled('investment', position_id)));

update core.taxonomy_term set label = 'Fund commitment' where code = 'deal_type.primary_fund';
update core.taxonomy_term set label = 'Direct loan' where code = 'deal_type.private_credit';
update core.taxonomy_term set label = 'Credit vehicle' where code = 'vehicle_type.private_credit';
update core.taxonomy_term set label = 'Par plus accrued (direct loan)' where code = 'valuation_method.par_plus_accrued';
