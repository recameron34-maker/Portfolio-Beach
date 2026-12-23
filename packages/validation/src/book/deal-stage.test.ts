import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/* Where a deal stands, however a list of deals says it (decision 0041, D22). */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Pipeline', ['', ...lines, ''].join('\n')));

const stagesOf = (reading: BookFileReading): (string | null | undefined)[] =>
  reading.rows.map(({ values }) => values.stage);

describe('the stage of a deal', () => {
  it('is read under its heading in the words teams use, with a note beside it', () => {
    const reading = read(
      'Deal            | Sponsor               | Stage                | Date received | Comments',
      'Project Alder   | Example Harbor Partners | Sourced            | 2026-10-01    |',
      'Project Birch   | Example Harbor Partners | Initial screening  | 2026-10-01    |',
      'Project Cedar   | Example Harbor Partners | DD                 | 2026-10-01    | Site visit in May',
      'Project Damson  | Example Harbor Partners | Investment committee | 2026-10-01  |',
      'Project Elm     | Example Harbor Partners | Dead               | 2026-10-01    | Price too high',
      'Project Fir     | Example Harbor Partners | Signed, not closed | 2026-10-01    |',
      'Project Gorse   | Example Harbor Partners | Closed             | 2026-10-01    |',
    );
    expect(columnLines(sheetOf(reading)).slice(2)).toEqual([
      'C Stage: stage',
      'D Date received: receivedDate',
      'E Comments: note',
    ]);
    expect(stagesOf(reading)).toEqual([
      'deal_stage.sourced',
      'deal_stage.screening',
      'deal_stage.diligence',
      'deal_stage.ic',
      'deal_stage.passed',
      'deal_stage.closing',
      'deal_stage.closed',
    ]);
    expect(rowLines(reading)[4]).toContain('stage deal_stage.passed C6');
    expect(rowLines(reading)[4]).toContain('note Price too high E6');
  });

  it('is what a "Status" says where its words are stages, and is left out where they are not', () => {
    const stages = read(
      'Deal          | Sponsor                 | Status    | Date received',
      'Project Alder | Example Harbor Partners | Diligence | 2026-10-01',
      'Project Birch | Example Harbor Partners | Passed    | 2026-10-01',
    );
    expect(stagesOf(stages)).toEqual(['deal_stage.diligence', 'deal_stage.passed']);
    const other = read(
      'Deal          | Sponsor                 | Status | Date received',
      'Project Alder | Example Harbor Partners | Hot    | 2026-10-01',
      'Project Birch | Example Harbor Partners | Cold   | 2026-10-01',
    );
    expect(columnLines(sheetOf(other))[2]).toBe('C Status: none');
    expect(other.rows.map(({ values }) => 'stage' in values)).toEqual([false, false]);
  });

  it('asks once for a word under "Stage" that no stage goes by', () => {
    const reading = read(
      'Deal          | Sponsor                 | Stage     | Date received',
      'Project Alder | Example Harbor Partners | Diligence | 2026-10-01',
      'Project Birch | Example Harbor Partners | On hold   | 2026-10-01',
      'Project Cedar | Example Harbor Partners | On hold   | 2026-10-01',
    );
    expect(stagesOf(reading)).toEqual(['deal_stage.diligence', null, null]);
    expect(reading.sheets.flatMap(({ needs }) => needs.map(({ field }) => field))).toContain(
      'deal_stage:on hold',
    );
  });

  it('is never what comes next or how likely it is', () => {
    const reading = read(
      'Deal          | Sponsor                 | Stage | Next step | Probability | Expected close | Date received',
      'Project Alder | Example Harbor Partners | IC    | Call GP   | 60%         | 2027-01-31     | 2026-10-01',
    );
    expect(columnLines(sheetOf(reading)).slice(2, 6)).toEqual([
      'C Stage: stage',
      'D Next step: nextStep',
      'E Probability: none',
      'F Expected close: expectedClose',
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'the pipeline keeps the stage a deal is at, not how likely it is',
    );
  });
});
