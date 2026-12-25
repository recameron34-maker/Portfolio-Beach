import { describe, expect, it } from 'vitest';
import { rankMovers } from './qa.js';
import {
  WEEKLY_CONTENT_VERSION,
  buildWeeklyIssueContent,
  buildWeeklyPipeline,
  buildWeeklySchedule,
  heldOnDate,
  parseWeeklyWords,
  positionsHeld,
  positionsReadableOf,
  stageOnDate,
  weeklyReportOf,
} from './weekly.js';
import type {
  PipelineRecord,
  WeeklyPosition,
  WeeklyReportSource,
  WeeklyReportSourceV2,
} from './weekly.js';

/*
 * The content of a weekly issue (decision 0031 D29, docs/18 section 23): the weekly report as
 * its issuer read it, with every position it names listed as a line, so the wall that reads a
 * package's lines reads an issue's too. Fictional names throughout.
 */

const position = (ref: string, over: Partial<WeeklyPosition> = {}): WeeklyPosition => ({
  ref,
  companyName: `Company ${ref}`,
  vehicleName: 'Beach Co-Invest Fund I',
  held: true,
  ...over,
});

const COMMITMENT = '50000000-0000-4000-8000-0000000000b2';
const OTHER_COMMITMENT = '50000000-0000-4000-8000-0000000000a1';
/** A notice as the content builder reads it: the position it names, or the commitment it is read through. */
const notice = (
  investmentNumber: string | null,
  commitmentId: string | null = null,
  sponsorFundName: string | null = investmentNumber === null ? 'Skerry Growth Fund II' : null,
): WeeklyReportSource['capitalActivity'][number] => ({
  investmentNumber,
  commitmentId,
  sponsorFundName,
});

const OPPORTUNITY = 'b0000000-0000-4000-8000-000000000001';
const PASSED = 'b0000000-0000-4000-8000-000000000002';
const SPONSOR = 'e0000000-0000-4000-8000-000000000001';
const OTHER_SPONSOR = 'e0000000-0000-4000-8000-000000000002';

interface Report extends WeeklyReportSourceV2 {
  preparedFor: string;
  summary: { nav: string | null };
  footnotes: string[];
}

const report = (over: Partial<Report> = {}): Report => ({
  asOf: '2025-08-08',
  periodEnd: '2025-06-30',
  preparedFor: 'Operations One',
  summary: { nav: '1250000.00' },
  positions: [position('INV-0101'), position('INV-0102'), position('INV-0103', { held: false })],
  movers: [{ investmentNumber: 'INV-0102' }],
  staleValuations: [{ investmentNumber: 'INV-0101' }],
  capitalActivity: [notice('INV-0103'), notice(null, COMMITMENT)],
  pipeline: {
    opportunities: [{ opportunityId: OPPORTUNITY, sponsorId: SPONSOR }],
    moves: [{ opportunityId: PASSED, sponsorId: null }],
  },
  schedule: [{ lines: [{ investmentNumber: 'INV-0101' }, { investmentNumber: 'INV-0102' }] }],
  footnotes: ['Figures are gross, before fees and carry.'],
  ...over,
});

const NOTES = { classification: 'Highly Confidential: internal report of the investment team.' };
const WORDS = { irrNotMeaningful: 'NM' };
const build = <R extends WeeklyReportSourceV2>(source: R) =>
  buildWeeklyIssueContent(source, { notes: NOTES, words: WORDS });

describe('the content of a weekly issue', () => {
  it('is the report as its issuer reads it: every field, with its positions as the lines', () => {
    const source = report();
    const content = build(source);
    expect(content.contentVersion).toBe(WEEKLY_CONTENT_VERSION);
    expect(WEEKLY_CONTENT_VERSION).toBe(2);
    expect(content.lines).toEqual(source.positions);
    expect(content.opportunities).toEqual([OPPORTUNITY, PASSED]);
    expect(content.sponsors).toEqual([SPONSOR]);
    // The sentence a file prints is in the content, so the hash covers it (decision 0031, D5).
    expect(content.notes).toEqual([{ code: 'classification', text: NOTES.classification }]);
    // So is the word that stands for an IRR that is not meaningful, as config words it that day.
    expect(content.words).toEqual(WORDS);
    expect(content.report).not.toHaveProperty('positions');
    const { positions: _positions, ...rest } = source;
    expect(content.report).toEqual(rest);
    // Read back, an issue is the report it was made from, figure for figure.
    expect(weeklyReportOf(content)).toEqual(source);
  });

  it('says how many positions it holds: the lines held on the as-of date, not those a notice names', () => {
    expect(positionsHeld(build(report()))).toBe(2);
    expect(
      positionsHeld(
        build(
          report({
            positions: [],
            movers: [],
            staleValuations: [],
            capitalActivity: [],
            schedule: [],
          }),
        ),
      ),
    ).toBe(0);
  });

  it('lists its lines by position number, whatever order the report gives them in', () => {
    const content = build(
      report({ positions: [position('INV-0103'), position('INV-0101'), position('INV-0102')] }),
    );
    expect(content.lines.map((l) => l.ref)).toEqual(['INV-0101', 'INV-0102', 'INV-0103']);
  });

  it('names no position it does not list: a mover, a stale mark or a notice outside the lines is refused', () => {
    const outside = { investmentNumber: 'INV-0999' };
    for (const over of [
      { movers: [outside] },
      { staleValuations: [outside] },
      { capitalActivity: [notice('INV-0999')] },
      { schedule: [{ lines: [outside] }] },
    ])
      expect(() => build(report(over))).toThrow(
        'the weekly report names INV-0999 and does not list it among its positions',
      );
  });

  it('lists the commitments its notices are read through, once each, so client entitlement decides who reads it', () => {
    expect(build(report()).commitments).toEqual([COMMITMENT]);
    // A notice that names a position and shows nothing of a commitment adds none.
    expect(build(report({ capitalActivity: [notice('INV-0103')] })).commitments).toEqual([]);
    // One that names a position and the fund of a commitment shows what that commitment holds.
    const both = build(
      report({
        capitalActivity: [
          notice(null, COMMITMENT),
          notice('INV-0103', OTHER_COMMITMENT, 'Skerry Growth Fund II'),
          notice(null, COMMITMENT),
        ],
      }),
    );
    expect(both.commitments).toEqual([OTHER_COMMITMENT, COMMITMENT]);
  });

  it('lists every opportunity its pipeline names, once each and in order, so the wall on a deal decides who reads it', () => {
    const content = build(
      report({
        pipeline: {
          opportunities: [
            { opportunityId: PASSED, sponsorId: SPONSOR },
            { opportunityId: COMMITMENT, sponsorId: SPONSOR },
          ],
          moves: [{ opportunityId: OPPORTUNITY, sponsorId: SPONSOR }],
        },
      }),
    );
    expect(content.opportunities).toEqual([COMMITMENT, OPPORTUNITY, PASSED]);
    expect(build(report({ pipeline: { opportunities: [], moves: [] } })).opportunities).toEqual([]);
  });

  it('lists every sponsor its pipeline names, once each and in order, so the wall on a sponsor decides who reads it', () => {
    const content = build(
      report({
        pipeline: {
          opportunities: [
            { opportunityId: PASSED, sponsorId: OTHER_SPONSOR },
            { opportunityId: COMMITMENT, sponsorId: SPONSOR },
          ],
          moves: [{ opportunityId: OPPORTUNITY, sponsorId: OTHER_SPONSOR }],
        },
      }),
    );
    expect(content.sponsors).toEqual([SPONSOR, OTHER_SPONSOR]);
    // A deal whose sponsor its issuer may not read names none: its name says the sponsor is not
    // visible, so no reader is asked about it.
    const hidden = build(
      report({
        pipeline: {
          opportunities: [{ opportunityId: OPPORTUNITY, sponsorId: null }],
          moves: [{ opportunityId: PASSED, sponsorId: null }],
        },
      }),
    );
    expect(hidden.sponsors).toEqual([]);
    expect(hidden.opportunities).toEqual([OPPORTUNITY, PASSED]);
  });

  it('refuses a notice that is read through a commitment and does not name it', () => {
    for (const unnamed of [notice(null), notice('INV-0103', null, 'Skerry Growth Fund II')])
      expect(() => build(report({ capitalActivity: [unnamed] }))).toThrow(
        'the weekly report holds a notice that is read through a commitment it does not name',
      );
  });

  it('lists a position once', () => {
    expect(() =>
      build(report({ positions: [position('INV-0101'), position('INV-0101')] })),
    ).toThrow('the weekly report lists INV-0101 twice');
  });

  it('leaves the report it was given as it was', () => {
    const source = report({
      positions: [position('INV-0102'), position('INV-0101')],
      capitalActivity: [],
    });
    const before = JSON.stringify(source);
    build(Object.freeze(source));
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe('positionsReadableOf: how many of the positions a reader can read an issue holds (decision 0031, D29 as amended)', () => {
  // The positions a reader's own row-level security returns, by number and the dates held.
  const held = (ref: string, entryDate = '2024-01-15', exitDate: string | null = null) => ({
    ref,
    entryDate,
    exitDate,
  });
  const content = build(report());

  it('is held on a date from the entry date, and up to the day before the exit date', () => {
    expect(heldOnDate(held('INV-0101', '2025-08-08'), '2025-08-08')).toBe(true);
    expect(heldOnDate(held('INV-0101', '2025-08-09'), '2025-08-08')).toBe(false);
    expect(heldOnDate(held('INV-0101', '2024-01-15', '2025-08-09'), '2025-08-08')).toBe(true);
    expect(heldOnDate(held('INV-0101', '2024-01-15', '2025-08-08'), '2025-08-08')).toBe(false);
  });

  it('counts the positions the reader reads that are held on the as-of date, and the issue holds its held lines among them', () => {
    // INV-0101 and INV-0102 are held lines; INV-0104 is a position the issuer could not read.
    const readable = [held('INV-0101'), held('INV-0102'), held('INV-0104')];
    expect(positionsReadableOf(content, readable)).toEqual({ held: 2, readable: 3 });
  });

  it('is all of them for a reader who reads nothing the issue does not hold', () => {
    expect(positionsReadableOf(content, [held('INV-0102'), held('INV-0101')])).toEqual({
      held: 2,
      readable: 2,
    });
  });

  it('never counts a position the reader cannot read, nor one not held on the as-of date', () => {
    const readable = [
      held('INV-0101'),
      held('INV-0102'),
      // Entered after the as-of date, exited before it, and the line a notice names, not held.
      held('INV-0105', '2025-08-09'),
      held('INV-0106', '2023-02-01', '2025-07-01'),
      held('INV-0103', '2023-02-01', '2025-07-31'),
    ];
    expect(positionsReadableOf(content, readable)).toEqual({ held: 2, readable: 2 });
    expect(positionsReadableOf(content, [...readable, held('INV-0104')])).toEqual({
      held: 2,
      readable: 3,
    });
  });

  it('counts each held line once, even where the positions read now no longer show it held or show it twice', () => {
    // A held line whose dates were corrected since the issue still counts, and is not counted twice.
    const readable = [held('INV-0101', '2025-09-01'), held('INV-0102'), held('INV-0102')];
    expect(positionsReadableOf(content, readable)).toEqual({ held: 2, readable: 2 });
    expect(positionsReadableOf(content, [])).toEqual({ held: 2, readable: 2 });
  });
});

describe('one ranking of movers for a package and the weekly report', () => {
  it('ranks what the weekly report knows of a position: its number and its two marks', () => {
    const lines = [
      { ref: 'INV-0101', beginNav: '100', endNav: '110', enteredInPeriod: false },
      { ref: 'INV-0102', beginNav: '100', endNav: '80', enteredInPeriod: false },
      { ref: 'INV-0103', beginNav: '0', endNav: '80', enteredInPeriod: false },
      { ref: 'INV-0104', beginNav: '50', endNav: '55', enteredInPeriod: false },
    ];
    // Largest change by size first, up or down; a zero prior mark is not calculable and not a mover.
    expect(rankMovers(lines, 2)).toEqual(['INV-0102', 'INV-0101']);
    expect(rankMovers(lines, 5)).toEqual(['INV-0102', 'INV-0101', 'INV-0104']);
  });
});

describe('parseWeeklyWords: irr.displayShortPeriodAs of config/definitions.json', () => {
  it('reads the word, and refuses a missing or an empty one by its key', () => {
    expect(parseWeeklyWords('NM')).toEqual(WORDS);
    for (const bad of [undefined, 7, '', '  '])
      expect(() => parseWeeklyWords(bad)).toThrow('irr.displayShortPeriodAs');
  });
});

/*
 * The pipeline section (decision 0031, As built: S38): the pipeline as its reader reads it on
 * the as-of date, each deal in the stage its history says it was in at the end of that day.
 */
type Stage =
  | 'Sourced'
  | 'Screening'
  | 'Prescreen'
  | 'Diligence'
  | 'IC'
  | 'Approved'
  | 'Closing'
  | 'Closed'
  | 'Passed';
const LIVE: readonly Stage[] = [
  'Sourced',
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
  'Approved',
  'Closing',
];
const AGING = {
  Sourced: 30,
  Screening: 30,
  Prescreen: 45,
  Diligence: 90,
  IC: 14,
  Approved: 30,
  Closing: 45,
};
const AS_OF = '2025-08-08';
const SETTINGS = { asOf: AS_OF, activityDays: 7, liveStages: LIVE, agingDays: AGING };

type Move = PipelineRecord<Stage>['moves'][number];
const move = (on: string, fromStage: Stage | null, toStage: Stage): Move => ({
  on,
  fromStage,
  toStage,
});
/** A deal received on June the 2nd and created in the pipeline that day, still Sourced. */
const deal = (n: number, over: Partial<PipelineRecord<Stage>> = {}): PipelineRecord<Stage> => ({
  opportunityId: `b0000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  name: `Project ${String(n).padStart(2, '0')}`,
  companyName: `Company ${String(n)}`,
  sponsorName: 'Skerry Partners',
  sponsorId: SPONSOR,
  dealTypeLabel: 'Co-investment (equity)',
  stage: 'Sourced',
  receivedDate: '2025-06-02',
  targetCommitment: '25000000.00',
  currency: 'USD',
  passReasonLabel: null,
  moves: [move('2025-06-02', null, 'Sourced')],
  ...over,
});
const pipelineOf = (records: readonly PipelineRecord<Stage>[], over = {}) =>
  buildWeeklyPipeline(records, { ...SETTINGS, ...over });

describe('stageOnDate: the stage of a deal at the end of a day, from its stage history', () => {
  // Screened on July the 1st and moved to Prescreen after the as-of date.
  const moved = deal(1, {
    stage: 'Prescreen',
    moves: [
      move('2025-06-02', null, 'Sourced'),
      move('2025-07-01', 'Sourced', 'Screening'),
      move('2025-08-20', 'Screening', 'Prescreen'),
    ],
  });

  it('is the last move on or before the day: a move made later is not known yet', () => {
    expect(stageOnDate(moved, AS_OF)).toEqual({ stage: 'Screening', enteredOn: '2025-07-01' });
    expect(stageOnDate(moved, '2025-06-30')).toEqual({ stage: 'Sourced', enteredOn: '2025-06-02' });
    // A move made on the day counts: the stage is read at the end of it.
    expect(stageOnDate(moved, '2025-07-01')).toEqual({
      stage: 'Screening',
      enteredOn: '2025-07-01',
    });
    expect(stageOnDate(moved, '2025-08-20')).toEqual({
      stage: 'Prescreen',
      enteredOn: '2025-08-20',
    });
  });

  it('is nothing for a deal received after the day: it was not in the pipeline yet', () => {
    expect(stageOnDate(moved, '2025-06-01')).toBeNull();
  });

  it('is the stage it was received in, from the day it was received, before any move', () => {
    // The history records the first stage as a row from none to Sourced, made when it is entered.
    const late = deal(2, { moves: [move('2025-06-05', null, 'Sourced')] });
    expect(stageOnDate(late, '2025-06-03')).toEqual({ stage: 'Sourced', enteredOn: '2025-06-02' });
    expect(stageOnDate(late, '2025-06-05')).toEqual({ stage: 'Sourced', enteredOn: '2025-06-05' });
    // A history whose first row is a move between stages starts from that move's first stage.
    const advanced = deal(3, {
      stage: 'Screening',
      moves: [move('2025-06-10', 'Sourced', 'Screening')],
    });
    expect(stageOnDate(advanced, '2025-06-05')).toEqual({
      stage: 'Sourced',
      enteredOn: '2025-06-02',
    });
    // With no history at all, the deal never moved: its stage on record, since it was received.
    const quiet = deal(4, { stage: 'Screening', moves: [] });
    expect(stageOnDate(quiet, AS_OF)).toEqual({ stage: 'Screening', enteredOn: '2025-06-02' });
  });
});

describe('buildWeeklyPipeline: the pipeline section of the weekly report', () => {
  it('shows a deal that moved after the as-of date in its earlier stage, and leaves out one received after it', () => {
    const moved = deal(1, {
      stage: 'Prescreen',
      moves: [
        move('2025-06-02', null, 'Sourced'),
        move('2025-07-01', 'Sourced', 'Screening'),
        move('2025-08-20', 'Screening', 'Prescreen'),
      ],
    });
    const later = deal(2, {
      receivedDate: '2025-08-09',
      moves: [move('2025-08-09', null, 'Sourced')],
    });
    const section = pipelineOf([moved, later]);
    expect(section.opportunities.map((o) => [o.opportunityId, o.stage])).toEqual([
      [moved.opportunityId, 'Screening'],
    ]);
    const counts = Object.fromEntries(section.stages.map((s) => [s.stage, s.count]));
    expect(counts).toEqual({
      Sourced: 0,
      Screening: 1,
      Prescreen: 0,
      Diligence: 0,
      IC: 0,
      Approved: 0,
      Closing: 0,
    });
    expect(section.activityDays).toBe(7);
  });

  it('lists every live stage in pipeline order with its count, its targets by currency and how many have none', () => {
    const section = pipelineOf([
      deal(1, { targetCommitment: '25000000.00' }),
      deal(2, { targetCommitment: '10000000.50' }),
      deal(3, { targetCommitment: '5000000.00', currency: 'EUR' }),
      deal(4, { targetCommitment: null }),
      deal(5, { stage: 'IC', targetCommitment: null, moves: [] }),
    ]);
    expect(section.stages.map((s) => s.stage)).toEqual(LIVE);
    // Only recorded targets are added, never two currencies together, and nothing counts as zero.
    expect(section.stages[0]).toEqual({
      stage: 'Sourced',
      count: 4,
      totals: [
        { currency: 'EUR', total: '5000000' },
        { currency: 'USD', total: '35000000.5' },
      ],
      unrecorded: 1,
    });
    // A stage whose deals have no target has no total, and says how many have none.
    expect(section.stages[4]).toEqual({ stage: 'IC', count: 1, totals: [], unrecorded: 1 });
    expect(section.stages[1]).toEqual({ stage: 'Screening', count: 0, totals: [], unrecorded: 0 });
  });

  it('puts each live deal on one line: its names, its target as recorded, its days in stage and whether that is past the aging of the stage', () => {
    const fresh = deal(1, {
      stage: 'Screening',
      moves: [move('2025-06-02', null, 'Sourced'), move('2025-07-09', 'Sourced', 'Screening')],
    });
    const aged = deal(2, {
      stage: 'Screening',
      targetCommitment: null,
      currency: 'EUR',
      moves: [move('2025-06-02', null, 'Sourced'), move('2025-07-08', 'Sourced', 'Screening')],
    });
    const section = pipelineOf([aged, fresh]);
    expect(section.opportunities).toEqual([
      {
        opportunityId: fresh.opportunityId,
        name: 'Project 01',
        companyName: 'Company 1',
        sponsorName: 'Skerry Partners',
        sponsorId: SPONSOR,
        dealTypeLabel: 'Co-investment (equity)',
        stage: 'Screening',
        targetCommitment: '25000000.00',
        currency: 'USD',
        stageEnteredOn: '2025-07-09',
        daysInStage: 30,
        agingDays: 30,
        aging: false,
      },
      {
        opportunityId: aged.opportunityId,
        name: 'Project 02',
        companyName: 'Company 2',
        sponsorName: 'Skerry Partners',
        sponsorId: SPONSOR,
        dealTypeLabel: 'Co-investment (equity)',
        stage: 'Screening',
        // A target not recorded stays missing: the page shows the placeholder, never a zero.
        targetCommitment: null,
        currency: 'EUR',
        stageEnteredOn: '2025-07-08',
        daysInStage: 31,
        agingDays: 30,
        aging: true,
      },
    ]);
  });

  it('orders its lines by stage in pipeline order, then by name', () => {
    const section = pipelineOf([
      deal(3, { name: 'Project B', stage: 'IC', moves: [] }),
      deal(2, { name: 'Project C' }),
      deal(1, { name: 'Project A', stage: 'IC', moves: [] }),
    ]);
    expect(section.opportunities.map((o) => o.name)).toEqual([
      'Project C',
      'Project A',
      'Project B',
    ]);
  });

  it('lists the deals closed or passed in the days that end on the as-of date, with the reason of a pass', () => {
    const passedIn = deal(1, {
      stage: 'Passed',
      passReasonLabel: 'Valuation',
      moves: [move('2025-06-02', null, 'Sourced'), move('2025-08-02', 'Sourced', 'Passed')],
    });
    const passedBefore = deal(2, {
      stage: 'Passed',
      passReasonLabel: 'Valuation',
      moves: [move('2025-06-02', null, 'Sourced'), move('2025-08-01', 'Sourced', 'Passed')],
    });
    const closed = deal(3, {
      stage: 'Closed',
      moves: [move('2025-06-02', null, 'Sourced'), move('2025-08-08', 'Closing', 'Closed')],
    });
    // Passed in the window and reopened after the as-of date: passed on the day, its reason gone.
    const reopenedLater = deal(4, {
      stage: 'Screening',
      moves: [
        move('2025-06-02', null, 'Sourced'),
        move('2025-08-06', 'Sourced', 'Passed'),
        move('2025-08-11', 'Passed', 'Sourced'),
        move('2025-08-12', 'Sourced', 'Screening'),
      ],
    });
    // Passed in the window, then reopened and passed again later: the reason on record is the later one's.
    const passedAgain = deal(5, {
      stage: 'Passed',
      passReasonLabel: 'Diligence findings',
      moves: [
        move('2025-06-02', null, 'Sourced'),
        move('2025-08-07', 'Sourced', 'Passed'),
        move('2025-08-10', 'Passed', 'Sourced'),
        move('2025-08-12', 'Sourced', 'Passed'),
      ],
    });
    // Passed and reopened within the window: live on the as-of date, so a line and not a move.
    const reopened = deal(6, {
      moves: [
        move('2025-06-02', null, 'Sourced'),
        move('2025-08-04', 'Sourced', 'Passed'),
        move('2025-08-05', 'Passed', 'Sourced'),
      ],
    });
    const section = pipelineOf([
      passedIn,
      passedBefore,
      closed,
      reopenedLater,
      passedAgain,
      reopened,
    ]);
    expect(section.moves).toEqual([
      {
        opportunityId: passedIn.opportunityId,
        name: 'Project 01',
        companyName: 'Company 1',
        sponsorName: 'Skerry Partners',
        sponsorId: SPONSOR,
        fromStage: 'Sourced',
        toStage: 'Passed',
        movedOn: '2025-08-02',
        passReason: 'Valuation',
      },
      {
        opportunityId: reopenedLater.opportunityId,
        name: 'Project 04',
        companyName: 'Company 4',
        sponsorName: 'Skerry Partners',
        sponsorId: SPONSOR,
        fromStage: 'Sourced',
        toStage: 'Passed',
        movedOn: '2025-08-06',
        passReason: null,
      },
      {
        opportunityId: passedAgain.opportunityId,
        name: 'Project 05',
        companyName: 'Company 5',
        sponsorName: 'Skerry Partners',
        sponsorId: SPONSOR,
        fromStage: 'Sourced',
        toStage: 'Passed',
        movedOn: '2025-08-07',
        passReason: null,
      },
      {
        opportunityId: closed.opportunityId,
        name: 'Project 03',
        companyName: 'Company 3',
        sponsorName: 'Skerry Partners',
        sponsorId: SPONSOR,
        fromStage: 'Closing',
        toStage: 'Closed',
        movedOn: '2025-08-08',
        passReason: null,
      },
    ]);
    expect(section.opportunities.map((o) => o.opportunityId)).toEqual([reopened.opportunityId]);
    // The window is the setting's: one day is the as-of date alone.
    expect(pipelineOf([passedIn, closed], { activityDays: 1 }).moves.map((m) => m.toStage)).toEqual(
      ['Closed'],
    );
  });

  it('lists a deal brought in as passed only when it came to us in those days too', () => {
    const broughtIn = (n: number, receivedDate: string): PipelineRecord<Stage> =>
      deal(n, {
        stage: 'Passed',
        receivedDate,
        passReasonLabel: 'Other',
        moves: [move('2025-08-06', null, 'Passed')],
      });
    // Received before the window: when it was passed nobody said, so no week is told it was then.
    const section = pipelineOf([broughtIn(1, '2025-08-01'), broughtIn(2, '2025-08-04')]);
    expect(section.moves.map((m) => [m.name, m.fromStage, m.movedOn])).toEqual([
      ['Project 02', null, '2025-08-06'],
    ]);
    expect(section.opportunities).toEqual([]);
    // Where somebody said on which day, the days it lies in are told.
    const dated = { ...broughtIn(3, '2025-08-01'), decidedOn: '2025-08-06' };
    expect(pipelineOf([dated]).moves.map((m) => [m.name, m.movedOn])).toEqual([
      ['Project 03', '2025-08-06'],
    ]);
    const before = {
      ...dated,
      moves: [move('2025-07-31', null, 'Passed')],
      decidedOn: '2025-07-31',
    };
    expect(pipelineOf([{ ...before, receivedDate: '2025-07-20' }]).moves).toEqual([]);
  });

  it('names a sponsor its reader reads, by id, and none for one they may not read', () => {
    const hidden = { sponsorName: 'Not visible', sponsorId: null };
    const passed = deal(2, {
      ...hidden,
      stage: 'Passed',
      passReasonLabel: 'Valuation',
      moves: [move('2025-06-02', null, 'Sourced'), move('2025-08-04', 'Sourced', 'Passed')],
    });
    const section = pipelineOf([deal(1), deal(3, hidden), passed]);
    expect(section.opportunities.map((o) => [o.sponsorName, o.sponsorId])).toEqual([
      ['Skerry Partners', SPONSOR],
      ['Not visible', null],
    ]);
    expect(section.moves.map((m) => [m.sponsorName, m.sponsorId])).toEqual([['Not visible', null]]);
  });

  it('refuses a live stage that config gives no aging for', () => {
    const { IC: _ic, ...noIc } = AGING;
    expect(() => pipelineOf([deal(1)], { agingDays: noIc })).toThrow(
      'pipeline.stageAgingDays gives no days for IC',
    );
  });
});

describe('buildWeeklySchedule: one line per position held, under its vehicle', () => {
  const line = (investmentNumber: string, vehicleId: string, nav: string | null = '10') => ({
    vehicleId,
    investmentNumber,
    companyName: `Company ${investmentNumber}`,
    nav,
  });

  it('keeps the vehicles in the order of byVehicle and their positions by number, figures as given', () => {
    const schedule = buildWeeklySchedule(
      [
        { vehicleId: 'v2', vehicleName: 'Beach Credit Partners' },
        { vehicleId: 'v1', vehicleName: 'Beach Co-Invest Fund I' },
      ],
      [line('INV-0103', 'v1'), line('INV-0102', 'v2', null), line('INV-0101', 'v1')],
    );
    expect(schedule).toEqual([
      {
        vehicleId: 'v2',
        vehicleName: 'Beach Credit Partners',
        // A missing figure stays missing: the line is the position's own result, never a zero.
        lines: [{ investmentNumber: 'INV-0102', companyName: 'Company INV-0102', nav: null }],
      },
      {
        vehicleId: 'v1',
        vehicleName: 'Beach Co-Invest Fund I',
        lines: [
          { investmentNumber: 'INV-0101', companyName: 'Company INV-0101', nav: '10' },
          { investmentNumber: 'INV-0103', companyName: 'Company INV-0103', nav: '10' },
        ],
      },
    ]);
  });

  it('refuses a position under a vehicle it does not list, and a vehicle that holds no position', () => {
    expect(() =>
      buildWeeklySchedule([{ vehicleId: 'v1', vehicleName: 'Fund I' }], [line('INV-0101', 'v9')]),
    ).toThrow('the weekly report holds INV-0101 under a vehicle it does not list');
    expect(() =>
      buildWeeklySchedule(
        [
          { vehicleId: 'v1', vehicleName: 'Fund I' },
          { vehicleId: 'v2', vehicleName: 'Fund II' },
        ],
        [line('INV-0101', 'v1')],
      ),
    ).toThrow('the weekly report lists Fund II among its vehicles and holds no position in it');
  });
});
