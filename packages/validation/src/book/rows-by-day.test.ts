import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

const OURS = [
  '2024-09-30 amount 16000000.00',
  '2024-09-30 amount 4000000.00',
  '2025-06-16 amount 2400000.00',
  '2025-06-16 amount 600000.00',
  '2026-08-14 amount 1600000.00',
  '2026-08-14 amount 400000.00',
].map((row) => `${row} flowType contribution`);

const calls = (
  head: string,
  title = 'Demo Quartz Coatings - capital calls by vehicle (USD)',
): string => `
${title}

${head}
Trial Bluewater Co-Invest III | 16,000,000 | 2,400,000 | 1,600,000 | 20,000,000
Demo Teachers Mandate | 4,000,000 | 600,000 | 400,000 | 5,000,000
Total | 20,000,000 | 3,000,000 | 2,000,000 | 25,000,000`;

const WITH_THE_COMPANY = [
  'Demo Quartz Coatings / Trial Bluewater Co-Invest III',
  'Demo Quartz Coatings / Demo Teachers Mandate',
];

describe('our vehicles beside the days on which one investment was paid', () => {
  it.each([
    ['nothing', ' | 2024-09-30 | 2025-06-16 | 2026-08-14 | Total'],
    ['what the days are', 'Date paid | 2024-09-30 | 2025-06-16 | 2026-08-14 | Total'],
    ['what they are', 'Vehicle | 2024-09-30 | 2025-06-16 | 2026-08-14 | Total'],
  ])('are read with the company of the title where the cell over them says %s', (_, head) => {
    const list = readList(calls(head));
    expect(list.as).toBe('cash_flow');
    expect(list.rows).toEqual(OURS);
    expect(list.names.slice(0, 2)).toEqual(WITH_THE_COMPANY);
    expect(list.asked).toEqual([]);
  });

  it('are read under calls that have a number over their days, and say what each was for', () => {
    const list = readList(`
Demo Quartz Coatings - capital calls by vehicle (USD)

 | Call 1 | Call 2 | Call 3 | Total
Date paid | 2024-09-30 | 2025-06-16 | 2026-08-14 |
Purpose | Closing | Add-on | New line |
Trial Bluewater Co-Invest III | 16,000,000 | 2,400,000 | 1,600,000 | 20,000,000
Demo Teachers Mandate | 4,000,000 | 600,000 | 400,000 | 5,000,000
Total | 20,000,000 | 3,000,000 | 2,000,000 | 25,000,000
Called so far | 80.0% | 92.0% | 100.0% |`);
    expect(list.rows).toEqual(OURS);
    expect(list.names.slice(0, 2)).toEqual(WITH_THE_COMPANY);
    expect(list.asked).toEqual([]);
  });

  it('are read with the fund of the title', () => {
    const title = 'Example Growth Partners IV: capital calls by vehicle (USD)';
    const list = readList(calls(' | 2024-09-30 | 2025-06-16 | 2026-08-14 | Total', title));
    expect(list.names[0]).toBe('Example Growth Partners IV / Trial Bluewater Co-Invest III');
  });

  it('are left out where nothing says whom the calls are with', () => {
    const title = 'Capital calls by vehicle (USD)';
    const list = readList(calls('Vehicle | 2024-09-30 | 2025-06-16 | 2026-08-14 | Total', title));
    expect(list.rows).toEqual([]);
    expect(list.warned).toContain('with no fund and no company beside them');
  });
});

describe('other names beside the days of some payments', () => {
  it('are the companies they are, with nothing over them', () => {
    const list = readList(`
Sample Harbour Co-Invest II: capital calls (USD)

 | 2024-09-30 | 2025-06-16 | 2026-08-14
Trial Falcon Logistics | 16,000,000 | 2,400,000 | 1,600,000
Sample Cedar Dental | 4,000,000 | 600,000 | 400,000`);
    expect(list.names[0]).toBe('Trial Falcon Logistics / Sample Harbour Co-Invest II');
    expect(list.rows).toEqual(OURS);
  });

  it('are the companies they are, under the name of the line of days', () => {
    const list = readList(`
Sample Harbour Co-Invest II: capital calls (USD)

Date | 2024-09-30 | 2025-06-16 | 2026-08-14
Trial Falcon Logistics | 16,000,000 | 2,400,000 | 1,600,000
Sample Cedar Dental | 4,000,000 | 600,000 | 400,000`);
    expect(list.names[0]).toBe('Trial Falcon Logistics / Sample Harbour Co-Invest II');
    expect(list.rows).toEqual(OURS);
  });
});
