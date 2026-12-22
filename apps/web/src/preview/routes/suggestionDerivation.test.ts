import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import type { CapitalNoticeRow } from '@pb/contracts';
import type { SimNotice } from '../state.js';
import { sessionFlowsOf } from './suggestionDerivation.js';

/*
 * The flows of this session a position's suggestion is checked against (docs/08 rule 12.1): the
 * preview reads them the way the API reads a position's flows. A fund commitment's position is
 * called and paid through its commitment, so a reconciled notice on the commitment counts as the
 * position's own, once.
 */

const POSITION = '7b000000-0000-4000-8000-000000000001';
const COMMITMENT = '7b000000-0000-4000-8000-000000000002';
const OTHER_POSITION = '7b000000-0000-4000-8000-000000000003';
const OTHER_COMMITMENT = '7b000000-0000-4000-8000-000000000004';
const APPROVED = 'record_status.approved';

type Keys = Pick<CapitalNoticeRow, 'investmentId' | 'commitmentId'>;

/** A notice of the session as the derivation reads it: what it is keyed by and the flows it wrote. */
function notice(
  keys: Keys,
  flows: readonly [date: string, flowType: string, amount: string, status?: string][],
): Pick<SimNotice, 'row' | 'cashFlows'> {
  return {
    // The derivation reads the two keys of a notice row and nothing else of it.
    row: keys as CapitalNoticeRow,
    cashFlows: flows.map(([date, flowType, amount, status = APPROVED], i) => ({
      id: `flow-${i}`,
      date,
      flowType,
      amount,
      status,
    })),
  };
}

const CALL = 'flow_type.contribution';
const PAID = 'flow_type.distribution';

describe('preview: the flows a session wrote for a position', () => {
  const notices = [
    // On the commitment only, as a fund's capital call is registered.
    notice({ investmentId: null, commitmentId: COMMITMENT }, [['2025-07-10', CALL, '-4500000.00']]),
    // On the commitment, booked as two parts.
    notice({ investmentId: null, commitmentId: COMMITMENT }, [
      ['2025-07-28', PAID, '420000.00'],
      ['2025-07-28', PAID, '230000.00'],
    ]),
    // Keyed both ways.
    notice({ investmentId: POSITION, commitmentId: COMMITMENT }, [
      ['2025-08-01', CALL, '-250000.00'],
    ]),
    // Another fund's commitment, and another position.
    notice({ investmentId: null, commitmentId: OTHER_COMMITMENT }, [
      ['2025-07-11', CALL, '-900000.00'],
    ]),
    notice({ investmentId: OTHER_POSITION, commitmentId: null }, [
      ['2025-07-12', CALL, '-700000.00'],
    ]),
    // Not reconciled: its flow is not approved.
    notice({ investmentId: null, commitmentId: COMMITMENT }, [
      ['2025-08-15', CALL, '-1000000.00', 'record_status.staged'],
    ]),
  ];

  it('counts the notices on the commitment of a fund position as its own, each once', () => {
    const flows = sessionFlowsOf(notices, POSITION, COMMITMENT);
    expect(flows).toEqual([
      { date: '2025-07-10', flowType: CALL, amount: '-4500000.00' },
      { date: '2025-07-28', flowType: PAID, amount: '420000.00' },
      { date: '2025-07-28', flowType: PAID, amount: '230000.00' },
      { date: '2025-08-01', flowType: CALL, amount: '-250000.00' },
    ]);
    // What the contributions check of rule 12.1 adds to the recorded flows: 4,750,000.00 paid in.
    const paidIn = flows
      .filter((flow) => flow.flowType === CALL)
      .reduce((sum, flow) => sum.plus(D(flow.amount).abs()), D('0'));
    expect(paidIn.toFixed(2)).toBe('4750000.00');
  });

  it('reads only the notices that name the position when no commitment names it', () => {
    // An equity position or a loan: a notice on some commitment is never its own.
    expect(sessionFlowsOf(notices, POSITION, null)).toEqual([
      { date: '2025-08-01', flowType: CALL, amount: '-250000.00' },
    ]);
    expect(sessionFlowsOf(notices, OTHER_POSITION, null)).toEqual([
      { date: '2025-07-12', flowType: CALL, amount: '-700000.00' },
    ]);
  });

  it('gives nothing for a position no notice of the session touches', () => {
    expect(sessionFlowsOf([], POSITION, COMMITMENT)).toEqual([]);
    expect(sessionFlowsOf(notices, '7b000000-0000-4000-8000-000000000009', OTHER_POSITION)).toEqual(
      [],
    );
  });
});
