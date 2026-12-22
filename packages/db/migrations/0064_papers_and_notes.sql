-- 0064 The papers of a deal, and what a person writes down about a call or a meeting (docs/03
-- sections 3 and 6, docs/05 SEC-5.3, SEC-6.4, SEC-9.1 and SEC-13.2, docs/18 sections 4 and 6,
-- decision 0041 D24).
--
-- A saved book takes the migrations it lacks in the order of their numbers, whichever it has. So
-- no policy of another migration is made again here: each new wall is a policy of its own that
-- must hold beside the ones there are ("as restrictive"), whatever they say. One function, two
-- checks and one key are made again, and each says from where.
--
-- Rollback note: delete the documents of deals and the interactions written by hand with their
-- tasks and attendees; give the documents typed doc_type.investment_memo the type doc_type.other,
-- delete that term and give doc_type.other the sort order 16 again; drop the policies deal_wall and follows_document on doc.document,
-- doc.extraction_run and stg.extracted_value, about_wall and write_by_hand on rel.interaction and
-- note_wall on ops.task; drop rel.interaction_history and the trigger record_history of
-- rel.interaction; create rel.guard_interaction() as migration 0026 wrote it; drop the checks
-- document_one_home, interaction_by_hand, interaction_captured and interaction_about_one; add
-- "type in ('email', 'meeting', 'call', 'event')" and "removed_at is not null or subject_hash is
-- not null" to rel.interaction again and set source_message_id not null; drop the columns
-- opportunity_id of doc.document and note, opportunity_id and investment_id of rel.interaction;
-- and make the unique key of doc.document (source_system, source_item_id) again.

----------------------------------------------------------------------------------------------
-- doc.document: a paper can be a deal's. Until the deal closes it has no position, and a paper of
-- no position was open to everyone. It has one home: a deal, or a position with its fund, or a
-- fund, never a deal and one of the others, so exactly one wall decides who reads it. When the
-- deal closes nothing is moved or copied: each position finds the papers of the deal that made it.
----------------------------------------------------------------------------------------------
alter table doc.document
  add column opportunity_id uuid references deal.opportunity (id),
  add constraint document_one_home
    check (opportunity_id is null or (investment_id is null and sponsor_fund_id is null));
create index document_opportunity_idx on doc.document (opportunity_id);
comment on column doc.document.opportunity_id is
  'The deal the paper belongs to. Its wall is the wall of that deal, before and after the deal closes.';

-- The paper a deal is judged on had no type of its own (docs/04 M3).
insert into core.taxonomy_term (domain, code, label, sort_order) values
  ('doc_type', 'doc_type.investment_memo', 'Investment memo', 16);
update core.taxonomy_term set sort_order = 17 where code = 'doc_type.other';

-- The same content is one document for each deal, and one for everything else. With one for all,
-- somebody outside the wall of a deal who adds the same file would be told it is there.
alter table doc.document drop constraint document_source_system_source_item_id_key;
create unique index document_source_item_key
  on doc.document (source_system, source_item_id, opportunity_id) nulls not distinct;

-- Whoever may not open the deal does not see that the document exists (SEC-5.3): no list, no
-- search, no file, no count.
create policy deal_wall on doc.document as restrictive for all to pb_app
  using (opportunity_id is null or pb.opportunity_visible(opportunity_id))
  with check (opportunity_id is null or pb.opportunity_visible(opportunity_id));

-- A reading and its figures carry the position of their document and are walled by it. One that
-- has no position is read where its document is.
create policy follows_document on doc.extraction_run as restrictive for all to pb_app
  using (investment_id is not null or exists (select 1 from doc.document d where d.id = document_id))
  with check (investment_id is not null or exists (select 1 from doc.document d where d.id = document_id));
create policy follows_document on stg.extracted_value as restrictive for all to pb_app
  using (investment_id is not null or exists (select 1 from doc.extraction_run r where r.id = run_id))
  with check (investment_id is not null or exists (select 1 from doc.extraction_run r where r.id = run_id));

----------------------------------------------------------------------------------------------
-- rel.interaction: a call, a meeting or a note a person writes down. A captured message has the id
-- the mailbox gave it; one written by hand has none, and that is what tells them apart. The words
-- of a person have a column of their own, which a captured message can never fill: the rule
-- against a raw body of a mail stays as it is (rule 4, SEC-6.4) and the database holds to it.
-- What it is about is its sponsor and, where it says so, one deal or one position of that sponsor.
----------------------------------------------------------------------------------------------
alter table rel.interaction
  add column note text check (note is null or char_length(note) between 1 and 4000),
  add column opportunity_id uuid references deal.opportunity (id),
  add column investment_id uuid references core.investment (id),
  alter column source_message_id drop not null;
comment on column rel.interaction.note is
  'What a person wrote about a call or a meeting. Never the text of a message: a captured one (source_message_id is set) has none.';
comment on column rel.interaction.source_message_id is
  'The id the mailbox gave a captured message. Null: a person wrote it down by hand.';

-- As migration 0026 wrote it, and a note of its own beside a call and a meeting.
alter table rel.interaction drop constraint interaction_type_check;
alter table rel.interaction add constraint interaction_type_check
  check (type in ('email', 'meeting', 'call', 'event', 'note'));
-- Migration 0026: "a live one has a subject hash". That is now said of a captured one alone.
alter table rel.interaction drop constraint interaction_check;
alter table rel.interaction
  add constraint interaction_captured check (source_message_id is null
    or (type <> 'note' and note is null and (removed_at is not null or subject_hash is not null))),
  add constraint interaction_by_hand check (source_message_id is not null
    or (type in ('call', 'meeting', 'note')
      and (note is null) = (removed_at is not null)
      and num_nonnulls(subject_hash, ai_summary, prompt_id, prompt_version, model_id) = 0)),
  add constraint interaction_about_one check (num_nonnulls(opportunity_id, investment_id) <= 1);
create index interaction_opportunity_idx on rel.interaction (opportunity_id, occurred_at desc)
  where opportunity_id is not null;
create index interaction_investment_idx on rel.interaction (investment_id, occurred_at desc)
  where investment_id is not null;

-- As migration 0026 wrote it for a captured message, which changes only by being removed. What a
-- person wrote by hand its writer can put right: what kind it was, the day, the words. Whose it is
-- and what it is about stay.
create or replace function rel.guard_interaction() returns trigger
language plpgsql as $$
declare
  correctable constant text[] := array['type', 'occurred_at', 'note', 'removed_at', 'updated_at', 'updated_by', 'row_version'];
begin
  if old.removed_at is not null then
    raise exception 'interaction % was removed and cannot change', old.id using errcode = 'P0001';
  end if;
  if old.source_message_id is null then
    if (to_jsonb(new) - correctable) <> (to_jsonb(old) - correctable) then
      raise exception 'a note keeps its writer and what it is about' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.removed_at is null or new.id <> old.id or new.sponsor_id <> old.sponsor_id
     or new.type <> old.type or new.occurred_at <> old.occurred_at
     or new.captured_by <> old.captured_by
     or new.source_message_id is distinct from old.source_message_id
     or new.opportunity_id is distinct from old.opportunity_id
     or new.investment_id is distinct from old.investment_id then
    raise exception 'an interaction changes only by being removed' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Beside the wall of its sponsor, the wall of the deal or the position it is about.
create policy about_wall on rel.interaction as restrictive for all to pb_app
  using ((opportunity_id is null or pb.opportunity_visible(opportunity_id))
    and (investment_id is null or pb.investment_visible(investment_id)))
  with check ((opportunity_id is null or pb.opportunity_visible(opportunity_id))
    and (investment_id is null or pb.investment_visible(investment_id)));
-- Capture asks for an opt-in (SEC-13.1). Writing something down is a person's own act and needs
-- none, in their own name and inside the walls. They correct and remove it by the policy that is
-- there for a captured one (remove_own).
create policy write_by_hand on rel.interaction for insert to pb_app
  with check (source_message_id is null
    and captured_by = pb.current_user_id()
    and pb.has_any_role(array['deal_team', 'approver', 'operations'])
    and pb.can_see_walled('sponsor', sponsor_id));

-- The earlier words of a corrected note stay (SEC-9.1). Only what was written by hand is kept: a
-- captured message a person removes leaves nothing of its content behind (SEC-13.2), and an image
-- of it would. The history is read where the note is read, and nowhere else.
call audit.add_history('rel.interaction');
drop trigger record_history on rel.interaction;
create trigger record_history after insert or update on rel.interaction
  for each row when (new.source_message_id is null) execute function audit.record_history();
drop policy history_read on rel.interaction_history;
create policy history_read on rel.interaction_history for select to pb_app
  using (exists (select 1 from rel.interaction i where i.id = row_id));

----------------------------------------------------------------------------------------------
-- ops.task: the next step a note asks for is a task about that note. Every signed-in user reads a
-- task, and its title can say what the note says, so this one is read where its note is.
----------------------------------------------------------------------------------------------
create policy note_wall on ops.task as restrictive for all to pb_app
  using (regarding_entity <> 'rel.interaction'
    or exists (select 1 from rel.interaction i where i.id = regarding_id))
  with check (regarding_entity <> 'rel.interaction'
    or exists (select 1 from rel.interaction i where i.id = regarding_id));
create index task_regarding_idx on ops.task (regarding_entity, regarding_id);
