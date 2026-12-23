-- 0103 What a part sold cost, beside what a statement says of its day, what a vehicle keeps back, and
-- the limits of a vehicle or a client (issue 86, docs/03 sections 2 and 3, docs/05 SEC-5.2, docs/08
-- section 27, decision 0041 D27).
-- No table that exists loses anything, so a book saved before this migration takes it after every other.

----------------------------------------------------------------------------------------------
-- A part sold.
-- mon.position_statement holds what is stated of a position at a date, its cost among it. A part
-- sold on a day is stated the same way: the cost that is left, with the share that went and what it
-- had cost. So what is still at cost has one place, a later schedule restates it as it does every
-- other cost, and nothing here is a second record of a sale: the money is in mon.cash_flow, what is
-- still to come in mon.capital_notice, and the whole of a position is sold by its exit date.
-- The two ids say which payment and which notice are those of the part, where the app recorded them
-- together. One taken from a file has none, and is held against the money of its day. They are
-- checked when the transaction commits, because a statement is written before the money.
-- The guard of the table compares the whole row, so it holds the new columns as they are.
-- Rollback note: drop the constraints position_statement_part_sold and
-- position_statement_sale_records and the four columns. What parts had cost is lost with them; the
-- payments, the notices and the cost that is left stay.
----------------------------------------------------------------------------------------------
alter table mon.position_statement
  add column share_sold numeric(12,8),
  add column cost_sold numeric(20,2),
  add column sale_flow_id uuid references mon.cash_flow (id) deferrable initially deferred,
  add column sale_notice_id uuid references mon.capital_notice (id) deferrable initially deferred,
  -- A part is more than nothing and less than all, and says what it cost and what cost is left.
  add constraint position_statement_part_sold check (
    num_nonnulls(share_sold, cost_sold) = 0
    or (num_nonnulls(share_sold, cost_sold, cost) = 3
      and share_sold > 0 and share_sold < 1 and cost_sold >= 0)),
  add constraint position_statement_sale_records check (
    share_sold is not null or (sale_flow_id is null and sale_notice_id is null));
comment on column mon.position_statement.share_sold is
  'On the day a part was sold: the share that went of what was held just before.';
comment on column mon.position_statement.cost_sold is
  'What the part sold had cost. The cost of the row is what is left.';
comment on column mon.position_statement.sale_flow_id is
  'The payment the sale of the part brought, where the two were recorded together.';
comment on column mon.position_statement.sale_notice_id is
  'The notice of what was still to come for the part when its sale was recorded.';

----------------------------------------------------------------------------------------------
-- mon.vehicle_reserve: what a vehicle keeps back and does not invest, from a day on (docs/08 rule
-- 27.4). The one in force on a day is the last one dated on or before it. A reserve is a decision, so
-- it says what it is for. One of zero says that nothing is kept back any more; a vehicle nobody
-- recorded one for has no row, and its page says so.
-- Rollback note: drop mon.vehicle_reserve_history and mon.vehicle_reserve. What was kept back, and
-- why, is lost.
----------------------------------------------------------------------------------------------
create table mon.vehicle_reserve (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references core.vehicle (id),
  as_of date not null,
  amount numeric(20,2) not null check (amount >= 0),
  currency char(3) not null default 'USD',
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'record_status.draft' references core.taxonomy_term (code) check (status like 'record_status.%'),
  source_document_id uuid, source_page integer, source_locator text, extraction_run_id uuid, prompt_version text, model_id text,
  approved_by uuid references core.app_user (id), approved_at timestamptz, approval_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
-- One in force for a vehicle and a day. A new one supersedes it, and it stays readable.
create unique index vehicle_reserve_one_approved on mon.vehicle_reserve (vehicle_id, as_of)
  where status = 'record_status.approved';

comment on table mon.vehicle_reserve is
  'What a vehicle keeps back and does not invest, from a day until the next one is recorded, with the reason. A changed one supersedes the earlier row, which stays readable.';

-- Kept as every stated figure is, under the guard of mon.position_statement (migration 0055).
create trigger vehicle_reserve_guard before update on mon.vehicle_reserve
  for each row execute function mon.guard_position_statement();
create trigger vehicle_reserve_no_delete before delete on mon.vehicle_reserve
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('mon.vehicle_reserve');
call audit.add_history('mon.vehicle_reserve');

-- Read by whoever reads every client, and by nobody else: beside what a vehicle holds it says how
-- much its clients still have in it (SEC-5.2). Written by whoever writes a commitment.
grant select, insert, update on mon.vehicle_reserve to pb_app;
alter table mon.vehicle_reserve enable row level security;
alter table mon.vehicle_reserve force row level security;
create policy read_visible on mon.vehicle_reserve for select to pb_app
  using ((select pb.has_role('service')) or (select pb.sees_all_clients()));
call pb.add_write_policies('mon.vehicle_reserve', array['operations', 'service']);
-- Its history is read by operations, approvers and the auditor, and each of them reads every client:
-- it is no wider than the table.

----------------------------------------------------------------------------------------------
-- mon.exposure_limit: at most a share of what was committed in one company, one sponsor, one sector,
-- one region or one fund (docs/08 rule 27.5), for a vehicle or for a client, from a day on. The one
-- in force on a day is the last one dated on or before it. The document that says so and its page
-- stand beside it. One of 100% says that a limit no longer holds; a vehicle or a client nobody
-- recorded one for has no row, and its page says so: none is assumed.
-- Rollback note: drop mon.exposure_limit_history and mon.exposure_limit, and delete the terms of
-- limit_measure. The limits, and where each is written, are lost.
----------------------------------------------------------------------------------------------
insert into core.taxonomy_term (domain, code, label, sort_order, plain_words) values
  ('limit_measure', 'limit_measure.company', 'One company', 1, 'What is invested in one company, and what is still to be paid for it.'),
  ('limit_measure', 'limit_measure.sponsor', 'One sponsor', 2, 'What is invested in companies with one sponsor, and what is committed to its funds.'),
  ('limit_measure', 'limit_measure.sector', 'One sector', 3, 'What is invested in companies of one sector. A fund has no sector of its own, so it does not count.'),
  ('limit_measure', 'limit_measure.region', 'One region', 4, 'What is invested in companies of one region. A fund has no region of its own, so it does not count.'),
  ('limit_measure', 'limit_measure.fund', 'One fund', 5, 'What is committed to one fund of a sponsor.');

create table mon.exposure_limit (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references core.vehicle (id),
  client_id uuid references core.client (id),
  measure text not null references core.taxonomy_term (code) check (measure like 'limit_measure.%'),
  as_of date not null,
  share numeric(12,8) not null check (share > 0 and share <= 1),
  -- As the document is called and as its page is written ("24", "Section 4.2").
  document text check (btrim(document) <> ''),
  page text check (btrim(page) <> ''),
  note text check (btrim(note) <> ''),
  status text not null default 'record_status.draft' references core.taxonomy_term (code) check (status like 'record_status.%'),
  source_document_id uuid, source_page integer, source_locator text, extraction_run_id uuid, prompt_version text, model_id text,
  approved_by uuid references core.app_user (id), approved_at timestamptz, approval_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint exposure_limit_of_one check (num_nonnulls(vehicle_id, client_id) = 1)
);
-- One in force for whose it is, what it is on and a day. A new one supersedes it, and it stays readable.
create unique index exposure_limit_one_of_vehicle on mon.exposure_limit (vehicle_id, measure, as_of)
  where vehicle_id is not null and status = 'record_status.approved';
create unique index exposure_limit_one_of_client on mon.exposure_limit (client_id, measure, as_of)
  where client_id is not null and status = 'record_status.approved';

comment on table mon.exposure_limit is
  'At most this share of what was committed in one company, sponsor, sector, region or fund, for a vehicle or a client, from a day until the next one is recorded. A changed one supersedes the earlier row, which stays readable.';
comment on column mon.exposure_limit.share is
  'Of what the clients of the vehicle committed, or of what the client committed to our vehicles. 1 says that the limit no longer holds.';

create trigger exposure_limit_guard before update on mon.exposure_limit
  for each row execute function mon.guard_position_statement();
create trigger exposure_limit_no_delete before delete on mon.exposure_limit
  for each row execute function pb.reject_mutation();
call pb.add_standard_columns_trigger('mon.exposure_limit');
call audit.add_history('mon.exposure_limit');

-- One of a vehicle is read as its reserve is; one of a client by whoever may read that client, as
-- core.lp_commitment is (SEC-5.2). Written by whoever writes a commitment.
grant select, insert, update on mon.exposure_limit to pb_app;
alter table mon.exposure_limit enable row level security;
alter table mon.exposure_limit force row level security;
create policy read_visible on mon.exposure_limit for select to pb_app
  using ((select pb.has_role('service')) or (select pb.sees_all_clients())
    or (client_id is not null and pb.entitled_client(client_id)));
call pb.add_write_policies('mon.exposure_limit', array['operations', 'service']);
