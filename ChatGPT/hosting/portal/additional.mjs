// Inputs in docs/03 and docs/08 that are outside the deployed table definitions.
// Keep these separate so the order and width of existing saved arrays never change.
// References use stable trial IDs. History is evidence only, never an instruction.
const position = 'investment_id:holdings portfolio_company_id:portfolioCompany';
const evidence = 'source_document_id:document? source_page:integer? source_locator? source_note?';
const version =
  'version:integer state revision_reason? withdrawn_reason? ' +
  evidence +
  ' extraction_run_id:extractionRun? entered_by_alias? changed_by_aliases:json? approved_by_alias? approved_at:timestamp?';
const revision = position + ' record_key ' + version;
export const additional = [
  [
    'consentRequest',
    'Pipeline',
    'Client consents',
    'deal.consent_request',
    'investment_id:holdings vehicle_id:vehicle client_id:client status signed_document_id:document? requested_on:date? decision_date:date?',
  ],
  [
    'backgroundCheck',
    'Pipeline',
    'Diligence checks',
    'deal.background_check',
    'opportunity_id:opportunity subject_alias provider_alias? status requested_on:date? completed_on:date? result_document_id:document?',
  ],
  [
    'coverage',
    'Sponsors',
    'GP coverage',
    'rel.coverage',
    'sponsor_id:sponsor primary_user_alias secondary_user_alias? delegate_alias? effective_from:date effective_to:date?',
  ],
  [
    'agmEvent',
    'Sponsors',
    'Annual meetings',
    'rel.agm_event',
    'sponsor_id:sponsor date:date location? rsvp? attendee_aliases:json? travel_by:date? notes_state? materials_document_id:document? notes_document_id:document?',
  ],
  [
    'advisorySeat',
    'Sponsors',
    'Advisory seats',
    'mon.advisory_seat',
    'sponsor_fund_id:sponsorFund holder_alias seat_type start:date end:date?',
  ],
  [
    'fundTerms',
    'Sponsors',
    'Fund terms',
    'core.sponsor_fund terms',
    'sponsor_fund_id:sponsorFund effective_from:date credit_strategy? structure? investment_period_end:date? term_end:date? borrowing_limit:decimal? borrowing_limit_basis? close_date:date? ' +
      evidence,
  ],
  [
    'fundReport',
    'Analytics',
    'Fund reports',
    'mon.fund_report',
    'sponsor_fund_id:sponsorFund period_end:date currency:currency status performance_scope? recallables_basis? source_document_id:document? extraction_run_id:extractionRun? approved_by_alias? approved_at:timestamp? restates_id:fundReport? restatement_reason?',
  ],
  [
    'fundReportFigure',
    'Analytics',
    'Fund figures',
    'mon.fund_report_figure',
    'fund_report_id:fundReport figure_code value:decimal unit basis? definition_text? source_page:integer? source_quote? edited:boolean?',
  ],
  [
    'fundReportLine',
    'Analytics',
    'Fund breakdowns',
    'mon.fund_report_line',
    'fund_report_id:fundReport dimension ordinal:integer label_reported share_pct:decimal? amount:decimal? limit_amount:decimal? source_page:integer? edited:boolean?',
  ],
  [
    'sublineFacility',
    'Capital activity',
    'Subscription lines',
    'mon.subline_facility',
    'vehicle_id:vehicle lender_alias cap:decimal currency:currency rate:decimal maturity:date source_document_id:document?',
  ],
  [
    'sublineActivity',
    'Capital activity',
    'Line activity',
    'mon.subline_activity',
    'facility_id:sublineFacility date:date type amount:decimal currency:currency source source_document_id:document?',
  ],
  [
    'distributionPart',
    'Capital activity',
    'Distribution parts',
    'mon.capital_notice split',
    'capital_notice_id:capitalNotice character amount:decimal recallable_amount:decimal currency:currency cash_flow_id:cashFlow? parts_set_by_alias? parts_set_at:timestamp?',
  ],
  [
    'delivery',
    'Reporting',
    'Delivery history',
    'rpt.distribution_log',
    'package_id:reportingPackage file_id:reportFile version:integer file_sha256 recipient_alias sent_on:date note? recorded_by_alias recorded_at:timestamp',
  ],
  [
    'construction',
    'Analytics',
    'Portfolio targets',
    'mon.pacing_plan',
    'vehicle_id:vehicle year:integer gp_count_min:integer? gp_count_max:integer? exposure_targets:json?',
  ],
  [
    'benchmark',
    'Analytics',
    'Peer benchmarks',
    'docs/08 section 8',
    'series_name as_of:date vintage:integer strategy metric unit first_quartile:decimal? median:decimal? third_quartile:decimal? peer_count:integer? source',
  ],
  [
    'marketIndex',
    'Analytics',
    'Index levels',
    'docs/08 section 8',
    'index_code observation_date:date currency:currency level:decimal total_return:boolean source',
  ],
  [
    'liquidity',
    'Analytics',
    'Liquidity assumptions',
    'docs/08 section 8',
    'strategy scenario as_of:date commitment:decimal currency:currency rate_of_contribution:json life_years:integer bow:decimal growth:decimal yield:decimal years:integer vehicle_id:vehicle? commitment_id:commitment?',
  ],
  [
    'securityClass',
    'Portfolio',
    'Security classes',
    'mon.security_class',
    position + ' short_name security_type',
  ],
  [
    'securityClassVersion',
    'Portfolio',
    'Class terms',
    'mon.security_class_version',
    position +
      ' class_id:securityClass ' +
      version +
      ' effective_from:date name_in_documents currency:currency votes_per_share:decimal? votes_as_converted:boolean? par_value:decimal? original_issue_price:decimal? underlying_class_id:securityClass?' +
      ' seniority_rank:integer? preference_multiple:decimal? preference_base? preference_stated_amount:decimal? participation? participation_cap_multiple:decimal? participation_cap_basis? minimum_multiple:decimal? minimum_return_rate:decimal?' +
      ' dividend_rate:decimal? dividend_cumulative:boolean? dividend_form? dividend_election_default? compounding? day_count? accrual_start_date:date? first_compounding_date:date? accrued_in_preference:boolean? pik_issue_price:decimal? fractional_share_rule? fractional_places:integer?' +
      ' convertible:boolean? conversion_price:decimal? conversion_ratio_stated:decimal? conversion_numerator? accrued_on_conversion? conversion_price_places:integer? anti_dilution? anti_dilution_counts_preferred:boolean? anti_dilution_counts_options:boolean? anti_dilution_counts_pool:boolean? anti_dilution_counts_warrants:boolean?' +
      ' exercise_price:decimal? expiry_date:date? participation_threshold:decimal? maturity_date:date? sale_repayment_multiple:decimal? sale_conversion_price:decimal? valuation_cap:decimal? discount_rate:decimal?',
  ],
  [
    'securityRight',
    'Portfolio',
    'Class rights',
    'mon.security_right',
    position +
      ' class_version_id:securityClassVersion right_type summary affects_waterfall:boolean source_page:integer? source_locator? sort_order:integer?',
  ],
  [
    'capitalTable',
    'Portfolio',
    'Capitalization tables',
    'mon.capital_table',
    revision + ' as_of_date:date is_complete:boolean reserved_unissued_options:decimal?',
  ],
  [
    'capitalTableLine',
    'Portfolio',
    'Class balances',
    'mon.capital_table_line',
    position +
      ' capital_table_id:capitalTable security_class_id:securityClass outstanding:decimal held_by_sponsor:decimal? held_by_management:decimal? held_by_co_investors:decimal? held_by_others:decimal?',
  ],
  [
    'capitalEvent',
    'Portfolio',
    'Capital events',
    'mon.capital_event',
    revision +
      ' event_date:date sequence:integer? event_kind security_class_id:securityClass? counter_class_id:securityClass? shares:decimal? counter_shares:decimal? price_per_share:decimal? split_from:decimal? split_to:decimal? new_conversion_price:decimal? triggering_event_key? dividend_per_share:decimal? election? pool_after:decimal? currency:currency? reason?',
  ],
  [
    'holdingMovement',
    'Portfolio',
    'Holding movements',
    'mon.holding_movement',
    revision +
      ' security_class_id:securityClass movement_date:date movement_kind held_via shares:decimal cost:decimal currency:currency cash_flow_id:cashFlow? capital_event_key?',
  ],
  [
    'vehicleInterest',
    'Portfolio',
    'Vehicle interests',
    'mon.vehicle_interest',
    revision + ' as_of_date:date share_of_vehicle:decimal',
  ],
  [
    'intakeSource',
    'Data',
    'Import sources',
    'stg.intake_file',
    'source file_name content_hash? template_signature? as_of:date? received_at:timestamp received_by_alias? row_count:integer status findings:json?',
  ],
  [
    'intakeLink',
    'Data',
    'Import lineage',
    'stg.intake_row',
    'intake_file_id:intakeSource row_no:integer natural_key target_entity target_id? sheet_name? source_locator? validation:json? status reviewer_alias? decision? decided_at:timestamp?',
  ],
  [
    'taxonomyExplanation',
    'Data',
    'Term definitions',
    'core.taxonomy_term plain words',
    'code:taxonomyTerm plain_words',
  ],
];
