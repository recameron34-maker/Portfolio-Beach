import { describe, expect, it } from 'vitest';
import { gridOfLines, SENT_EXPLAINS, SENT_SHEETS } from './entry-workbook.sent.js';
import { gridOf, readSheets, rowLines, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { opensAlone } from './kinds.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * An investment whose payments and values stand on other sheets (decision 0041, D8): its row on
 * Holdings gives when it began or ended and no figure, so there is no date to ask for either. An
 * investment that was sold is often listed so.
 */

const sent = SENT_SHEETS.find(({ name }) => name === 'Holdings')!;
const holdings = (rows: readonly Readonly<Record<string, string>>[]): BookGrid =>
  gridOfLines('Holdings', [
    [sent.over ?? ''],
    sent.headings,
    ...rows.map((row) => sent.headings.map((heading) => row[heading] ?? '')),
  ]);
const read = (...rows: Readonly<Record<string, string>>[]): BookFileReading =>
  readSheets([...SENT_EXPLAINS, holdings(rows)]);
const of = (company: string, more: Readonly<Record<string, string>>) => ({
  Company: company,
  Vehicle: 'Example Fund I',
  Currency: 'USD',
  ...more,
});
/** What stands in the way of each row, by its number. */
const wrong = (reading: Pick<BookFileReading, 'rows'>): string[] =>
  reading.rows.map(({ row, findings }) => `${row}: ${saidLines({ findings }).join(' / ')}`);

const cedar = of('Example Cedar Holdings', { 'As of': '2026-09-30', Value: '4700000' });
const sold = { 'Investment date': '2020-03-31', 'Exit date': '2024-06-28' };

describe('a holding without a figure', () => {
  it('opens the investment when it says when it began, when it ended or its number', () => {
    const reading = read(
      cedar,
      of('Example Birch Labs', sold),
      of('Example Willow Foods', { 'Exit date': '2024-06-28', Note: 'Tracker, row 9' }),
      of('Example Aspen Works', { 'Investment number': 'CI-022' }),
    );
    expect(wrong(reading)).toEqual(['3: ', '4: ', '5: ', '6: ']);
    expect(rowLines(reading, 'Holdings')[1]).toContain('exitDate 2024-06-28');
    const sheet = sheetOf(reading, 'Holdings');
    // The date over the figures of one row is not the date of rows that have none: nothing is asked.
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet)).toEqual([
      'note: 3 rows state no figure and are each taken for the investment alone. What was paid in and what it is worth come from other rows, or later.',
    ]);
  });

  it('is not one line of names: that may be the heading of a group', () => {
    const [line] = wrong(read(of('Healthcare', {}), cedar)).slice(0, 1);
    expect(line).toBe(
      '3: error L3: As-of date is missing. Cell L3 is empty. / error: Row 3 gives none of these: cost, paid in to date, value or commitment. With its investment date or its exit date it goes in without them.',
    );
  });

  it('needs the date as soon as one figure is there', () => {
    const reading = read(
      of('Example Birch Labs', { ...sold, Value: '0' }),
      of('Example Willow Foods', { ...sold, 'Distributions to date': '22000000' }),
      of('Example Aspen Works', { ...sold, Cost: 'see tracker' }),
    );
    const says = wrong(reading);
    // No row of the sheet has a date, so it can be given once for them all.
    expect(says[0]).toBe('3: error: As-of date is missing. Give it once for the sheet.');
    expect(says[1]).toContain('As-of date is missing');
    expect(says[1]).toContain('gives none of these');
    expect(says[2]).toContain('error');
    expect(saidLines(sheetOf(reading, 'Holdings'))).toEqual([]);
  });

  it('is asked nothing when a date stands on the row beside no figure', () => {
    const reading = read(of('Example Birch Labs', { ...sold, 'As of': '2026-09-30' }));
    expect(wrong(reading)).toEqual(['3: ']);
  });

  it('asks for no day when no row of the sheet states a figure', () => {
    const reading = read(of('Example Birch Labs', sold), of('Example Willow Foods', sold));
    expect(wrong(reading)).toEqual(['3: ', '4: ']);
    expect(sheetOf(reading, 'Holdings').needs).toEqual([]);
  });

  it('is a holding alone: a value or a statement without its figures is still short of them', () => {
    const gives = (field: string): boolean => field === 'investmentNumber' || field === 'exitDate';
    expect(opensAlone('holding', gives)).toBe(true);
    expect(opensAlone('holding', (field) => gives(field) || field === 'ownership')).toBe(false);
    for (const kind of ['mark', 'statement', 'cash_flow', 'commitment', 'quarter'] as const)
      expect(opensAlone(kind, gives), kind).toBe(false);
  });
});

/*
 * The list of all investments a team keeps beside its schedules: no figure on it, and the ones
 * sold years ago stand on no other sheet.
 */
describe('a list of investments without figures', () => {
  const list = (...rows: string[][]): BookGrid =>
    gridOf('Deal list', [
      ['Company', 'Vehicle', 'Sponsor', 'Investment date', 'Exit date', 'Sector'],
      ...rows,
    ]);
  const birch = [
    'Example Birch Labs',
    'Example Fund I',
    'Example Pine',
    '2020-03-31',
    '2024-06-28',
    'Software',
  ];
  const willow = [
    'Example Willow Foods',
    'Example Fund I',
    'Example Pine',
    '2021-03-31',
    '',
    'Consumer',
  ];
  const schedule = gridOf('Schedule Q3', [
    ['Company', 'Vehicle', 'As of', 'Cost', 'Fair value'],
    ['Example Willow Foods', 'Example Fund I', '2026-09-30', '6000000', '9000000'],
  ]);

  it('opens each investment when it is all there is', () => {
    const reading = readSheets(list(birch, willow));
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding', rowCount: 2, needs: [] });
    expect(wrong(reading)).toEqual(['2: ', '3: ']);
    expect(rowLines(reading)[0]).toContain('exitDate 2024-06-28 E2, sector sector.software F2');
    expect(saidLines(sheetOf(reading))).toContain(
      'note: 2 rows state no figure and are each taken for the investment alone. What was paid in and what it is worth come from other rows, or later.',
    );
  });

  it('asks for the vehicle it does not name, and for no day', () => {
    const [, ...rest] = birch;
    const grid = gridOf('Deal list', [
      ['Company', 'Sponsor', 'Deal type', 'Investment date', 'Exit date'],
      ['Example Birch Labs', rest[1]!, 'Co-Invest', rest[2]!, rest[3]!],
    ]);
    expect(sheetOf(readSheets(grid)).needs.map(({ field }) => field)).toEqual(['vehicle']);
    const reading = readSheets(grid, [
      { sheet: 'Deal list', use: true, fixed: { vehicle: 'Example Fund I' } },
    ]);
    expect(wrong(reading)).toEqual(['2: ']);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('opens what the schedule beside it has no figures for, and fills the gaps of the rest', () => {
    const reading = readSheets([schedule, list(birch, willow)]);
    expect(reading.rows.map(({ sheet, row }) => `${sheet} ${row}`)).toEqual([
      'Schedule Q3 2',
      'Deal list 2',
    ]);
    expect(reading.rows[0]?.values).toMatchObject({ entryDate: '2021-03-31', cost: '6000000.00' });
    expect(reading.rows[1]?.values).toMatchObject({
      exitDate: '2024-06-28',
      sponsor: 'Example Pine',
    });
    const sheet = sheetOf(reading, 'Deal list');
    expect(sheet).toMatchObject({ use: true, rowCount: 2, needs: [] });
    expect(skippedLines(sheet)).toEqual([]);
    expect(saidLines(sheet)).toEqual([
      'note: It says more about the investments whose figures stand on another sheet. What it says fills the gaps of their rows.',
      'note: 1 row states no figure and is taken for the investment alone. What was paid in and what it is worth come from other rows, or later.',
    ]);
  });

  it('says of its own rows what it says of any row, and asks what it asks of any sheet', () => {
    const materials = [...birch.slice(0, 5), 'Materials'];
    const undated = ['Example Aspen Works', 'Example Fund I', 'Example Pine', 'in 2019', '', ''];
    const reading = readSheets([schedule, list(materials, willow, undated)]);
    const sheet = sheetOf(reading, 'Deal list');
    expect(sheet.needs.map(({ field }) => field)).toEqual(['sector:materials']);
    expect(wrong({ rows: reading.rows.filter((row) => row.sheet === 'Deal list') })).toEqual([
      expect.stringMatching(/^2: warning F2: "Materials" is not on the list for this field/),
    ]);
    // A date that cannot be read opens nothing: it is said, with what the row still needs.
    expect(saidLines(sheet)).toContain(
      'warning D4: "in 2019" is not a date this can read. Write it as 2026-09-30 or 30 Sep 2026.',
    );
    expect(skippedLines(sheet)).toEqual([expect.stringMatching(/^4: No sheet of this file/)]);
    const answered = readSheets(
      [schedule, list(materials, willow)],
      [{ sheet: 'Deal list', use: true, fixed: { 'sector:materials': 'Industrials' } }],
    );
    expect(answered.rows[1]?.values).toMatchObject({ sector: 'sector.industrials' });
  });

  it('leaves out what gives neither a date nor a number, and says how it is read', () => {
    const maple = ['Example Maple Works', 'Example Fund I', 'Example Pine', '', '', 'Healthcare'];
    const beside = sheetOf(readSheets([schedule, list(willow, maple)]), 'Deal list');
    expect(skippedLines(beside)).toEqual([
      '3: No sheet of this file gives figures for an investment of this name: where one writes the name in another way, make the two the same. With its vehicle and its investment date it goes in without them.',
    ]);
    const bare = readSheets(
      gridOf('Deal list', [
        ['Company', 'Vehicle', 'Sponsor', 'Deal type'],
        ['Example Maple Works', 'Example Fund I', 'Example Pine', 'Co-Invest'],
      ]),
    );
    expect(bare.rows).toEqual([]);
    expect(saidLines(sheetOf(bare))).toEqual([
      'warning: It lists investments and gives no figure, date or number for any of them, so nothing on it is read. Give each its investment date, or put the schedule with the figures in the same file, and the two are read together.',
    ]);
  });
});
