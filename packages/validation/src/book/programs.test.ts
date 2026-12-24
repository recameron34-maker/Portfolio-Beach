import { describe, expect, it } from 'vitest';
import { block, drawnSheet, linesOf, readSheets, saidLines, sheetOf } from './fixtures.js';
import { sheetNotes } from './read-table.js';

/*
 * What programs other than Excel leave in a workbook they write (decision 0041, D7). A person
 * comparing the page with the file finds nothing missing without a word. In the drawings a cell
 * that begins with "=" is a formula whose result was never saved. Every name is invented.
 */

describe('formulas that nobody worked out', () => {
  it('are said once for the sheet with what to do, and on the rows whose figure is missing', () => {
    const sheet = drawnSheet(
      'Holdings',
      `
      Company       | Vehicle                  | As of      | Cost        | Fair value | MOIC   | % of NAV | Notes
      Trial Cedar   | Sample Beach Co-Invest I | 2026-09-30 | 12500000    | 18750000   | =E2/D2 | =E2/E4        |
      Trial Oak     | Sample Beach Co-Invest I | 2026-09-30 | 10000000    | =D3*1.1    | =E3/D3 | =E3/E4        |
      Total         |                          |            | =SUM(D2:D3) | =SUM(E2:E3)|        |               |
      `,
    );
    expect(linesOf(readSheets(sheet))).toEqual(
      block(`
      Holdings: holding, sure, headings in row 1, times 1, rows: 2
        A Company: company
        B Vehicle: vehicle
        C As of: asOf
        D Cost: cost
        E Fair value: value
        F MOIC: statedMultiple
        G % of NAV: none
        H Notes: note
        currency is USD, from the currency of the book, because the file names none
        not row 4: It is a total of other rows.
        warning: 7 cells hold formulas whose results were never saved (F2, G2, E3 and more), so nothing is read from them. Open the file in Excel, save it and add it again.
        note G1: Column G, "% of NAV", is not read: it is worked out from other figures.
        note: The file names no currency, so its amounts are read as USD, the currency of the book.
        row 2 holding: company Trial Cedar A2, vehicle Sample Beach Co-Invest I B2, asOf 2026-09-30 C2, cost 12500000.00 D2, value 18750000.00 E2, statedMultiple none F2, note none, currency USD
          warning F2: The cell holds a formula whose result was never saved. Open the file in Excel, save it and add it again.
        row 3 holding: company Trial Oak A3, vehicle Sample Beach Co-Invest I B3, asOf 2026-09-30 C3, cost 10000000.00 D3, value none E3, statedMultiple none F3, note none, currency USD
          error E3: The cell holds a formula whose result was never saved. Open the file in Excel, save it and add it again.
          warning F3: The cell holds a formula whose result was never saved. Open the file in Excel, save it and add it again.
      `),
    );
  });

  it('are said of a sheet with a row for each figure too, and of one that is left out', () => {
    const quarters = drawnSheet(
      'Financials',
      `
      Trial Cedar Holdings |            |            |
      USD in millions      | 2026-03-31 | 2026-06-30 | 2026-09-30
      Revenue (LTM)        | 149.2      | 152.4      | 158.9
      EBITDA (LTM)         | =C5*C3     | =D5*D3     | =E5*E3
      `,
    );
    const notes = drawnSheet(
      'Fee check',
      `
      Fee run | Basis    | Rate
      Q3      | 12500000 | =0.02/4
      `,
    );
    const reading = readSheets([quarters, notes]);
    const said = 'Open the file in Excel, save it and add it again.';
    expect(saidLines(sheetOf(reading, 'Financials'))).toContain(
      `warning: 3 cells hold formulas whose results were never saved (B4, C4 and D4), so nothing is read from them. ${said}`,
    );
    expect(sheetOf(reading, 'Fee check').use).toBe(false);
    expect(saidLines(sheetOf(reading, 'Fee check'))).toContain(
      `warning: 1 cell holds a formula whose result was never saved (C2), so nothing is read from it. ${said}`,
    );
  });
});

describe('the row numbers a program writes beside its table', () => {
  it('are told from data, counted from nought or from one', () => {
    for (const first of [0, 1]) {
      const sheet = drawnSheet(
        'Contacts',
        `
                     | Name      | Firm                    | Email
        ${first}     | Ana Probe | Example Growth Partners | ana@example.com
        ${first + 1} | Ben Probe | Example Capital         | ben@example.com
        ${first + 2} | Cy Probe  | Example Capital         | cy@example.com
        `,
      );
      expect(saidLines(sheetOf(readSheets(sheet)))).toEqual([
        'note A1: Column A is not read: it only counts the rows.',
      ]);
    }
  });
});

describe('a sheet that is read as a page and not as a table', () => {
  const drawn = drawnSheet(
    'PCAP Q2 2026',
    `
    Capital account statement |
    Opening balance           | 4000000
    Contributions             | =B9
    Net gain                  | 150000
    Closing balance           | =SUM(B2:B4)
    `,
  );
  const sheet = { ...drawn, hidden: { sheet: true, rows: [3], columns: ['B'] } };
  const told = (...rows: [number, number] | []): string[] =>
    sheetNotes(sheet, ...rows).map(({ severity, message }) => `${severity}: ${message}`);

  it('says what it hides and which of its formulas were never worked out', () => {
    expect(told()).toEqual([
      'note: The workbook hides this sheet. It is read like the others.',
      'note: The workbook hides column B. It is read like the others.',
      'note: The workbook hides row 3. It is read like the others.',
      'warning: 2 cells hold formulas whose results were never saved (B3 and B5), so nothing is read from them. Open the file in Excel, save it and add it again.',
    ]);
  });

  it('says it of the rows alone that are read', () => {
    expect(told(3, 5).filter((one) => one.includes('B3') || one.includes('row 3'))).toEqual([]);
    expect(told(3, 5).join(' ')).toContain('(B5)');
  });
});

describe('a sheet with nothing in its cells', () => {
  it('is left out in words that hold for a chart sheet too', () => {
    const sheet = drawnSheet('Value by company', '\n\n');
    expect(linesOf(readSheets(sheet))).toEqual([
      'Value by company: not read, sure',
      '  note: Its cells are empty. A chart or a picture is not read.',
    ]);
  });
});

describe('a column that is not read', () => {
  it('is not called empty when it holds errors, or something far down', () => {
    const lines = Array.from(
      { length: 400 },
      (_, i) =>
        `Trial Company ${i + 1} | Sample Beach Co-Invest I | 2026-09-30 | 1000000 | #REF! | ${i === 350 ? 'see tab 3' : ''} |`,
    );
    const sheet = drawnSheet(
      'Holdings',
      `
      Company | Vehicle | As of | Fair value | Old key | Zeta | Theta
      ${lines.join('\n')}
      `,
    );
    expect(saidLines(sheetOf(readSheets(sheet)))).toEqual([
      'warning E1: Column E, "Old key", is not read: a holding has no place for it. It holds 400 cells.',
      'warning F1: Column F, "Zeta", is not read: a holding has no place for it. It holds 1 cell.',
      'note G1: Column G, "Theta", is not read: it is empty.',
      'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
    ]);
  });
});
