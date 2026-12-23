-- 0103 What a part sold cost, beside what a statement says of its day (issue 86, docs/03 section 3,
-- docs/08 section 27, decision 0041 D27).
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
