import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A company, its sponsor and a day stand on most lists a team keeps. A survey sent to six companies
 * became six deals, and a list of insurance the investments, each made on the day of its policy.
 */

const read = (lines: string, tab = 'Sheet1', file = 'Sample file.xlsx'): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`), [], file);

const SCHEDULE = drawnSheet(
  'Schedule',
  `
Company | Vehicle | Cost | Fair value | As of
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | 31,000,000 | 2026-09-30
Trial Larkspur Software | Sample Beach Co-Invest I | 12,000,000 | 18,000,000 | 2026-09-30
`,
);

type Doubtful = readonly [is: string, kind: BookKind, lines: string, said: string];

const DOUBTFUL: readonly Doubtful[] = [
  [
    'a survey',
    'deal',
    `Company | Sponsor | Survey sent | Answered by | Policy in place | Carbon target | Comment
Trial Cedar Holdings | Example Growth Partners | 2026-02-01 | Head of HR | Yes | 2030 | Better than last year
Trial Larkspur Software | Trial Maple Capital | 2026-02-01 | CFO | No | none |`,
    'Nothing on the sheet says that its rows are deals. They have "Company", "Sponsor" and "Comment", and most headings beside those have no place in a deal, such as "Survey sent", "Answered by" and "Policy in place". Say what the rows are to have them read.',
  ],
  [
    'visits',
    'deal',
    `Deal | Sponsor | Date | Room | Catering | Host | Guests
Project Sample Birch | Example Growth Partners | 2026-11-12 | Board room | Yes | DA | 12
Project Trial Heron | Trial Maple Capital | 2026-11-19 | Room 2 | No | MJ | 5`,
    'Nothing on the sheet says that its rows are deals. They have "Deal", "Sponsor" and "Date", and most headings beside those have no place in a deal, such as "Room", "Catering" and "Host". Say what the rows are to have them read.',
  ],
  [
    'folders, whose remark is no remark on a deal',
    'deal',
    `Project | Sponsor | Date | Version | Folder | Pages | Notes
Project Sample Birch | Example Growth Partners | 2026-11-12 | 3 | /deals/birch | 45 | Final
Project Trial Heron | Trial Maple Capital | 2026-11-19 | 1 | /deals/heron | 12 | Draft`,
    'Nothing on the sheet says that its rows are deals. They have "Project", "Sponsor", "Date" and "Notes", and most headings beside those have no place in a deal, such as "Version", "Folder" and "Pages". Say what the rows are to have them read.',
  ],
  [
    'insurance',
    'holding',
    `Company | Vehicle | Date | Type of cover | Broker | Insurer | Renewed
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-03-31 | D&O | Placeholder Brokers | Mock Insurance | Yes
Trial Larkspur Software | Sample Beach Co-Invest I | 2026-06-30 | D&O | Placeholder Brokers | Demo Insurance | No`,
    'Nothing on the sheet says that its rows are holdings. They have "Company", "Vehicle" and "Date", and most headings beside those have no place in a holding, such as "Type of cover", "Broker" and "Insurer". Say what the rows are to have them read.',
  ],
  [
    'what was ordered once a deal had closed',
    'holding',
    `Company | Vehicle | Closed | Tombstone ordered | Shelf | Engraver
Trial Cedar Holdings | Sample Beach Co-Invest I | 2021-03-31 | Yes | 2 | Mock Engraving
Trial Larkspur Software | Sample Beach Co-Invest I | 2022-11-03 | No | 3 | Mock Engraving`,
    'Nothing on the sheet says that its rows are holdings. They have "Company", "Vehicle" and "Closed", and most headings beside those have no place in a holding, such as "Tombstone ordered", "Shelf" and "Engraver". Say what the rows are to have them read.',
  ],
  [
    'flights',
    'holding',
    `Company | Sponsor | Date | Tail number | Hours | Pilot
Trial Cedar Holdings | Example Growth Partners | 2026-03-31 | N100XX | 3.5 | Sample Lang
Trial Larkspur Software | Trial Maple Capital | 2026-06-30 | N200XX | 1.5 | Demo Moreau`,
    'Nothing on the sheet says that its rows are holdings. They have "Company", "Sponsor" and "Date", and most headings beside those have no place in a holding, such as "Tail number", "Hours" and "Pilot". Say what the rows are to have them read.',
  ],
];

describe('a list that is known by names and a day', () => {
  it.each(DOUBTFUL)('is asked about once and not offered: %s', (_is, kind, lines, said) => {
    const reading = read(lines);
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind, confidence: 'unsure' });
    expect(saidLines(sheetOf(reading))).toEqual([`warning: ${said}`]);
  });

  it.each(DOUBTFUL)('is read once a person says what it is: %s', (_is, kind, lines) => {
    const reading = readSheets(drawnSheet('Sheet1', `\n${lines}\n`), [
      { sheet: 'Sheet1', use: true, kind },
    ]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind });
    expect(rowLines(reading)).toHaveLength(2);
  });

  it('gives an investment on the schedule no day of its own', () => {
    const [, , insurance] = DOUBTFUL[3]!;
    const reading = readSheets([SCHEDULE, drawnSheet('Sheet2', `\n${insurance}\n`)]);
    expect(rowLines(reading)).toHaveLength(2);
    expect(JSON.stringify(reading.rows)).not.toContain('2026-03-31');
  });
});

/** Lists that have as many headings without a place, and something that says what they are. */
const PLAIN: readonly (readonly [
  is: string,
  kind: BookKind,
  lines: string,
  tab?: string,
  file?: string,
])[] = [
  [
    'deals on a sheet that is called the pipeline',
    'deal',
    `Deal | Sponsor | Owner | Due | Priority | Adviser on it | Folder
Project Sample Birch | Example Growth Partners | DA | 2026-12-01 | High | Placeholder Advisers | /birch
Project Trial Heron | Trial Maple Capital | MJ | 2026-12-03 | Low | none | /heron`,
    'Pipeline',
  ],
  [
    'deals in a file that is called so',
    'deal',
    `Deal | Sponsor | Owner | Due | Priority | Folder
Project Sample Birch | Example Growth Partners | DA | 2026-12-01 | High | /birch
Project Trial Heron | Trial Maple Capital | MJ | 2026-12-03 | Low | /heron`,
    'Sheet1',
    'Deal pipeline.xlsx',
  ],
  [
    'deals with their stage',
    'deal',
    `Deal | Sponsor | Stage | Owner | Due | Priority | Folder
Project Sample Birch | Example Growth Partners | Diligence | DA | 2026-12-01 | High | /birch
Project Trial Heron | Trial Maple Capital | Screening | MJ | 2026-12-03 | Low | /heron`,
  ],
  [
    'deals with what we could commit',
    'deal',
    `Company | Sponsor | Target commitment | Owner | Due | Priority | Folder
Trial Birch Holdings | Example Growth Partners | 35,000,000 | DA | 2026-12-01 | High | /birch
Trial Heron Foods | Trial Maple Capital | 12,000,000 | MJ | 2026-12-03 | Low | /heron`,
  ],
  [
    'deals with the day they reached us',
    'deal',
    `Deal | Sponsor | Date received | Owner | Priority | Folder | Reviewer
Project Sample Birch | Example Growth Partners | 2026-10-01 | DA | High | /birch | SO
Project Trial Heron | Trial Maple Capital | 2026-11-12 | MJ | Low | /heron | SO`,
  ],
  [
    'deals with the few headings that everybody adds',
    'deal',
    `Deal | Sponsor | Owner | Due | Comments
Project Sample Birch | Example Growth Partners | DA | 2026-12-01 | IC in December
Project Trial Heron | Trial Maple Capital | MJ | 2026-12-03 | Too levered`,
  ],
  [
    'deals with their next step, which belongs on a pipeline',
    'deal',
    `Deal | Sponsor | Next step | Owner | Due | Priority
Project Sample Birch | Example Growth Partners | Call the CFO | DA | 2026-12-01 | High
Project Trial Heron | Trial Maple Capital | Model | MJ | 2026-12-03 | Low`,
  ],
  [
    'deals we turned down, which the title says',
    'deal',
    `Deals we said no to | | | | | |
Deal | Sponsor | Seen | Reviewer | Folder | Reason | Colour
Project Sample Birch | Example Growth Partners | 2026-03-02 | DA | /birch | Too levered | Red
Project Trial Heron | Trial Maple Capital | 2026-05-19 | MJ | /heron | Price | Red`,
  ],
  [
    'deals with what the committee decided on each',
    'deal',
    `Deal | Sponsor | Decision | Reviewer | Folder | Colour | Room
Project Sample Birch | Example Growth Partners | Passed | DA | /birch | Red | 2
Project Trial Heron | Trial Maple Capital | Approved | MJ | /heron | Green | 4`,
  ],
  [
    'investments with the day they were made',
    'holding',
    `Company | Vehicle | Investment date | Board seat | Director | Auditor | Lead
Trial Cedar Holdings | Sample Beach Co-Invest I | 2021-03-31 | Yes | DA | Placeholder Audit LLP | MJ
Trial Larkspur Software | Sample Beach Co-Invest I | 2022-11-03 | No | none | Example Assurance LLP | SO`,
  ],
  [
    'investments with a figure of ours',
    'holding',
    `Company | Vehicle | Cost | Lead | Second | Folder | Colour
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | MJ | DA | /cedar | Blue
Trial Larkspur Software | Sample Beach Co-Invest I | 12,000,000 | SO | DA | /larkspur | Red`,
  ],
  [
    'investments with a day alone and nothing that speaks against it',
    'holding',
    `Company | Vehicle | Closed | Lead
Trial Cedar Holdings | Sample Beach Co-Invest I | 2021-03-31 | MJ
Trial Larkspur Software | Sample Beach Co-Invest I | 2022-11-03 | SO`,
  ],
];

describe('a list that says what it is', () => {
  it.each(PLAIN.map(([is, ...sheet]) => [is, sheet] as const))(
    'is read as before: %s',
    (_is, [kind, lines, tab, file]) => {
      const reading = read(lines, tab, file);
      expect(sheetOf(reading)).toMatchObject({ use: true, kind });
      expect(rowLines(reading)).toHaveLength(2);
      expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('Nothing on the sheet says');
    },
  );

  it('takes what was decided on a deal for its stage', () => {
    const reading = read(`
Deal | Sponsor | Outcome | Reason
Project Sample Birch | Example Growth Partners | Passed | Too levered
Project Trial Heron | Trial Maple Capital | Diligence | none`);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('stage deal_stage.passed C2'),
      expect.stringContaining('stage deal_stage.diligence C3'),
    ]);
  });

  it('still says more about the investments of a schedule', () => {
    const more = `
Company | Vehicle | Deal type | Lead | Second | Folder | Colour
Trial Cedar Holdings | Sample Beach Co-Invest I | Co-investment | MJ | DA | /cedar | Blue
Trial Larkspur Software | Sample Beach Co-Invest I | Continuation vehicle | SO | DA | /larkspur | Red
`;
    const reading = readSheets([SCHEDULE, drawnSheet('Sheet2', more)]);
    expect(rowLines(reading)).toHaveLength(2);
    expect(rowLines(reading)[0]).toContain('dealType');
  });
});
