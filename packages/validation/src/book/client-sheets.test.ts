import { RELATION_KINDS } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { CLIENT_LISTS, CLIENT_SHEETS, clientTerms } from './client-sheets.js';
import type { ClientColumn } from './client-sheets.js';
import { drawnSheet, readSheets, rowLines, sheetOf } from './fixtures.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, READ_KINDS } from './kinds.js';
import type { BookGrid } from './reading.js';

/** A sheet written line by line, with a bar between two cells. */
const drawn = (name: string, lines: readonly string[]): BookGrid =>
  drawnSheet(name, ['', ...lines, ''].join('\n'));

/** The workbook of investor relations with the example of every column on each sheet. */
const workbook = (): BookGrid[] => [
  drawn('Read me', ['Investor relations workbook']),
  ...CLIENT_SHEETS.map(({ name, says, columns }) =>
    drawn(name, [
      says,
      columns.map(({ label }) => label).join(' | '),
      columns.map((column) => ('example' in column ? column.example : '')).join(' | '),
    ]),
  ),
  drawn('Field guide', ['Sheet | Heading']),
  drawn('Lists', ['Status']),
];

describe('the workbook of investor relations (decision 0041, D40)', () => {
  const reading = readSheets(workbook());

  it('reads each sheet as what it holds, by its name and its headings', () => {
    expect(
      CLIENT_SHEETS.map(({ name }) => `${name}: ${sheetOf(reading, name).kind ?? 'nothing'}`),
    ).toEqual([
      'Clients: client',
      'Client people: client_person',
      'Client commitments: client_commitment',
      'Meetings and calls: client_meeting',
      'Requests: client_request',
      'Reporting needs: client_report',
      'Special terms: client_term',
      'Interest: client_interest',
      'Key dates: client_date',
      'Questions and answers: client_answer',
    ]);
  });

  it('keeps every value as it is written, with words of a list as their code', () => {
    expect(rowLines(reading)).toHaveLength(CLIENT_SHEETS.length);
    expect(rowLines(reading, 'Requests')).toEqual([
      '3 client_request: client Cedar Valley Pension Plan (Sample) A3, askedOn 2026-10-05 B3, subject Our answers to their yearly due diligence questionnaire C3, requestKind client_request_kind.questionnaire D3, askedBy Jordan Example E3, about Co-Invest Fund II (Sample) F3, due 2026-10-30 G3, status client_request_status.open H3, answeredOn none, handledBy Kim Sample J3, note none, source Mail of 2026-09-14, "Q2 report" L3',
    ]);
    expect(rowLines(reading, 'Interest')).toEqual([
      '3 client_interest: client Cedar Valley Pension Plan (Sample) A3, about Co-Invest Fund III (Sample) B3, stage client_interest_stage.first_talk C3, likelyAmount 30000000.00 D3, inCurrency USD E3, howSure client_how_sure.our_estimate F3, decisionExpected 2027-03-31 G3, nextStep Send the draft agreement H3, nextStepDue 2027-01-15 I3, whyDeclined none, note none, source Mail of 2026-09-14, "Q2 report" L3',
    ]);
  });

  it.each<[string, (name: string, at: number) => string]>([
    ['under their own names', (name) => name],
    ['numbered', (name, at) => `${String(at + 1)}. ${name}`],
    ['not named at all', (_name, at) => `Sheet${String(at + 1)}`],
  ])('is read the same without the sheets that explain it, its own %s', (_how, write) => {
    const own = workbook().filter(({ name }) => CLIENT_SHEETS.some((sheet) => sheet.name === name));
    const sheets = own.map((grid, at) => ({ ...grid, name: write(grid.name, at) }));
    expect(rowLines(readSheets(sheets))).toEqual(rowLines(reading));
  });

  it('has a place for every column, and asks and finds nothing', () => {
    for (const { name, columns } of CLIENT_SHEETS) {
      const sheet = sheetOf(reading, name);
      expect(sheet.needs, name).toEqual([]);
      expect(sheet.findings, name).toEqual([]);
      expect(
        sheet.columns.filter(({ field }) => field === null),
        name,
      ).toEqual([]);
      expect(sheet.columns, name).toHaveLength(columns.length);
    }
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });
});

describe('the kinds of record that investor relations keeps', () => {
  it('has a sheet of the workbook for each, with its headings and its needed columns', () => {
    for (const kind of RELATION_KINDS) {
      const { plural, fields } = BOOK_KIND_SPECS[kind];
      const columns: readonly ClientColumn[] =
        CLIENT_SHEETS.find(({ name }) => name === plural)?.columns ?? [];
      expect(
        fields.map(({ label }) => label),
        kind,
      ).toEqual(columns.map(({ label }) => label));
      expect(fields.flatMap(({ label, required }) => (required === true ? label : []))).toEqual(
        columns.flatMap(({ label, needed }) => (needed === true ? label : [])),
      );
    }
  });

  it('is never guessed in a file of the team: its reader does not know the words', () => {
    expect(READ_KINDS).toEqual(
      BOOK_KIND_ORDER.filter((kind) => !kind.startsWith('client_') || kind === 'client_commitment'),
    );
    const reading = readSheets(
      drawn('Notes', [
        'Client | Date | Kind | What it was about',
        'Cedar Valley Pension Plan (Sample) | 2026-09-16 | Meeting | The second quarter',
      ]),
    );
    expect(reading.sheets.map(({ kind }) => kind)).not.toContain('client_meeting');
  });

  it('names each word of a list once, by a code of its own', () => {
    const terms = clientTerms();
    expect(new Set(terms.map(({ code }) => code)).size).toBe(terms.length);
    expect(terms.filter(({ domain }) => domain === 'client_status')).toEqual([
      { domain: 'client_status', code: 'client_status.client', label: 'Client' },
      { domain: 'client_status', code: 'client_status.prospect', label: 'Prospect' },
      { domain: 'client_status', code: 'client_status.former_client', label: 'Former client' },
    ]);
    expect(Object.keys(CLIENT_LISTS)).toHaveLength(18);
  });
});
