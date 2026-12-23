-- 0104 Papers read further (issue 86, docs/03 sections 2 and 4, docs/05 SEC-2.1 and SEC-9.2,
-- docs/18 section 3, decision 0041 D41).
-- A notice checked before it is paid: what our record says of it is worked out when it is asked and
-- kept nowhere. Two things have to be on record for it: how many days a fund's agreement gives
-- between a notice and its due date, and who reviewed a notice, when, and why it is right where
-- something about it stood out.
-- A schedule of investments: it says when the fund first put money into each company.
-- No table is made and no policy, function or column that exists is changed: a book saved before
-- this migration takes it after every other, and what it holds reads as before.
-- Rollback note: drop the constraint capital_notice_review_whole and the three columns of
-- mon.capital_notice, then the column of core.sponsor_fund and the one of core.fund_holding. What
-- was recorded in them is lost; the audit trail keeps who reviewed a notice and why, and what a
-- fund first invested when.

----------------------------------------------------------------------------------------------
-- Business days, as an agreement counts them; null until somebody gives them, and then a notice is
-- held against no number.
----------------------------------------------------------------------------------------------
alter table core.sponsor_fund
  add column notice_days integer check (notice_days between 1 and 250);
comment on column core.sponsor_fund.notice_days is 'The business days the fund''s agreement gives between the notice of a call and its due date.';

----------------------------------------------------------------------------------------------
-- The review of a notice: who and when come together, and a reason never without them. All three are
-- emptied when the notice is opened again, since it is reviewed anew. A notice reviewed before this
-- migration keeps them empty: its audit event says who it was.
----------------------------------------------------------------------------------------------
alter table mon.capital_notice
  add column reviewed_by uuid references core.app_user (id),
  add column reviewed_at timestamptz,
  add column review_reason text check (btrim(review_reason) <> ''),
  add constraint capital_notice_review_whole check (
    num_nonnulls(reviewed_by, reviewed_at) in (0, 2)
    and (review_reason is null or reviewed_by is not null));
comment on column mon.capital_notice.reviewed_by is 'Who reviewed the notice; empty again once it is opened again.';
comment on column mon.capital_notice.reviewed_at is 'When it was reviewed.';
comment on column mon.capital_notice.review_reason is 'Why it is right, where something about it stood out when it was reviewed.';

----------------------------------------------------------------------------------------------
-- When the fund first put money into the company, as its report states it: a fact of what the fund
-- holds and of no quarter. A report that gives the month alone is kept by the last day of it.
----------------------------------------------------------------------------------------------
alter table core.fund_holding add column first_invested_on date;
comment on column core.fund_holding.first_invested_on is 'The day the fund first put money into the company; the last day of its month where the report gives the month alone.';
