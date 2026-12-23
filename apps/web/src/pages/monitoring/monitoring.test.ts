import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import definitions from '../../../../../config/definitions.json';
import { monitoringBoardQuery } from '../../app/queries.js';
import { MISSING } from '../../lib/format.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { mockApi } from '../../test/api-mock.js';
import {
  ageLabel,
  APPROVAL_WORDS,
  approvalTone,
  approvedOnText,
  DOCUMENT_STATUS_WORDS,
  dueLabel,

  flagsText,
  LATE_AFTER_DAYS,
  MISSING_AFTER_DAYS,
  MONITORING_META,
  periodOptions,
  quarterEndsBetween,
  quarterLabel,
  thresholdsLine,
} from './monitoring.js';
import { boardRowFixture } from './fixtures.js';

describe('monitoring helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('words each status and tones the approval, beside the shared tones of lib/states', () => {
    expect(DOCUMENT_STATUS_WORDS).toEqual({
      expected: 'Expected',
      received: 'Received',
      late: 'Late',
      missing: 'Missing',
    });
    expect(APPROVAL_WORDS).toEqual({ none: 'None', pending: 'Pending', approved: 'Approved' });
    expect(approvalTone('none')).toBe('neutral');
    expect(approvalTone('pending')).toBe('watch');
    expect(approvalTone('approved')).toBe('good');
  });

  it('describes the age of a report against its due date, and nothing without a due date', () => {
    expect(ageLabel('expected', null)).toBeNull();
    expect(ageLabel('expected', -45)).toBe('due in 45 days');
    expect(ageLabel('expected', -1)).toBe('due in 1 day');
    expect(ageLabel('expected', 0)).toBe('due today');
    expect(ageLabel('expected', 10)).toBe('10 days past due');
    expect(ageLabel('late', 16)).toBe('16 days past due');
    expect(ageLabel('missing', 76)).toBe('76 days past due');
    expect(ageLabel('received', -30)).toBe('received 30 days early');
    expect(ageLabel('received', 0)).toBe('received on the due date');
    expect(ageLabel('received', 1)).toBe('received 1 day late');
    expect(dueLabel('2025-08-14')).toBe('Due Aug 14, 2025');
    expect(dueLabel(null)).toBeNull();
  });

  it('shows the placeholder for flags without a run and for an approval without a time', () => {
    expect(flagsText(boardRowFixture({ runId: null, flagsCount: 0 }))).toBe(MISSING);
    expect(flagsText(boardRowFixture({ flagsCount: 3 }))).toBe('3');
    expect(flagsText(boardRowFixture({ flagsCount: 0 }))).toBe('0');
    expect(approvedOnText(null)).toBe(MISSING);
    expect(approvedOnText('2025-07-20T10:00:00.000Z')).toBe('Jul 20, 2025');
  });

  it('lists every quarter end between two dates and offers them newest first', () => {
    expect(quarterEndsBetween('2024-11-15', '2025-06-30')).toEqual([
      '2024-12-31',
      '2025-03-31',
      '2025-06-30',
    ]);
    expect(quarterEndsBetween('2025-06-30', '2025-06-30')).toEqual(['2025-06-30']);
    expect(quarterEndsBetween('2025-07-01', '2025-06-30')).toEqual([]);
    expect(periodOptions(['2025-02-01', '2024-11-15'], '2025-08-30', '2025-06-30')).toEqual([
      '2025-06-30',
      '2025-03-31',
      '2024-12-31',
    ]);
    // The quarter the board answered is always offered, even before the positions have loaded.
    expect(periodOptions([], '2025-06-30', '2025-03-31')).toEqual(['2025-03-31']);
    expect(periodOptions(['2025-05-01'], '2025-06-30', '2024-12-31')).toEqual([
      '2025-06-30',
      '2024-12-31',
    ]);
    expect(quarterLabel('2025-06-30')).toBe('Q2 2025 (Jun 30, 2025)');
  });

  it('reads the late and missing thresholds from config and names the linked pages', () => {
    expect(LATE_AFTER_DAYS).toBe(definitions.documents.lateAfterDays);
    expect(MISSING_AFTER_DAYS).toBe(definitions.documents.missingAfterDays);
    expect(thresholdsLine()).toBe(
      `A report counts as late ${definitions.documents.lateAfterDays} days after its due date and as missing after ${definitions.documents.missingAfterDays} days.`,
    );
  });

  it('reads the board with its parameters sorted and retries only what a retry can change', async () => {
    expect(monitoringBoardQuery().queryKey).toEqual(['monitoring-board', {}]);
    expect(monitoringBoardQuery({ periodEnd: '2025-06-30' }).queryKey).toEqual([
      'monitoring-board',
      { periodEnd: '2025-06-30' },
    ]);
    expect(monitoringBoardQuery().retry).toBe(retryUnlessUnavailable);
    mockApi({});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await expect(client.fetchQuery(monitoringBoardQuery())).rejects.toThrow();
    await expect(
      client.fetchQuery(monitoringBoardQuery({ periodEnd: '2025-06-30', asOf: '2025-08-30' })),
    ).rejects.toThrow();
    const asked = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) => (typeof input === 'string' ? input : ''));
    expect(asked).toEqual([
      '/api/v1/monitoring/board',
      '/api/v1/monitoring/board?asOf=2025-08-30&periodEnd=2025-06-30',
    ]);
  });

  it('never carries an em dash', () => {
    const texts = [
      MONITORING_META,
      thresholdsLine(),
      ...Object.values(DOCUMENT_STATUS_WORDS),
      ...Object.values(APPROVAL_WORDS),
      ageLabel('late', 16) ?? '',
    ];
    for (const text of texts) expect(text).not.toContain(String.fromCharCode(0x2014));
  });
});
