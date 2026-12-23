import { describe, expect, it } from 'vitest';
import {
  answerOf,
  answeredStage,
  compareDue,
  conflictCommandOf,
  conflictGate,
  conflictInForce,
  conflictStateOf,
  dealDue,
  waitsForConflict,
} from './controls-deal.js';
import type { ConflictAnswer, DealDates } from './controls-deal.js';
import { DEAL_PASSED, DEAL_TAKEN } from './controls-pipeline.js';
import { attempt } from './machine.js';
import { conflictCheckMachine, dealAnswerMachine } from './machines-deal.js';
import { dealStageMachine } from './machines.js';

const TODAY = '2026-12-10';
const SOON = 5;
const dates = (over: Partial<DealDates> = {}): DealDates => ({
  stage: 'Diligence',
  stageEnteredOn: '2026-11-01',
  answerBy: null,
  expectedClose: null,
  closeDate: null,
  parkedUntil: null,
  ...over,
});
const due = (over: Partial<DealDates>) => dealDue(dates(over), TODAY, SOON);

describe('what a deal is due (docs/18 section 4, decision 0041 D33)', () => {
  it('is nothing while no date is on record, and once it is closed or passed', () => {
    expect(due({})).toBeNull();
    for (const stage of ['Closed', 'Passed'])
      expect(due({ stage, answerBy: '2026-12-01', expectedClose: '2026-12-31' })).toBeNull();
  });

  it('is the earliest of its dates', () => {
    expect(due({ answerBy: '2026-12-20', expectedClose: '2027-01-31' })).toEqual({
      what: 'answer',
      on: '2026-12-20',
      state: 'later',
      isParked: false,
    });
    expect(due({ answerBy: '2027-02-20', expectedClose: '2027-01-31' })?.what).toBe('close');
  });

  it('is overdue from the day after, and due soon from as many days before as config says', () => {
    const states = ['2026-12-09', '2026-12-10', '2026-12-15', '2026-12-16'].map(
      (answerBy) => due({ answerBy })?.state,
    );
    expect(states).toEqual(['overdue', 'due_soon', 'due_soon', 'later']);
  });

  it('asks for no answer once the deal is approved', () => {
    expect(due({ stage: 'Approved', answerBy: '2026-12-01' })).toBeNull();
    expect(
      due({ stage: 'Closing', answerBy: '2026-12-01', expectedClose: '2026-12-31' })?.what,
    ).toBe('close');
  });

  it('closes on the day its closing says, once it is closing by it', () => {
    // What somebody expected at first says nothing any more: the deal is not late by it.
    const closing = { expectedClose: '2026-12-01', closeDate: '2026-12-31' };
    expect(due({ stage: 'Closing', ...closing })).toEqual({
      what: 'close',
      on: '2026-12-31',
      state: 'later',
      isParked: false,
    });
    expect(due({ stage: 'Closing', ...closing, closeDate: '2026-12-08' })?.state).toBe('overdue');
    // One that begins again at an earlier stage has the closing of the round before on record.
    for (const stage of ['Diligence', 'Approved'])
      expect(due({ stage, ...closing })?.on, stage).toBe('2026-12-01');
    expect(due({ stage: 'Closing', expectedClose: '2026-12-31' })?.on).toBe('2026-12-31');
  });

  it('is asleep until the day it is parked until, whatever else is due', () => {
    expect(due({ parkedUntil: '2027-01-15', answerBy: '2026-12-11' })).toEqual({
      what: 'look_again',
      on: '2027-01-15',
      state: 'later',
      isParked: true,
    });
  });

  it('is looked at again from that day on, until its stage moves', () => {
    expect(due({ parkedUntil: '2026-12-10' })).toEqual({
      what: 'look_again',
      on: '2026-12-10',
      state: 'due_soon',
      isParked: false,
    });
    expect(due({ parkedUntil: '2026-12-01' })?.state).toBe('overdue');
    expect(due({ parkedUntil: '2026-12-01', stageEnteredOn: '2026-12-02' })).toBeNull();
  });

  it('puts what is due first first, then the oldest in its stage, and what is parked last', () => {
    const row = (name: string, daysInStage: number, over: Partial<DealDates>) => ({
      name,
      daysInStage,
      due: due(over),
    });
    const rows = [
      row('Undated, new', 3, {}),
      row('Parked', 90, { parkedUntil: '2027-01-15' }),
      row('Later', 1, { answerBy: '2027-03-01' }),
      row('Undated, old', 40, {}),
      row('Overdue', 1, { answerBy: '2026-12-01' }),
      row('Same day, b', 5, { answerBy: '2026-12-20' }),
      row('Same day, a', 5, { answerBy: '2026-12-20' }),
    ];
    expect([...rows].sort(compareDue).map((r) => r.name)).toEqual([
      'Overdue',
      'Same day, a',
      'Same day, b',
      'Later',
      'Undated, old',
      'Undated, new',
      'Parked',
    ]);
  });
});

describe('a deal brought in with its answer (docs/18 section 4.5)', () => {
  const ctx = (record: Record<string, unknown>) => ({
    actorId: 'a',
    actorRoles: ['operations'],
    record,
  });

  it('enters at Closed or at Passed, and is open without one', () => {
    expect(answeredStage(DEAL_TAKEN)).toBe('Closed');
    expect(answeredStage(DEAL_PASSED)).toBe('Passed');
    expect(answerOf(null)).toBe('Open');
    expect(answerOf(DEAL_TAKEN)).toBe('Taken');
    expect(answerOf(DEAL_PASSED)).toBe('Passed');
  });

  it('is only said of a deal that is new: one the pipeline holds is answered there', () => {
    expect(attempt(dealAnswerMachine, 'Open', 'take', ctx({ isNew: true }))).toEqual({
      ok: true,
      to: 'Taken',
    });
    for (const command of ['take', 'pass'] as const)
      expect(attempt(dealAnswerMachine, 'Open', command, ctx({ isNew: false }))).toMatchObject({
        ok: false,
        code: 'precondition',
      });
  });

  it('is put right from one to the other, and never said twice', () => {
    expect(attempt(dealAnswerMachine, 'Passed', 'take', ctx({}))).toEqual({
      ok: true,
      to: 'Taken',
    });
    expect(attempt(dealAnswerMachine, 'Taken', 'take', ctx({}))).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
  });
});

describe('the look for a conflict that is in force (docs/18 section 4.1)', () => {
  const look = (at: string, result: 'none' | 'not_cleared' = 'none') => ({ at, result });
  const reopened = { fromStage: 'Passed', toStage: 'Screening', at: '2026-06-01T10:00:00.000000' };

  it('is the last one, and one from before the deal was reopened no longer counts', () => {
    const first = look('2026-05-01T10:00:00.000000');
    const second = look('2026-05-02T10:00:00.000000', 'not_cleared');
    expect(conflictInForce([], [])).toBeNull();
    expect(conflictInForce([second, first], [])).toBe(second);
    expect(conflictInForce([second, first], [reopened])).toBeNull();
    const anew = look('2026-06-01T10:00:00.000001');
    expect(conflictInForce([second, anew, first], [reopened])).toBe(anew);
  });

  describe('as a gate', () => {
    const move = (fromStage: string | null, toStage: string, day: string) => ({
      fromStage,
      toStage,
      at: `2026-05-${day}T10:00:00.000000`,
    });
    /** Brought in at Sourced and taken to the committee step by step. */
    const byItsSteps = [move('Diligence', 'IC', '20'), move(null, 'Sourced', '01')];
    const said = (result: ConflictAnswer, isOfNow = true) => ({ result, isOfNow });
    const gate = (
      stage: string,
      last: ReturnType<typeof said> | null,
      history = byItsSteps,
      isRequired = true,
    ) => conflictGate(stage, last, history, isRequired);

    it('is open when it is clear or cleared with conditions, or when none is asked for', () => {
      expect(gate('Diligence', null)).toEqual({ required: true, ok: false, result: null });
      expect(gate('Diligence', said('none'))).toEqual({ required: true, ok: true, result: 'none' });
      expect(gate('Diligence', said('cleared_with_conditions')).ok).toBe(true);
      expect(gate('Diligence', said('not_cleared')).ok).toBe(false);
      for (const last of [null, said('not_cleared'), said('none', false)])
        expect(gate('Diligence', last, byItsSteps, false)).toMatchObject({
          required: false,
          ok: true,
        });
    });

    it('holds each later step too, once somebody says it is not cleared or the names are others', () => {
      for (const stage of ['IC', 'Approved', 'Closing']) {
        expect(gate(stage, said('not_cleared'))).toEqual({
          required: true,
          ok: false,
          result: 'not_cleared',
        });
        // Said of another company, fund or sponsor: of this deal nobody has said anything.
        expect(gate(stage, said('none', false))).toEqual({
          required: true,
          ok: false,
          result: null,
        });
      }
    });

    it('asks a deal that was brought in at the committee, and none that went there before anybody asked', () => {
      const broughtIn = [move(null, 'IC', '20')];
      expect(gate('IC', null, broughtIn)).toEqual({ required: true, ok: false, result: null });
      expect(gate('IC', said('none'), broughtIn).ok).toBe(true);
      for (const stage of ['IC', 'Approved', 'Closing'])
        expect(gate(stage, null).ok, stage).toBe(true);
      // The first books kept no history of a deal.
      expect(gate('IC', null, []).ok).toBe(true);
      const again = [
        ...broughtIn,
        move('Passed', 'Screening', '22'),
        move('Diligence', 'IC', '24'),
      ];
      expect(gate('IC', null, again).ok).toBe(true);
      for (const stage of ['Sourced', 'Screening', 'Prescreen'])
        expect(gate(stage, null).ok, stage).toBe(false);
    });

    it('keeps what was said of a deal that is over, whatever it is called since, and asks it nothing', () => {
      for (const stage of ['Closed', 'Passed']) {
        expect(gate(stage, said('none', false)).result).toBe('none');
        expect(gate(stage, null)).toEqual({ required: true, ok: true, result: null });
      }
    });

    it('stands before the steps the table names, and before no other', () => {
      const ready = {
        requiredTasksDone: true,
        icDecisionRecorded: true,
        closingRecordReady: true,
        closingChecklistComplete: true,
        allocationTiedOut: true,
        conflictCleared: false,
      };
      for (const { from, roles } of dealStageMachine.transitions.filter(
        ({ command }) => command === 'advance',
      ))
        expect(
          attempt(dealStageMachine, from, 'advance', {
            actorId: 'a',
            actorRoles: [...roles],
            record: ready,
          }).ok,
          from,
        ).toBe(!waitsForConflict(from));
    });
  });

  it('stands where the table says, and a deal that is closed or passed is not looked at again', () => {
    expect(conflictStateOf('Diligence', null)).toBe('Unchecked');
    expect(conflictStateOf('IC', 'not_cleared')).toBe('NotCleared');
    for (const stage of ['Closed', 'Passed'])
      expect(
        attempt(conflictCheckMachine, conflictStateOf(stage, 'none'), conflictCommandOf('none'), {
          actorId: 'a',
          actorRoles: ['approver'],
          record: { leadId: 'b' },
        }),
      ).toMatchObject({ ok: false, code: 'forbidden' });
  });
});
