import { describe, expect, it } from 'vitest';
import { intakeSource } from './schemas.js';
import { calendarQuery } from './calendar.js';
import {
  hiddenDays,
  hiddenWork,
  readsWork,
  rolesOfFile,
  rolesOfRoute,
  rolesOfStep,
} from './work-roles.js';
import { workKind, workListQuery } from './work.js';

/* Who My work asks, and whom it says nothing to, read from the routes of the pages it leads to. */

describe('what a reader is told of', () => {
  it('is what the list of each kind lets them open', () => {
    // Reading every one of them asks for its route, so a route that was renamed fails here.
    for (const kind of workKind.options)
      expect(typeof readsWork(kind, ['operations'])).toBe('boolean');
    expect(hiddenWork(['operations'])).toEqual([]);
    expect(hiddenWork(['viewer'])).toEqual([
      'suggestion',
      'file',
      'correction',
      'late_documents',
      'change_request',
      'package',
      'statistic',
      'wire',
      'exception',
      'next_step',
    ]);
    expect(hiddenWork(['investor_relations'])).not.toContain('package');
    // Notes are read by those who speak with managers, and by the auditor.
    expect(hiddenWork(['investor_relations'])).toContain('next_step');
    // The register of statistics opens to its own readers, whatever its route says.
    expect(hiddenWork(['deal_team'])).toEqual(['statistic', 'wire']);
    // A second role opens what the first does not.
    expect(hiddenWork(['deal_team', 'approver'])).toEqual([]);
  });

  it('names a route that is not there', () => {
    expect(() => rolesOfRoute('GET', '/no-such-list')).toThrow('No route GET /no-such-list');
  });
});

describe('what a reader finds on the calendar', () => {
  it('is what the list of each day lets them open', () => {
    expect(hiddenDays(['operations'])).toEqual([]);
    expect(hiddenDays(['investor_relations'])).toEqual(['step_due']);
    expect(hiddenDays(['viewer'])).toEqual(['client_reports_due', 'step_due']);
    // The administrator of the platform opens no deal and no report.
    expect(hiddenDays(['platform_admin'])).toEqual([
      'answer_by',
      'expected_close',
      'look_again',
      'close',
      'client_reports_due',
      'diligence_due',
      'step_due',
    ]);
  });

  it('is asked for by whole months, a year at the most', () => {
    expect(calendarQuery.parse({})).toEqual({ months: 1 });
    expect(calendarQuery.parse({ month: '2025-07', months: '12' })).toEqual({
      month: '2025-07',
      months: 12,
    });
    for (const month of ['2025-13', '2025-7', '2025-07-01', '0000-01', '1899-12', '2200-01'])
      expect(calendarQuery.safeParse({ month }).success, month).toBe(false);
    for (const months of ['0', '13', '1.5'])
      expect(calendarQuery.safeParse({ months }).success, months).toBe(false);
    expect(calendarQuery.safeParse({ day: '2025-07-01' }).success).toBe(false);
  });
});

describe('who takes a step that is in no transition table', () => {
  it('is what the route of the step says', () => {
    expect(rolesOfStep('record_payment')).toEqual(['operations', 'deal_team', 'approver']);
    expect(rolesOfStep('propose_value')).toEqual(['operations']);
    expect(rolesOfStep('review_figures')).toEqual(['deal_team', 'operations']);
    expect(rolesOfStep('receive_paper')).toEqual(['operations', 'deal_team']);
    expect(rolesOfStep('settle_allocations')).toEqual(['deal_team', 'operations']);
    expect(rolesOfStep('ask_manager')).toEqual(['operations', 'deal_team']);
  });

  it('is, for a file, what the page of its source takes', () => {
    for (const source of intakeSource.options)
      expect(rolesOfFile(source) === null).toBe(source === 'lookthrough');
    expect(rolesOfFile('accounting')).toEqual(['operations', 'deal_team']);
    expect(rolesOfFile('book')).toEqual(['operations', 'deal_team', 'approver']);
  });
});

describe('what is asked of the list', () => {
  it('is the reader’s own by default, and nothing it does not know', () => {
    expect(workListQuery.parse({})).toEqual({ who: 'mine' });
    expect(workListQuery.safeParse({ who: 'ana' }).success).toBe(false);
    expect(workListQuery.safeParse({ kind: 'invoice' }).success).toBe(false);
    expect(workListQuery.safeParse({ on: '2025-13-01' }).success).toBe(false);
    expect(workListQuery.safeParse({ owner: 'x' }).success).toBe(false);
  });
});
