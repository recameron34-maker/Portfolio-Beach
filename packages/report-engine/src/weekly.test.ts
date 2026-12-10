import { describe, expect, it } from 'vitest';
import { rankMovers } from './qa.js';
import {
  WEEKLY_CONTENT_VERSION,
  buildWeeklyIssueContent,
  parseWeeklyNotes,
  parseWeeklyWords,
  positionsHeld,
  weeklyReportOf,
} from './weekly.js';
import type { WeeklyPosition, WeeklyReportSource } from './weekly.js';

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

interface Report extends WeeklyReportSource {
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
  footnotes: ['Figures are gross, before fees and carry.'],
  ...over,
});

const NOTES = { classification: 'Highly Confidential: internal report of the investment team.' };
const WORDS = { irrNotMeaningful: 'NM' };
const build = <R extends WeeklyReportSource>(source: R) =>
  buildWeeklyIssueContent(source, { notes: NOTES, words: WORDS });

describe('the content of a weekly issue', () => {
  it('is the report as its issuer reads it: every field, with its positions as the lines', () => {
    const source = report();
    const content = build(source);
    expect(content.contentVersion).toBe(WEEKLY_CONTENT_VERSION);
    expect(content.lines).toEqual(source.positions);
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
        build(report({ positions: [], movers: [], staleValuations: [], capitalActivity: [] })),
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

describe('parseWeeklyNotes: reporting.weeklyNotes of config/definitions.json', () => {
  it('reads a sentence for every code, and passes over the comment of the block', () => {
    expect(parseWeeklyNotes({ _note: 'What the code is for.', ...NOTES })).toEqual(NOTES);
  });

  it('refuses a missing block, a missing or empty sentence, a code it does not know and a placeholder', () => {
    expect(() => parseWeeklyNotes(undefined)).toThrow('reporting.weeklyNotes');
    expect(() => parseWeeklyNotes({})).toThrow('reporting.weeklyNotes.classification');
    expect(() => parseWeeklyNotes({ classification: '  ' })).toThrow(
      'reporting.weeklyNotes.classification',
    );
    expect(() => parseWeeklyNotes({ ...NOTES, basis_gross: 'Gross of fees.' })).toThrow(
      'reporting.weeklyNotes.basis_gross',
    );
    expect(() => parseWeeklyNotes({ classification: 'Prepared for {name}.' })).toThrow(
      'reporting.weeklyNotes.classification',
    );
  });
});
