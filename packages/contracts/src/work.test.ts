import { describe, expect, it } from 'vitest';
import { intakeSource } from './schemas.js';
import { hiddenWork, readsWork, rolesOfFile, rolesOfRoute, rolesOfStep } from './work-roles.js';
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
      'late_documents',
      'change_request',
      'package',
      'statistic',
      'wire',
      'exception',
    ]);
    expect(hiddenWork(['investor_relations'])).not.toContain('package');
    // The register of statistics opens to its own readers, whatever its route says.
    expect(hiddenWork(['deal_team'])).toEqual(['statistic', 'wire']);
    // A second role opens what the first does not.
    expect(hiddenWork(['deal_team', 'approver'])).toEqual([]);
  });

  it('names a route that is not there', () => {
    expect(() => rolesOfRoute('GET', '/no-such-list')).toThrow('No route GET /no-such-list');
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
