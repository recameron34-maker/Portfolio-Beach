import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import {
  amountToShare,
  followsPolicy,
  linesOfSplit,
  missingVehicleRefusal,
  offSplitRefusal,
  proposeSplit,
  roundingWords,
  splitDifference,
  splitRefusal,
} from './controls-split.js';
import type { SplitPolicy, SplitVehicle } from './controls-split.js';

const policy: SplitPolicy = { order: ['capital_left', 'asked'], roundTo: '1000.00' };
const cents: SplitPolicy = { ...policy, roundTo: '0.01' };
const vehicle = (
  id: string,
  asked: string | null,
  capitalLeft: string | null = null,
): SplitVehicle => ({
  id,
  asked,
  capitalLeft,
});

/** The amounts by vehicle; throws the reason when the policy gives none. */
const shares = (amount: string, vehicles: SplitVehicle[], by = policy): Record<string, string> => {
  const proposal = proposeSplit(amount, vehicles, by);
  if (!proposal.ok) throw new Error(proposal.why);
  expect(splitDifference(amount, proposal.lines).toFixed(2)).toBe('0.00');
  return Object.fromEntries(proposal.lines.map((l) => [l.vehicleId, l.amount]));
};

describe('the shares the policy gives', () => {
  it('follow the capital each vehicle has left, where it is on record for every one', () => {
    const vehicles = [
      vehicle('one', '9000000.00', '30000000.00'),
      vehicle('two', '1000000.00', '10000000.00'),
    ];
    const proposal = proposeSplit('8000000.00', vehicles, policy);
    expect(proposal).toMatchObject({ ok: true, basis: 'capital_left' });
    expect(shares('8000000.00', vehicles)).toEqual({ one: '6000000.00', two: '2000000.00' });
  });

  it('follow what was asked for when one vehicle has no capital left on record', () => {
    const vehicles = [
      vehicle('one', '9000000.00', '30000000.00'),
      vehicle('two', '3000000.00', null),
    ];
    expect(proposeSplit('8000000.00', vehicles, policy)).toMatchObject({
      ok: true,
      basis: 'asked',
    });
    expect(shares('8000000.00', vehicles)).toEqual({ one: '6000000.00', two: '2000000.00' });
  });

  it('are rounded down, and what is left goes to the vehicle that lost most, to the cent', () => {
    const three = ['a', 'b', 'c'].map((id) => vehicle(id, '5000000.00'));
    expect(shares('10000000.00', three)).toEqual({
      a: '3334000.00',
      b: '3333000.00',
      c: '3333000.00',
    });
    expect(shares('10000000.01', three)).toEqual({
      a: '3334000.00',
      b: '3333000.01',
      c: '3333000.00',
    });
    expect(shares('100.00', three, cents)).toEqual({ a: '33.34', b: '33.33', c: '33.33' });
  });

  it('are what was asked for when that is all there is, whatever the rounding', () => {
    const vehicles = [vehicle('a', '1234567.89'), vehicle('b', '0.11'), vehicle('c', '0.00')];
    expect(shares('1234568.00', vehicles)).toEqual({ a: '1234567.89', b: '0.11', c: '0.00' });
  });

  it('are never more than what a vehicle asked for or has left', () => {
    const vehicles = [vehicle('a', '1500.00'), vehicle('b', '1500.00'), vehicle('c', '900.00')];
    const given = shares('3800.00', vehicles);
    for (const v of vehicles) expect(D(given[v.id] ?? '').lte(D(v.asked ?? '0')), v.id).toBe(true);
  });

  it('give nothing to a vehicle with nothing left', () => {
    expect(
      shares('1000000.00', [
        vehicle('a', null, '2000000.00'),
        vehicle('b', null, '0.00'),
        vehicle('c', null, '-5.00'),
      ]),
    ).toEqual({ a: '1000000.00', b: '0.00', c: '0.00' });
  });

  it('add up to the cent for every amount and number of vehicles', () => {
    for (let n = 1; n <= 9; n += 1)
      for (const amount of ['0.01', '999.99', '1000000.00', '7654321.09', '33333333.33']) {
        const vehicles = Array.from({ length: n }, (_, i) =>
          vehicle(
            `v${i}`,
            D('9000000')
              .times(i + 4)
              .plus(D('0.37').times(i))
              .toFixed(2),
          ),
        );
        for (const by of [policy, cents, { ...policy, roundTo: '250000.00' }])
          expect(Object.keys(shares(amount, vehicles, by))).toHaveLength(n);
      }
  });
});

describe('why the policy gives none', () => {
  const why = (amount: string, vehicles: SplitVehicle[]): string => {
    const proposal = proposeSplit(amount, vehicles, policy);
    return proposal.ok ? 'a proposal' : proposal.why;
  };
  it('says so in words a person can act on', () => {
    expect(why('100.00', [])).toBe('No vehicle is on the deal yet: say which ones take part.');
    expect(why('100.00', [vehicle('a', null), vehicle('b', '5.00')])).toContain(
      'not on record for every one of them',
    );
    expect(why('9000000.00', [vehicle('a', '5000000.00'), vehicle('b', '1000000.50')])).toBe(
      'The vehicles asked for 6,000,000.50 together, which is less than 9,000,000.',
    );
    expect(why('100.00', [vehicle('a', null, '60.00')])).toBe(
      'The vehicles have left to invest 60 together, which is less than 100.',
    );
  });
});

describe('a split beside the policy', () => {
  const vehicles = [vehicle('a', '6.00'), vehicle('b', '6.00')];
  const proposal = proposeSplit('10.00', vehicles, cents);
  it('follows it only when every share is the one it gives', () => {
    const lines = [
      { vehicleId: 'b', amount: '5' },
      { vehicleId: 'a', amount: '5.00' },
    ];
    expect(followsPolicy(proposal, lines)).toBe(true);
    expect(followsPolicy(proposal, lines.slice(1))).toBe(false);
    expect(followsPolicy(proposal, [{ vehicleId: 'a', amount: '10.00' }])).toBe(false);
    expect(
      followsPolicy(proposal, [
        { vehicleId: 'a', amount: '5.01' },
        { vehicleId: 'b', amount: '4.99' },
      ]),
    ).toBe(false);
    expect(followsPolicy({ ok: false, why: 'none' }, lines)).toBe(false);
  });
  it('says what it is short of or over, to the cent', () => {
    expect(splitDifference('10.00', [{ amount: '4.00' }, { amount: '5.99' }]).toFixed(2)).toBe(
      '-0.01',
    );
    expect(splitRefusal('10.00', [{ amount: '4.00' }, { amount: '5.99' }])).toBe(
      'The shares come to 0.01 less than the amount',
    );
    expect(splitRefusal('10.00', [{ amount: '12.50' }])).toBe(
      'The shares come to 2.50 more than the amount',
    );
    expect(splitRefusal('10.00', [{ amount: '4.00' }, { amount: '6.00' }])).toBeNull();
  });
  it('says how it rounds', () => {
    expect(roundingWords(policy)).toContain('rounded down to 1,000.');
    expect(roundingWords(cents)).toContain('rounded down to 0.01.');
  });
});

describe('a split in force and the lines of the deal', () => {
  const line = (
    vehicleId: string,
    clientId: string | null,
    requested: string,
    received: string | null,
  ) => ({ vehicleId, vehicleName: `Vehicle ${vehicleId}`, clientId, requested, received });
  const share = (vehicleId: string, amount: string, asked = '5.00') => ({
    vehicleId,
    asked,
    amount,
  });

  it('writes one line for each vehicle, with a share of 0 for one that takes nothing', () => {
    const held = [line('one', null, '4.00', null)];
    expect(linesOfSplit(held, [share('one', '3.00', '4.00'), share('two', '0')])).toEqual({
      ok: true,
      lines: [
        { vehicleId: 'one', clientId: null, requested: '4.00', received: '3.00' },
        { vehicleId: 'two', clientId: null, requested: '5.00', received: '0' },
      ],
    });
  });
  it('leaves what a vehicle asked for as its line says it, whatever the split was worked out from', () => {
    const held = [line('one', null, '4.00', null)];
    expect(linesOfSplit(held, [share('one', '3.00', '9.00')])).toEqual({
      ok: true,
      lines: [{ vehicleId: 'one', clientId: null, requested: '4.00', received: '3.00' }],
    });
  });
  it('names a vehicle that is on the deal and has no share', () => {
    const held = [line('one', null, '4.00', null), line('two', null, '1.00', null)];
    expect(missingVehicleRefusal(held, [share('one', '4.00')])).toBe(
      'Vehicle two is on the deal and not in the split: give it a share, or 0',
    );
    expect(linesOfSplit(held, [share('one', '4.00')]).ok).toBe(false);
    expect(missingVehicleRefusal(held, [share('one', '4.00'), share('two', '0')])).toBeNull();
  });
  it('keeps lines by client that come to the share, and never divides one between them', () => {
    const held = [line('one', 'a', '4.00', '2.00'), line('one', 'b', '4.00', '1.00')];
    expect(linesOfSplit(held, [share('one', '3.00')])).toMatchObject({
      ok: true,
      lines: [{ clientId: 'a', received: '2.00' }, { clientId: 'b' }],
    });
    expect(linesOfSplit(held, [share('one', '3.01')])).toEqual({
      ok: false,
      why: 'the lines by client of Vehicle one come to 3.00 and its share is 3.01: change those lines first',
    });
  });
  it('holds lines written by hand to the shares, to the cent', () => {
    const shares = [
      { vehicleId: 'one', name: 'Vehicle one', amount: '3.00' },
      { vehicleId: 'two', name: 'Vehicle two', amount: '0.00' },
    ];
    const by = (received: string | null, id = 'one') => ({ vehicleId: id, received });
    expect(offSplitRefusal(shares, [by('2.00'), by('1.00')])).toBeNull();
    expect(offSplitRefusal(shares, [by('2.99')])).toContain('gives Vehicle one 3.00');
    expect(offSplitRefusal(shares, [by('3.00'), by(null, 'three')])).toContain('not in the split');
  });
});

describe('what there is to share', () => {
  const none = { stage: 'IC', closing: null, approved: null, offered: null, target: null };

  it('is our commitment once a closing is open, whatever was approved or offered before', () => {
    const known = {
      closing: '9000000.00',
      approved: '12000000',
      offered: '8000000',
      target: '1',
    };
    for (const stage of ['Closing', 'Closed'])
      expect(amountToShare({ ...known, stage }), stage).toEqual({
        amount: '9000000.00',
        from: 'closing',
      });
    // A deal that was passed and begins again keeps the closing it had: its amount is not this round's.
    expect(amountToShare({ ...known, stage: 'Screening', approved: null })).toEqual({
      amount: '8000000.00',
      from: 'offered',
    });
  });

  it('is the lesser of what was approved and what was offered, and either one alone', () => {
    expect(amountToShare({ ...none, approved: '12000000', offered: '10000000' })).toEqual({
      amount: '10000000.00',
      from: 'offered',
    });
    expect(amountToShare({ ...none, approved: '7000000', offered: '10000000' })).toEqual({
      amount: '7000000.00',
      from: 'approved',
    });
    expect(amountToShare({ ...none, approved: '7000000', target: '5000000' })?.from).toBe(
      'approved',
    );
    expect(amountToShare({ ...none, offered: '7000000', target: '5000000' })?.from).toBe('offered');
  });

  it('is our target while neither is known, and nothing where nothing is: no figure stands in', () => {
    expect(amountToShare({ ...none, target: '5000000.5' })).toEqual({
      amount: '5000000.50',
      from: 'target',
    });
    expect(amountToShare(none)).toBeNull();
    expect(amountToShare({ ...none, offered: '0.00' })).toBeNull();
  });
});
