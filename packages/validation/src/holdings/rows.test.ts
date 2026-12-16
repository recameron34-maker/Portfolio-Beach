import { readFileSync } from 'node:fs';
import type { OpsDropTemplate, TemplateControlTotal } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { teamHoldingsConfig } from './config.js';
import type { HoldingsLayout, TeamHoldingsWorkbookSource } from './config.js';
import { holdingsKeyFields, holdingsRowsOf, readHoldingsSheet } from './rows.js';
import { checkHoldings } from './rules.js';

/*
 * The rows of the Team holdings read (decision 0034, slice A2), on the two made-up examples of
 * the configuration. Every company, vehicle and figure below is invented for its case.
 */

function committed(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../../../../config/${name}`, import.meta.url), 'utf8'));
}

const TABLE = teamHoldingsConfig.parse(committed('team_holdings_table.json')).source;
const WORKBOOK = teamHoldingsConfig.parse(committed('team_holdings_workbook.json'))
  .source as TeamHoldingsWorkbookSource;
const TEMPLATE = WORKBOOK.template!;
const LAYOUT: HoldingsLayout = WORKBOOK.layout;

/** No cell is asked for unless the template names one. */
const noCell = (): string | null => {
  throw new Error('No cell of another sheet was to be read');
};

// The example's header: Investment number, Company, Vehicle, Sector, Currency, Cost, Fair value, As of.
const MERIDIAN = [
  'INV-0001',
  'Meridian Data Partners',
  'Synthetic Co-Invest Fund I',
  'Software',
  'USD',
  '1000000.00',
  '1250000.50',
  '2025-12-31',
];
const SILVERLINE = [
  'INV-0004',
  'Silverline Staffing Holdings',
  'Synthetic Co-Invest Fund I',
  'Services',
  'USD',
  '2000000.00',
  '1900000.25',
  '2025-12-31',
];
const HARBOR = [
  'INV-0021',
  'Harbor Logistics Group',
  'Synthetic Continuation Fund A',
  'Logistics',
  'EUR',
  '500000.00',
  '640000.00',
  '2025-12-31',
];
const TOTAL_USD = ['', 'Total USD', '', '', '', '3000000.00', '3150000.75', ''];
const TOTAL_EUR = ['', 'Total EUR', '', '', '', '500000.00', '640000.00', ''];
const BLANK = ['', '', '', '', '', '', '', ''];
const SHEET = [MERIDIAN, SILVERLINE, HARBOR, BLANK, TOTAL_USD, TOTAL_EUR];

/** The example's template with another control total, or with none. */
function templateWith(controlTotal: TemplateControlTotal | undefined): OpsDropTemplate {
  const { controlTotal: _dropped, ...rest } = TEMPLATE;
  return controlTotal === undefined ? rest : { ...rest, controlTotal };
}

describe('holdingsKeyFields', () => {
  it('names the fields the key columns carry, in the order the layout lists them', () => {
    expect(holdingsKeyFields(LAYOUT)).toEqual(['investmentNumber', 'periodEnd']);
    expect(holdingsKeyFields(TABLE.layout)).toEqual(['investmentNumber', 'periodEnd']);
    const byName = structuredClone(LAYOUT);
    byName.import.keyColumns = ['PeriodEnd', 'Vehicle', 'CompanyName'];
    expect(holdingsKeyFields(byName)).toEqual(['periodEnd', 'vehicle', 'companyName']);
  });

  it('refuses a key column that carries no field, which the contract never lets through', () => {
    const broken = structuredClone(LAYOUT);
    broken.import.keyColumns = ['Sector'];
    expect(() => holdingsKeyFields(broken)).toThrow('carries no field');
  });
});

describe("holdingsRowsOf: a table's answer", () => {
  const record = (cells: Record<string, string | null>): Map<string, string | null> =>
    new Map(Object.entries(cells));

  it('reads each record as one row of text, numbered from 1, with a blank cell as null', () => {
    const rows = holdingsRowsOf(
      [
        record({
          synth_investmentnumber: 'INV-0001',
          synth_companyname: ' Meridian Data Partners ',
          synth_vehicle: 'Synthetic Co-Invest Fund I',
          synth_currency: 'USD',
          synth_cost: '1000000.00',
          synth_fairvalue: '1250000.50',
          synth_asof: '2025-12-31',
        }),
        // A cell that is null, one of spaces only and columns the record lacks are all blank.
        record({ synth_companyname: 'Harbor Logistics Group', synth_cost: null, synth_asof: '  ' }),
      ],
      TABLE.layout,
    );
    expect(rows).toEqual([
      {
        rowNo: 1,
        investmentNumber: 'INV-0001',
        companyName: 'Meridian Data Partners',
        vehicle: 'Synthetic Co-Invest Fund I',
        currency: 'USD',
        cost: '1000000.00',
        fairValue: '1250000.50',
        periodEnd: '2025-12-31',
      },
      {
        rowNo: 2,
        investmentNumber: null,
        companyName: 'Harbor Logistics Group',
        vehicle: null,
        currency: null,
        cost: null,
        fairValue: null,
        periodEnd: null,
      },
    ]);
  });

  it('keeps a figure as the text it came as: nothing is parsed, rounded or filled in', () => {
    const [row] = holdingsRowsOf(
      [record({ synth_cost: '0010.500', synth_fairvalue: '1,250,000' })],
      TABLE.layout,
    );
    expect(row?.cost).toBe('0010.500');
    expect(row?.fairValue).toBe('1,250,000');
  });

  it('shows only the seven fields, whatever else a record carries', () => {
    const [row] = holdingsRowsOf([record({ synth_other: 'not shown' })], TABLE.layout);
    expect(Object.keys(row ?? {}).sort()).toEqual(
      [
        'companyName',
        'cost',
        'currency',
        'fairValue',
        'investmentNumber',
        'periodEnd',
        'rowNo',
        'vehicle',
      ].sort(),
    );
  });
});

describe("readHoldingsSheet: a workbook's header sheet", () => {
  it('reads the holdings by sheet row number and keeps the total rows out of them', () => {
    const read = readHoldingsSheet(SHEET, TEMPLATE, LAYOUT, noCell);
    // The header is sheet row 1, so the first row below it is row 2; the blank row 5 is no row.
    expect(read.rows.map((row) => row.rowNo)).toEqual([2, 3, 4]);
    expect(read.rows[0]).toEqual({
      rowNo: 2,
      investmentNumber: 'INV-0001',
      companyName: 'Meridian Data Partners',
      vehicle: 'Synthetic Co-Invest Fund I',
      currency: 'USD',
      cost: '1000000.00',
      fairValue: '1250000.50',
      periodEnd: '2025-12-31',
    });
    // Sector is a column the workbook has and the read does not show.
    expect(JSON.stringify(read.rows)).not.toContain('Software');
    expect(read.rows.some((row) => row.companyName?.startsWith('Total') === true)).toBe(false);
  });

  it('returns each total the template points to, as the text the sheet holds and where', () => {
    const read = readHoldingsSheet(SHEET, TEMPLATE, LAYOUT, noCell);
    expect(read.controlTotals).toEqual([
      { currency: 'USD', field: 'cost', found: [{ value: '3000000.00', where: 'row 6' }] },
      { currency: 'USD', field: 'fairValue', found: [{ value: '3150000.75', where: 'row 6' }] },
      { currency: 'EUR', field: 'cost', found: [{ value: '500000.00', where: 'row 7' }] },
      { currency: 'EUR', field: 'fairValue', found: [{ value: '640000.00', where: 'row 7' }] },
    ]);
  });

  it('reads a label with spaces around it, and no other spelling of it', () => {
    const spaced = ['', '  Total USD ', '', '', '', '3000000.00', '3150000.75', ''];
    const read = readHoldingsSheet([MERIDIAN, spaced], TEMPLATE, LAYOUT, noCell);
    expect(read.rows).toHaveLength(1);
    expect(read.controlTotals?.[0]?.found).toEqual([{ value: '3000000.00', where: 'row 3' }]);

    // Another case or another word is not the label: the row is read as a holding, and the
    // rules report it (no number, no vehicle, no currency), while the total is not found.
    const other = ['', 'TOTAL USD', '', '', '', '3000000.00', '3150000.75', ''];
    const loose = readHoldingsSheet([MERIDIAN, other], TEMPLATE, LAYOUT, noCell);
    expect(loose.rows.map((row) => row.companyName)).toEqual([
      'Meridian Data Partners',
      'TOTAL USD',
    ]);
    expect(loose.controlTotals?.every((total) => total.found.length === 0)).toBe(true);
  });

  it('says a total is not there, is there twice or is blank, and guesses none', () => {
    const blankTotal = ['', 'Total EUR', '', '', '', '', '640000.00', ''];
    const read = readHoldingsSheet(
      [MERIDIAN, TOTAL_USD, HARBOR, TOTAL_USD, blankTotal],
      TEMPLATE,
      LAYOUT,
      noCell,
    );
    expect(read.rows.map((row) => row.rowNo)).toEqual([2, 4]);
    const found = (currency: string, field: string): unknown =>
      read.controlTotals?.find((total) => total.currency === currency && total.field === field)
        ?.found;
    expect(found('USD', 'cost')).toEqual([
      { value: '3000000.00', where: 'row 3' },
      { value: '3000000.00', where: 'row 5' },
    ]);
    expect(found('EUR', 'cost')).toEqual([{ value: null, where: 'row 6' }]);

    const none = readHoldingsSheet([MERIDIAN, HARBOR], TEMPLATE, LAYOUT, noCell);
    expect(none.controlTotals?.map((total) => total.found)).toEqual([[], [], [], []]);
  });

  it('reads a short row and a row that runs past the header without moving a column', () => {
    const short = ['INV-0030', 'Juniper Health Group'];
    const long = [...MERIDIAN, 'a note beyond the header', 'another'];
    const read = readHoldingsSheet([short, long], TEMPLATE, LAYOUT, noCell);
    expect(read.rows[0]).toMatchObject({
      rowNo: 2,
      investmentNumber: 'INV-0030',
      companyName: 'Juniper Health Group',
      vehicle: null,
      currency: null,
      cost: null,
      fairValue: null,
      periodEnd: null,
    });
    expect(read.rows[1]).toMatchObject({ rowNo: 3, fairValue: '1250000.50', cost: '1000000.00' });
  });

  it('reads every row as a holding and returns no total when the template points to none', () => {
    const read = readHoldingsSheet(SHEET, templateWith(undefined), LAYOUT, noCell);
    expect(read.controlTotals).toBeNull();
    // With no total named, a row that says "Total USD" is whatever the sheet says it is: a row.
    expect(read.rows.map((row) => row.rowNo)).toEqual([2, 3, 4, 6, 7]);
  });

  describe('totals held in cells', () => {
    const cells: TemplateControlTotal = {
      kind: 'cells',
      cells: [
        { currency: 'USD', header: 'Fair value', sheet: 'Notes', cell: 'B2' },
        { currency: 'EUR', header: 'Fair value', sheet: 'Notes', cell: 'B3' },
        { currency: 'USD', header: 'Cost', sheet: 'Holdings', cell: 'F5' },
      ],
    };

    it('asks for the named cells only, and reads each as text with where it is', () => {
      const asked: string[] = [];
      const notes = new Map([
        ['Notes!B2', ' 3150000.75 '],
        ['Holdings!F5', '3000000.00'],
      ]);
      const cellAt = (sheet: string, cell: string): string | null => {
        asked.push(`${sheet}!${cell}`);
        return notes.get(`${sheet}!${cell}`) ?? null;
      };
      const read = readHoldingsSheet(SHEET, templateWith(cells), LAYOUT, cellAt);
      expect(asked).toEqual(['Notes!B2', 'Notes!B3', 'Holdings!F5']);
      expect(read.controlTotals).toEqual([
        {
          currency: 'USD',
          field: 'fairValue',
          found: [{ value: '3150000.75', where: 'cell B2 of the sheet Notes' }],
        },
        {
          currency: 'EUR',
          field: 'fairValue',
          found: [{ value: null, where: 'cell B3 of the sheet Notes' }],
        },
        {
          currency: 'USD',
          field: 'cost',
          found: [{ value: '3000000.00', where: 'cell F5 of the sheet Holdings' }],
        },
      ]);
    });

    it('never reads the row of a total cell on the header sheet as a holding', () => {
      // Sheet row 5 holds the total cell F5: its other cells are a label, not a holding.
      const totalRow = ['', 'All holdings', '', '', '', '3000000.00', '', ''];
      const read = readHoldingsSheet(
        [MERIDIAN, SILVERLINE, HARBOR, totalRow],
        templateWith(cells),
        LAYOUT,
        () => null,
      );
      expect(read.rows.map((row) => row.rowNo)).toEqual([2, 3, 4]);
      // A cell of the same address on another sheet takes no row out of this one.
      const elsewhere: TemplateControlTotal = {
        kind: 'cells',
        cells: [{ currency: 'USD', header: 'Cost', sheet: 'Notes', cell: 'F5' }],
      };
      const kept = readHoldingsSheet(
        [MERIDIAN, SILVERLINE, HARBOR, totalRow],
        templateWith(elsewhere),
        LAYOUT,
        () => null,
      );
      expect(kept.rows.map((row) => row.rowNo)).toEqual([2, 3, 4, 5]);
    });

    it('keeps a holding that sits on the row of a total cell, and marks that total as among the holdings', () => {
      // The table grew: sheet row 4 holds both a holding and the cell the template points to.
      const onlyFairValue: TemplateControlTotal = {
        kind: 'cells',
        cells: [{ currency: 'USD', header: 'Fair value', sheet: 'Holdings', cell: 'G4' }],
      };
      const usd = HARBOR.map((cell, i) => (i === 4 ? 'USD' : cell));
      const read = readHoldingsSheet(
        [MERIDIAN, SILVERLINE, usd],
        templateWith(onlyFairValue),
        LAYOUT,
        (_sheet, cell) => (cell === 'G4' ? '640000.00' : null),
      );
      expect(read.rows.map((row) => row.rowNo)).toEqual([2, 3, 4]);
      expect(read.controlTotals?.[0]?.amongHoldings).toBe('row 4');
      const check = checkHoldings({
        rows: read.rows,
        controlTotals: read.controlTotals,
        asOf: '2025-12-31',
        keyFields: holdingsKeyFields(LAYOUT),
      });
      expect(check.totals.find((entry) => entry.currency === 'USD')?.fairValue.tie).toBe(
        'not_compared',
      );
      expect(check.fileFindings.map((finding) => finding.ruleId)).toEqual(['TH-TIE-02']);
    });
  });

  it('refuses a template the contract never read: a field with no header cell, a total of no money column, one label for two totals', () => {
    const { Vehicle: _vehicle, ...withoutVehicle } = TEMPLATE.columns;
    expect(() =>
      readHoldingsSheet(SHEET, { ...TEMPLATE, columns: withoutVehicle }, LAYOUT, noCell),
    ).toThrow('vehicle.name');
    const ofText: TemplateControlTotal = {
      kind: 'total_row',
      labelHeader: 'Company',
      rows: [{ currency: 'USD', label: 'Total USD' }],
      totals: ['Vehicle'],
    };
    expect(() => readHoldingsSheet(SHEET, templateWith(ofText), LAYOUT, noCell)).toThrow(
      'cost column or the fair value column',
    );
    const twice: TemplateControlTotal = {
      kind: 'total_row',
      labelHeader: 'Company',
      rows: [
        { currency: 'USD', label: 'Total' },
        { currency: 'EUR', label: 'Total ' },
      ],
      totals: ['Cost'],
    };
    expect(() => readHoldingsSheet(SHEET, templateWith(twice), LAYOUT, noCell)).toThrow(
      'a label of its own',
    );
  });

  it('never takes a header cell from what every object inherits', () => {
    // "constructor" is no key of the template's own mapping, so it maps onto no column.
    const header = [...TEMPLATE.header, 'constructor'];
    const read = readHoldingsSheet(SHEET, { ...TEMPLATE, header }, LAYOUT, noCell);
    expect(read.rows).toHaveLength(3);
  });
});
