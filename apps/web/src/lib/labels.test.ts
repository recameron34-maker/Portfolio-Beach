import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client.js';
import {
  creditStatusTone,
  irrFlagHint,
  isFundPosition,
  noMarkTitle,
  POSITION_DEAL_TYPES,
  watchFlagLabel,
} from './labels.js';
import { isUnavailable, retryUnlessUnavailable, unavailable } from './unavailable.js';

describe('labels', () => {
  it('names every watch flag and falls back to the code for an unknown one', () => {
    expect(watchFlagLabel('leverage_above_max')).toBe('Leverage above limit');
    expect(watchFlagLabel('no_locked_valuation')).toBe('No Locked valuation');
    expect(watchFlagLabel('value_used_up')).toBe('No value left');
    expect(watchFlagLabel('payments_missing')).toBe('Payments missing');
    // A late value and late figures of a company are two things, each with a name of its own.
    expect(watchFlagLabel('stale_valuation')).toBe('Stale valuation');
    expect(watchFlagLabel('late_financials')).toBe('Quarterly figures late');
    expect(watchFlagLabel('something_new')).toBe('Something new');
  });

  it('tones covenant and payment codes', () => {
    expect(creditStatusTone('covenant_status.compliant')).toBe('good');
    expect(creditStatusTone('payment_status.current')).toBe('good');
    expect(creditStatusTone('covenant_status.breach')).toBe('bad');
    expect(creditStatusTone('covenant_status.waiver')).toBe('watch');
    expect(creditStatusTone(null)).toBe('neutral');
  });

  it('names the deal types of the Positions filter: a fund commitment and a direct loan in words', () => {
    expect(POSITION_DEAL_TYPES).toEqual([
      { value: 'deal_type.co_invest_equity', label: 'Co-investment (equity)' },
      { value: 'deal_type.cv_single_asset', label: 'CV single asset' },
      { value: 'deal_type.cv_multi_asset', label: 'CV multi asset' },
      { value: 'deal_type.primary_fund', label: 'Fund commitment' },
      { value: 'deal_type.private_credit', label: 'Direct loan' },
    ]);
  });

  it('knows a fund position by its deal type and by nothing else', () => {
    expect(isFundPosition({ dealType: 'deal_type.primary_fund' })).toBe(true);
    for (const dealType of ['deal_type.co_invest_equity', 'deal_type.private_credit'])
      expect(isFundPosition({ dealType })).toBe(false);
  });

  it('says why a commitment shows no value, and nothing when it has one', () => {
    expect(noMarkTitle('no_position')).toBe('This commitment has no position yet.');
    // A client's own commitment is no position of ours: its value is the one its statements state.
    expect(noMarkTitle('client_directed')).toBe(
      'No statement of this client-directed commitment gives a value yet.',
    );
    expect(noMarkTitle('no_locked_mark')).toBe('No Locked mark yet.');
    expect(noMarkTitle(null)).toBeNull();
  });

  it('explains an IRR flag in plain words', () => {
    expect(irrFlagHint(null)).toBeUndefined();
    expect(irrFlagHint('short_period')).toBe(
      'Not meaningful: the cash flows cover less than the minimum period',
    );
    expect(irrFlagHint('no_root')).toBe('Not calculable: no rate fits the cash flows');
    expect(irrFlagHint('payments_missing')).toBe(
      'Not calculable: payments are missing from the record',
    );
    expect(irrFlagHint('undated_flows')).toBe(
      'Not calculable: what was paid in is known only as a total, without dates',
    );
    expect(irrFlagHint('other_flag')).toBe('Not calculable: other flag');
  });
});

const apiError = (status: number): ApiError =>
  new ApiError({
    type: 'https://portfolio-beach.example/problems/x',
    title: 'x',
    status,
    request_id: 'test',
  });

describe('unavailable', () => {
  it('explains a 403 and a 501, and treats anything else as a real error', () => {
    expect(unavailable(apiError(403), 'Capital activity')?.title).toBe(
      'Capital activity: not visible to your role',
    );
    expect(unavailable(apiError(501), 'Capital activity')?.title).toBe(
      'Capital activity: not available yet',
    );
    expect(unavailable(apiError(500), 'Capital activity')).toBeNull();
    expect(unavailable(new Error('network'), 'Capital activity')).toBeNull();
  });

  it('never retries a read that cannot change on a retry', () => {
    expect(isUnavailable(apiError(404))).toBe(true);
    expect(retryUnlessUnavailable(0, apiError(501))).toBe(false);
    expect(retryUnlessUnavailable(0, apiError(503))).toBe(true);
    expect(retryUnlessUnavailable(3, apiError(503))).toBe(false);
  });
});
