import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import { stageNamed } from './stands-at.js';

/* How far every deal of a list is. Every name is made up. */

const DEALS = `
Deal | Sponsor | Sector
Sample Dental Group | Mock Ridge Capital | Healthcare
Trial Parcel Lockers | Demo Summit Partners | Industrials`;

/** The stage of each deal, from a list with a title, a tab and a file. */
const stagesOf = (lines: string, tab = 'Sheet1', file = 'a.xlsx'): string[] =>
  readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)], undefined, file).rows.map(
    ({ values }) => values.stage ?? 'none',
  );

describe('what a list says of all its deals', () => {
  it.each([
    ['Passed 2026', 'passed'],
    ['Passed deals 2026 YTD', 'passed'],
    ['Deals we said no to', 'passed'],
    ['Declined', 'passed'],
    ['Dead deals', 'passed'],
    ['Closed deals', 'closed'],
    ['Closed 2026', 'closed'],
    ['Deals done', 'closed'],
    ['Completed co-investments', 'closed'],
  ])('"%s" is %s', (text, stage) => {
    expect(stageNamed(text)).toBe(`deal_stage.${stage}`);
  });

  it.each([
    'Pipeline',
    'Live deals',
    'Passed IC',
    'Deals passed by the committee',
    'Passed first look',
    'Not yet closed',
    'Live deals, excluding passed',
    'Closed-end funds',
    'Closed to new money',
    'Passed and closed deals',
    'Example Closed Loop Recycling',
    'Deals',
  ])('"%s" says nothing', (text) => {
    expect(stageNamed(text)).toBeNull();
  });
});

describe('the stage of a list without a column for it', () => {
  it.each([
    ['the tab', DEALS, 'Passed 2026', 'a.xlsx'],
    ['the title', `Deals we said no to in 2026\n${DEALS.trim()}`, 'Sheet1', 'a.xlsx'],
    ['the file', DEALS, 'Sheet1', 'Passed deals 2026.xlsx'],
  ])('is taken from %s', (_, lines, tab, file) => {
    expect(stagesOf(lines, tab, file)).toEqual(['deal_stage.passed', 'deal_stage.passed']);
  });

  it('is the one of the day every row has', () => {
    const lines = `
Deal | Sponsor | Received | Date passed | Reason
Sample Dental Group | Mock Ridge Capital | 2026-01-02 | 2026-01-22 | Entry at 15x
Trial Parcel Lockers | Demo Summit Partners | 2026-01-03 | 2026-02-17 | Too large`;
    expect(stagesOf(lines)).toEqual(['deal_stage.passed', 'deal_stage.passed']);
  });

  it('is said with where it comes from', () => {
    const { fixed } = sheetOf(readSheets([drawnSheet('Passed 2026', `${DEALS}\n`)]));
    expect(fixed).toEqual([
      { field: 'stage', value: 'deal_stage.passed', from: 'the name of the sheet' },
    ]);
  });
});

describe('a list that says no such thing stays as it is', () => {
  it.each([
    ['a pipeline', 'Pipeline', 'a.xlsx'],
    ['a pipeline in a file of closed deals', 'Pipeline', 'Closed deals.xlsx'],
    ['live deals in a file of passed ones', 'Live', 'Passed deals 2026.xlsx'],
  ])('%s', (_, tab, file) => {
    expect(stagesOf(DEALS, tab, file)).toEqual(['none', 'none']);
  });

  it('with a stage of its own on each row', () => {
    const lines = `
Deal | Sponsor | Stage
Sample Dental Group | Mock Ridge Capital | Screening
Trial Parcel Lockers | Demo Summit Partners | Passed`;
    expect(stagesOf(lines, 'Passed 2026')).toEqual(['deal_stage.screening', 'deal_stage.passed']);
  });

  it('where only some rows have a day on which they were passed', () => {
    const lines = `
Deal | Sponsor | Received | Date passed
Sample Dental Group | Mock Ridge Capital | 2026-01-02 | 2026-01-22
Trial Parcel Lockers | Demo Summit Partners | 2026-01-03 |`;
    expect(stagesOf(lines)).toEqual(['none', 'none']);
  });
});

describe('the day on a list of deals that were turned down', () => {
  const dealsOf = (heading: string, tab: string, stage = ''): ReturnType<typeof readSheets> =>
    readSheets([
      drawnSheet(
        tab,
        `
${heading} | Deal | Sponsor | Sector${stage === '' ? '' : ' | Stage'}
2026-01-22 | Sample Dental Group | Mock Ridge Capital | Healthcare${stage === '' ? '' : ` | ${stage}`}
2026-02-17 | Trial Parcel Lockers | Demo Summit Partners | Industrials${stage === '' ? '' : ` | ${stage}`}
`,
      ),
    ]);
  const receivedOf = (reading: ReturnType<typeof readSheets>): (string | null | undefined)[] =>
    reading.rows.map(({ values }) => values.receivedDate);

  it.each([
    ['Date', 'Passed 2026', ''],
    ['When', 'What we turned down', ''],
    ['Date', 'Dead deals', ''],
    ['Day', 'Closed deals', ''],
    ['Date', 'Deals', 'Passed'],
    ['Date', 'Deals', 'Closed'],
  ])('is asked under "%s" on "%s" %s', (heading, tab, stage) => {
    const reading = dealsOf(heading, tab, stage);
    expect(receivedOf(reading)).toEqual([undefined, undefined]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['receivedDate']);
  });

  it('says what the column can be, and what to do', () => {
    expect(sheetOf(dealsOf('Date', 'Passed 2026')).needs).toMatchObject([
      {
        reason:
          'Column A, "Date", can be the day each deal came in, or the day it was turned down. If it is the day they came in, choose "Date received" for the column. If not, give the day here.',
      },
    ]);
  });

  it.each([
    ['Date received', 'Passed 2026', ''],
    ['Received', 'Dead deals', ''],
    ['Date', 'Pipeline', ''],
    ['Date', 'Deal log 2026', ''],
    ['Date', 'Deals seen', ''],
    ['Date', 'Live deals, excluding passed', ''],
    ['Date', 'New deals', ''],
    ['Date', 'Screening', ''],
    ['Date', 'Deals passed by the committee', ''],
    ['Date', 'Pipeline', 'Screening'],
  ])('is the day they came in under "%s" on "%s" %s', (heading, tab, stage) => {
    expect(receivedOf(dealsOf(heading, tab, stage))).toEqual(['2026-01-22', '2026-02-17']);
  });
});
