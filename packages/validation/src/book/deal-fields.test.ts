import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
} from './fixtures.js';
import { entryByHeadings, entryHeading } from './entry-workbook.js';
import { SENT_SHEETS } from './entry-workbook.sent.js';
import { BOOK_KIND_SPECS, bookFieldsOf } from './kinds.js';
import type { BookFileReading } from './reading.js';

/* What a deal and a fund say beyond who and what they are (decision 0041, D33). */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Pipeline', ['', ...lines, ''].join('\n')));

const columnsOf = (reading: BookFileReading): string[] => columnLines(sheetOf(reading));

describe('the fields of a deal', () => {
  it('reads what comes next and when, in the words teams use', () => {
    const reading = read(
      'Deal          | Sponsor                 | Date received | Status / next step | Bid deadline | Exp. close | Deal captain | On hold until',
      'Project Alder | Example Harbor Partners | 2026-10-01    | Call the sponsor   | 2026-10-20   | 2027-01-31 | Jordan Vale  | 2026-11-02',
    );
    expect(columnsOf(reading).slice(2)).toEqual([
      'C Date received: receivedDate',
      'D Status / next step: nextStep',
      'E Bid deadline: answerBy',
      'F Exp. close: expectedClose',
      'G Deal captain: owner',
      'H On hold until: parkedUntil',
    ]);
    expect(reading.rows[0]?.values).toMatchObject({
      nextStep: 'Call the sponsor',
      answerBy: '2026-10-20',
      expectedClose: '2027-01-31',
      owner: 'Jordan Vale',
      parkedUntil: '2026-11-02',
    });
  });

  it('takes a month, a quarter or a year for a day that is only expected, and for no other', () => {
    const reading = read(
      'Deal          | Sponsor                 | Date received | Expected close | Answer by',
      'Project Alder | Example Harbor Partners | 2026-10-01    | Q1 2027        | 2026-10-20',
      'Project Birch | Example Harbor Partners | 2026-10-02    | Mar-27         | Oct 2026',
      'Project Cedar | Example Harbor Partners | 2026-10-03    | 2027           | 2026-10-30',
    );
    expect(reading.rows.map(({ values }) => [values.expectedClose, values.answerBy])).toEqual([
      ['2027-03-31', '2026-10-20'],
      ['2027-03-31', null],
      ['2027-12-31', '2026-10-30'],
    ]);
    expect(JSON.stringify(reading)).toContain('"Q1 2027\\" is read as its last day, Mar 31, 2027.');
    expect(reading.rows[1]?.findings.map(({ code }) => code)).toEqual(['no_day']);
  });

  it('reads the terms offered, each as the share or the amount it is', () => {
    const reading = read(
      'Deal          | Sponsor                 | Date received | Strategy | Round size | Offered to us | Mgmt fee | Carry | Our share of costs | Terms per',
      'Project Alder | Example Harbor Partners | 2026-10-01    | Growth   | 250,000,000 | 20,000,000   | 1.0%     | 10%   | 8%                 | Letter of Oct 1',
    );
    expect(columnsOf(reading).slice(3)).toEqual([
      'D Strategy: strategy',
      'E Round size: roundSize',
      'F Offered to us: offeredAmount',
      'G Mgmt fee: offeredFee',
      'H Carry: offeredCarry',
      'I Our share of costs: offeredCostShare',
      'J Terms per: termsFrom',
    ]);
    expect(reading.rows[0]?.values).toMatchObject({
      strategy: 'strategy.growth',
      roundSize: '250000000.00',
      offeredAmount: '20000000.00',
      offeredFee: '0.01',
      offeredCarry: '0.1',
      offeredCostShare: '0.08',
      termsFrom: 'Letter of Oct 1',
    });
  });

  it('reads how a finished deal ended, when and why', () => {
    const reading = read(
      'Deal          | Sponsor                 | Date received | Outcome  | Decision date | Reason passed | Asked for  | Amount received',
      'Project Alder | Example Harbor Partners | 2025-03-03    | Taken    | 2025-03-20    |               | 20,000,000 | 12,500,000',
      'Project Birch | Example Harbor Partners | 2025-04-01    | Declined | 2025-04-08    | Valuation     | 10,000,000 |',
    );
    expect(columnsOf(reading).slice(3)).toEqual([
      'D Outcome: outcome',
      'E Decision date: decidedOn',
      'F Reason passed: passReason',
      'G Asked for: askedAmount',
      'H Amount received: receivedAmount',
    ]);
    expect(reading.rows.map(({ values }) => [values.outcome, values.passReason])).toEqual([
      ['deal_outcome.taken', null],
      ['deal_outcome.passed', 'pass_reason.valuation'],
    ]);
  });

  it('reads why a deal was passed by its cells: reasons of the list, or sentences that are its note', () => {
    const [heading, alder, birch] = [
      'Deal          | Sponsor                 | Date received | Outcome | Why passed',
      'Project Alder | Example Harbor Partners | 2025-03-03    | Passed  |',
      'Project Birch | Example Harbor Partners | 2025-04-01    | Passed  |',
    ];
    const why = (one: string, other: string): BookFileReading =>
      read(heading, `${alder} ${one}`, `${birch} ${other}`);
    const listed = why('Valuation', 'Timing');
    expect(columnsOf(listed)[4]).toBe('E Why passed: passReason');
    expect(listed.rows.map(({ values }) => values.passReason)).toEqual([
      'pass_reason.valuation',
      'pass_reason.timing',
    ]);
    const said = why('They wanted 14 times earnings', 'One customer is half of the sales');
    expect(columnsOf(said)[4]).toBe('E Why passed: note');
    expect(said.rows.map(({ values }) => [values.note, values.passReason])).toEqual([
      ['They wanted 14 times earnings', undefined],
      ['One customer is half of the sales', undefined],
    ]);
  });

  it('reads a column as a term only where its cells can be one, and says what it leaves out', () => {
    const reading = read(
      'Deal          | Sponsor                 | Date received | Fee     | Carry     | Round    | Term sheet | Offered | LOI  | Document   | Terms',
      'Project Alder | Example Harbor Partners | 2026-10-01    | 250,000 | 1,000,000 | Series B | 2026-10-12 | yes     | sent | Board pack | 1% and 10%',
      'Project Birch | Example Harbor Partners | 2026-10-02    | 100,000 | 500,000   | Series C | 2026-10-19 | no      |      | Loan terms | 2% and 20%',
    );
    expect(columnsOf(reading).slice(3)).toEqual([
      'D Fee: none',
      'E Carry: none',
      'F Round: none',
      'G Term sheet: none',
      'H Offered: none',
      'I LOI: none',
      'J Document: none',
      'K Terms: none',
    ]);
    const amounts = 'it gives amounts, and the record keeps a share here';
    const none = 'a deal has no place for it';
    const unknown =
      'nothing this portal keeps of a deal goes by that name. Choose what it is if it belongs on record';
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning D1: Column D, "Fee", is not read: ${amounts}. It holds 2 cells.`,
      `warning E1: Column E, "Carry", is not read: ${amounts}. It holds 2 cells.`,
      'note F1: Column F, "Round", is not read: its cells are not what a deal keeps as size of the round.',
      `warning G1: Column G, "Term sheet", is not read: ${unknown}. It holds 2 cells.`,
      'note H1: Column H, "Offered", is not read: its cells say yes or no, and not how much.',
      `warning I1: Column I, "LOI", is not read: ${unknown}. It holds 1 cell.`,
      `warning J1: Column J, "Document", is not read: ${none}. It holds 2 cells.`,
      `warning K1: Column K, "Terms", is not read: ${unknown}. It holds 2 cells.`,
    ]);
  });

  it('takes a fee below one for a part of a hundred beside a larger one, and asks about it alone', () => {
    const fees = (...numbers: string[]): BookFileReading =>
      read(
        'Deal | Sponsor | Date received | Mgmt fee | Our share of costs',
        ...numbers.map(
          (one, i) => `Project Alder ${i + 1} | Example Harbor Partners | 2026-10-01 | ${one} | 50`,
        ),
      );
    const mixed = fees('2', '0.75', '0.5');
    expect(mixed.rows.map(({ values }) => values.offeredFee)).toEqual(['0.02', '0.0075', '0.005']);
    const alone = fees('0.75', '0.5');
    expect(alone.rows.map(({ values }) => values.offeredFee)).toEqual([null, null]);
    expect(sheetOf(alone).needs.map(({ field }) => field)).toEqual(['percentStyle']);
  });

  it('tells a bid from the day of one, and the day of a decision from the decision', () => {
    const bids = read(
      'Deal          | Sponsor                 | Date received | Bid        | Bid date   | Decision',
      'Project Alder | Example Harbor Partners | 2026-10-01    | 12,000,000 | 2026-10-20 | Passed',
      'Project Birch | Example Harbor Partners | 2026-10-02    | 9,000,000  | 2026-10-21 | Taken',
    );
    expect(columnsOf(bids).slice(3)).toEqual([
      'D Bid: none',
      'E Bid date: answerBy',
      'F Decision: outcome',
    ]);
    const decided = read(
      'Deal          | Sponsor                 | Date received | Decision   | Closed',
      'Project Alder | Example Harbor Partners | 2026-10-01    | 2026-10-20 | 2026-12-15',
      'Project Birch | Example Harbor Partners | 2026-10-02    | 2026-10-21 | 2026-12-16',
    );
    // A deal that closed on a day is not expected to close on it.
    expect(columnsOf(decided).slice(3)).toEqual(['D Decision: decidedOn', 'E Closed: none']);
    expect(saidLines(sheetOf(decided))[0]).toBe(
      'note D1: Column D, "Decision", is read as the decision date. Check that this is right.',
    );
  });

  it('never takes a deal a committee approved for one that is done', () => {
    // Its stage says so, and an approval is given here: the row is stopped with what to do.
    const decisions = read(
      'Deal          | Sponsor                 | Date received | IC decision | IC date',
      'Project Alder | Example Harbor Partners | 2026-10-01    | Approved    | 2026-11-02',
      'Project Birch | Example Harbor Partners | 2026-10-02    | Declined    | 2026-11-02',
    );
    expect(columnsOf(decisions).slice(3)).toEqual(['D IC decision: stage', 'E IC date: decidedOn']);
    expect(decisions.rows.map(({ values }) => [values.stage, values.outcome ?? null])).toEqual([
      ['deal_stage.approved', null],
      ['deal_stage.passed', null],
    ]);
    // Beside the stage it is what became of the deal, and "Approved", "Yes" and "No" do not say that.
    for (const word of ['Approved', 'Yes', 'No', 'Accepted']) {
      const reading = read(
        'Deal          | Sponsor                 | Date received | Stage     | Outcome',
        `Project Alder | Example Harbor Partners | 2026-10-01    | IC        | ${word}`,
        'Project Birch | Example Harbor Partners | 2026-10-02    | Diligence |',
      );
      expect(columnsOf(reading)[4], word).toBe('E Outcome: outcome');
      expect(reading.rows[0]?.values.outcome, word).toBeNull();
      expect(sheetOf(reading).needs, word).toEqual([
        expect.objectContaining({ label: `Outcome "${word}"` }),
      ]);
    }
  });

  it('leaves out whether a deal is closed or invested, for "No" is no pass', () => {
    const reading = read(
      'Deal          | Sponsor                 | Date received | Stage     | Closed | Invested',
      'Project Alder | Example Harbor Partners | 2026-10-01    | IC        | No     | No',
      'Project Birch | Example Harbor Partners | 2026-10-02    | Diligence | No     | No',
    );
    expect(columnsOf(reading).slice(4)).toEqual(['E Closed: none', 'F Invested: none']);
    expect(reading.rows.map(({ values }) => values.stage)).toEqual([
      'deal_stage.ic',
      'deal_stage.diligence',
    ]);
    expect(reading.rows.every(({ values }) => (values.outcome ?? null) === null)).toBe(true);
  });

  it('takes our ask for what we would commit, and for what we asked once the deals are over', () => {
    const open = read(
      'Deal          | Sponsor                 | Date received | Our ask ($m) | Stage',
      'Project Alder | Example Harbor Partners | 2026-10-01    | 20           | IC',
      'Project Birch | Example Harbor Partners | 2026-10-02    | 25           | Diligence',
    );
    expect(columnsOf(open)[3]).toBe('D Our ask ($m): targetCommitment');
    const over = read(
      'Deal          | Sponsor                 | Date received | Our ask ($m) | Allocated ($m) | Outcome',
      'Project Alder | Example Harbor Partners | 2026-10-01    | 20           | 15             | Taken',
      'Project Birch | Example Harbor Partners | 2026-10-02    | 25           |                | Passed',
    );
    expect(columnsOf(over).slice(3)).toEqual([
      'D Our ask ($m): askedAmount',
      'E Allocated ($m): receivedAmount',
      'F Outcome: outcome',
    ]);
  });

  it('keeps the words that are nothing of a deal out, with the reason', () => {
    const reading = read(
      'Deal          | Sponsor                 | Probability | Deal size   | Date received',
      'Project Alder | Example Harbor Partners | 60%         | 500,000,000 | 2026-10-01',
    );
    expect(columnsOf(reading).slice(2, 4)).toEqual(['C Probability: none', 'D Deal size: none']);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain('the size of the whole deal');
  });
});

describe('the fields of a fund', () => {
  it('reads when its manager comes back, how much is invested and what was wanted', () => {
    const reading = readSheets(
      drawnSheet(
        'Funds',
        [
          '',
          'Fund                       | Sponsor                 | Next raise | % invested | Invested as of | Who decided       | What they wanted to see',
          'Example Harbor Partners IV | Example Harbor Partners | 2027-06-30 | 72%        | 2026-09-30     | Jordan and Casey  | Two exits before the next fund',
          '',
        ].join('\n'),
      ),
    );
    expect(columnsOf(reading).slice(2)).toEqual([
      'C Next raise: nextRaise',
      'D % invested: investedShare',
      'E Invested as of: investedAsOf',
      'F Who decided: decidedBy',
      'G What they wanted to see: wantedToSee',
    ]);
    expect(rowLines(reading)[0]).toContain('investedShare 0.72');
  });
});

describe('a fund and what is invested of it', () => {
  const funds = (heading: string, one: string, other: string): BookFileReading =>
    readSheets(
      drawnSheet(
        'Funds',
        [
          '',
          `Fund                       | Sponsor                 | Vintage | ${heading}`,
          `Example Harbor Partners IV | Example Harbor Partners | 2021    | ${one}`,
          `Example Harbor Partners V  | Example Harbor Partners | 2024    | ${other}`,
          '',
        ].join('\n'),
      ),
    );

  it('takes a share for one, and never an amount', () => {
    for (const heading of ['Invested', 'Deployed']) {
      const shares = funds(heading, '72%', '15%');
      expect(columnsOf(shares)[3], heading).toBe(`D ${heading}: investedShare`);
      const amounts = funds(heading, '450,000,000', '90,000,000');
      expect(columnsOf(amounts)[3], heading).toBe(`D ${heading}: none`);
      expect(saidLines(sheetOf(amounts))).toContain(
        `warning D1: Column D, "${heading}", is not read: it gives amounts, and the record keeps a share here. It holds 2 cells.`,
      );
    }
  });

  it('keeps more than all of a fund, which invests again what comes back, and never twice of it', () => {
    const reading = funds('% invested', '112%', '450%');
    expect(reading.rows.map(({ values }) => values.investedShare)).toEqual(['1.12', null]);
    expect(saidLines(reading.rows[1] ?? { findings: [] })).toEqual([
      'warning D3: "450%" is not a share between 0% and 200%. Put it right in the file, or leave the column out.',
    ]);
  });

  it('takes the next fund for a day, and never for a name', () => {
    expect(columnsOf(funds('Next fund', 'Q2 2027', '2028'))[3]).toBe('D Next fund: nextRaise');
    const names = funds('Next fund', 'Example Harbor Partners V', 'Example Harbor Partners VI');
    expect(columnsOf(names)[3]).toBe('D Next fund: none');
    expect(names.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });
});

describe('the register of restricted names', () => {
  const register = (...lines: string[]): BookFileReading =>
    readSheets(drawnSheet('Restricted list', ['', ...lines, ''].join('\n')));

  it('reads the list a team keeps: who, why, and from when to when', () => {
    const reading = register(
      'Company             | Reason for restriction    | Restricted since | Lifted on',
      'Trial Harbour Mills | We hold its bonds         | 2026-02-01       |',
      'Trial Fern Foods    | A director sits with us   | 2025-06-01       | 2026-06-30',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'restricted_name' });
    expect(columnsOf(reading)).toEqual([
      'A Company: name',
      'B Reason for restriction: reason',
      'C Restricted since: startsOn',
      'D Lifted on: endsOn',
    ]);
    expect(reading.rows.map(({ values }) => values)).toEqual([
      {
        name: 'Trial Harbour Mills',
        reason: 'We hold its bonds',
        startsOn: '2026-02-01',
        endsOn: null,
      },
      {
        name: 'Trial Fern Foods',
        reason: 'A director sits with us',
        startsOn: '2025-06-01',
        endsOn: '2026-06-30',
      },
    ]);
  });

  it('knows its own sheet of the workbook by the name of the sheet', () => {
    const { plural } = BOOK_KIND_SPECS.restricted_name;
    const reading = readSheets(
      gridOf(plural, [
        ['A line on what goes in it.'],
        ['Name', 'Reason', 'From', 'To'],
        ['Trial Harbour Mills', 'We hold its bonds', '', ''],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'restricted_name', confidence: 'sure' });
    expect(reading.rows[0]?.values.name).toBe('Trial Harbour Mills');
  });

  it('is not told by those headings alone, which a list of who is away has too', () => {
    const away = [
      ['Name', 'Reason', 'From', 'To'],
      ['Sam Example', 'Holiday', '2026-12-21', '2027-01-04'],
      ['Alex Example', 'Training', '2026-11-09', '2026-11-13'],
    ];
    for (const name of ['Away', 'Sheet1']) {
      const reading = readSheets(gridOf(name, away));
      expect(sheetOf(reading), name).toMatchObject({ use: false });
      expect(reading.rows, name).toEqual([]);
    }
  });

  it('asks for the reason of a name that comes without one', () => {
    const reading = register(
      'Restricted name     | Reason            | From',
      'Trial Harbour Mills | We hold its bonds | 2026-02-01',
      'Trial Fern Foods    |                   | 2026-03-01',
    );
    expect(reading.rows[1]?.findings).toEqual([
      expect.objectContaining({ field: 'reason', severity: 'error' }),
    ]);
  });
});

describe('the workbook given out', () => {
  /** What a sheet of the portal's own holds when it is saved as a text file: its headings, and a row. */
  const sheetWith = (headings: readonly string[]): ReturnType<typeof entryByHeadings> =>
    entryByHeadings(gridOf('Sheet1', [headings, headings.map(() => '')]));

  it('knows its Deals and Sponsor funds sheets by their headings, of today and of the first one given out', () => {
    for (const kind of ['deal', 'fund'] as const) {
      const { plural } = BOOK_KIND_SPECS[kind];
      const today = bookFieldsOf(kind).map((field) => entryHeading(kind, field));
      expect(sheetWith(today)?.name, plural).toBe(plural);
      const sent = SENT_SHEETS.find(({ name }) => name === plural);
      expect(sheetWith(sent?.headings ?? [])?.name, `${plural} as it was sent`).toBe(plural);
    }
  });

  it('puts what was added to a sheet at its end, so nobody finds a column moved', () => {
    const headings = (kind: 'deal' | 'fund'): string[] =>
      bookFieldsOf(kind).map((field) => entryHeading(kind, field));
    expect(headings('deal').slice(0, 11)).toEqual([
      'Deal name',
      'Company',
      'Sponsor',
      'Sponsor fund',
      'Deal type',
      'Sector',
      'Geography',
      'Date received',
      'Target commitment',
      'Currency',
      'Source',
    ]);
    expect(headings('deal').slice(11)).toEqual([
      'Stage',
      'Note',
      'Answer by',
      'Expected close',
      'Next step',
      'Deal lead',
      'Parked until',
      'Strategy',
      'Size of the round',
      'Offered to us',
      'Fee offered',
      'Carry offered',
      'Our share of costs',
      'Terms from',
      'Fund before it',
      'Outcome',
      'Decision date',
      'Pass reason',
      'Amount asked for',
      'Amount received',
    ]);
    expect(headings('fund').slice(8)).toEqual([
      'Management fee',
      'Carried interest',
      'Preferred return',
      'Investment period end',
      'Term end',
      'Expected to raise next',
      'Share invested',
      'Invested as of',
      'Who decided last time',
      'What they wanted to see',
    ]);
  });
});
