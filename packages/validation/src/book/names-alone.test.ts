import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * A list of vehicles, sponsors, funds, companies or clients shows itself by the column of their
 * names alone. So a word such as "Owner" over the people of a checklist made vehicles of them.
 */

describe('names that stand beside something else', () => {
  it('reads no vehicle from the people of a closing checklist', () => {
    const reading = readSheets(
      drawnSheet(
        'Closing',
        `
Trial Heron Logistics closing checklist | | |
Item | Owner | Due date | Status
Subscription agreement signed | Avery Sample | 2026-11-05 | Done
Wire instructions confirmed | Jordan Example | 2026-11-06 | Open
Side letter agreed | Avery Sample | 2026-11-07 | Open
`,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      'note A2: By the title ("Trial Heron Logistics closing checklist") and its headings "Item", "Owner" and "Due date" this is a list of tasks. Tasks are added by hand in My work, so nothing on it is read. If its rows are a record all the same, say what they are.',
    ]);
  });

  it.each([
    [
      'Task | Owner | Deadline',
      'Send the notice | Avery Sample | Friday',
      'Book the room | Jordan Example | Monday',
    ],
    [
      'Question | Asked by | Sponsor',
      'What drives churn? | Avery Sample | Example Growth Partners',
      'Who audits? | Avery Sample | Trial Maple Capital',
    ],
    [
      'Risk | Mitigant | Company',
      'Key person | Insurance | Trial Cedar Holdings',
      'Churn | Contracts | Trial Cedar Holdings',
    ],
  ])('reads nothing where the first column says the rows are of something else: %s', (...lines) => {
    const reading = readSheets(drawnSheet('Sheet1', `\n${lines.join('\n')}\n`));
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
  });

  it('still reads a list whose first column is a word it does not know', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Short name | Vehicle | Vehicle type | Vintage | Domicile
CI-I | Sample Beach Co-Invest I | Co-invest fund | 2020 | Delaware
CV-I | Trial Harbor CV, L.P. | CV fund | 2023 | Delaware
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 vehicle: vehicle Sample Beach Co-Invest I B2, vehicleType vehicle_type.co_invest C2, vintage 2020 D2',
      '3 vehicle: vehicle Trial Harbor CV, L.P. B3, vehicleType vehicle_type.cv C3, vintage 2023 D3',
    ]);
  });

  it('still reads names in the first column, whatever is kept beside them', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Vehicle | Auditor | Bank | Tax return due
Sample Beach Co-Invest I | Trial Audit LLP | Sample Bank | April
Sample Beach Fund II, L.P. | Trial Audit LLP | Sample Bank | April
`,
      ),
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Vehicle: vehicle',
      'B Auditor: none',
      'C Bank: none',
      'D Tax return due: none',
    ]);
    expect(rowLines(reading)).toEqual([
      '2 vehicle: vehicle Sample Beach Co-Invest I A2',
      '3 vehicle: vehicle Sample Beach Fund II, L.P. A3',
    ]);
  });

  it('reads the fees of our own vehicles as a list of vehicles, and not as funds of a sponsor', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Vehicle | Management fee | Basis | Carried interest | Hurdle
Sample Beach Co-Invest I | 0.50% | Invested | 5.0% | 8.0%
Sample Beach Fund II, L.P. | 0.75% | Committed | 7.5% | 8.0%
`,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'vehicle' });
    expect(rowLines(reading)).toEqual([
      '2 vehicle: vehicle Sample Beach Co-Invest I A2',
      '3 vehicle: vehicle Sample Beach Fund II, L.P. A3',
    ]);
  });
});

describe('names that are none', () => {
  it('takes the labels of a page for no names', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Vehicle | Sponsor | Notes
Sector | Healthcare | Taken from the memo
Investment date | March 2021 | Taken from the memo
Ownership | 4.2% | Taken from the memo
`,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
  });
});
