-- 0104 Papers read further (issue 86, docs/03 sections 2, 4 and 5, docs/05 SEC-2.1, SEC-5.3 and
-- SEC-9.2, docs/18 sections 3 and 29, decision 0041 D41).
-- A notice checked before it is paid: what our record says of it is worked out when it is asked and
-- kept nowhere. Two things have to be on record for it: how many days a fund's agreement gives
-- between a notice and its due date, and who reviewed a notice, when, and why it is right where
-- something about it stood out.
-- A schedule of investments: it says when the fund first put money into each company.
-- The labels of a manager: what one manager's papers call a figure, so that it is read by its label
-- next time. This is the one new table.
-- No policy, function or column that exists is changed: a book saved before this migration takes it
-- after every other, and what it holds reads as before.
-- Rollback note: drop table doc.remembered_label (its policies and grants go with it), then the
-- constraint capital_notice_review_whole and the three columns of mon.capital_notice, then the
-- column of core.sponsor_fund and the one of core.fund_holding. What was recorded in them is lost:
-- papers are read as before by the lists alone, and the audit trail keeps who reviewed a notice and
-- why, what a fund first invested when, and who put which label in use.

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

----------------------------------------------------------------------------------------------
-- doc.remembered_label: what the papers of one manager call a figure, by the words the lists have
-- for the same line (packages/statements/src/remembered.ts). A person pointed at the figure on a
-- paper, and its label there is remembered for the next one. It is a rule of reading and never a
-- figure: every figure read by it is approved by a person like any other.
-- "label" is what the page prints; "label_words" is what it is found by, without days, amounts and
-- punctuation. It waits until an approver puts it in use, and can be switched off by whoever adds
-- papers. "trial" is what came of trying it on the papers of the manager that are on record: how
-- many it reads right, how many it leaves as they were, and on which it would give a figure more. It
-- names a paper by its id and says no figure, because a paper may stand behind a wall. A label that
-- would have read another figure than the approved one is refused and never stands here.
----------------------------------------------------------------------------------------------
create table doc.remembered_label (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references core.sponsor (id),
  paper_kind text not null check (paper_kind in
    ('capital_account', 'capital_call', 'distribution', 'company_report', 'fund_report')),
  label text not null check (label = btrim(label) and char_length(label) between 1 and 200),
  label_words text not null check (label_words = btrim(label_words) and label_words <> ''),
  reads_as text not null check (btrim(reads_as) <> ''),
  -- The field it gives, by the key it has in the book (packages/validation/src/book/kinds.ts).
  field text not null check (btrim(field) <> ''),
  -- The paper it was pointed at on, and its page. A paper that is taken out takes neither with it.
  document_id uuid references doc.document (id) on delete set null,
  page integer check (page > 0),
  state text not null default 'proposed' check (state in ('proposed', 'in_use', 'off')),
  trial jsonb not null check (jsonb_typeof(trial) = 'object'),
  proposed_by uuid not null references core.app_user (id),
  proposed_at timestamptz not null,
  -- Who last put it in use, turned it down or switched it off, and when.
  decided_by uuid references core.app_user (id),
  decided_at timestamptz,
  decision_reason text check (btrim(decision_reason) <> ''),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  constraint remembered_label_decided check (
    num_nonnulls(decided_by, decided_at) = case when state = 'proposed' then 0 else 2 end)
);
-- The same words read one way at a time; one that is off leaves them to another.
create unique index remembered_label_live_key
  on doc.remembered_label (sponsor_id, paper_kind, label_words) where state <> 'off';
create index remembered_label_document_idx on doc.remembered_label (document_id);
call pb.add_standard_columns_trigger('doc.remembered_label');
call audit.add_history('doc.remembered_label');
comment on table doc.remembered_label is
  'What the papers of a manager call a figure, by the words the reader has for it: proposed by whoever pointed at the figure, in use once an approver agrees.';

-- Read by whoever reads the manager, proposed by whoever adds papers in their own name, put in use
-- by an approver alone. What it reads, for whom and where it was seen never change (column grant):
-- another label is another row. No row is deleted.
grant select, insert on doc.remembered_label to pb_app;
grant update (state, trial, decided_by, decided_at, decision_reason) on doc.remembered_label to pb_app;
alter table doc.remembered_label enable row level security;
alter table doc.remembered_label force row level security;
create policy read_visible on doc.remembered_label for select to pb_app
  using ((select pb.is_authenticated())
    and ((select pb.sees_all_walled('sponsor')) or pb.can_see_walled('sponsor', sponsor_id)));
create policy propose_own on doc.remembered_label for insert to pb_app
  with check (pb.has_any_role(array['operations', 'deal_team']) and state = 'proposed'
    and proposed_by = pb.current_user_id() and pb.can_see_walled('sponsor', sponsor_id));
create policy decide_own on doc.remembered_label for update to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver'])
    and pb.can_see_walled('sponsor', sponsor_id))
  with check (decided_by = pb.current_user_id()
    and (state = 'off' or (state = 'in_use' and pb.has_role('approver'))));

drop policy history_read on doc.remembered_label_history;
create policy history_read on doc.remembered_label_history for select to pb_app
  using ((select pb.has_any_role(array['operations', 'approver', 'auditor']))
    and ((select pb.sees_all_walled('sponsor'))
      or pb.can_see_walled('sponsor', (row_image->>'sponsor_id')::uuid)));
