import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { teamHoldingsConfig } from './config.js';
import type { TeamHoldingsWorkbookSource } from './config.js';
import {
  holdingsOfWorkbook,
  isAddressOnHost,
  readWorkbookItem,
  workbookItemAddress,
} from './workbook.js';
import type { HoldingsWorkbook } from './workbook.js';

/*
 * The workbook reader's pure half (decision 0034, slice A3x) on the made-up example of the
 * configuration. Every id, host, company and figure below is invented for its case.
 */

const WORKBOOK = teamHoldingsConfig.parse(
  JSON.parse(
    readFileSync(
      new URL('../../../../config/team_holdings_workbook.json', import.meta.url),
      'utf8',
    ),
  ),
).source as TeamHoldingsWorkbookSource;
const HOST = WORKBOOK.fileHost;
const LIMITS = { maxWorkbookBytes: 3_000_000 };
const DOWNLOAD = `https://${HOST}/download/synthetic?token=made-up`;

describe('workbookItemAddress', () => {
  it('asks Graph for the one item of the one drive, with only what the read uses', () => {
    expect(workbookItemAddress(WORKBOOK)).toBe(
      'https://graph.microsoft.com/v1.0/drives/b!synthetic-drive-0001/items/01SYNTHETICWORKBOOK0001?$select=id,name,size,lastModifiedDateTime,@microsoft.graph.downloadUrl',
    );
  });
});

describe('isAddressOnHost', () => {
  it('takes an https address on exactly the host', () => {
    expect(isAddressOnHost(DOWNLOAD, HOST)).toBe(true);
    expect(isAddressOnHost(`HTTPS://${HOST.toUpperCase()}/x`, HOST)).toBe(true);
  });
  it.each([
    ['plain http', `http://${HOST}/x`],
    ['another host', 'https://other.example/x'],
    ['a host that only starts with it', `https://${HOST}.other.example/x`],
    ['a sign-in part', `https://someone@${HOST}/x`],
    ['a port', `https://${HOST}:8443/x`],
    ['no path', `https://${HOST}`],
    ['a space', `https://${HOST}/a b`],
    ['a backslash', `https://${HOST}/a\\b`],
    ['a character outside ASCII', `https://${HOST}/é`],
    ['an address too long', `https://${HOST}/${'a'.repeat(9000)}`],
  ])('refuses %s', (_case, address) => {
    expect(isAddressOnHost(address, HOST)).toBe(false);
  });
});

describe('readWorkbookItem', () => {
  const answer = (fields: Record<string, unknown>): string => JSON.stringify(fields);
  it('takes the download address, the size, the name and the time changed', () => {
    const read = readWorkbookItem(
      answer({
        '@microsoft.graph.downloadUrl': DOWNLOAD,
        size: 20480,
        name: 'synthetic-holdings.xlsx',
        lastModifiedDateTime: '2026-01-05T10:00:00Z',
      }),
      WORKBOOK,
      LIMITS,
    );
    expect(read).toEqual({
      ok: true,
      item: {
        downloadAddress: DOWNLOAD,
        bytes: 20480,
        name: 'synthetic-holdings.xlsx',
        modifiedAt: '2026-01-05T10:00:00Z',
      },
    });
  });
  it('reads no name or time it cannot trust, and no size as none', () => {
    const read = readWorkbookItem(
      answer({ '@microsoft.graph.downloadUrl': DOWNLOAD, name: '', lastModifiedDateTime: 'soon' }),
      WORKBOOK,
      LIMITS,
    );
    expect(read).toEqual({
      ok: true,
      item: { downloadAddress: DOWNLOAD, bytes: null, name: null, modifiedAt: null },
    });
  });
  it.each([
    ['text that is not JSON', 'not json', 'unreadable'],
    ['an answer that is no object', '[]', 'unreadable'],
    ['a key given twice', `{"size":1,"size":2}`, 'unreadable'],
    ['no download address, as a folder has', answer({ size: 1 }), 'no_download'],
    [
      'an address on another host',
      answer({ '@microsoft.graph.downloadUrl': 'https://other.example/x' }),
      'wrong_address',
    ],
    [
      'a size past the cap',
      answer({ '@microsoft.graph.downloadUrl': DOWNLOAD, size: 3_000_001 }),
      'too_large',
    ],
    [
      'a size of too many digits',
      `{"@microsoft.graph.downloadUrl":"${DOWNLOAD}","size":1234567890123456789}`,
      'too_large',
    ],
    [
      'a size that is not whole',
      answer({ '@microsoft.graph.downloadUrl': DOWNLOAD, size: 1.5 }),
      'unreadable',
    ],
    [
      'a size that is text',
      answer({ '@microsoft.graph.downloadUrl': DOWNLOAD, size: '10' }),
      'unreadable',
    ],
  ])('refuses %s', (_case, text, reason) => {
    expect(readWorkbookItem(text, WORKBOOK, LIMITS)).toEqual({ ok: false, reason });
  });
});

describe('holdingsOfWorkbook', () => {
  const template = WORKBOOK.template!;
  const row = (values: string[]): string[] => values;
  const workbook: HoldingsWorkbook = {
    sheets: [
      {
        name: 'Holdings',
        rows: [
          [...template.header],
          row([
            'INV-0001',
            'Meridian Data Partners',
            'Synthetic Co-Invest Fund I',
            'Software',
            'USD',
            '1000000',
            '1250000.4999999999',
            '46022',
          ]),
          row(['', 'Total USD', '', '', '', '1000000', '1250000.5', '']),
          row(['', 'Total EUR', '', '', '', '0', '0', '']),
        ],
      },
      { name: 'Notes', rows: [['Made up for a test']] },
    ],
    cells: [
      {
        name: 'Holdings',
        cells: [
          { reference: 'F2', kind: 'number', numberFormat: '#,##0.00' },
          { reference: 'G2', kind: 'number', numberFormat: '#,##0.00' },
          { reference: 'H2', kind: 'number', numberFormat: 'yyyy-mm-dd' },
          { reference: 'F3', kind: 'number', numberFormat: '#,##0.00' },
          { reference: 'G3', kind: 'number', numberFormat: '#,##0.00' },
        ],
      },
    ],
    date1904: false,
  };

  it('reads a date cell of the as-of column as its day and a number to fifteen digits', () => {
    const read = holdingsOfWorkbook(workbook, template, WORKBOOK.layout);
    expect(read.rows).toHaveLength(1);
    const first = read.rows[0]!;
    expect(first.periodEnd).toBe('2025-12-31');
    expect(first.fairValue).toBe('1250000.5');
    expect(first.cost).toBe('1000000');
  });

  it('keeps the total rows out of the holdings and returns them as the totals', () => {
    const read = holdingsOfWorkbook(workbook, template, WORKBOOK.layout);
    expect(read.controlTotals?.length).toBeGreaterThan(0);
    expect(read.rows.map((r) => r.companyName)).toEqual(['Meridian Data Partners']);
  });

  it('refuses a workbook without the sheet of its template', () => {
    expect(() =>
      holdingsOfWorkbook({ ...workbook, sheets: [] }, template, WORKBOOK.layout),
    ).toThrow();
  });
});
