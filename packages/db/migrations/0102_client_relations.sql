-- 0102 What investor relations keeps about its clients (docs/03 section 3, docs/05 SEC-2.1, SEC-5.2
-- and SEC-13.1, decision 0041 D40).
-- Three tables are added: rel.client_person, who we deal with at a client; rel.client_record, what
-- was said, asked, promised and agreed with one, and the dates to keep in mind; and
-- rel.client_answer, the answers the firm gives again and again. core.client gets the facts of a
-- client beside its name. Every new column can be empty, so a client on record stays as it is. The
-- lists they take their words from come with them. No other table, rule or grant changes.
-- Rollback note: drop rel.client_answer, rel.client_record and rel.client_person with their
-- histories (what they hold is lost), drop the columns this file adds to core.client, and delete the
-- terms of the domains below from core.taxonomy_term.

insert into core.taxonomy_term (domain, code, label, sort_order) values
  ('client_status', 'client_status.client', 'Client', 1),
  ('client_status', 'client_status.prospect', 'Prospect', 2),
  ('client_status', 'client_status.former_client', 'Former client', 3),
  ('investor_type', 'investor_type.public_pension_plan', 'Public pension plan', 1),
  ('investor_type', 'investor_type.corporate_pension_plan', 'Corporate pension plan', 2),
  ('investor_type', 'investor_type.insurance_company', 'Insurance company', 3),
  ('investor_type', 'investor_type.endowment', 'Endowment', 4),
  ('investor_type', 'investor_type.foundation', 'Foundation', 5),
  ('investor_type', 'investor_type.sovereign_wealth_fund', 'Sovereign wealth fund', 6),
  ('investor_type', 'investor_type.fund_of_funds', 'Fund of funds', 7),
  ('investor_type', 'investor_type.family_office', 'Family office', 8),
  ('investor_type', 'investor_type.wealth_manager', 'Wealth manager', 9),
  ('investor_type', 'investor_type.bank', 'Bank', 10),
  ('investor_type', 'investor_type.other', 'Other', 11),
  ('client_person_role', 'client_person_role.decision_maker', 'Decision maker', 1),
  ('client_person_role', 'client_person_role.main_contact', 'Main contact', 2),
  ('client_person_role', 'client_person_role.investment_team', 'Investment team', 3),
  ('client_person_role', 'client_person_role.reporting_and_operations', 'Reporting and operations', 4),
  ('client_person_role', 'client_person_role.legal', 'Legal', 5),
  ('client_person_role', 'client_person_role.consultant', 'Consultant', 6),
  ('client_person_role', 'client_person_role.other', 'Other', 7),
  ('client_prefers', 'client_prefers.email', 'Email', 1),
  ('client_prefers', 'client_prefers.phone', 'Phone', 2),
  ('client_prefers', 'client_prefers.video_call', 'Video call', 3),
  ('client_prefers', 'client_prefers.in_person', 'In person', 4),
  ('client_contact_kind', 'client_contact_kind.meeting', 'Meeting', 1),
  ('client_contact_kind', 'client_contact_kind.call', 'Call', 2),
  ('client_contact_kind', 'client_contact_kind.video_call', 'Video call', 3),
  ('client_contact_kind', 'client_contact_kind.event', 'Event', 4),
  ('client_contact_kind', 'client_contact_kind.mail', 'Mail', 5),
  ('client_request_kind', 'client_request_kind.questionnaire', 'Questionnaire', 1),
  ('client_request_kind', 'client_request_kind.figures', 'Figures', 2),
  ('client_request_kind', 'client_request_kind.document', 'Document', 3),
  ('client_request_kind', 'client_request_kind.audit_or_tax', 'Audit or tax', 4),
  ('client_request_kind', 'client_request_kind.meeting', 'Meeting', 5),
  ('client_request_kind', 'client_request_kind.change_of_details', 'Change of details', 6),
  ('client_request_kind', 'client_request_kind.other', 'Other', 7),
  ('client_request_status', 'client_request_status.open', 'Open', 1),
  ('client_request_status', 'client_request_status.answered', 'Answered', 2),
  ('client_request_status', 'client_request_status.withdrawn', 'Withdrawn', 3),
  ('client_report_kind', 'client_report_kind.quarterly_report', 'Quarterly report', 1),
  ('client_report_kind', 'client_report_kind.capital_account_statement', 'Capital account statement', 2),
  ('client_report_kind', 'client_report_kind.audited_annual_accounts', 'Audited annual accounts', 3),
  ('client_report_kind', 'client_report_kind.fee_and_expense_template', 'Fee and expense template', 4),
  ('client_report_kind', 'client_report_kind.valuation_estimate', 'Valuation estimate', 5),
  ('client_report_kind', 'client_report_kind.esg_report', 'ESG report', 6),
  ('client_report_kind', 'client_report_kind.tax_documents', 'Tax documents', 7),
  ('client_report_kind', 'client_report_kind.their_own_template', 'Their own template', 8),
  ('client_report_kind', 'client_report_kind.other', 'Other', 9),
  ('client_how_often', 'client_how_often.monthly', 'Monthly', 1),
  ('client_how_often', 'client_how_often.quarterly', 'Quarterly', 2),
  ('client_how_often', 'client_how_often.twice_a_year', 'Twice a year', 3),
  ('client_how_often', 'client_how_often.yearly', 'Yearly', 4),
  ('client_how_often', 'client_how_often.on_request', 'On request', 5),
  ('client_report_form', 'client_report_form.pdf', 'PDF', 1),
  ('client_report_form', 'client_report_form.excel', 'Excel', 2),
  ('client_report_form', 'client_report_form.word', 'Word', 3),
  ('client_report_form', 'client_report_form.online_portal', 'Online portal', 4),
  ('client_fees_basis', 'client_fees_basis.before_fees', 'Before fees', 1),
  ('client_fees_basis', 'client_fees_basis.after_fees', 'After fees', 2),
  ('client_fees_basis', 'client_fees_basis.both', 'Both', 3),
  ('client_term_topic', 'client_term_topic.fees', 'Fees', 1),
  ('client_term_topic', 'client_term_topic.most_favored_nation', 'Most favored nation', 2),
  ('client_term_topic', 'client_term_topic.reporting', 'Reporting', 3),
  ('client_term_topic', 'client_term_topic.co_investment', 'Co-investment', 4),
  ('client_term_topic', 'client_term_topic.advisory_committee_seat', 'Advisory committee seat', 5),
  ('client_term_topic', 'client_term_topic.excluded_investments', 'Excluded investments', 6),
  ('client_term_topic', 'client_term_topic.transfer', 'Transfer', 7),
  ('client_term_topic', 'client_term_topic.withdrawal', 'Withdrawal', 8),
  ('client_term_topic', 'client_term_topic.confidentiality', 'Confidentiality', 9),
  ('client_term_topic', 'client_term_topic.law_and_regulation', 'Law and regulation', 10),
  ('client_term_topic', 'client_term_topic.other', 'Other', 11),
  ('client_interest_stage', 'client_interest_stage.first_talk', 'First talk', 1),
  ('client_interest_stage', 'client_interest_stage.interested', 'Interested', 2),
  ('client_interest_stage', 'client_interest_stage.reviewing', 'Reviewing', 3),
  ('client_interest_stage', 'client_interest_stage.approved', 'Approved', 4),
  ('client_interest_stage', 'client_interest_stage.signed', 'Signed', 5),
  ('client_interest_stage', 'client_interest_stage.declined', 'Declined', 6),
  ('client_how_sure', 'client_how_sure.our_estimate', 'Our estimate', 1),
  ('client_how_sure', 'client_how_sure.said_by_them', 'Said by them', 2),
  ('client_how_sure', 'client_how_sure.confirmed_in_writing', 'Confirmed in writing', 3),
  ('client_date_repeats', 'client_date_repeats.never', 'Never', 1),
  ('client_date_repeats', 'client_date_repeats.monthly', 'Monthly', 2),
  ('client_date_repeats', 'client_date_repeats.quarterly', 'Quarterly', 3),
  ('client_date_repeats', 'client_date_repeats.yearly', 'Yearly', 4),
  ('client_answer_topic', 'client_answer_topic.firm_and_team', 'Firm and team', 1),
  ('client_answer_topic', 'client_answer_topic.strategy', 'Strategy', 2),
  ('client_answer_topic', 'client_answer_topic.investment_process', 'Investment process', 3),
  ('client_answer_topic', 'client_answer_topic.performance', 'Performance', 4),
  ('client_answer_topic', 'client_answer_topic.risk_and_compliance', 'Risk and compliance', 5),
  ('client_answer_topic', 'client_answer_topic.fees_and_terms', 'Fees and terms', 6),
  ('client_answer_topic', 'client_answer_topic.operations', 'Operations', 7),
  ('client_answer_topic', 'client_answer_topic.esg', 'ESG', 8),
  ('client_answer_topic', 'client_answer_topic.it_and_security', 'IT and security', 9),
  ('client_answer_topic', 'client_answer_topic.other', 'Other', 10);

----------------------------------------------------------------------------------------------
-- core.client: what the team knows of a client beside its name. A prospect stands here too, since
-- what is said and asked is kept for it as for a client: its status keeps it out of what is
-- reported. A client nobody gave a status is one.
----------------------------------------------------------------------------------------------
alter table core.client
  add column status_code text references core.taxonomy_term (code) check (status_code like 'client_status.%'),
  add column investor_type text references core.taxonomy_term (code) check (investor_type like 'investor_type.%'),
  add column city text check (char_length(btrim(city)) between 1 and 4000),
  add column country text check (char_length(btrim(country)) between 1 and 4000),
  add column looked_after_by text check (char_length(btrim(looked_after_by)) between 1 and 4000),
  add column stand_in text check (char_length(btrim(stand_in)) between 1 and 4000),
  add column consultant text check (char_length(btrim(consultant)) between 1 and 4000),
  add column fiscal_year_end text check (char_length(btrim(fiscal_year_end)) between 1 and 4000),
  add column reporting_currency char(3) check (reporting_currency ~ '^[A-Z]{3}$'),
  add column smallest_commitment numeric(20,2) check (smallest_commitment >= 0),
  add column largest_commitment numeric(20,2) check (largest_commitment >= 0),
  add column invests_in text check (char_length(btrim(invests_in)) between 1 and 4000),
  add column how_they_decide text check (char_length(btrim(how_they_decide)) between 1 and 4000),
  add column no_marketing boolean,
  add column note text check (char_length(btrim(note)) between 1 and 4000),
  add column source text check (char_length(btrim(source)) between 1 and 4000);
comment on column core.client.status_code is 'Client, prospect or former client. Empty for one nobody gave a status, which is a client.';
comment on column core.client.looked_after_by is 'The person on our team who looks after them, by name.';
comment on column core.client.no_marketing is 'True when they asked us not to send them marketing.';

----------------------------------------------------------------------------------------------
-- rel.client_person: a person at a client, a prospect or their consultant. The people of a sponsor
-- stay in rel.contact: they stand behind the wall of their sponsor, and these behind that of their
-- client (SEC-5.2). One address is one person of a client; a consultant can be one of several.
----------------------------------------------------------------------------------------------
create table rel.client_person (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references core.client (id),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 4000),
  firm text check (char_length(btrim(firm)) between 1 and 4000),
  title text check (char_length(btrim(title)) between 1 and 4000),
  role_code text references core.taxonomy_term (code) check (role_code like 'client_person_role.%'),
  email text check (email = lower(btrim(email)) and position('@' in email) > 1),
  phone text check (char_length(btrim(phone)) between 1 and 4000),
  city text check (char_length(btrim(city)) between 1 and 4000),
  advisory_committees text check (char_length(btrim(advisory_committees)) between 1 and 4000),
  prefers text references core.taxonomy_term (code) check (prefers like 'client_prefers.%'),
  still_there boolean,
  left_on date,
  note text check (char_length(btrim(note)) between 1 and 4000),
  source text check (char_length(btrim(source)) between 1 and 4000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
create index client_person_client_idx on rel.client_person (client_id);
comment on table rel.client_person is 'A person at a client, a prospect or their consultant, as investor relations deals with them.';
call pb.add_standard_columns_trigger('rel.client_person');
call audit.add_history('rel.client_person');
call pb.may_be_taken_out('rel.client_person');
call pb.may_be_moved('rel.client_person', 'client_id');
create unique index client_person_email_key on rel.client_person (client_id, email)
  where email is not null and taken_out_by is null;

----------------------------------------------------------------------------------------------
-- rel.client_record: one thing investor relations keeps of a client. A meeting or a call, a request,
-- a report they get, a special term, how far they are with a vehicle, a date to keep in mind: the
-- six are written, found, taken back and shown alike, so they are one table with a kind, and the
-- check says what each has to hold. A task (ops.task) is work of ours and has an owner; a request is
-- what a client asked and what became of it, and stays when the work is done.
----------------------------------------------------------------------------------------------
create table rel.client_record (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references core.client (id),
  kind text not null check (kind in ('meeting', 'request', 'report', 'term', 'interest', 'date')),
  -- Our vehicle in the team's words: a talk can be about one that is still to come.
  about text check (char_length(btrim(about)) between 1 and 4000),
  -- The kind of a meeting or a request, the report they get, the topic of a term, the stage of an interest.
  type_code text references core.taxonomy_term (code),
  -- What was said, asked for or agreed, in our words. Never the text of a mail (SEC-13.1).
  subject text check (char_length(btrim(subject)) between 1 and 4000),
  -- When it was: the meeting, the question, the agreement, the decision, the date itself.
  on_date date,
  -- By when we have to do something about it.
  due_date date,
  -- When it was answered, or stops.
  ended_on date,
  status_code text references core.taxonomy_term (code) check (status_code like 'client_request_status.%'),
  people_there text check (char_length(btrim(people_there)) between 1 and 4000),
  people_here text check (char_length(btrim(people_here)) between 1 and 4000),
  next_step text check (char_length(btrim(next_step)) between 1 and 4000),
  next_step_by text check (char_length(btrim(next_step_by)) between 1 and 4000),
  how_often text references core.taxonomy_term (code)
    check (how_often like 'client_how_often.%' or how_often like 'client_date_repeats.%'),
  days_after integer check (days_after between 0 and 1000),
  form_code text references core.taxonomy_term (code) check (form_code like 'client_report_form.%'),
  fees_basis text references core.taxonomy_term (code) check (fees_basis like 'client_fees_basis.%'),
  amount numeric(20,2) check (amount >= 0),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  how_sure text references core.taxonomy_term (code) check (how_sure like 'client_how_sure.%'),
  declined_because text check (char_length(btrim(declined_because)) between 1 and 4000),
  note text check (char_length(btrim(note)) between 1 and 4000),
  source text check (char_length(btrim(source)) between 1 and 4000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  -- What each kind has to hold. An empty cell answers neither yes nor no, so the answer has to be yes.
  constraint client_record_says check ((case kind
    when 'meeting' then type_code like 'client_contact_kind.%' and num_nulls(on_date, subject) = 0
    when 'request' then (type_code is null or type_code like 'client_request_kind.%')
      and num_nulls(on_date, subject, status_code) = 0
    when 'report' then type_code like 'client_report_kind.%' and how_often like 'client_how_often.%'
    when 'term' then type_code like 'client_term_topic.%' and subject is not null
    when 'interest' then type_code like 'client_interest_stage.%' and about is not null
    when 'date' then type_code is null and num_nulls(on_date, subject) = 0
  end) is true)
);
create index client_record_client_idx on rel.client_record (client_id, kind);
create index client_record_due_idx on rel.client_record (due_date) where due_date is not null;
comment on table rel.client_record is
  'What investor relations keeps of a client: a meeting, a request, a report they get, a special term, an interest or a date.';
call pb.add_standard_columns_trigger('rel.client_record');
call audit.add_history('rel.client_record');
call pb.may_be_taken_out('rel.client_record');
call pb.may_be_moved('rel.client_record', 'client_id');

----------------------------------------------------------------------------------------------
-- rel.client_answer: a question investors ask again and again, with the answer the firm approved. It
-- names no client, so everyone who is signed in reads it.
----------------------------------------------------------------------------------------------
create table rel.client_answer (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(btrim(question)) between 1 and 4000),
  answer text not null check (char_length(btrim(answer)) between 1 and 4000),
  topic text references core.taxonomy_term (code) check (topic like 'client_answer_topic.%'),
  approved_by text check (char_length(btrim(approved_by)) between 1 and 4000),
  approved_on date,
  look_again_on date,
  source text check (char_length(btrim(source)) between 1 and 4000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
comment on table rel.client_answer is 'A question investors ask again and again, with the answer the firm has approved.';
call pb.add_standard_columns_trigger('rel.client_answer');
call audit.add_history('rel.client_answer');
call pb.may_be_taken_out('rel.client_answer');

----------------------------------------------------------------------------------------------
-- Who reads and who writes: what is kept of a client is read by whoever reads the client (SEC-5.2),
-- and written as every record of the book is.
----------------------------------------------------------------------------------------------
grant select, insert, update on rel.client_person to pb_app;
alter table rel.client_person enable row level security;
alter table rel.client_person force row level security;
create policy read_entitled on rel.client_person for select to pb_app
  using ((select pb.sees_all_clients()) or pb.entitled_client(client_id));
call pb.add_write_policies('rel.client_person', array['operations', 'service']);
grant select, insert, update on rel.client_record to pb_app;
alter table rel.client_record enable row level security;
alter table rel.client_record force row level security;
create policy read_entitled on rel.client_record for select to pb_app
  using ((select pb.sees_all_clients()) or pb.entitled_client(client_id));
call pb.add_write_policies('rel.client_record', array['operations', 'service']);
grant select, insert, update on rel.client_answer to pb_app;
alter table rel.client_answer enable row level security;
alter table rel.client_answer force row level security;
create policy read_all on rel.client_answer for select to pb_app
  using ((select pb.is_authenticated()));
call pb.add_write_policies('rel.client_answer', array['operations', 'service']);
-- What rests on a record is looked for in all of them while it is taken back or joined (migration
-- 0092), so in that step the two behind a client are read whole.
call pb.read_while_correcting('rel.client_person');
call pb.read_while_correcting('rel.client_record');
