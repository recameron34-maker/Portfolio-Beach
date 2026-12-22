-- 0060 Securities held in a company: classes, their versions and their rights (decision 0035,
-- slice S6; docs/03 "Securities held in a company", docs/18 section 24, docs/08 section 15).
-- mon.security_class is the identity of a class of shares or notes a company has issued, as
-- recorded through one position; mon.security_class_version holds its terms, one row per
-- version; mon.security_right one right of a class, one row per version of its own. Nothing
-- derived is stored: the rules of docs/08 section 15 read the Current versions at read time.
--
-- A version holds the terms its source stated and no other: terms from a later date change what
-- they name and leave the rest as it was, so the terms in effect on a date are those of every
-- Current version up to it, the later over the earlier (decision 0041, D21). A right belongs to
-- the class and not to a version of its terms, so new terms leave it in force.
--
-- Every record carries the position it was entered through (investment_id, the wall: D21) and
-- that position's company. A position of a deal type outside D1 (a fund commitment, a private
-- credit position) records none. Two positions on one company keep two sets of records.
--
-- A record is never a draft: it is written by the system actor when its staged row is taken in.
-- The rows are those of the book, a file (stg.intake_file source book) or a form (entry), which
-- whoever may approve a row of the book approves, also the person who loaded it (decision 0041,
-- D9: what a document says about our shares is no valuation), and those of the three sources
-- decision 0035 names (securities_form, securities_template and securities_reading), which a
-- second person approves (SEC-5.6, SEC-9.1). It starts Current; a correction supersedes it in the
-- same transaction; an approver withdraws one promoted in error, with a reason. Superseded and
-- Withdrawn are final, a Current version changes only by those two moves, and nothing is deleted
-- (SEC-9.2, SEC-9.3). Every record names its document or a note (SEC-9.4).
--
-- Access (SEC-5.1, SEC-5.3, SEC-5.4): operations, the deal team, approvers, auditors and the
-- system actor read a record inside the wall of its position; a viewer, investor relations and
-- a platform admin read none, and no history of one. The system actor alone inserts, supersedes
-- and corrects the name or the type of a class; an approver withdraws. The history is no wider
-- than the table.
--
-- This migration was 0040 on the branch that built it first and took its number after 0055 and
-- 0056, because a book saved before it takes it after those. It recreates policies of
-- stg.intake_file and stg.intake_row from their newest form (0006, 0007 and 0009); 0055 changed
-- the function those of the rows ask, pb.intake_row_visible, which this leaves alone.
--
-- Also here: the sixteen taxonomy domains the records use, each code with its plain words in a
-- new column core.taxonomy_term.plain_words (null for the domains that existed before; the
-- accounting import and export read no column of that table), and the read and update policies of
-- stg.intake_file narrowed for the three securities sources: such a file holds one position's
-- rows and is read and changed only by someone who reads a row of it. So that no row opens a file
-- to someone outside its wall, a staged row goes only into a file its writer reads (or from the
-- system actor), and a row of a securities file names its position, the one of every row of its
-- file (a trigger). Every other source stages as before.
--
-- Rollback note: drop mon.security_right, mon.security_class_version and mon.security_class with
-- their history tables, the functions mon.guard_security_right, mon.guard_security_class_version,
-- mon.check_class_version_superseded, mon.guard_security_class, mon.check_security_class_position,
-- mon.check_security_record_superseded, mon.check_security_record_update,
-- mon.check_security_record_insert, mon.check_security_taken_in, mon.check_security_source and
-- mon.check_security_position, and the type mon.security_record_state; drop the trigger
-- one_position_per_securities_file on stg.intake_row and the function stg.check_securities_row;
-- recreate read_review and write_update on stg.intake_file as migration 0006 defines them and
-- review_update on it as migration 0007 does (the roles only), write_insert on stg.intake_row as
-- migration 0006 defines it and write_update and review_update on it as migration 0009 does;
-- delete the taxonomy terms of the sixteen domains below and drop the column
-- core.taxonomy_term.plain_words.

----------------------------------------------------------------------------------------------
-- Reference data: the plain words of a code, and the sixteen domains (decision 0035, D2).
----------------------------------------------------------------------------------------------
alter table core.taxonomy_term add column plain_words text check (char_length(plain_words) between 3 and 300);

insert into core.taxonomy_term (domain, code, label, sort_order, plain_words) values
  ('security_type', 'security_type.common', 'Common', 1, 'Ordinary shares with no preference: paid after every other class in a sale, and usually the shares that vote.'),
  ('security_type', 'security_type.preferred', 'Preferred', 2, 'Shares paid before common in a sale, often with a dividend, and often convertible into common.'),
  ('security_type', 'security_type.shareholder_loan_note', 'Shareholder loan note', 3, 'A loan the shareholders made to the company as part of their investment, with interest that usually builds up until the company is sold.'),
  ('security_type', 'security_type.convertible_note', 'Convertible note', 4, 'A loan that turns into shares at a later financing, usually at a discount or under a price cap, instead of being repaid in cash.'),
  ('security_type', 'security_type.safe', 'SAFE', 5, 'A simple agreement for future equity: money paid now for shares issued at a later financing, with no interest and no maturity.'),
  ('security_type', 'security_type.warrant', 'Warrant', 6, 'A right to buy shares of a class at a fixed price until an expiry date.'),
  ('security_type', 'security_type.option', 'Option', 7, 'A right granted to managers or employees to buy common shares at a fixed price, usually once it has vested.'),
  ('security_type', 'security_type.profits_interest', 'Profits interest', 8, 'A unit that shares only in the value created above a threshold set when it was granted, common in a company organized as an LLC.'),
  ('security_type', 'security_type.other', 'Other', 9, 'A security that fits none of the other types, recorded with what its documents state.'),
  ('preference_base', 'preference_base.issue_price', 'Issue price', 1, 'The preference is a multiple of the price paid for each share.'),
  ('preference_base', 'preference_base.issue_price_and_accrued', 'Issue price and accrued dividends', 2, 'The preference is a multiple of the price paid for each share, plus the dividends that have built up and not been paid.'),
  ('preference_base', 'preference_base.stated_amount', 'Stated amount', 3, 'The preference is an amount for each share that the documents state, whatever was paid for it.'),
  ('participation', 'participation.none', 'Non-participating', 1, 'After its preference the class takes nothing more; it converts to common instead when that pays more.'),
  ('participation', 'participation.full', 'Fully participating', 2, 'After its preference the class also shares what is left with common, as if converted, with no limit.'),
  ('participation', 'participation.capped', 'Capped participation', 3, 'After its preference the class shares what is left with common, up to a cap.'),
  ('cap_basis', 'cap_basis.total', 'Cap on the total', 1, 'The cap counts everything the class receives, its preference included.'),
  ('cap_basis', 'cap_basis.participation_only', 'Cap on participation only', 2, 'The cap counts only what the class receives on top of its preference.'),
  ('dividend_form', 'dividend_form.cash', 'Paid in cash', 1, 'Dividends or interest are paid in cash when they fall due.'),
  ('dividend_form', 'dividend_form.pik_accrete', 'Accrues to the preference', 2, 'Dividends or interest are not paid: they build up and add to what the class is owed.'),
  ('dividend_form', 'dividend_form.pik_shares', 'Paid in shares', 3, 'Dividends are paid by issuing more shares of the class instead of cash.'),
  ('dividend_form', 'dividend_form.election', 'Chosen at each payment', 4, 'Each payment is made in cash or in kind, as chosen when it falls due under the documents.'),
  ('compounding', 'compounding.none', 'Simple', 1, 'Accrued amounts earn nothing themselves: the rate applies to the original amount only.'),
  ('compounding', 'compounding.monthly', 'Monthly', 2, 'Accrued amounts join the base at the end of each month and earn the rate from then on.'),
  ('compounding', 'compounding.quarterly', 'Quarterly', 3, 'Accrued amounts join the base at the end of each quarter and earn the rate from then on.'),
  ('compounding', 'compounding.semiannual', 'Semiannual', 4, 'Accrued amounts join the base every six months and earn the rate from then on.'),
  ('compounding', 'compounding.annual', 'Annual', 5, 'Accrued amounts join the base once a year and earn the rate from then on.'),
  ('day_count', 'day_count.actual_365', 'Actual/365', 1, 'A period counts as its number of days divided by 365.'),
  ('day_count', 'day_count.actual_360', 'Actual/360', 2, 'A period counts as its number of days divided by 360.'),
  ('day_count', 'day_count.thirty_360', '30/360', 3, 'Every month counts as 30 days and the year as 360, so each whole month is a twelfth of a year.'),
  ('fractional_rule', 'fractional_rule.round_down_cash', 'Round down, cash for the rest', 1, 'A share count is rounded down to a whole share and the fraction is paid in cash.'),
  ('fractional_rule', 'fractional_rule.round_half_up', 'Round to the nearest share', 2, 'A share count is rounded to the nearest whole share, a half rounding up.'),
  ('fractional_rule', 'fractional_rule.keep_fractions', 'Keep fractions', 3, 'Fractions of a share are issued and kept, to the number of places the documents state.'),
  ('anti_dilution', 'anti_dilution.none', 'None', 1, 'The conversion price does not change when the company later issues shares more cheaply.'),
  ('anti_dilution', 'anti_dilution.full_ratchet', 'Full ratchet', 2, 'When the company issues shares at a lower price, the conversion price falls to that price.'),
  ('anti_dilution', 'anti_dilution.weighted_average', 'Weighted average', 3, 'When the company issues shares at a lower price, the conversion price falls part of the way, weighted by the shares issued against the shares counted.'),
  ('accrued_on_conversion', 'accrued_on_conversion.forfeited', 'Given up on conversion', 1, 'Accrued dividends count only toward the preference and are given up when the class converts.'),
  ('accrued_on_conversion', 'accrued_on_conversion.converts', 'Converts with the shares', 2, 'Accrued dividends are added to the amount that converts, so converting gives more common shares.'),
  ('accrued_on_conversion', 'accrued_on_conversion.paid', 'Paid on conversion', 3, 'Accrued dividends are paid at the rank of the class, whether or not the class converts.'),
  ('conversion_numerator', 'conversion_numerator.issue_price', 'Issue price', 1, 'The common shares received on conversion are the issue price divided by the conversion price.'),
  ('conversion_numerator', 'conversion_numerator.stated_amount', 'Stated amount', 2, 'The common shares received on conversion are the stated amount divided by the conversion price.'),
  ('right_type', 'right_type.redemption', 'Redemption', 1, 'The holders may require the company to buy their shares back, or the company may buy them back, on the terms the documents set.'),
  ('right_type', 'right_type.mandatory_conversion', 'Mandatory conversion', 2, 'The class converts into common on its own at an event the documents name, such as a listing or a vote of the holders.'),
  ('right_type', 'right_type.pay_to_play', 'Pay to play', 3, 'Holders who do not take part in a later financing lose rights or are converted into a lower class.'),
  ('right_type', 'right_type.protective_provision', 'Protective provision', 4, 'Certain actions of the company need the consent of the holders of the class.'),
  ('right_type', 'right_type.board_seat', 'Board seat', 5, 'The holders of the class appoint one or more directors.'),
  ('right_type', 'right_type.pre_emptive', 'Pre-emptive right', 6, 'The holders may buy their share of any new shares the company issues before anyone else.'),
  ('right_type', 'right_type.first_refusal', 'Right of first refusal', 7, 'Shares a holder wants to sell are offered first, on the same terms, to the company or the other holders.'),
  ('right_type', 'right_type.co_sale', 'Co-sale', 8, 'When certain holders sell, the holders of the class may sell part of their own shares alongside them on the same terms.'),
  ('right_type', 'right_type.tag_along', 'Tag-along', 9, 'When a controlling holder sells, the holders of the class may join the sale on the same terms.'),
  ('right_type', 'right_type.drag_along', 'Drag-along', 10, 'When enough holders approve a sale of the company, the others must sell on the same terms.'),
  ('right_type', 'right_type.registration', 'Registration rights', 11, 'The holders may require the company to register their shares so they can be sold publicly.'),
  ('right_type', 'right_type.information', 'Information rights', 12, 'The holders receive the accounts and other information of the company.'),
  ('right_type', 'right_type.deemed_liquidation', 'Deemed liquidation', 13, 'A sale or merger of the company counts as a liquidation, so the preferences apply to it.'),
  ('right_type', 'right_type.most_favored_nation', 'Most favored nation', 14, 'When a later investor gets better terms, the holders of the class may claim the same terms.'),
  ('right_type', 'right_type.management_ratchet', 'Management ratchet', 15, 'The share of the equity held by management grows when the return of the sponsor passes levels the documents set.'),
  ('right_type', 'right_type.catch_up', 'Catch-up', 16, 'A class takes extra proceeds after others are paid, until it reaches an agreed share of the total.'),
  ('right_type', 'right_type.other_economic', 'Other economic right', 17, 'A right of a kind not listed here that changes who receives what; its summary says how.'),
  ('right_type', 'right_type.other', 'Other right', 18, 'A right of a kind not listed here that does not change who receives what; its summary says what it is.'),
  ('capital_event_kind', 'capital_event_kind.issuance', 'Issuance', 1, 'The company issued new shares of a class for a price.'),
  ('capital_event_kind', 'capital_event_kind.pik_shares', 'Shares issued as a dividend', 2, 'The company issued shares to the holders of a class in place of a cash dividend.'),
  ('capital_event_kind', 'capital_event_kind.dividend_declared', 'Dividend declared', 3, 'The company declared a dividend for each share, to be paid later.'),
  ('capital_event_kind', 'capital_event_kind.dividend_paid', 'Dividend paid', 4, 'The company paid a dividend for each share in cash.'),
  ('capital_event_kind', 'capital_event_kind.conversion', 'Conversion', 5, 'Shares of one class were turned into shares of another, usually common.'),
  ('capital_event_kind', 'capital_event_kind.split', 'Split', 6, 'Each share of a class became a set number of shares, for example ten for one.'),
  ('capital_event_kind', 'capital_event_kind.anti_dilution_adjustment', 'Anti-dilution adjustment', 7, 'The conversion price of a class changed because the company issued shares more cheaply.'),
  ('capital_event_kind', 'capital_event_kind.redemption', 'Redemption', 8, 'The company bought shares back under the redemption right of the class.'),
  ('capital_event_kind', 'capital_event_kind.repurchase', 'Repurchase', 9, 'The company bought shares back by agreement with the holder.'),
  ('capital_event_kind', 'capital_event_kind.cancellation', 'Cancellation', 10, 'Shares were cancelled with nothing paid for them.'),
  ('capital_event_kind', 'capital_event_kind.transfer', 'Transfer', 11, 'Shares moved from one holder to another; the number of shares of the class did not change.'),
  ('capital_event_kind', 'capital_event_kind.option_grant', 'Option grant', 12, 'Options were granted out of the pool kept for them.'),
  ('capital_event_kind', 'capital_event_kind.option_exercise', 'Option exercise', 13, 'Options were exercised and shares issued at the exercise price.'),
  ('capital_event_kind', 'capital_event_kind.option_expiry', 'Option expiry', 14, 'Options reached their expiry date without being exercised and lapsed.'),
  ('capital_event_kind', 'capital_event_kind.option_forfeiture', 'Option forfeiture', 15, 'Options were given up, for example by a holder who left before they vested.'),
  ('capital_event_kind', 'capital_event_kind.pool_change', 'Option pool change', 16, 'The number of shares set aside for future options changed.'),
  ('capital_event_kind', 'capital_event_kind.dividend_election', 'Dividend election', 17, 'The form of one dividend payment, cash or in kind, was chosen.'),
  ('capital_event_kind', 'capital_event_kind.unexplained_difference', 'Unexplained difference', 18, 'A difference between two capitalization tables that no recorded event explains, kept with its reason.'),
  ('movement_kind', 'movement_kind.purchase', 'Purchase', 1, 'We bought shares, adding to our holding and our cost.'),
  ('movement_kind', 'movement_kind.pik_shares', 'Shares received as a dividend', 2, 'We received shares in place of a cash dividend, adding shares and no cost.'),
  ('movement_kind', 'movement_kind.conversion_in', 'Conversion in', 3, 'We received shares of this class when another class we held converted.'),
  ('movement_kind', 'movement_kind.conversion_out', 'Conversion out', 4, 'Shares of this class we held were converted into another class.'),
  ('movement_kind', 'movement_kind.split', 'Split', 5, 'Our share count changed because the class was split or consolidated.'),
  ('movement_kind', 'movement_kind.exercise_in', 'Exercise in', 6, 'We received shares by exercising options or warrants.'),
  ('movement_kind', 'movement_kind.exercise_out', 'Exercise out', 7, 'Options or warrants we held were used up when we exercised them.'),
  ('movement_kind', 'movement_kind.transfer_in', 'Transfer in', 8, 'Shares were transferred to us from another holder or another of our vehicles.'),
  ('movement_kind', 'movement_kind.transfer_out', 'Transfer out', 9, 'Shares were transferred from us to another holder or another of our vehicles.'),
  ('movement_kind', 'movement_kind.sale', 'Sale', 10, 'We sold shares, reducing our holding and relieving cost.'),
  ('movement_kind', 'movement_kind.redemption', 'Redemption', 11, 'The company bought back shares we held.'),
  ('movement_kind', 'movement_kind.cancellation', 'Cancellation', 12, 'Shares we held were cancelled.'),
  ('held_via', 'held_via.direct', 'Held directly', 1, 'Our vehicle holds the shares in its own name.'),
  ('held_via', 'held_via.vehicle', 'Held through a vehicle', 2, 'We hold the shares through another vehicle, such as a continuation fund, so our holding is our share of what it holds.'),
  ('holder_group', 'holder_group.sponsor', 'Sponsor', 1, 'Shares held by the sponsor and its funds.'),
  ('holder_group', 'holder_group.management', 'Management', 2, 'Shares held by the managers and employees of the company.'),
  ('holder_group', 'holder_group.co_investors', 'Co-investors', 3, 'Shares held by those who invested alongside the sponsor, ourselves included.'),
  ('holder_group', 'holder_group.others', 'Others', 4, 'Shares held by anyone else, such as earlier investors.');

----------------------------------------------------------------------------------------------
-- The checks every securities record shares (decision 0035, section 5.1 of the specification;
-- decision 0041, D21). All read under the caller's own row-level security: a position or a staged
-- row the caller cannot read is left to the policies below, which refuse the write, and one that
-- does not exist to the foreign key.
----------------------------------------------------------------------------------------------
-- The position a record is entered through holds company securities (D1: a co-investment or a
-- continuation vehicle), and the record names that position's company.
create or replace function mon.check_security_position(entered_through uuid, company uuid) returns void
language plpgsql as $$
declare
  position_type text;
  position_company uuid;
begin
  select i.deal_type, i.portfolio_company_id into position_type, position_company
  from core.investment i where i.id = entered_through;
  if not found then
    return;
  end if;
  if position_type not in ('deal_type.co_invest_equity', 'deal_type.cv_single_asset', 'deal_type.cv_multi_asset') then
    raise exception 'securities are recorded through a co-investment or a continuation vehicle, not a position of %', position_type
      using errcode = 'P0001';
  end if;
  if position_company <> company then
    raise exception 'a securities record names the company of the position it was entered through'
      using errcode = 'P0001';
  end if;
end $$;

-- A record comes from a staged row about its own position that is being taken in. Of the three
-- sources of decision 0035 the row names its position in its link, is approved before the record
-- is written, and by someone who neither submitted nor corrected it (SEC-5.6). A row of the book
-- becomes a record together with every record it writes, and lists what it is about only once
-- they exist: it is checked when the transaction commits (mon.check_security_taken_in).
create or replace function mon.check_security_source(rec jsonb) returns void
language plpgsql as $$
declare
  file_source text;
  row_position uuid;
  row_status stg.staging_status;
begin
  select f.source, (r.payload->'link'->>'investmentId')::uuid, r.status into file_source, row_position, row_status
  from stg.intake_row r join stg.intake_file f on f.id = r.intake_file_id
  where r.id = (rec->>'intake_row_id')::uuid;
  if not found or file_source in ('book', 'entry') then
    return;
  end if;
  if file_source not in ('securities_form', 'securities_template', 'securities_reading') then
    raise exception 'a securities record comes from a staged row of a securities intake or of the book, not of %', file_source
      using errcode = 'P0001';
  end if;
  if row_position is distinct from (rec->>'investment_id')::uuid then
    raise exception 'a securities record comes from a staged row of the position it is entered through'
      using errcode = 'P0001';
  end if;
  if row_status not in ('approved', 'promoted') then
    raise exception 'a securities record comes from an approved staged row, not one that is %', row_status
      using errcode = 'P0001';
  end if;
  if rec->>'approved_by' = rec->>'entered_by' or coalesce(rec->'changed_by', '[]'::jsonb) ? (rec->>'approved_by') then
    raise exception 'approver_is_not_maker: a row of a securities intake is approved by someone who neither submitted nor corrected it'
      using errcode = 'check_violation';
  end if;
end $$;

create or replace function mon.check_security_taken_in() returns trigger
language plpgsql as $$
declare
  file_source text;
  row_about jsonb;
  row_status stg.staging_status;
begin
  select f.source, r.payload->'about', r.status into file_source, row_about, row_status
  from stg.intake_row r join stg.intake_file f on f.id = r.intake_file_id
  where r.id = new.intake_row_id;
  if not found or file_source not in ('book', 'entry') then
    return null;
  end if;
  if row_status <> 'promoted' then
    raise exception 'a securities record is written with the row of the book it comes from, not from one that is %', row_status
      using errcode = 'P0001';
  end if;
  if not coalesce(row_about @> jsonb_build_array(
      jsonb_build_object('entity', 'investment', 'id', new.investment_id)), false) then
    raise exception 'a securities record comes from a row of the book about the position it is entered through'
      using errcode = 'P0001';
  end if;
  return null;
end $$;

create type mon.security_record_state as enum ('Current', 'Superseded', 'Withdrawn');

----------------------------------------------------------------------------------------------
-- The life of a versioned securities record other than a class version (docs/18 section 24),
-- shared by the rights here and by the records of migrations 0061 and 0062. Like the checks
-- above, they read under the caller's own row-level security: a row the caller cannot read is
-- passed over and left to the policies, which refuse the write, and a row that does not exist to
-- the foreign key.
----------------------------------------------------------------------------------------------
-- An insert: the record starts Current, through a position of company securities and from a
-- staged row of that position. Version 1 is its own record key (a table check); a later
-- version names the record's first version, through the same position, follows the highest version
-- of the record, and follows a Superseded one: a withdrawn record takes no later version.
create or replace function mon.check_security_record_insert(what text, tbl regclass, rec jsonb) returns void
language plpgsql as $$
declare
  entered_through uuid := (rec->>'investment_id')::uuid;
  company uuid := (rec->>'portfolio_company_id')::uuid;
  key_of_record uuid := (rec->>'record_key')::uuid;
  record_version integer := (rec->>'version')::integer;
  first_position uuid;
  first_company uuid;
  first_version integer;
  last_version integer;
  last_state mon.security_record_state;
begin
  if rec->>'state' <> 'Current' then
    raise exception 'a % starts Current: it exists once its staged row is promoted', what
      using errcode = 'P0001';
  end if;
  perform mon.check_security_position(entered_through, company);
  perform mon.check_security_source(rec);
  if record_version = 1 then
    return;
  end if;
  execute format('select investment_id, portfolio_company_id, version from %s where id = $1', tbl)
    into first_position, first_company, first_version using key_of_record;
  if first_version is null then
    return;
  end if;
  if first_version <> 1 then
    raise exception 'a later version of a % names the first version of its record as its record key', what
      using errcode = 'P0001';
  end if;
  if first_position <> entered_through or first_company <> company then
    raise exception 'every version of a % is entered through the position of its first version', what
      using errcode = 'P0001';
  end if;
  execute format('select version, state from %s where record_key = $1 order by version desc limit 1', tbl)
    into last_version, last_state using key_of_record;
  if last_state = 'Withdrawn' then
    raise exception 'a withdrawn % takes no later version: it was promoted in error, and a new entry is a new record', what
      using errcode = 'P0001';
  end if;
  if record_version <> last_version + 1 then
    raise exception 'version % of a % follows version %', last_version + 1, what, last_version
      using errcode = 'P0001';
  end if;
end $$;

-- An update: a Current version changes only by being superseded or withdrawn, which change its state
-- and withdrawn reason and nothing else; Superseded and Withdrawn are final. Which role takes which
-- move is the policies'; the owner connection (migrations and the local seed) is held to the same
-- life.
create or replace function mon.check_security_record_update(what text, old_rec jsonb, new_rec jsonb) returns void
language plpgsql as $$
declare
  kept constant text[] := array['state', 'withdrawn_reason', 'updated_at', 'updated_by', 'row_version'];
begin
  if old_rec->>'state' <> 'Current' then
    raise exception '% % is % and never changes', what, old_rec->>'id', old_rec->>'state'
      using errcode = 'P0001';
  end if;
  if new_rec->>'state' = 'Current' then
    raise exception 'a Current % changes only by being superseded or withdrawn; a correction is a new version', what
      using errcode = 'P0001';
  end if;
  if (new_rec - kept) is distinct from (old_rec - kept) then
    raise exception 'superseding or withdrawing a % changes its state and withdrawn reason and nothing else', what
      using errcode = 'P0001';
  end if;
end $$;

-- A version is superseded only by a later version of the same record, promoted in the same
-- transaction after it (docs/18 section 24): checked when the transaction commits, as for a class
-- version below. The trigger's argument names the record in the message.
create or replace function mon.check_security_record_superseded() returns trigger
language plpgsql as $$
declare
  later boolean;
begin
  execute format('select exists (select 1 from %s where record_key = $1 and version > $2)', tg_relid::regclass)
    into later using new.record_key, new.version;
  if not later then
    raise exception '% % is superseded only by a later version of its record, written in the same transaction', tg_argv[0], new.id
      using errcode = 'P0001';
  end if;
  return null;
end $$;

-- A class a record names is a class entered through the same position.
create or replace function mon.check_security_class_position(named_class uuid, entered_through uuid, what text) returns void
language plpgsql as $$
begin
  if named_class is not null and exists (
      select 1 from mon.security_class c where c.id = named_class and c.investment_id <> entered_through) then
    raise exception '% is a class of the position it is entered through', what using errcode = 'P0001';
  end if;
end $$;

----------------------------------------------------------------------------------------------
-- mon.security_class: the identity of a class, as recorded through one position. Not versioned:
-- a document that changes a class's type makes a new class and a conversion event. What was
-- misread, its name or its type, is corrected by the system actor with the row that says so; the
-- history keeps both, and the next version of its terms says when and why.
----------------------------------------------------------------------------------------------
create table mon.security_class (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  -- The name the record goes by; at most as long as a name of the book.
  short_name text not null check (char_length(short_name) between 1 and 300 and short_name = btrim(short_name)),
  security_type text not null references core.taxonomy_term (code) check (security_type like 'security_type.%'),
  -- The staged row its first version was promoted from.
  intake_row_id uuid not null unique references stg.intake_row (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1
);
-- One class of a name per position, as the matching compares names (migration 0055): without
-- case, spaces and marks. A plus is read as the word: Series A+ is another class than Series A.
create unique index security_class_name_idx on mon.security_class
  (investment_id, lower(regexp_replace(replace(short_name, '+', 'plus'), '[[:space:][:punct:]]+', '', 'g')));
call pb.add_standard_columns_trigger('mon.security_class');

create or replace function mon.guard_security_class() returns trigger
language plpgsql as $$
declare
  corrected constant text[] := array['short_name', 'security_type', 'updated_at', 'updated_by', 'row_version'];
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - corrected) is distinct from (to_jsonb(old) - corrected) then
      raise exception 'correcting a security class changes its name or its type and nothing else' using errcode = 'P0001';
    end if;
    return new;
  end if;
  perform mon.check_security_position(new.investment_id, new.portfolio_company_id);
  perform mon.check_security_source(to_jsonb(new));
  return new;
end $$;
create trigger guard_class before insert or update on mon.security_class
  for each row execute function mon.guard_security_class();
create constraint trigger taken_in after insert on mon.security_class
  deferrable initially deferred for each row execute function mon.check_security_taken_in();
create trigger no_delete before delete on mon.security_class
  for each row execute function pb.reject_mutation();

----------------------------------------------------------------------------------------------
-- mon.security_class_version: one row per version of a class's terms, with the terms its source
-- stated and null for the rest. The database checks are structural only (ranges, and what a row
-- says against itself): which terms a type needs is a staging finding and a not-calculable reason
-- (docs/08 section 15), so a class is recorded with what its documents give.
----------------------------------------------------------------------------------------------
create table mon.security_class_version (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references mon.security_class (id),
  version integer not null check (version >= 1),
  state mon.security_record_state not null default 'Current',
  revision_reason text check (char_length(btrim(revision_reason)) between 1 and 500),
  withdrawn_reason text check (char_length(btrim(withdrawn_reason)) between 3 and 500),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  -- Identity and economics.
  effective_from date not null,
  name_in_documents text not null check (char_length(btrim(name_in_documents)) between 1 and 300),
  currency char(3) not null default 'USD' check (currency = 'USD'),
  votes_per_share numeric(12,6) check (votes_per_share >= 0),
  votes_as_converted boolean,
  par_value numeric(24,10) check (par_value >= 0),
  original_issue_price numeric(24,10) check (original_issue_price > 0),
  underlying_class_id uuid references mon.security_class (id),
  -- Preference and rank.
  seniority_rank smallint check (seniority_rank >= 1),
  preference_multiple numeric(12,6) check (preference_multiple >= 0),
  preference_base text references core.taxonomy_term (code) check (preference_base like 'preference_base.%'),
  preference_stated_amount numeric(24,10) check (preference_stated_amount > 0),
  participation text references core.taxonomy_term (code) check (participation like 'participation.%'),
  participation_cap_multiple numeric(12,6) check (participation_cap_multiple > 0),
  participation_cap_basis text references core.taxonomy_term (code) check (participation_cap_basis like 'cap_basis.%'),
  minimum_multiple numeric(12,6) check (minimum_multiple > 0),
  minimum_return_rate numeric(12,8) check (minimum_return_rate > 0),
  -- Dividends or interest.
  dividend_rate numeric(12,8) check (dividend_rate >= 0),
  dividend_cumulative boolean,
  dividend_form text references core.taxonomy_term (code) check (dividend_form like 'dividend_form.%'),
  dividend_election_default text references core.taxonomy_term (code)
    check (dividend_election_default like 'dividend_form.%' and dividend_election_default <> 'dividend_form.election'),
  compounding text references core.taxonomy_term (code) check (compounding like 'compounding.%'),
  day_count text references core.taxonomy_term (code) check (day_count like 'day_count.%'),
  accrual_start_date date,
  first_compounding_date date,
  accrued_in_preference boolean,
  pik_issue_price numeric(24,10) check (pik_issue_price > 0),
  fractional_share_rule text references core.taxonomy_term (code) check (fractional_share_rule like 'fractional_rule.%'),
  fractional_places smallint check (fractional_places between 0 and 8),
  -- Conversion and anti-dilution.
  convertible boolean,
  conversion_price numeric(24,10) check (conversion_price > 0),
  conversion_ratio_stated numeric(24,10) check (conversion_ratio_stated > 0),
  conversion_numerator text references core.taxonomy_term (code) check (conversion_numerator like 'conversion_numerator.%'),
  accrued_on_conversion text references core.taxonomy_term (code) check (accrued_on_conversion like 'accrued_on_conversion.%'),
  conversion_price_places smallint check (conversion_price_places between 0 and 10),
  anti_dilution text references core.taxonomy_term (code) check (anti_dilution like 'anti_dilution.%'),
  anti_dilution_counts_preferred boolean,
  anti_dilution_counts_options boolean,
  anti_dilution_counts_pool boolean,
  anti_dilution_counts_warrants boolean,
  -- Options, warrants, profits interests, notes and SAFEs.
  exercise_price numeric(24,10) check (exercise_price >= 0),
  expiry_date date,
  participation_threshold numeric(24,10) check (participation_threshold >= 0),
  maturity_date date,
  sale_repayment_multiple numeric(12,6) check (sale_repayment_multiple > 0),
  sale_conversion_price numeric(24,10) check (sale_conversion_price > 0),
  valuation_cap numeric(20,2) check (valuation_cap > 0),
  discount_rate numeric(12,8) check (discount_rate >= 0 and discount_rate < 1),
  -- What the person who gave the terms wrote beside them, never what a rule reads.
  note text check (char_length(btrim(note)) between 1 and 4000),
  -- Where it was read (SEC-9.4), the staged row it was promoted from, and the reading of a term
  -- document when it came from one.
  source_document_id uuid references doc.document (id),
  source_page integer check (source_page >= 1),
  source_locator text check (char_length(source_locator) <= 200),
  source_note text check (char_length(btrim(source_note)) between 1 and 4000),
  intake_row_id uuid not null unique references stg.intake_row (id),
  extraction_run_id uuid references doc.extraction_run (id),
  prompt_version text,
  model_id text,
  -- Who submitted the staged row, everyone who corrected it, in order, and who approved it.
  entered_by uuid not null references core.app_user (id),
  changed_by uuid[] not null default '{}',
  approved_by uuid not null references core.app_user (id),
  approved_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (class_id, version),
  -- Every figure is a number: NaN orders above every number, so a range check alone passes it.
  constraint figures_are_numbers check ('NaN'::numeric <> all (array[
    votes_per_share, par_value, original_issue_price, preference_multiple, preference_stated_amount,
    participation_cap_multiple, minimum_multiple, minimum_return_rate, dividend_rate, pik_issue_price,
    conversion_price, conversion_ratio_stated, exercise_price, participation_threshold,
    sale_repayment_multiple, sale_conversion_price, valuation_cap, discount_rate])),
  constraint revision_reason_from_version_2 check (version = 1 or revision_reason is not null),
  constraint withdrawn_reason_when_withdrawn check ((state = 'Withdrawn') = (withdrawn_reason is not null)),
  -- What a row says against itself. A term that goes with another is allowed without it: the
  -- other may be on an earlier version, or in no document yet, and the page says it is missing.
  constraint votes_as_converted_or_per_share check (votes_as_converted is not true or votes_per_share is null),
  constraint stated_amount_with_stated_base
    check (preference_stated_amount is null or coalesce(preference_base, 'preference_base.stated_amount') = 'preference_base.stated_amount'),
  constraint cap_multiple_when_capped
    check (participation_cap_multiple is null or coalesce(participation, 'participation.capped') = 'participation.capped'),
  constraint cap_basis_when_capped
    check (participation_cap_basis is null or coalesce(participation, 'participation.capped') = 'participation.capped'),
  constraint election_default_with_election
    check (dividend_election_default is null or coalesce(dividend_form, 'dividend_form.election') = 'dividend_form.election'),
  constraint first_compounding_after_accrual_start check (first_compounding_date > accrual_start_date),
  constraint conversion_price_or_ratio check (conversion_price is null or conversion_ratio_stated is null),
  constraint underlying_is_another_class check (underlying_class_id is distinct from class_id),
  constraint document_or_note check (source_document_id is not null or source_note is not null),
  constraint reading_all_or_none
    check ((extraction_run_id is null) = (prompt_version is null) and (extraction_run_id is null) = (model_id is null)),
  constraint changed_by_names_people check (array_position(changed_by, null) is null)
);
-- A correction supersedes the Current version it puts right; terms from a new date replace none,
-- and each Current version governs from its own date until the next.
create unique index security_class_version_current_idx on mon.security_class_version (class_id, effective_from)
  where state = 'Current';
create index security_class_version_investment_idx on mon.security_class_version (investment_id);
call pb.add_standard_columns_trigger('mon.security_class_version');

----------------------------------------------------------------------------------------------
-- The life of a class version (docs/18 section 24). It starts Current, from a staged row of its
-- own position, numbered after the versions of its class before it (the first from the staged row
-- its class was made from). A Current version changes only by being superseded or withdrawn, which change its state and withdrawn reason and nothing else; Superseded and
-- Withdrawn are final. Which role takes which move is the policies' below; the owner connection
-- (migrations and the local seed) is held to the same life.
----------------------------------------------------------------------------------------------
create or replace function mon.guard_security_class_version() returns trigger
language plpgsql as $$
declare
  class_position uuid;
  class_company uuid;
  class_row uuid;
  last_version integer;
  kept constant text[] := array['state', 'withdrawn_reason', 'updated_at', 'updated_by', 'row_version'];
begin
  if tg_op = 'INSERT' then
    if new.state <> 'Current' then
      raise exception 'a security class version starts Current: it exists once its staged row is promoted'
        using errcode = 'P0001';
    end if;
    perform mon.check_security_position(new.investment_id, new.portfolio_company_id);
    perform mon.check_security_source(to_jsonb(new));
    select c.investment_id, c.portfolio_company_id, c.intake_row_id into class_position, class_company, class_row
    from mon.security_class c where c.id = new.class_id;
    if found then
      if class_position <> new.investment_id or class_company <> new.portfolio_company_id then
        raise exception 'a class version is entered through the position of its class' using errcode = 'P0001';
      end if;
      select max(v.version) into last_version from mon.security_class_version v where v.class_id = new.class_id;
      if new.version <> coalesce(last_version, 0) + 1 then
        raise exception 'version % of a class follows version %', coalesce(last_version, 0) + 1, coalesce(last_version, 0)
          using errcode = 'P0001';
      end if;
      if new.version = 1 and new.intake_row_id <> class_row then
        raise exception 'the first version of a class comes from the staged row its class was made from'
          using errcode = 'P0001';
      end if;
    end if;
    if new.underlying_class_id is not null and exists (
        select 1 from mon.security_class u
        where u.id = new.underlying_class_id and u.investment_id <> new.investment_id) then
      raise exception 'the underlying class of a class version is a class of the same position' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if old.state <> 'Current' then
    raise exception 'security class version % is % and never changes', old.id, old.state using errcode = 'P0001';
  end if;
  if new.state = 'Current' then
    raise exception 'a Current security class version changes only by being superseded or withdrawn; a correction is a new version'
      using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - kept) is distinct from (to_jsonb(old) - kept) then
    raise exception 'superseding or withdrawing a class version changes its state and withdrawn reason and nothing else'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_class_version before insert or update on mon.security_class_version
  for each row execute function mon.guard_security_class_version();
create constraint trigger taken_in after insert on mon.security_class_version
  deferrable initially deferred for each row execute function mon.check_security_taken_in();
create trigger no_delete before delete on mon.security_class_version
  for each row execute function pb.reject_mutation();

-- A version is superseded only by a later version of the same class, promoted in the same
-- transaction after it (docs/18 section 24): checked when the transaction commits. It has the
-- effective date of the one it corrects, or another when that date was what was wrong.
create or replace function mon.check_class_version_superseded() returns trigger
language plpgsql as $$
begin
  if not exists (
      select 1 from mon.security_class_version v
      where v.class_id = new.class_id and v.version > new.version and v.created_at = now()) then
    raise exception 'class version % is superseded only by a later version of its class, written in the same transaction', new.id
      using errcode = 'P0001';
  end if;
  return null;
end $$;
create constraint trigger superseded_by_later_version after update on mon.security_class_version
  deferrable initially deferred
  for each row when (new.state = 'Superseded' and old.state <> 'Superseded')
  execute function mon.check_class_version_superseded();

----------------------------------------------------------------------------------------------
-- mon.security_right: one right of a class, as its document gives it, one row per version. The
-- rights a class carries under the company's articles or shareholders' agreement live here; the
-- terms of our own agreements stay in deal.legal_term. A right is a record of its class and not
-- of a version of its terms: it says nothing of a date, and new terms leave it in force.
----------------------------------------------------------------------------------------------
create table mon.security_right (
  id uuid primary key default gen_random_uuid(),
  -- The id of the record's first version: a correction keeps it.
  record_key uuid not null references mon.security_right (id),
  version integer not null check (version >= 1),
  state mon.security_record_state not null default 'Current',
  revision_reason text check (char_length(btrim(revision_reason)) between 1 and 500),
  withdrawn_reason text check (char_length(btrim(withdrawn_reason)) between 3 and 500),
  investment_id uuid not null references core.investment (id),
  portfolio_company_id uuid not null references core.portfolio_company (id),
  -- A class entered through the same position (the guard below).
  security_class_id uuid not null references mon.security_class (id),
  right_type text not null references core.taxonomy_term (code) check (right_type like 'right_type.%'),
  -- The right in plain words; a quotation inside is 150 characters at most (a staging rule).
  summary text not null check (char_length(btrim(summary)) between 1 and 4000),
  -- Whether the right changes who gets what in a sale of the company today; null while nobody
  -- has said, which stops the waterfall as a yes does.
  affects_waterfall boolean,
  -- What the person who gave the right wrote beside it.
  note text check (char_length(btrim(note)) between 1 and 4000),
  -- Where it was read (SEC-9.4), the staged row it was promoted from, and the reading of a term
  -- document when it came from one.
  source_document_id uuid references doc.document (id),
  source_page integer check (source_page >= 1),
  source_locator text check (char_length(source_locator) <= 200),
  source_note text check (char_length(btrim(source_note)) between 1 and 4000),
  intake_row_id uuid not null unique references stg.intake_row (id),
  extraction_run_id uuid references doc.extraction_run (id),
  prompt_version text,
  model_id text,
  -- Who submitted the staged row, everyone who corrected it, in order, and who approved it.
  entered_by uuid not null references core.app_user (id),
  changed_by uuid[] not null default '{}',
  approved_by uuid not null references core.app_user (id),
  approved_at timestamptz not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  unique (record_key, version),
  constraint first_version_is_its_record_key check ((version = 1) = (record_key = id)),
  constraint revision_reason_from_version_2 check (version = 1 or revision_reason is not null),
  constraint withdrawn_reason_when_withdrawn check ((state = 'Withdrawn') = (withdrawn_reason is not null)),
  constraint document_or_note check (source_document_id is not null or source_note is not null),
  constraint reading_all_or_none
    check ((extraction_run_id is null) = (prompt_version is null) and (extraction_run_id is null) = (model_id is null)),
  constraint changed_by_names_people check (array_position(changed_by, null) is null)
);
create unique index security_right_current_record_idx on mon.security_right (record_key) where state = 'Current';
create index security_right_investment_idx on mon.security_right (investment_id);
create index security_right_class_idx on mon.security_right (security_class_id);
call pb.add_standard_columns_trigger('mon.security_right');

create or replace function mon.guard_security_right() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    perform mon.check_security_record_update('right', to_jsonb(old), to_jsonb(new));
    return new;
  end if;
  perform mon.check_security_record_insert('right', tg_relid::regclass, to_jsonb(new));
  perform mon.check_security_class_position(new.security_class_id, new.investment_id, 'the class of a right');
  return new;
end $$;
create trigger guard_right before insert or update on mon.security_right
  for each row execute function mon.guard_security_right();
create trigger no_delete before delete on mon.security_right
  for each row execute function pb.reject_mutation();
create constraint trigger superseded_by_later_version after update on mon.security_right
  deferrable initially deferred
  for each row when (new.state = 'Superseded' and old.state <> 'Superseded')
  execute function mon.check_security_record_superseded('right');
create constraint trigger taken_in after insert on mon.security_right
  deferrable initially deferred for each row execute function mon.check_security_taken_in();

----------------------------------------------------------------------------------------------
-- History, grants and policies.
----------------------------------------------------------------------------------------------
call audit.add_history('mon.security_class');
call audit.add_history('mon.security_class_version');
call audit.add_history('mon.security_right');

-- Exactly what the policies allow: records are inserted whole and never deleted; a class takes a
-- corrected name or type, and a version of its terms or of a right only the columns of its two
-- moves.
grant select, insert on mon.security_class, mon.security_class_version, mon.security_right to pb_app;
grant update (short_name, security_type) on mon.security_class to pb_app;
grant update (state, withdrawn_reason) on mon.security_class_version, mon.security_right to pb_app;

alter table mon.security_class enable row level security;
alter table mon.security_class force row level security;
alter table mon.security_class_version enable row level security;
alter table mon.security_class_version force row level security;
alter table mon.security_right enable row level security;
alter table mon.security_right force row level security;

-- A record follows the position it was entered through (pb.investment_visible asks
-- core.investment, so the wall applies exactly once), and of those who can open the position
-- only the working roles and the system actor read it: a viewer, investor relations and a
-- platform admin are given nothing, though they can open the position (SEC-5.4).
create policy read_working_roles on mon.security_class for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.security_class for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
create policy correct_service on mon.security_class for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id));

create policy read_working_roles on mon.security_class_version for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.security_class_version for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
-- Two update policies, one per move. The row as it will be must pass one of them, so the system
-- actor supersedes and never withdraws, and an approver withdraws and never supersedes.
create policy supersede_service on mon.security_class_version for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id) and state = 'Superseded');
create policy withdraw_approver on mon.security_class_version for update to pb_app
  using (pb.has_role('approver') and pb.investment_visible(investment_id))
  with check (pb.has_role('approver') and pb.investment_visible(investment_id) and state = 'Withdrawn');

create policy read_working_roles on mon.security_right for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and pb.investment_visible(investment_id));
create policy insert_service on mon.security_right for insert to pb_app
  with check (pb.has_role('service') and pb.investment_visible(investment_id));
create policy supersede_service on mon.security_right for update to pb_app
  using (pb.has_role('service') and pb.investment_visible(investment_id))
  with check (pb.has_role('service') and pb.investment_visible(investment_id) and state = 'Superseded');
create policy withdraw_approver on mon.security_right for update to pb_app
  using (pb.has_role('approver') and pb.investment_visible(investment_id))
  with check (pb.has_role('approver') and pb.investment_visible(investment_id) and state = 'Withdrawn');

-- The history is no wider than the table (the pattern of migration 0027): the three roles that
-- read history, inside the wall of the position each image names.
drop policy history_read on mon.security_class_history;
create policy history_read on mon.security_class_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
drop policy history_read on mon.security_class_version_history;
create policy history_read on mon.security_class_version_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));
drop policy history_read on mon.security_right_history;
create policy history_read on mon.security_right_history for select to pb_app
  using (pb.has_any_role(array['operations', 'approver', 'auditor'])
    and pb.investment_visible((row_image->>'investment_id')::uuid));

----------------------------------------------------------------------------------------------
-- A securities intake file holds one position's rows, so it is walled like them: read only by
-- someone who reads a row of it (the row policy of migration 0009 applies inside the subquery).
-- A file refused whole holds no rows and is shown only in the answer to its upload. Every other
-- source reads as migration 0006 set it.
----------------------------------------------------------------------------------------------
drop policy read_review on stg.intake_file;
create policy read_review on stg.intake_file for select to pb_app
  using (pb.has_any_role(array['operations', 'deal_team', 'approver', 'auditor', 'service'])
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or exists (select 1 from stg.intake_row r where r.intake_file_id = intake_file.id)));
-- An update with no WHERE clause meets the update policies alone, so they carry the same clause:
-- a file its writer does not read is not changed either. The roles stay as migrations 0006 and
-- 0007 set them.
drop policy write_update on stg.intake_file;
create policy write_update on stg.intake_file for update to pb_app
  using (pb.has_any_role(array['operations', 'service'])
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or exists (select 1 from stg.intake_row r where r.intake_file_id = intake_file.id)))
  with check (pb.has_any_role(array['operations', 'service'])
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or exists (select 1 from stg.intake_row r where r.intake_file_id = intake_file.id)));
drop policy review_update on stg.intake_file;
create policy review_update on stg.intake_file for update to pb_app
  using (pb.has_role('deal_team')
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or exists (select 1 from stg.intake_row r where r.intake_file_id = intake_file.id)))
  with check (pb.has_role('deal_team')
    and (source not in ('securities_form', 'securities_template', 'securities_reading')
      or exists (select 1 from stg.intake_row r where r.intake_file_id = intake_file.id)));

-- A row would open its file to whoever reads the row, so a row goes, by insert or by update, only
-- into a file its writer reads; the system actor, which stages every securities intake, writes
-- the first row of a file that no one reads yet. Every source reads its file at once but a
-- securities one, so nothing else changes. The roles and the wall clauses of migrations 0006
-- and 0009 stay.
drop policy write_insert on stg.intake_row;
create policy write_insert on stg.intake_row for insert to pb_app
  with check (pb.has_any_role(array['operations', 'service'])
    and (pb.has_role('service')
      or exists (select 1 from stg.intake_file f where f.id = intake_row.intake_file_id)));
drop policy write_update on stg.intake_row;
create policy write_update on stg.intake_row for update to pb_app
  using (pb.has_any_role(array['operations', 'service']) and pb.intake_row_visible(payload))
  with check (pb.has_any_role(array['operations', 'service']) and pb.intake_row_visible(payload)
    and (pb.has_role('service')
      or exists (select 1 from stg.intake_file f where f.id = intake_row.intake_file_id)));
drop policy review_update on stg.intake_row;
create policy review_update on stg.intake_row for update to pb_app
  using (pb.has_role('deal_team') and pb.intake_row_visible(payload))
  with check (pb.has_role('deal_team') and pb.intake_row_visible(payload)
    and exists (select 1 from stg.intake_file f where f.id = intake_row.intake_file_id));

-- And whoever writes it, a row of a securities file names the position it was filed for, the
-- position of every other row of its file: an unlinked row would be every reviewer's, and a row of
-- another position that position's readers', and either would open the file to them. Checked once
-- the statement's rows are written, so the first row of a new file is checked too, and under the
-- writer's own row-level security: a writer other than the system actor reads the file (the
-- policies above), so reads its rows, all of one position; the system actor reads every row.
create or replace function stg.check_securities_row() returns trigger
language plpgsql as $$
declare
  file_source text;
  position_id uuid;
begin
  select f.source into file_source from stg.intake_file f where f.id = new.intake_file_id;
  if not found then
    raise exception 'a staged row is written only into a file its writer reads' using errcode = '42501';
  end if;
  if file_source not in ('securities_form', 'securities_template', 'securities_reading') then
    return null;
  end if;
  position_id := (new.payload->'link'->>'investmentId')::uuid;
  if position_id is null then
    raise exception 'a row of a securities intake names the position it was filed for'
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from stg.intake_row r
    where r.intake_file_id = new.intake_file_id and r.id <> new.id
      and (r.payload->'link'->>'investmentId')::uuid is distinct from position_id
  ) then
    raise exception 'a securities intake file holds the rows of one position'
      using errcode = 'check_violation';
  end if;
  return null;
end $$;
create trigger one_position_per_securities_file after insert or update of intake_file_id, payload
  on stg.intake_row for each row execute function stg.check_securities_row();
