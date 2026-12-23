import type { CommitmentMarkReason, WatchFlagCode } from '@pb/contracts';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import type { Tone } from '../components/ui.js';
import { labelOf } from './format.js';

/**
 * The deal types a list of positions is filtered by, in the order the filter shows them: the
 * three equity types, then a fund commitment's position, then a direct loan (decision 0027). The
 * earlier portal's filter (ChatGPT/hosting/portal); the app offers what its positions have.
 */
export const POSITION_DEAL_TYPES: readonly { value: string; label: string }[] = [
  { value: 'deal_type.co_invest_equity', label: 'Co-investment (equity)' },
  { value: 'deal_type.cv_single_asset', label: 'CV single asset' },
  { value: 'deal_type.cv_multi_asset', label: 'CV multi asset' },
  { value: FUND_COMMITMENT_DEAL_TYPE, label: 'Fund commitment' },
  { value: 'deal_type.private_credit', label: 'Direct loan' },
];

/** A fund commitment's position is known by its deal type (decision 0027), never by a flag. */
export function isFundPosition(position: { dealType: string }): boolean {
  return position.dealType === FUND_COMMITMENT_DEAL_TYPE;
}

/** Why a commitment row shows no value, as the title of its placeholder. */
const NO_MARK_TITLES: Record<CommitmentMarkReason, string> = {
  no_position: 'This commitment has no position yet.',
  client_directed: 'No statement of this client-directed commitment gives a value yet.',
  no_locked_mark: 'No Locked mark yet.',
};

export function noMarkTitle(reason: CommitmentMarkReason | null): string | null {
  return reason === null ? null : NO_MARK_TITLES[reason];
}

/** Short labels for the monitoring flags (docs/04 M9); the full message travels with each flag. */
export const WATCH_FLAG_LABELS: Record<WatchFlagCode, string> = {
  no_locked_valuation: 'No Locked valuation',
  stale_valuation: 'Stale valuation',
  late_financials: 'Quarterly figures late',
  value_used_up: 'No value left',
  payments_missing: 'Payments missing',
  negative_ebitda: 'Negative EBITDA',
  leverage_above_max: 'Leverage above limit',
  ebitda_decline: 'EBITDA decline',
  markdown: 'Markdown',
  covenant_breach: 'Covenant breach',
  covenant_waiver: 'Covenant waiver',
  payment_not_current: 'Payment not current',
  maturity_within_12_months: 'Maturity within 12 months',
  past_maturity: 'Past maturity',
};

export function watchFlagLabel(code: string): string {
  return (WATCH_FLAG_LABELS as Record<string, string | undefined>)[code] ?? labelOf(code);
}

/** Covenant and payment status codes: compliant or current is good, breach or default is bad, anything else watch. */
export function creditStatusTone(code: string | null): Tone {
  if (code === null) return 'neutral';
  const tail = code.slice(code.indexOf('.') + 1);
  if (tail === 'compliant' || tail === 'current') return 'good';
  if (tail === 'breach' || tail === 'default') return 'bad';
  return 'watch';
}

/** Plain-language reasons for an IRR that shows NM or the missing placeholder (docs/08). */
const IRR_FLAG_REASONS: Record<string, string> = {
  short_period: 'the cash flows cover less than the minimum period',
  multiple_irr: 'the cash flows have more than one IRR',
  no_root: 'no rate fits the cash flows',
  same_sign: 'the cash flows have the same sign',
  insufficient_flows: 'too few cash flows',
  no_convergence: 'the calculation did not converge',
  no_valuation: 'a position has no Locked valuation',
  payments_missing: 'payments are missing from the record',
  undated_flows: 'payments are known only as totals, without their dates',
  rate_missing: 'an exchange rate is missing',
};

export function irrFlagHint(flag: string | null): string | undefined {
  if (flag === null) return undefined;
  const reason = IRR_FLAG_REASONS[flag] ?? labelOf(flag).toLowerCase();
  return flag === 'short_period' || flag === 'multiple_irr'
    ? `Not meaningful: ${reason}`
    : `Not calculable: ${reason}`;
}
