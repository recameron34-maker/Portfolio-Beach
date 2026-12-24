/*
 * The names the value creation views share with the API contract (docs/08 section 8). They live
 * apart from the functions so a consumer that only needs the names bundles nothing else.
 */

/**
 * Why a figure of the value creation views is not calculable, in the order every view lists the
 * reasons. The first six say why a company has no EBITDA bridge: no approved entry snapshot, an
 * approved entry snapshot dated after the as-of date, no approved quarter on or before the as-of
 * date (or the exit), a quarter reported in another currency than the entry snapshot (section 19),
 * an EBITDA, EV or net debt missing at either end, or an EBITDA at or below zero at either end. The
 * next two say why our gain is not set against a bridge that stands: the company's equity value at
 * entry is not positive (no stake), or our own gain is not calculable (no Locked valuation, or
 * nothing invested). The last is of a position in another currency than the answer: its gain is
 * known in its own, and an exchange rate, or the day of a payment, is missing to put it into this
 * one (section 19).
 */
export const VALUE_CREATION_REASONS = [
  'no_entry_snapshot',
  'entry_snapshot_forward_dated',
  'no_current_quarter',
  'other_currency',
  'missing_figures',
  'non_positive_ebitda',
  'non_positive_entry_equity',
  'no_gain',
  'no_rate',
] as const;
export type ValueCreationReason = (typeof VALUE_CREATION_REASONS)[number];

/** The key of the cohort that holds the positions with no entry figure to band. */
export const NOT_CALCULABLE_BAND = 'not_calculable';

/*
 * The names the comparison against the underwritten base case shares with the API contract
 * (docs/08 section 11).
 */

/** The company figures a base case plans, in the order they are answered: EBITDA is the headline. */
export const PLAN_METRICS = ['ebitda', 'revenue', 'net_debt'] as const;
export type PlanMetric = (typeof PLAN_METRICS)[number];

/** Where a figure stands against plan, best first. */
export const PLAN_STATUSES = ['ahead', 'on_plan', 'behind'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/**
 * Why a plan has no figure at a date: the date is before its first point, after its last, or the
 * point on the date (or a neighbour of a date between two points) lacks the figure.
 */
export const PLAN_FIGURE_REASONS = [
  'before_plan_start',
  'past_plan_end',
  'missing_plan_figure',
] as const;
export type PlanFigureReason = (typeof PLAN_FIGURE_REASONS)[number];

/**
 * Why a metric has no variance, percent or status against plan, in the order they are decided:
 * no approved quarter to compare, one in another currency than the plan (section 19), no plan
 * figure (the three reasons above), the quarter lacks the figure, or the plan figure is zero or
 * less (the variance in money stands; the percent does not).
 */
export const PLAN_METRIC_REASONS = [
  'no_current_quarter',
  'other_currency',
  ...PLAN_FIGURE_REASONS,
  'missing_actual',
  'non_positive_plan',
] as const;
export type PlanMetricReason = (typeof PLAN_METRIC_REASONS)[number];

/** The forms a base case takes: plan points and exit terms for equity, yield and loss rate for a loan. */
export const UNDERWRITING_FORMS = ['equity', 'credit'] as const;
export type UnderwritingForm = (typeof UNDERWRITING_FORMS)[number];

/**
 * Why the value creation against plan is not calculable, in the order every view lists the
 * reasons. The first six are the reasons a company has no EBITDA bridge (the first six of
 * VALUE_CREATION_REASONS); the last is the plan's own: no plan point on the planned exit, or one
 * without EBITDA or net debt. An EBITDA at or below zero at the planned exit is
 * `non_positive_ebitda`, as it is at either end of the actual bridge, and a plan in another
 * currency than the entry snapshot is `other_currency`, as a quarter is.
 */
export const PLAN_PROGRESS_REASONS = [
  'no_entry_snapshot',
  'entry_snapshot_forward_dated',
  'no_current_quarter',
  'other_currency',
  'missing_figures',
  'non_positive_ebitda',
  'missing_plan_figure',
] as const;
export type PlanProgressReason = (typeof PLAN_PROGRESS_REASONS)[number];

/**
 * Why a held position has no MOIC on the underwritten path: the as-of date is after the planned
 * exit; payments behind its value are not on record, or are stated as totals without their dates,
 * and the path compounds each from its own (docs/08 section 18); or nothing was invested by the
 * as-of date. A realized position has no path and no reason: its gap is against the underwritten
 * MOIC at exit.
 */
export const PLAN_PATH_REASONS = [
  'past_plan_end',
  'payments_missing',
  'undated_flows',
  'no_invested_capital',
] as const;
export type PlanPathReason = (typeof PLAN_PATH_REASONS)[number];

/*
 * The names the valuation suggestions share with the API contract (docs/08 section 12).
 */

/**
 * What a suggested mark rests on, in the order the sources are tried unless config says otherwise
 * (`valuationSuggestions.sourceOrder`): the ending balance of a position-level capital account
 * statement, the equity value the sponsor's report states, or that report with the earlier
 * quarter's multiple held.
 */
export const SUGGESTION_BASES = [
  'capital_account_balance',
  'sponsor_equity_value',
  'held_multiple',
] as const;
export type SuggestionBasis = (typeof SUGGESTION_BASES)[number];

/**
 * The valuation method (a `valuation_method` taxonomy code) a draft opened from each basis
 * carries: the sponsor's own mark for a statement, an indication from the sponsor's report for the
 * two report bases.
 */
export const SUGGESTION_METHODS = {
  capital_account_balance: 'valuation_method.sponsor_mark',
  sponsor_equity_value: 'valuation_method.report_indication',
  held_multiple: 'valuation_method.report_indication',
} as const satisfies Record<SuggestionBasis, string>;

/**
 * Why a source gives no value, in the order the reasons are decided: when several apply, the
 * first listed is the reason. The first three are a statement's (rule 12.1): no ending balance,
 * one at or below zero, a share of the vehicle not above 0 or above 1. The next eight are a
 * report's (rules 12.2 and 12.3): no Locked mark of an earlier quarter; cash that moved since that
 * mark; no approved enterprise value or net debt for that mark's quarter; an equity value at or
 * below zero there; an EBITDA missing in either quarter, or at or below zero in either (the
 * multiple held only); no net debt for the new quarter; an equity value at or below zero in it.
 * The last is any rule's: the value works out at zero or less to the cent (a balance under half a
 * cent, a Locked mark of zero), and a mark is above zero.
 */
export const SUGGESTION_REASONS = [
  'no_ending_balance',
  'non_positive_balance',
  'share_out_of_range',
  'no_reference_mark',
  'flows_since_reference_mark',
  'no_reference_figures',
  'non_positive_reference_equity',
  'no_ebitda',
  'non_positive_ebitda',
  'no_net_debt',
  'non_positive_equity',
  'value_not_positive',
] as const;
export type SuggestionReason = (typeof SUGGESTION_REASONS)[number];

/** The reasons a statement gives no value (rule 12.1). */
export type StatementMarkReason = Extract<
  SuggestionReason,
  'no_ending_balance' | 'non_positive_balance' | 'share_out_of_range' | 'value_not_positive'
>;

/** The reasons the sponsor's equity value gives none (rule 12.2). */
export type StakeMarkReason = Extract<
  SuggestionReason,
  | 'no_reference_mark'
  | 'flows_since_reference_mark'
  | 'no_reference_figures'
  | 'non_positive_reference_equity'
  | 'no_net_debt'
  | 'non_positive_equity'
  | 'value_not_positive'
>;

/** The reasons the multiple held gives none (rule 12.3): those of rule 12.2 and the two of EBITDA. */
export type HeldMultipleReason = StakeMarkReason | 'no_ebitda' | 'non_positive_ebitda';

/**
 * Why a statement's contributions to date are not set against the record, in the order they are
 * decided: the statement does not state them, our share of the vehicle is out of range (so our
 * part of them cannot be worked out), or the record holds no approved contribution.
 */
export const CONTRIBUTIONS_UNCHECKED_REASONS = [
  'contributions_not_stated',
  'share_out_of_range',
  'no_recorded_contributions',
] as const;
export type ContributionsUncheckedReason = (typeof CONTRIBUTIONS_UNCHECKED_REASONS)[number];

/*
 * The names the figures of a fund commitment share with the API contract (docs/08 section 13,
 * decision 0027).
 */

/**
 * What a distribution is made of, in the order the parts of a notice are booked and listed:
 * income, a return of the capital paid in, a gain realised on it, or anything else. These are
 * the codes the record holds, to the letter: the terms of the `distribution_character` taxonomy
 * without their prefix, and the keys of a notice's parts (docs/03). The code of the gain is
 * spelled `realized_gain` there and here; its label and the name of its sum
 * (`realisedGainToDate`) keep the other spelling. A character outside this list is refused by
 * every rule that reads one, never passed over.
 */
export const DISTRIBUTION_CHARACTERS = [
  'income',
  'return_of_capital',
  'realized_gain',
  'other',
] as const;
export type DistributionCharacter = (typeof DISTRIBUTION_CHARACTERS)[number];

/**
 * Why the parts of a distribution notice are not what is booked (rule 13.1), in the order they
 * are decided: the parts do not add up to the notice amount to the cent (nothing is to be written
 * from them), or the amount funded is not the notice amount (the distribution is booked whole and
 * the parts stay on the notice).
 */
export const DISTRIBUTION_PARTS_REASONS = [
  'parts_do_not_sum',
  'funded_differs_from_notice',
] as const;
export type DistributionPartsReason = (typeof DISTRIBUTION_PARTS_REASONS)[number];

/**
 * Why a commitment has no NAV, and so no RVPI, TVPI or IRR (rule 13.2): it has no position to
 * carry a mark, or its position has no Locked mark on or before the date.
 */
export const COMMITMENT_MARK_REASONS = ['no_position', 'no_locked_mark'] as const;
export type CommitmentMarkReason = (typeof COMMITMENT_MARK_REASONS)[number];

/**
 * Why a commitment has no income yield of ours (rule 13.3), in the order they are decided: no
 * Locked mark for the quarter; none for the quarter a year before (a commitment held under a year
 * among them); a distribution in the window that was never split into its parts, so some of it may
 * be income; an average balance at or below zero.
 */
export const INCOME_YIELD_REASONS = [
  'no_closing_mark',
  'no_opening_mark',
  'parts_missing',
  'non_positive_balance',
] as const;
export type IncomeYieldReason = (typeof INCOME_YIELD_REASONS)[number];

/** Whose money a manager's performance figures are stated for: our own account, or the whole fund. */
export const PERFORMANCE_SCOPES = ['our_account', 'whole_fund'] as const;
export type PerformanceScope = (typeof PERFORMANCE_SCOPES)[number];

/**
 * How a manager's multiples treat an amount it returned and may call again: counted as
 * distributed and, once recalled, as paid in again (as ours are), or netted out of both.
 */
export const RECALLABLES_BASES = ['gross_of_recallables', 'net_of_recallables'] as const;
export type RecallablesBasis = (typeof RECALLABLES_BASES)[number];

/**
 * Why a manager's figure is not set against ours (rule 13.4), in the order they are decided: it
 * is stated for the whole fund; the report does not say whose it is; it nets recalled amounts
 * while we hold some; the report does not say how it treats them while we hold some. The last two
 * concern the multiples only: netting a recalled amount moves no cash flow, so it changes no IRR.
 */
export const NOT_COMPARABLE_REASONS = [
  'whole_fund',
  'scope_not_stated',
  'net_of_recallables',
  'recallables_basis_not_stated',
] as const;
export type NotComparableReason = (typeof NOT_COMPARABLE_REASONS)[number];

/** Why a statement is not set against our record at all (rule 13.5): our share of the vehicle is out of range. */
export const ACCOUNT_UNCHECKED_REASONS = ['share_out_of_range'] as const;
export type AccountUncheckedReason = (typeof ACCOUNT_UNCHECKED_REASONS)[number];

/**
 * The one answer of check (d) of rule 13.5: the statement's contributions and distributions to
 * date are both below ours by the capital the manager returned and nets out of both.
 */
export const RETURNED_CAPITAL_ANSWER = 'agrees_net_of_returned_capital';

/**
 * Why a reported figure shows no change on the quarter before (rule 13.7), in the order they are
 * decided: the two quarters state it on another basis or in other words, or the earlier report is
 * not the quarter before (or there is none).
 */
export const REPORTED_CHANGE_REASONS = ['series_break', 'no_prior_quarter'] as const;
export type ReportedChangeReason = (typeof REPORTED_CHANGE_REASONS)[number];

/*
 * The names the securities rules share with the API contract (docs/08 section 15, decision 0035).
 * A code is a taxonomy code with its domain (docs/03): the rules read what the record holds.
 */

/** How a class's dividend is paid; an election leaves the form of each period to its holder. */
export const DIVIDEND_FORMS = [
  'dividend_form.cash',
  'dividend_form.pik_accrete',
  'dividend_form.pik_shares',
  'dividend_form.election',
] as const;
export type DividendForm = (typeof DIVIDEND_FORMS)[number];
/** The forms a period can be paid in: what an election chooses among, and what its default is. */
export type PaidDividendForm = Exclude<DividendForm, 'dividend_form.election'>;

export const COMPOUNDING_CODES = [
  'compounding.none',
  'compounding.monthly',
  'compounding.quarterly',
  'compounding.semiannual',
  'compounding.annual',
] as const;
export type Compounding = (typeof COMPOUNDING_CODES)[number];

export const DAY_COUNTS = [
  'day_count.actual_365',
  'day_count.actual_360',
  'day_count.thirty_360',
] as const;
export type DayCount = (typeof DAY_COUNTS)[number];

/** What a preference multiple is applied to. */
export const PREFERENCE_BASES = [
  'preference_base.issue_price',
  'preference_base.issue_price_and_accrued',
  'preference_base.stated_amount',
] as const;
export type PreferenceBase = (typeof PREFERENCE_BASES)[number];

/** What a class does with a fraction of a share. */
export const FRACTIONAL_RULES = [
  'fractional_rule.round_down_cash',
  'fractional_rule.round_half_up',
  'fractional_rule.keep_fractions',
] as const;
export type FractionalRule = (typeof FRACTIONAL_RULES)[number];

export const ANTI_DILUTION_TYPES = [
  'anti_dilution.none',
  'anti_dilution.full_ratchet',
  'anti_dilution.weighted_average',
] as const;
export type AntiDilutionType = (typeof ANTI_DILUTION_TYPES)[number];

/** What happens to accrued dividends when a class converts. */
export const ACCRUED_ON_CONVERSION = [
  'accrued_on_conversion.forfeited',
  'accrued_on_conversion.converts',
  'accrued_on_conversion.paid',
] as const;
export type AccruedOnConversion = (typeof ACCRUED_ON_CONVERSION)[number];

/** What a conversion price divides. */
export const CONVERSION_NUMERATORS = [
  'conversion_numerator.issue_price',
  'conversion_numerator.stated_amount',
] as const;
export type ConversionNumerator = (typeof CONVERSION_NUMERATORS)[number];

/** Every change of a count or a term between two capitalization tables. */
export const CAPITAL_EVENT_KINDS = [
  'capital_event_kind.issuance',
  'capital_event_kind.pik_shares',
  'capital_event_kind.dividend_declared',
  'capital_event_kind.dividend_paid',
  'capital_event_kind.conversion',
  'capital_event_kind.split',
  'capital_event_kind.anti_dilution_adjustment',
  'capital_event_kind.redemption',
  'capital_event_kind.repurchase',
  'capital_event_kind.cancellation',
  'capital_event_kind.transfer',
  'capital_event_kind.option_grant',
  'capital_event_kind.option_exercise',
  'capital_event_kind.option_expiry',
  'capital_event_kind.option_forfeiture',
  'capital_event_kind.pool_change',
  'capital_event_kind.dividend_election',
  'capital_event_kind.unexplained_difference',
] as const;
export type CapitalEventKind = (typeof CAPITAL_EVENT_KINDS)[number];

/**
 * The order rule 15.5 reads the events of one date and sequence in: the kinds that change a count
 * first, as the rule lists them, then the kinds that change none, in the order of the taxonomy.
 * Every rule reads events in this one order.
 */
export const COUNT_CHANGING_EVENT_KINDS = [
  'capital_event_kind.issuance',
  'capital_event_kind.option_grant',
  'capital_event_kind.pik_shares',
  'capital_event_kind.option_exercise',
  'capital_event_kind.conversion',
  'capital_event_kind.split',
  'capital_event_kind.redemption',
  'capital_event_kind.repurchase',
  'capital_event_kind.cancellation',
  'capital_event_kind.option_expiry',
  'capital_event_kind.option_forfeiture',
  'capital_event_kind.unexplained_difference',
] as const satisfies readonly CapitalEventKind[];
export const CAPITAL_EVENT_ORDER: readonly CapitalEventKind[] = [
  ...COUNT_CHANGING_EVENT_KINDS,
  'capital_event_kind.dividend_declared',
  'capital_event_kind.dividend_paid',
  'capital_event_kind.anti_dilution_adjustment',
  'capital_event_kind.transfer',
  'capital_event_kind.pool_change',
  'capital_event_kind.dividend_election',
];

/** What a class of a company's stack is (decision 0035, D2). */
export const SECURITY_TYPES = [
  'security_type.common',
  'security_type.preferred',
  'security_type.shareholder_loan_note',
  'security_type.convertible_note',
  'security_type.safe',
  'security_type.warrant',
  'security_type.option',
  'security_type.profits_interest',
  'security_type.other',
] as const;
export type SecurityType = (typeof SECURITY_TYPES)[number];

/** The class every stack ends in, and the only one a conversion ratio is worked out into. */
export const RESIDUAL_SECURITY_TYPE = 'security_type.common';

/** How a movement changes our holding of a class (decision 0035, D4). */
export const MOVEMENT_KINDS = [
  'movement_kind.purchase',
  'movement_kind.pik_shares',
  'movement_kind.conversion_in',
  'movement_kind.conversion_out',
  'movement_kind.split',
  'movement_kind.exercise_in',
  'movement_kind.exercise_out',
  'movement_kind.transfer_in',
  'movement_kind.transfer_out',
  'movement_kind.sale',
  'movement_kind.redemption',
  'movement_kind.cancellation',
] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

/** Whether a class shares in what is left after the claims are paid, beside taking its own. */
export const PARTICIPATION_CODES = [
  'participation.none',
  'participation.full',
  'participation.capped',
] as const;
export type Participation = (typeof PARTICIPATION_CODES)[number];

/** What a cap on a participating class limits: all it receives, or its participation alone. */
export const CAP_BASES = ['cap_basis.total', 'cap_basis.participation_only'] as const;
export type CapBasis = (typeof CAP_BASES)[number];

/**
 * What a class is in a waterfall (15.7): a claim paid by rank, the residual shared a unit a share,
 * or units that take what the price per common share is above a threshold.
 */
export const WATERFALL_ROLES = ['claim', 'residual', 'threshold'] as const;
export type WaterfallRole = (typeof WATERFALL_ROLES)[number];

/** Whether we hold a class ourselves or through a vehicle we own a share of. */
export const HELD_VIA = ['held_via.direct', 'held_via.vehicle'] as const;
export type HeldVia = (typeof HELD_VIA)[number];

/**
 * The places a share count is recorded with, and the most a fractional rule keeps (15.2). A count
 * is set against zero, another count or a tolerance at these places: a consolidation can leave a
 * part of a share that no table and no event can state, and it is no difference.
 */
export const SHARE_COUNT_PLACES = 8;

/**
 * The terms a securities rule can name as missing, in the order an answer lists them. A name is
 * the record's column in camel case; `terms` is a class with no version in effect on the date,
 * `base` the base a caller states, and `firstIssue` a class's earliest issuance event.
 */
export const SECURITIES_TERMS = [
  'terms',
  'base',
  'preferenceBase',
  'originalIssuePrice',
  'preferenceStatedAmount',
  'dividendRate',
  'dividendForm',
  'compounding',
  'dayCount',
  'accrualStartDate',
  'firstCompoundingDate',
  'dividendCumulative',
  'dividendElectionDefault',
  'dividendPerShare',
  'election',
  'preferenceMultiple',
  'accruedInPreference',
  'firstIssue',
  'pikIssuePrice',
  'fractionalShareRule',
  'fractionalPlaces',
  'conversionPrice',
  'conversionRatioStated',
  'conversionNumerator',
  'underlyingClassId',
  'accruedOnConversion',
  'newConversionPrice',
  'antiDilution',
  'antiDilutionCountsPreferred',
  'antiDilutionCountsOptions',
  'antiDilutionCountsPool',
  'antiDilutionCountsWarrants',
  'commonOutstanding',
  'preferredAsConverted',
  'optionsOutstanding',
  'unissuedPool',
  'warrantsOutstanding',
  'convertible',
  'reservedUnissuedOptions',
  'poolAfter',
  'shares',
  'counterClassId',
  'counterShares',
  'splitFrom',
  'splitTo',
  'seniorityRank',
  'participation',
  'participationCapMultiple',
  'participationCapBasis',
  'exercisePrice',
  'participationThreshold',
  'saleRepaymentMultiple',
] as const;
export type SecuritiesTerm = (typeof SECURITIES_TERMS)[number];

/**
 * Why a figure of rules 15.1 to 15.4 is not calculable, in the order each rule decides: a term
 * the record does not hold (the answer names it), an instrument the rule does not model, or a
 * minimum on a class that has paid cash dividends (15.1's preference only).
 */
export const SECURITIES_TERM_REASONS = [
  'term_missing',
  'instrument_not_modeled',
  'minimum_after_cash',
] as const;
export type PreferenceReason = (typeof SECURITIES_TERM_REASONS)[number];
export type AccrualReason = Exclude<PreferenceReason, 'minimum_after_cash'>;
export type PikShareReason = Extract<PreferenceReason, 'term_missing'>;
export type ConversionReason = AccrualReason;
export type AntiDilutionReason = AccrualReason;

/**
 * Why a figure of rules 15.5, 15.6 and 15.10 is not calculable. Each rule decides in the order
 * its list gives: the roll of a table (15.5), a measure of ownership (15.6), a holding and the
 * cost of a share (15.5, 15.10), and the value of a share over its cost (15.10), which carries
 * the reason of the value it was given when that is what stops it.
 */
export const SHARES_REASONS = ['stack_incomplete', 'term_missing'] as const;
export type SharesReason = (typeof SHARES_REASONS)[number];
export const OWNERSHIP_REASONS = [
  'stack_incomplete',
  'term_missing',
  'instrument_not_modeled',
  'no_residual_holder',
  'no_vehicle_share',
] as const;
export type OwnershipReason = (typeof OWNERSHIP_REASONS)[number];
/**
 * Why a stack gives no waterfall (15.7), in the order the rule decides; the payoff curve and the
 * scenarios (15.8, 15.9) give the same reasons. Our holding alone can lack a figure beside a
 * waterfall that is there: `no_vehicle_share`.
 */
export const WATERFALL_REASONS = [
  'stack_incomplete',
  'term_missing',
  'instrument_not_modeled',
  'right_not_modeled',
  'no_residual_holder',
] as const;
export type WaterfallReason = (typeof WATERFALL_REASONS)[number];
/** What changes at a breakpoint of the payoff curve (15.8), in the order a point lists them. */
export const PAYOFF_CHANGES = [
  'start',
  'rank_whole',
  'residual_starts',
  'takes_above',
  'cap_reached',
  'converts_above',
  'end',
] as const;
export type PayoffChangeCode = (typeof PAYOFF_CHANGES)[number];
/**
 * Why a Locked mark gives no implied company value (15.9), in the order the rule decides: the
 * mark, our holding, the stack, our share of a vehicle, and last a mark no company value pays.
 */
export const MARK_REASONS = [
  'no_locked_mark',
  'no_shares_held',
  ...WATERFALL_REASONS,
  'no_vehicle_share',
  'mark_above_payoff',
] as const;
export type MarkReason = (typeof MARK_REASONS)[number];
/** The reasons of 15.9 a prepared stack can give: it has a mark, and its holding is stated. */
export type ImpliedValueReason = Extract<
  MarkReason,
  'no_residual_holder' | 'no_vehicle_share' | 'mark_above_payoff'
>;
/**
 * Why the mark is not set against the waterfall at the reported company value (15.9), in the
 * order the rule decides. A mark no company value pays is still set against it.
 */
export const TIE_OUT_REASONS = [
  'no_locked_mark',
  'no_shares_held',
  ...WATERFALL_REASONS,
  'no_vehicle_share',
  'no_reported_value',
] as const;
export type TieOutReason = (typeof TIE_OUT_REASONS)[number];
export const COST_REASONS = ['no_vehicle_share', 'no_shares_held'] as const;
export type CostReason = (typeof COST_REASONS)[number];
export const VALUE_TO_COST_REASONS = [...COST_REASONS, 'no_cost'] as const;
export type ValueToCostReason = (typeof VALUE_TO_COST_REASONS)[number];

/** What rule 15.5 finds wrong in a record that is still answered: a finding, never a refusal. */
export const SECURITIES_FINDINGS = [
  'class_below_zero',
  'pool_below_zero',
  'holding_below_zero',
  'holding_above_outstanding',
  'split_without_companion',
] as const;
export type SecuritiesFindingCode = (typeof SECURITIES_FINDINGS)[number];

/** The records a rule that reads a whole stack can find a term missing in. */
export const LACKING_RECORDS = ['table', 'event', 'class'] as const;
export type LackingRecord = (typeof LACKING_RECORDS)[number];
