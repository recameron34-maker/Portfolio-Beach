/**
 * Data classification registry (docs/05 SEC-2.1). Every business table has a default class and
 * any column that differs is listed explicitly. `pnpm check:classification` fails CI when a table
 * or column exists in the database without a class here, or when an entry here names something
 * that no longer exists.
 */
export type DataClass =
  'restricted_mnpi' | 'restricted_payment' | 'confidential_personal' | 'internal' | 'public';

export interface TableClassification {
  /** Class for every column unless overridden. */
  default: DataClass;
  columns?: Record<string, DataClass>;
  /** Retention policy reference (SEC-6.5); 'books_and_records' means the firm's books-and-records period. */
  retention: 'books_and_records' | 'operational_2y' | 'session' | 'permanent';
}

/** Columns that are always internal metadata, whatever the table's class. */
export const METADATA_COLUMNS: readonly string[] = [
  'id',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'row_version',
  'deleted_at',
  'currency',
  'status',
  'state',
  'calc_version',
  'prompt_version',
  'model_id',
  'extraction_run_id',
  'source_document_id',
  'source_page',
  'source_locator',
  'taken_out_by',
];

/**
 * The columns of a versioned securities record classed below its table (decision 0035): who
 * submitted, changed and approved a version is personal; its number, state and approval time say
 * nothing about the company.
 */
const SECURITY_VERSION_COLUMNS: Record<string, DataClass> = {
  version: 'internal',
  state: 'internal',
  approved_at: 'internal',
  entered_by: 'confidential_personal',
  changed_by: 'confidential_personal',
  approved_by: 'confidential_personal',
};

export const CLASSIFICATION: Record<string, TableClassification> = {
  'core.app_user': {
    default: 'confidential_personal',
    retention: 'books_and_records',
    columns: { is_active: 'internal' },
  },
  'core.taxonomy_term': { default: 'internal', retention: 'permanent' },
  'core.sponsor': {
    default: 'internal',
    retention: 'books_and_records',
    columns: { tier: 'restricted_mnpi', description: 'restricted_mnpi' },
  },
  'core.sponsor_fund': {
    default: 'internal',
    retention: 'books_and_records',
    columns: {
      size_target: 'restricted_mnpi',
      size_hard_cap: 'restricted_mnpi',
      size_final: 'restricted_mnpi',
      // What the fund's own documents state, which it gives its investors in confidence.
      management_fee: 'restricted_mnpi',
      carried_interest: 'restricted_mnpi',
      preferred_return: 'restricted_mnpi',
      investment_period_end: 'restricted_mnpi',
      term_end: 'restricted_mnpi',
      // When its manager raises again, how far it is invested and what we said last time.
      next_raise_on: 'restricted_mnpi',
      invested_share: 'restricted_mnpi',
      invested_as_of: 'restricted_mnpi',
      decided_by: 'restricted_mnpi',
      wanted_to_see: 'restricted_mnpi',
    },
  },
  // A name nobody may invest in unasked and why: that it is on the list is what is restricted.
  'core.restricted_name': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'core.fund_alias': { default: 'internal', retention: 'books_and_records' },
  // Another name of a vehicle, a sponsor or a client (migration 0055): a client's name is client
  // data, so the table takes the class of core.client.
  'core.record_alias': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'core.company_alias': { default: 'internal', retention: 'books_and_records' },
  'core.portfolio_company': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    // Where a company has its head office is as widely known as its name.
    columns: {
      name: 'internal',
      canonical_name: 'internal',
      hq_city: 'internal',
      hq_country: 'internal',
      hq_latitude: 'internal',
      hq_longitude: 'internal',
    },
  },
  'core.fund_holding': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'core.vehicle': { default: 'internal', retention: 'books_and_records' },
  'core.investment': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'core.client': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { looked_after_by: 'confidential_personal', stand_in: 'confidential_personal' },
  },
  'core.commitment': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'core.lp_commitment': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // Published rates (migration 0101): of no position and no client, and every converted figure stands on them.
  'core.exchange_rate': { default: 'internal', retention: 'books_and_records' },
  'core.match_guard': { default: 'internal', retention: 'permanent' },
  // Why something was taken back or joined is in a person's own words and may name a deal; what a
  // join did holds what the record said before (moved); who asked and who decided is personal.
  'core.book_correction': {
    default: 'internal',
    retention: 'books_and_records',
    columns: {
      reason: 'restricted_mnpi',
      decision_reason: 'restricted_mnpi',
      moved: 'restricted_mnpi',
      asked_by: 'confidential_personal',
      decided_by: 'confidential_personal',
    },
  },
  'core.wall': { default: 'internal', retention: 'books_and_records' },
  'core.wall_member': { default: 'confidential_personal', retention: 'books_and_records' },
  'core.walled_record': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.quarterly_performance': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.credit_terms': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.credit_performance': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.valuation': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.valuation_approval': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.capital_notice': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      urgency_flag: 'internal',
      wire_change_flag: 'internal',
      funded_at: 'internal',
      funded_by: 'confidential_personal',
    },
  },
  'mon.cash_flow': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // What a schedule or a capital account statement states about a position (migration 0055).
  'mon.position_statement': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // What a sponsor's fund states of one company it holds at a date (migration 0057).
  'mon.fund_holding_value': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // What a vehicle plans to commit in a year (migration 0059): of the class of its commitments.
  'mon.pacing_plan': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.realization_outlook': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // The wire instruction register (migration 0013, SEC-12.2): payment data by default. The bank
  // details are ciphertext and the masked form still names the bank; who proposed and who called
  // back are personal; the counterparty, the version and the callback bookkeeping are operational.
  'mon.wire_instruction': {
    default: 'restricted_payment',
    retention: 'books_and_records',
    columns: {
      sponsor_fund_id: 'internal',
      investment_id: 'restricted_mnpi',
      counterparty_name: 'internal',
      version: 'internal',
      proposed_by: 'confidential_personal',
      proposed_at: 'internal',
      source_note: 'internal',
      callback_by: 'confidential_personal',
      callback_at: 'internal',
      callback_number_source: 'internal',
      callback_result: 'internal',
      verified_at: 'internal',
      rejection_reason: 'internal',
      active: 'internal',
    },
  },
  // A trade ticket releases money (SEC-12.3): the amount, the funding date and the instruction it
  // names are payment data; the notice it funds is MNPI; the people are personal.
  'mon.trade_ticket': {
    default: 'restricted_payment',
    retention: 'books_and_records',
    columns: {
      capital_notice_id: 'restricted_mnpi',
      prepared_by: 'confidential_personal',
      prepared_at: 'internal',
      approved_by: 'confidential_personal',
      approved_at: 'internal',
      withdrawn_reason: 'internal',
    },
  },
  'mon.deal_change_request': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      owner_id: 'confidential_personal',
      submitted_by: 'confidential_personal',
      applied_by: 'confidential_personal',
      applied_period: 'internal',
      applied_at: 'internal',
      rejection_reason: 'internal',
    },
  },
  // The sponsor's underwritten base case (migration 0021): the plan, the exit terms, the returns
  // and where they come from are MNPI. Who entered and who confirmed a case is personal; the
  // version, the form and the two times say nothing about the company.
  'mon.underwriting_case': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      version: 'internal',
      form: 'internal',
      entered_by: 'confidential_personal',
      entered_at: 'internal',
      confirmed_by: 'confidential_personal',
      confirmed_at: 'internal',
    },
  },
  'mon.underwriting_case_point': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // A valuation suggestion (migration 0023): a mark worked out from a sponsor's statement or
  // report, its inputs, where each was read and who stood behind them. No column is classed
  // lower than the table: who decided on a suggestion, and when, says a mark is about to move.
  // (The bookkeeping columns every table shares stay internal, as everywhere.)
  'mon.valuation_suggestion': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // Securities held in a company (migration 0060, decision 0035): a capital structure, its terms
  // and the rights that go with them are MNPI, and so are the reasons and notes, which describe
  // the company. Who submitted, changed and approved a version is personal; the version number,
  // its state, its record's key and the approval time say nothing about the company.
  'mon.security_class': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.security_class_version': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: SECURITY_VERSION_COLUMNS,
  },
  'mon.security_right': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { ...SECURITY_VERSION_COLUMNS, record_key: 'internal' },
  },
  // Capitalization tables, their lines and capital events (migration 0061): the counts, the holder
  // groups, the events and their reasons are MNPI. A record's key, like its version number, says
  // nothing about the company.
  'mon.capital_table': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { ...SECURITY_VERSION_COLUMNS, record_key: 'internal' },
  },
  'mon.capital_table_line': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'mon.capital_event': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { ...SECURITY_VERSION_COLUMNS, record_key: 'internal' },
  },
  // Our holdings and our share of a vehicle (migration 0062): our shares, our cost and our share
  // of a vehicle are MNPI like the company's own counts, and so are the cash flow and the event a
  // movement names. A record's key, like its version number, says nothing about the company.
  'mon.holding_movement': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { ...SECURITY_VERSION_COLUMNS, record_key: 'internal' },
  },
  'mon.vehicle_interest': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { ...SECURITY_VERSION_COLUMNS, record_key: 'internal' },
  },
  // Who said that the classes on record are all the company has, and when (migration 0062): what
  // was said is about the company; the person is personal, and the order of the statements says
  // nothing about it.
  'mon.class_list_statement': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { stated_by: 'confidential_personal', stated_at: 'internal', sequence: 'internal' },
  },
  // The pipeline (migration 0013): a named deal, its sponsor, size and stage are MNPI from the day
  // it is sourced; the lead is personal; the scenario tag is test bookkeeping.
  'deal.opportunity': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { owner_id: 'confidential_personal', scenario_tag: 'internal' },
  },
  'deal.opportunity_stage_history': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { command: 'internal', changed_by: 'confidential_personal', changed_at: 'internal' },
  },
  'deal.diligence_task': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      owner_id: 'confidential_personal',
      due_date: 'internal',
      required_for_ic: 'internal',
      evidence_document_id: 'internal',
      background_check_id: 'internal',
    },
  },
  'deal.ic_decision': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      memo_document_id: 'internal',
      paper_id: 'internal',
      recorded_by: 'confidential_personal',
    },
  },
  // What each member said and which way they voted is personal; who votes at all is too.
  'deal.ic_vote': {
    default: 'confidential_personal',
    retention: 'books_and_records',
    columns: { opportunity_id: 'internal', paper_id: 'internal' },
  },
  'deal.committee': { default: 'confidential_personal', retention: 'books_and_records' },
  'deal.pass_follow_up': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { recorded_by: 'confidential_personal' },
  },
  // A conflict check names the records it compared; a match is read only with the record itself.
  'deal.conflict_check': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { checked_by: 'confidential_personal' },
  },
  'deal.conflict_match': { default: 'restricted_mnpi', retention: 'books_and_records' },
  // That a person or a company was checked, by whom and with which word (decision 0040 D6): personal
  // throughout. What was found is not here at all.
  'deal.background_check': {
    default: 'confidential_personal',
    retention: 'books_and_records',
    columns: { opportunity_id: 'internal' },
  },
  'deal.paper_part': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { part: 'internal' },
  },
  'deal.paper': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      kind: 'internal',
      version: 'internal',
      media_type: 'internal',
      byte_size: 'internal',
      sha256: 'internal',
      names: 'internal',
      sent_by: 'confidential_personal',
    },
  },
  'deal.split': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      version: 'internal',
      basis: 'internal',
      follows_policy: 'internal',
      prepared_by: 'confidential_personal',
      decided_by: 'confidential_personal',
      decided_at: 'internal',
    },
  },
  'deal.split_line': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'deal.allocation': { default: 'restricted_mnpi', retention: 'books_and_records' },
  'deal.closing': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      ops_confirmed_by: 'confidential_personal',
      ops_confirmed_at: 'internal',
      reopen_reason: 'internal',
    },
  },
  // The checklist says which closing documents were received, not what they say; who signed is a
  // person.
  'deal.closing_item': {
    default: 'internal',
    retention: 'books_and_records',
    columns: { signed_by: 'confidential_personal' },
  },
  'deal.closing_confirmation': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { confirmed_by: 'confidential_personal' },
  },
  'deal.legal_term': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: { confirmed_by: 'confidential_personal', confirmed_at: 'internal' },
  },
  // Contacts, captured interactions and the capture opt-in (docs/04 M6): names and addresses, mail
  // metadata and summaries, and who opted in are personal (docs/05 section 2). Which prompt wrote
  // a summary says nothing about a person. The words a person writes down about a call or a meeting
  // (note, migration 0064) are of the class of a summary. The retention of the captured rows is a
  // default that Compliance confirms before a real mailbox is connected (SEC-6.5).
  'rel.contact': { default: 'confidential_personal', retention: 'books_and_records' },
  // Investor relations (migration 0102): people at our clients, what is kept of each client, which
  // names them and may name a vehicle, and the answers the firm gives to everyone who asks.
  'rel.client_person': { default: 'confidential_personal', retention: 'books_and_records' },
  'rel.client_record': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      people_there: 'confidential_personal',
      people_here: 'confidential_personal',
      next_step_by: 'confidential_personal',
    },
  },
  'rel.client_answer': {
    default: 'internal',
    retention: 'books_and_records',
    columns: { approved_by: 'confidential_personal' },
  },
  'rel.capture_optin': { default: 'confidential_personal', retention: 'operational_2y' },
  'rel.interaction': {
    default: 'confidential_personal',
    retention: 'operational_2y',
    columns: { prompt_id: 'internal', prompt_version: 'internal', model_id: 'internal' },
  },
  'rel.interaction_attendee': { default: 'confidential_personal', retention: 'operational_2y' },
  // A reporting package is client data (migration 0019): which client, which period and what the
  // QA engine found on its positions. Who prepared, submitted (migration 0024), reviewed and
  // released it is personal; the workflow columns say nothing about a client. Its send backs
  // (migration 0032) carry the reasons a client's report was found wrong: client data too.
  'rpt.package': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      send_backs: 'restricted_mnpi',
      prepared_by: 'confidential_personal',
      submitted_by: 'confidential_personal',
      reviewer_id: 'confidential_personal',
      released_by: 'confidential_personal',
      approved_at: 'internal',
      released_at: 'internal',
      state: 'internal',
      version: 'internal',
      content_hash: 'internal',
    },
  },
  'rpt.qa_result': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      approver_id: 'confidential_personal',
      overridden_at: 'internal',
      run_no: 'internal',
      rule: 'internal',
      passed: 'internal',
    },
  },
  // Report overrides (migration 0036, SEC-2.1): a person's decision on one element of a
  // client's package and the reasons for setting and withdrawing it, the client's restricted
  // data as the package's send backs are. Who set and who withdrew it is personal; when is
  // workflow metadata, as the package's own times.
  'rpt.override': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      set_by: 'confidential_personal',
      withdrawn_by: 'confidential_personal',
      set_at: 'internal',
      withdrawn_at: 'internal',
    },
  },
  // The disclosure library (migration 0034, SEC-2.1): the firm's own wording, by code, with no
  // client or position in it. An Approved version is published (Public in docs/05) once a report
  // prints it, but the same columns hold Drafts, so they take the stricter class. Who wrote and
  // who approved a version is personal.
  'rpt.disclosure': {
    default: 'internal',
    retention: 'books_and_records',
    columns: {
      written_by: 'confidential_personal',
      approved_by: 'confidential_personal',
    },
  },
  // The approved statistics register (migration 0037, SEC-2.1): a number about the firm, counted
  // over the positions on no wall, with no client, company or position in it; printed in client
  // documents once approved, but the same columns hold proposals and withdrawn figures, so they
  // take the class of the firm's internal records. Who proposed, approved and withdrew a
  // statistic is personal; the reason for a withdrawal is the firm's own note.
  'rpt.approved_statistic': {
    default: 'internal',
    retention: 'books_and_records',
    columns: {
      proposed_by: 'confidential_personal',
      approver_id: 'confidential_personal',
      withdrawn_by: 'confidential_personal',
    },
  },
  // The distribution log (migration 0038, SEC-2.1): which file of a client's Released package
  // was sent, when, and with a note, is client data, as the package is. The recipient is a
  // person's name, and so is who recorded it: personal. The ids, the version, the file's hash
  // and the times say nothing of a client, as the package's own workflow columns.
  'rpt.distribution_log': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      package_id: 'internal',
      file_id: 'internal',
      version: 'internal',
      file_sha256: 'internal',
      recipient: 'confidential_personal',
      recorded_by: 'confidential_personal',
      recorded_at: 'internal',
    },
  },
  // The kept file of an approved package (migration 0028, SEC-2.1): its bytes are the client's
  // report, and its name tells the period and the basis; how the file was made and the hashes
  // that identify it say nothing about a client, as the package's own workflow columns. The
  // vehicle a file is for (migration 0031) is a place among the content's vehicles, a count
  // from 1 and never a name, so it says nothing of a client either.
  'rpt.report_file': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      code: 'internal',
      template_version: 'internal',
      format: 'internal',
      vehicle_ref: 'internal',
      media_type: 'internal',
      byte_size: 'internal',
      sha256: 'internal',
      content_hash: 'internal',
      locked_at: 'internal',
    },
  },
  // An issue of the weekly report (the weekly issue migration, SEC-2.1): its content is the portfolio's
  // figures and names its positions and its issuer; the dates, the count it holds and the hash
  // say nothing of a position it does not hold. Two columns count past the walls, so they take
  // the table's class (decision 0031, D29 as amended; SEC-5.3): the count of the positions on
  // record that an issue made before migration 0039 keeps, which counts positions behind a
  // wall, and the version, the order of a date's issues, counted over every issue of the date,
  // read or not, so a gap in it says that an issue a reader cannot read exists (never answered,
  // shown or logged: decision 0031, "As built: issue 68"). Who issued it is personal.
  'rpt.weekly_issue': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      as_of: 'internal',
      period_end: 'internal',
      content_hash: 'internal',
      positions_held: 'internal',
      issued_by: 'confidential_personal',
      issued_at: 'internal',
    },
  },
  // The document index (migration 0011): what a document is about is MNPI (its title, links,
  // period, text excerpt and search vector); where it sits in the store and how it was handled are
  // operational metadata. Who classified it is personal.
  'doc.document': {
    default: 'restricted_mnpi',
    retention: 'books_and_records',
    columns: {
      source_system: 'internal',
      source_item_id: 'internal',
      folder: 'internal',
      confidentiality: 'internal',
      content_hash: 'internal',
      size_bytes: 'internal',
      page_count: 'internal',
      received_at: 'internal',
      indexed_at: 'internal',
      review_status: 'internal',
      classification_confidence: 'internal',
      classified_by: 'confidential_personal',
      classified_at: 'internal',
      duplicate_of_id: 'internal',
    },
  },
  'doc.expected_document': { default: 'internal', retention: 'books_and_records' },
  // That a manager was reminded of a document: which, on which day, by whom. No text, no address.
  'doc.expected_reminder': {
    default: 'internal',
    retention: 'books_and_records',
    columns: { contact_id: 'confidential_personal', created_by: 'confidential_personal' },
  },
  // How two papers about the same stand (migration 0099): their ids and one word.
  'doc.paper_pair': { default: 'internal', retention: 'books_and_records' },
  // A run's bookkeeping (schema, prompt, state, tokens, cost, retries); the figures are on its values.
  'doc.extraction_run': {
    default: 'internal',
    retention: 'operational_2y',
    columns: {
      requested_by: 'confidential_personal',
      approved_by: 'confidential_personal',
      promoted_record_id: 'restricted_mnpi',
    },
  },
  'ops.schema_migration': { default: 'internal', retention: 'permanent' },
  'ops.feature_flag': { default: 'internal', retention: 'permanent' },
  'ops.task': {
    default: 'internal',
    retention: 'operational_2y',
    // A client's question names who asked at the client; what was answered can be a figure.
    columns: {
      title: 'restricted_mnpi',
      asked_by: 'confidential_personal',
      closing_note: 'restricted_mnpi',
      closed_by: 'confidential_personal',
    },
  },
  // Where somebody is, and what is said of a record, which can be anything the record holds.
  'ops.schedule_entry': {
    default: 'internal',
    retention: 'operational_2y',
    columns: {
      title: 'restricted_mnpi',
      place: 'confidential_personal',
      note: 'restricted_mnpi',
      cancelled_by: 'confidential_personal',
    },
  },
  'ops.schedule_person': {
    default: 'internal',
    retention: 'operational_2y',
    columns: { user_id: 'confidential_personal' },
  },
  // What the team says about a record can hold anything the record does.
  'ops.comment': {
    default: 'internal',
    retention: 'books_and_records',
    columns: { body: 'restricted_mnpi', created_by: 'confidential_personal' },
  },
  'ops.comment_mention': {
    default: 'internal',
    retention: 'operational_2y',
    columns: { user_id: 'confidential_personal' },
  },
  'ops.data_exception': {
    default: 'internal',
    retention: 'operational_2y',
    columns: {
      expected: 'restricted_mnpi',
      actual: 'restricted_mnpi',
      candidates: 'restricted_mnpi',
    },
  },
  'ops.job': { default: 'internal', retention: 'operational_2y' },
  // The API's Idempotency-Key store (migration 0015, docs/17 section 3). The stored answer is a
  // copy of what a command returned: deal, valuation and notice figures and, on a notice, its
  // ticket and the masked instruction, so it takes the payment class (the stricter handling); bank
  // details in clear never reach it. The request is kept only as a digest sealed with the field
  // key, and a wire proposal's body carries bank details, so the digest is payment data too. The
  // key, the route and the status are bookkeeping; the owner is personal.
  'ops.idempotency_key': {
    default: 'internal',
    retention: 'operational_2y',
    columns: {
      user_id: 'confidential_personal',
      request_hash: 'restricted_payment',
      response_body: 'restricted_payment',
    },
  },
  // A view that is kept (migration 0100) holds what an address says. The words of its search and its
  // name are a person's own and may name a company or a client.
  'ops.kept_view': {
    default: 'internal',
    retention: 'operational_2y',
    columns: {
      owner_id: 'confidential_personal',
      name: 'restricted_mnpi',
      filters: 'restricted_mnpi',
    },
  },
  'ops.first_view': {
    default: 'internal',
    retention: 'operational_2y',
    columns: { user_id: 'confidential_personal' },
  },
  'ops.systems_issue': { default: 'internal', retention: 'operational_2y' },
  'ops.outbox': {
    default: 'internal',
    retention: 'operational_2y',
    columns: { payload: 'restricted_mnpi' },
  },
  // What the reader made of a file (migration 0055) holds headings, cells and totals of the team's
  // own schedule; the rest of the row is the file's bookkeeping.
  'stg.intake_file': {
    default: 'internal',
    retention: 'operational_2y',
    columns: { reading: 'restricted_mnpi' },
  },
  'stg.intake_row': { default: 'restricted_mnpi', retention: 'operational_2y' },
  'stg.valuation': { default: 'restricted_mnpi', retention: 'operational_2y' },
  // An extracted value is a figure from a sponsor report until approved; the reviewer is personal.
  'stg.extracted_value': {
    default: 'restricted_mnpi',
    retention: 'operational_2y',
    columns: {
      validation_state: 'internal',
      reviewer_id: 'confidential_personal',
      decision: 'internal',
      decided_at: 'internal',
    },
  },
  'audit.event': {
    default: 'internal',
    retention: 'permanent',
    columns: { details: 'restricted_mnpi', actor_id: 'confidential_personal' },
  },
};

export interface ColumnRef {
  schema: string;
  table: string;
  column: string;
}

/**
 * Resolves a column's class. A table registered under its own name is classified as itself, even
 * when the name ends in _history (deal.opportunity_stage_history is the pipeline's own record, not
 * an image table); any other <table>_history is the image table of its parent.
 */
export function classify(ref: ColumnRef): DataClass | null {
  const own = CLASSIFICATION[`${ref.schema}.${ref.table}`];
  if (own !== undefined) {
    if (METADATA_COLUMNS.includes(ref.column)) return 'internal';
    return own.columns?.[ref.column] ?? own.default;
  }
  const base = ref.table.endsWith('_history') ? ref.table.slice(0, -'_history'.length) : ref.table;
  const entry = CLASSIFICATION[`${ref.schema}.${base}`];
  if (entry === undefined) return null;
  if (ref.table.endsWith('_history')) {
    // History rows carry the parent's full image: the parent's default class applies.
    return ref.column === 'row_image' ? entry.default : 'internal';
  }
  if (METADATA_COLUMNS.includes(ref.column)) return 'internal';
  return entry.columns?.[ref.column] ?? entry.default;
}

export interface ClassificationReport {
  ok: boolean;
  unclassified: string[];
  stale: string[];
  columnCount: number;
}

/** Checks every database column against the registry; both directions must agree. */
export function checkClassification(columns: readonly ColumnRef[]): ClassificationReport {
  const unclassified: string[] = [];
  const present = new Set(columns.map((c) => `${c.schema}.${c.table}`));
  const presentColumns = new Set(columns.map((c) => `${c.schema}.${c.table}.${c.column}`));
  for (const c of columns) {
    if (classify(c) === null) unclassified.push(`${c.schema}.${c.table}.${c.column}`);
  }
  const stale: string[] = [];
  for (const [key, entry] of Object.entries(CLASSIFICATION)) {
    if (!present.has(key)) stale.push(key);
    for (const col of Object.keys(entry.columns ?? {})) {
      if (!presentColumns.has(`${key}.${col}`)) stale.push(`${key}.${col}`);
    }
  }
  return {
    ok: unclassified.length === 0 && stale.length === 0,
    unclassified,
    stale,
    columnCount: columns.length,
  };
}

export const BUSINESS_SCHEMAS = [
  'core',
  'deal',
  'mon',
  'doc',
  'rel',
  'rpt',
  'ops',
  'stg',
  'audit',
] as const;

export const LIST_COLUMNS_SQL = `
  select table_schema as schema, table_name as table, column_name as column
  from information_schema.columns
  where table_schema in (${BUSINESS_SCHEMAS.map((s) => `'${s}'`).join(', ')})
  order by table_schema, table_name, ordinal_position`;
