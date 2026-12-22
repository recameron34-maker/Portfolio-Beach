import { describe, expect, it, vi } from 'vitest';
import { BOOK_FILE_LIMITS, readBookFile, workbookGrids } from '@pb/validation';
import type { BookFileReading } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { LISTS } from '../../../../packages/validation/src/book/fixtures.js';
import fixture from '../../../../ChatGPT/hosting/fixtures/earlier-portal.json';
import catalog from '../../../../ChatGPT/hosting/portal/catalog.json';
import { earlierFileName, earlierWorkbook, handover } from './earlier-portal.js';
import type { EarlierBook } from './server.js';

/** The state of a made-up earlier portal, as the code that was live on 2026-12-22 answered it. */
const saved = fixture.answers.state as EarlierBook;

type Tables = EarlierBook['tables'];
const book = (tables: Tables, rows: EarlierBook['rows'] = []): EarlierBook => ({
  version: 3,
  phase: 'draft',
  approved: 0,
  savedAt: null,
  rows,
  tables,
});
type Register = keyof typeof catalog;
/** A row of a register, by the names of its columns. */
const row = (register: Register, cells: Readonly<Record<string, string>>): string[] =>
  catalog[register].fields.map(([name]) => cells[String(name)] ?? '');
/** What of a register goes over: one of its columns, row by row. */
const over = (given: EarlierBook, register: Register, column: string): string[] => {
  const { rows = [] } =
    handover(given).sheets.find(({ name }) => name === catalog[register].title) ?? {};
  const at = catalog[register].fields.findIndex(([name]) => name === column);
  return rows.slice(1).map((cells) => cells[at] ?? '');
};

async function readBack(given: EarlierBook): Promise<BookFileReading> {
  const fileName = earlierFileName(given);
  const grids = await workbookGrids(earlierWorkbook(handover(given)), {
    inflateRaw: nodeInflateRaw,
    limits: BOOK_FILE_LIMITS,
  });
  return readBookFile({
    fileName,
    grids,
    lists: LISTS,
    bookCurrency: 'USD',
    limits: { maxRows: 5_000 },
  });
}

describe('the rows of the earlier portal, as its own workbook', () => {
  it('has the sheets and the headings that portal writes', async () => {
    const own = await vi.importActual<{
      sheetsFor: (tables: Tables, all: boolean) => { name: string; rows: string[][] }[];
    }>('../../../../ChatGPT/hosting/portal/tables.mjs');
    const { keys, fields } = await vi.importActual<{
      keys: string[];
      fields: Record<string, string[]>;
    }>('../../../../ChatGPT/hosting/portfolio/book.mjs');
    // A word in every column of every register, so that each has a row to go over.
    const full: Tables = Object.fromEntries(
      Object.entries(catalog).map(([key, { fields }]) => [key, [fields.map(() => 'x')]]),
    );
    const given = handover(book(full, [keys.map(() => 'x')]));
    const over = new Map(given.sheets.map(({ name, rows }) => [name, rows]));
    expect(over.get('Holdings')?.[0]).toEqual(keys.map((key) => fields[key]?.[0]));
    const others = own.sheetsFor({}, true);
    for (const { name, rows } of others)
      if (over.has(name)) expect(over.get(name)?.[0], name).toEqual(rows[0]);
    // The others are those nothing is read from, and those whose one row, with "x" for a state,
    // does not hold there.
    const notRead = new Set(given.notRead.map(({ sheet }) => sheet));
    const left = others.filter(({ name }) => !over.has(name) && !notRead.has(name));
    expect(left.map(({ name }) => name)).toEqual([
      'Quarterly financials',
      'Valuations',
      'Cash flows',
    ]);
    expect(notRead).toContain('Tasks');
    expect(() => earlierWorkbook(given)).not.toThrow();
  });

  it('hands over what holds there, and says how many rows stay and why', () => {
    const { held, read, details, heldBack, notRead } = handover(saved);
    // 8 dated positions and 54 rows on the other sheets.
    expect(held).toBe(62);
    expect(heldBack).toEqual([
      '1 company that only stands for a fund. The fund itself is read.',
      '1 opportunity closed or passed there. A deal added here starts at the first stage.',
      '2 valuations replaced by a later version, or not locked there.',
      '1 cash flow not approved there.',
      'The strategy of 8 positions. The deal type under Investment details is read in its place.',
    ]);
    expect(notRead).toEqual([
      { sheet: 'Tasks', rows: 3 },
      { sheet: 'Fund aliases', rows: 1 },
      { sheet: 'Contacts', rows: 1 },
      { sheet: 'Document register', rows: 1 },
      { sheet: 'Credit terms', rows: 1 },
    ]);
    expect(read).toBe(held - 5 - 7);
    expect(details).toBe(5);
  });

  it('is read by the reader of files as it is: every row it promises, and no question', async () => {
    const { sheets, rows, findings } = await readBack(saved);
    expect(findings).toEqual([]);
    expect(sheets.flatMap(({ needs }) => needs)).toEqual([]);
    const { read, details } = handover(saved);
    expect(rows).toHaveLength(read - details);
    // Nothing goes over that is not read: only the sheets that explain the others are left.
    const left = sheets.filter(({ use }) => !use).map(({ name }) => name);
    expect(left).toEqual(['Field guide', 'Input map', 'Control totals']);
    // Its totals for each date and currency, added up here, against the rows as they were read.
    const totals = sheets.find(({ name }) => name === 'Control totals');
    expect(totals?.findings.map(({ code }) => code)).toEqual(
      expect.arrayContaining(['control_agrees', 'control_agrees', 'control_agrees']),
    );
    expect(totals?.findings.map(({ code }) => code)).not.toContain('control_differs');
    const marks = rows.filter(({ kind }) => kind === 'mark').map(({ values }) => values);
    expect(marks.map(({ asOf, value }) => [asOf, value])).toEqual([
      ['2025-12-31', '19800000.00'],
      ['2026-06-30', '20900000.00'],
      ['2026-09-30', '21750000.00'],
    ]);
    const cedar = rows.find(({ values }) => values.investmentNumber === 'CI-001');
    expect(cedar?.values).toMatchObject({
      company: 'Trial Cedar Holdings',
      dealType: 'deal_type.co_invest_equity',
      entryDate: '2022-03-31',
    });
  });

  it('adds the positions up to the cent, as the reader takes each of them', async () => {
    // That portal keeps four decimals: together these are 3,000.3702, and read one by one 3,000.36.
    const position = (id: string): string[] => [id, `Trial ${id}`, 'V', '1000.1234', '1000.1234'];
    const rows = ['A', 'B', 'C'].map((id) => [...position(id), 'USD', '2026-09-30']);
    const { sheets } = await readBack(book({}, rows));
    const totals = sheets.find(({ name }) => name === 'Control totals');
    expect(totals?.findings.map(({ message }) => message)).toContain(
      'Row 2, for Sep 30, 2026 in USD, agrees with the rows of Holdings.',
    );
  });

  it('is the same file each time, so a second one is known for the first', () => {
    const [one, two] = [earlierWorkbook(handover(saved)), earlierWorkbook(handover(saved))];
    expect(Buffer.from(one).equals(Buffer.from(two))).toBe(true);
    expect(earlierFileName(saved)).toBe('earlier-portal-version-9.xlsx');
  });

  it('has nothing to hand over from an empty one', () => {
    expect(handover(book({}))).toMatchObject({ held: 0, read: 0, heldBack: [], notRead: [] });
    expect(handover(book({ task: [], valuation: [] })).held).toBe(0);
  });

  it('names a sheet it has never heard of, with its rows', () => {
    const { held, read, notRead, sheets } = handover(book({ somethingNew: [['a'], ['b']] }));
    expect([held, read]).toEqual([2, 0]);
    expect(notRead).toEqual([{ sheet: 'somethingNew', rows: 2 }]);
    expect(sheets.some(({ name }) => name === 'somethingNew')).toBe(false);
  });
});

describe('what no longer holds there stays there', () => {
  const mark = (version: string, state: string, more: Record<string, string> = {}): string[] =>
    row('valuation', {
      id: `V${version}`,
      investment_id: 'CI-001',
      period_end: '2026-09-30',
      version,
      fair_value: `${version}00.00`,
      currency: 'USD',
      state,
      ...more,
    });
  const kept = (...rows: string[][]): string[] =>
    over(book({ valuation: rows }), 'valuation', 'id');

  it('takes the newest locked value of a date, whatever was prepared after it', () => {
    expect(kept(mark('2', 'Locked'), mark('10', 'Locked'), mark('11', 'Draft'))).toEqual(['V10']);
    expect(kept(mark('1', 'Locked'), mark('2', 'Reopened'))).toEqual(['V1']);
  });
  it('takes the newest value without a state when none is locked, and never an unfinished one', () => {
    expect(kept(mark('1', ''), mark('2', ''))).toEqual(['V2']);
    expect(kept(mark('1', 'Locked'), mark('2', ''))).toEqual(['V1']);
    expect(kept(mark('1', 'OpsPrepared'), mark('2', 'DealTeamApproved'))).toEqual([]);
  });
  it('keeps the values of another date, currency or investment apart', () => {
    const other = [
      mark('1', 'Locked', { id: 'A', period_end: '2026-06-30' }),
      mark('1', 'Locked', { id: 'B', currency: 'EUR' }),
      mark('1', 'Locked', { id: 'C', investment_id: 'CI-002' }),
    ];
    expect(kept(mark('2', 'Locked'), ...other)).toEqual(['V2', 'A', 'B', 'C']);
    // The earlier portal reads an investment ID in capitals or not as the same one.
    expect(kept(mark('2', 'Locked'), mark('1', 'Locked', { investment_id: 'ci-001' }))).toEqual([
      'V2',
    ]);
  });

  it('leaves a cash flow or a quarter that has a status other than approved', () => {
    const flows = ['record_status.approved', 'Approved', '', 'record_status.proposed'].map(
      (status, i) => row('cashFlow', { id: `F${String(i)}`, status }),
    );
    expect(over(book({ cashFlow: flows }), 'cashFlow', 'id')).toEqual(['F0', 'F1', 'F2']);
    const quarters = ['', 'record_status.rejected'].map((status, i) =>
      row('quarterlyPerformance', { id: `Q${String(i)}`, status }),
    );
    expect(over(book({ quarterlyPerformance: quarters }), 'quarterlyPerformance', 'id')).toEqual([
      'Q0',
    ]);
  });

  it('leaves a deal that is over and a notice that is paid', () => {
    const deals = ['Sourced', 'Closing', '', 'Closed', 'Passed'].map((stage) =>
      row('opportunity', { id: `D${stage}`, stage }),
    );
    expect(over(book({ opportunity: deals }), 'opportunity', 'id')).toEqual([
      'DSourced',
      'DClosing',
      'D',
    ]);
    const notices = ['Received', 'TicketApproved', '', 'Funded', 'Reconciled'].map((state) =>
      row('capitalNotice', { id: `N${state}`, state }),
    );
    expect(over(book({ capitalNotice: notices }), 'capitalNotice', 'id')).toEqual([
      'NReceived',
      'NTicketApproved',
      'N',
    ]);
  });

  it('leaves a company that only stands for a fund, and the ID that points at it', () => {
    const investment = (n: string, company: string, deal: string): string[] =>
      row('investment', { investment_number: n, portfolio_company_id: company, deal_type: deal });
    const company = (id: string): string[] => row('portfolioCompany', { id, name: `Trial ${id}` });
    const tables: Tables = {
      investment: [
        investment('PF-1', 'C1', 'deal_type.primary_fund'),
        investment('PF-2', 'C2', 'primary_fund'),
        investment('CI-1', 'C2', 'co_invest_equity'),
        investment('PF-3', 'C3', 'primary_fund'),
      ],
      portfolioCompany: ['C1', 'C2', 'C3', 'C4'].map(company),
      // A fund holds this one, so it is a company as well.
      fundHolding: [row('fundHolding', { id: 'H1', portfolio_company_id: 'C3' })],
    };
    expect(over(book(tables), 'portfolioCompany', 'id')).toEqual(['C2', 'C3', 'C4']);
    expect(over(book(tables), 'investment', 'portfolio_company_id')).toEqual([
      '',
      'C2',
      'C2',
      'C3',
    ]);
  });

  it('leaves the strategy of a position only where its details give a deal type', () => {
    const position = (id: string): string[] => [
      id,
      'Trial',
      'V',
      '1',
      '1',
      'USD',
      '2026-09-30',
      'Buyout',
    ];
    const given = book(
      { investment: [row('investment', { investment_number: 'ci-1', deal_type: 'x' })] },
      [position('CI-1'), position('CI-2')],
    );
    const { sheets, heldBack } = handover(given);
    expect(sheets[0]?.rows.map((cells) => cells[7])).toEqual(['Strategy', '', 'Buyout']);
    expect(heldBack).toEqual([
      'The strategy of 1 position. The deal type under Investment details is read in its place.',
    ]);
  });
});
