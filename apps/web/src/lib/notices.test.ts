import { afterEach, describe, expect, it, vi } from 'vitest';
import { capitalNoticeMachine } from '@pb/workflows';
import { noticeRows } from '../test/fixtures-capital.js';
import { checkNote, isSettled, noticeState, noticeSteps, paymentNote } from './notices.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../app/env.js', () => env);

afterEach(() => {
  env.privateMode = false;
});

const [, , reviewed] = noticeRows();
if (reviewed === undefined) throw new Error('fixture: no overdue notice');

describe('the state of a capital notice in words', () => {
  it('is settled once the money has moved', () => {
    expect(capitalNoticeMachine.states.filter(isSettled)).toEqual(['Funded', 'Reconciled']);
  });

  it('is the name of the state, in its own tone', () => {
    expect(noticeState('TicketDrafted')).toEqual({ word: 'Ticket drafted', tone: 'watch' });
    expect(noticeState('TicketApproved')).toEqual({ word: 'Ticket approved', tone: 'brand' });
    expect(noticeState('Reconciled')).toEqual({ word: 'Reconciled', tone: 'good' });
  });

  it('is received, reviewed or paid in the private portal, which has no trade ticket', () => {
    env.privateMode = true;
    expect(capitalNoticeMachine.states.map((s) => noticeState(s).word)).toEqual([
      'Received',
      'Received',
      'Reviewed',
      'Reviewed',
      'Reviewed',
      'Paid',
      'Paid',
    ]);
    // One word has one tone, whatever is behind it.
    expect(noticeState('Received')).toEqual(noticeState('Extracted'));
    expect(noticeState('Reviewed')).toEqual(noticeState('TicketApproved'));
    expect(noticeState('Reconciled').tone).toBe('good');
  });
});

describe('the steps of a notice', () => {
  const steps = (...of: Parameters<typeof noticeSteps>): (string | undefined)[][] =>
    noticeSteps(...of).map(({ label, status }) => [label, status]);

  it('are the seven of the funding workflow', () => {
    expect(steps('Reviewed', null)).toEqual([
      ['Received', 'done'],
      ['Extracted', 'done'],
      ['Reviewed', 'current'],
      ['Ticket drafted', 'upcoming'],
      ['Ticket approved', 'upcoming'],
      ['Funded', 'upcoming'],
      ['Reconciled', 'upcoming'],
    ]);
    // One that was funded through its ticket took them all.
    const funded = steps('Reconciled', 'Funded');
    expect(funded).toHaveLength(7);
    expect(funded.at(-1)).toEqual(['Reconciled', 'current']);
  });

  it('claim nothing between for one its payment settled', () => {
    for (const ticket of [null, 'Withdrawn'] as const)
      expect(steps('Reconciled', ticket)).toEqual([
        ['Received', 'done'],
        ['Reconciled', 'current'],
      ]);
  });

  it('are received, reviewed and paid in the private portal', () => {
    env.privateMode = true;
    expect(steps('Extracted', null)).toEqual([
      ['Received', 'current'],
      ['Reviewed', 'upcoming'],
      ['Paid', 'upcoming'],
    ]);
    expect(steps('Reviewed', null)).toEqual([
      ['Received', 'done'],
      ['Reviewed', 'current'],
      ['Paid', 'upcoming'],
    ]);
    // Whether it was reviewed before it was paid is not something the page can tell.
    expect(steps('Reconciled', null)).toEqual([
      ['Received', 'done'],
      ['Paid', 'current'],
    ]);
  });
});

describe('what stands out about a notice nobody has reviewed', () => {
  it('is said with how many things it is, of the one it is about', () => {
    const toCheck = [
      { id: 'one', count: 1 },
      { id: 'two', count: 2 },
    ];
    expect(['one', 'two', 'three'].map((id) => checkNote(id, { toCheck }))).toEqual([
      '1 thing stands out',
      '2 things stand out',
      null,
    ]);
  });
});

describe('what is known of the payment of an open notice', () => {
  const none = { toConfirm: [], otherAmounts: [] };
  const soon = { ...reviewed, daysToDue: 9 };

  it('says beside an overdue notice that no payment is on record', () => {
    expect(paymentNote(reviewed, none)).toBe('No payment on record');
    expect(paymentNote({ ...reviewed, daysToDue: 0 }, none)).toBeNull();
  });

  it('says that one waits for a person to confirm it, due or not', () => {
    const page = { ...none, toConfirm: [reviewed.id] };
    expect(paymentNote(reviewed, page)).toBe('Payment to confirm');
    expect(paymentNote(soon, page)).toBe('Payment to confirm');
  });

  it('says that something is on record in another amount, and never that nothing is', () => {
    const page = { ...none, otherAmounts: [reviewed.id] };
    expect(paymentNote(reviewed, page)).toBe('Another amount on record');
    expect(paymentNote(soon, page)).toBe('Another amount on record');
  });

  it('says nothing of a notice that is settled, or that something was paid on', () => {
    for (const state of ['Funded', 'Reconciled'] as const)
      expect(paymentNote({ ...reviewed, state }, none)).toBeNull();
    expect(paymentNote({ ...reviewed, settledAmount: '100.00' }, none)).toBeNull();
  });
});
