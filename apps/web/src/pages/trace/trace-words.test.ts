import { describe, expect, it } from 'vitest';
import type { TracedFigure, TraceLine } from '@pb/contracts';
import { TRACED_FIGURES } from '@pb/contracts';
import { MISSING } from '../../lib/format.js';
import { AS_OF, investmentFixture, openPooledFixture, pooledFixture } from '../../test/fixtures.js';
import {
  BACK,
  CALL,
  MARK,
  ofPool,
  ofPosition,
  REC,
  traceFixture,
  tracedPosition,
} from './test-support.js';
import {
  amountsOf,
  figureShown,
  howWorkedOut,
  inFull,
  lineName,
  lineNote,
  linesTitle,
  nothingIn,
  ofTheSale,
  recordLines,
  saysWhere,
  traceFile,
  whyOpen,
} from './trace-words.js';
import type { LineOf, RecordLine } from './trace-words.js';

const STATED: LineOf<'stated'> = {
  kind: 'stated',
  amount: '4000000',
  on: '2025-03-31',
  id: REC.said,
  by: 'schedule',
  atCost: false,
  source: 'Holdings.xlsx, row 3 of Holdings',
};

describe('the words of a trace', () => {
  it('says of each figure how it is worked out', () => {
    for (const figure of TRACED_FIGURES) expect(howWorkedOut(figure)).toMatch(/^[A-Z(].+\.$/);
  });

  it('writes the amounts of one list alike: to the cent as soon as one has cents', () => {
    expect(inFull(['6900000.00', '-2200000'])('6900000.00')).toBe('$6,900,000');
    expect(inFull(['6900000.00', '-2200000.4'])('6900000.00')).toBe('$6,900,000.00');
    expect(inFull([null])(null)).toBe(MISSING);
    // A multiple is no amount, so it does not decide how they are written.
    const multiple = traceFixture('grossMoic', '4.2898550725', [
      { kind: 'figure', figure: 'invested', amount: '6900000' },
    ]);
    expect(amountsOf(multiple)).toEqual(['6900000']);
  });

  it('shows an amount in full, and a multiple and a return as every page does', () => {
    expect(figureShown(traceFixture('nav', '27400000', [MARK]))).toBe('$27,400,000');
    expect(figureShown(traceFixture('grossMoic', '4.2898550725', []))).toBe('4.29x');
    expect(figureShown(traceFixture('grossIrr', '0.25', [CALL]))).toBe('25.0%');
    expect(
      figureShown(
        traceFixture('grossIrr', null, [CALL], {
          of: ofPosition({ grossIrr: null, irrFlag: 'undated_flows' }),
        }),
      ),
    ).toBe(MISSING);
  });

  it('says why a figure is open as the page of the figure does', () => {
    const open = ofPosition({
      nav: null,
      navDate: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'no_valuation',
    });
    expect(whyOpen(traceFixture('nav', null, [], { of: open }))).toBe('No Locked valuation');
    expect(whyOpen(traceFixture('grossMoic', null, [], { of: open }))).toBe('No Locked valuation');
    expect(whyOpen(traceFixture('invested', '6900000', [CALL], { of: open }))).toBeUndefined();
    const pool = ofPool('vehicle', openPooledFixture());
    for (const figure of ['invested', 'grossMoic', 'tvpi', 'dpi', 'rvpi', 'grossIrr'] as const)
      expect(whyOpen(traceFixture(figure, null, [], { of: pool }))).toMatch(/[a-z]/);
  });

  it('names each line, with whoever states a total', () => {
    const named = (line: RecordLine, figure: TracedFigure = 'invested'): string =>
      lineName(line, figure);
    expect(named(CALL)).toBe('Contribution');
    expect(named(STATED)).toBe('Paid in to date, as the holdings schedule states it');
    expect(named({ ...STATED, atCost: true })).toBe('Cost, as the holdings schedule states it');
    expect(named({ ...STATED, by: 'capital_account' }, 'distributions')).toBe(
      'Received to date, as the capital account statement states it',
    );
    expect(named(MARK, 'nav')).toBe('Locked value');
    const { id, source } = STATED;
    expect(
      named(
        {
          kind: 'moved',
          amount: '-1',
          on: AS_OF,
          side: 'received',
          id,
          by: 'capital_account',
          source,
        },
        'nav',
      ),
    ).toBe('Received since, as the capital account statement states it');
    expect(named({ kind: 'floor', amount: '5', on: AS_OF }, 'nav')).toMatch(/^Up to zero/);
  });

  it('says the day of a value where a return counts it on a later one', () => {
    expect(lineNote(MARK)).toBeNull();
    expect(lineNote({ ...MARK, on: '2025-07-02' })).toBe('Of Jun 30, 2025');
  });

  it('knows which lines name where they came from', () => {
    expect([CALL, BACK, MARK].map((line) => saysWhere(line))).toEqual([true, true, true]);
    expect(saysWhere({ ...BACK, notice: null })).toBe(false);
    expect(saysWhere({ kind: 'floor', amount: '5', on: AS_OF })).toBe(true);
  });

  it('counts the positions that have nothing in it, in the figure’s own words', () => {
    const line: TraceLine = { kind: 'position', amount: '1', position: tracedPosition() };
    const of = ofPool('vehicle');
    expect(nothingIn(traceFixture('distributions', '1', [line], { of, withNothing: 2 }))).toBe(
      '2 other positions: nothing was received from them.',
    );
    expect(nothingIn(traceFixture('nav', '0', [], { of, withNothing: 1 }))).toBe(
      '1 position: nothing is left in it.',
    );
    expect(nothingIn(traceFixture('nav', '1', [line], { of }))).toBeNull();
  });

  it('says of an open figure that the lines are what is on record, not what it is made of', () => {
    expect(linesTitle(traceFixture('invested', '6900000', [CALL]))).toBe(
      'What Invested is made of',
    );
    expect(linesTitle(traceFixture('invested', null, [CALL]))).toBe('What is on record for it');
    expect(linesTitle(traceFixture('nav', '1', [], { of: ofPool('vehicle') }))).toBe(
      'What each position has in it',
    );
  });

  it('says beside the value of a sold position what is still owed, and beside no other figure', () => {
    const sold = ofPosition({
      isActive: false,
      exitDate: '2025-06-16',
      nav: '1400000',
      navDate: AS_OF,
    });
    expect(ofTheSale(traceFixture('nav', '1400000', [MARK], { of: sold }))).toMatch(/owed/i);
    expect(ofTheSale(traceFixture('invested', '6900000', [CALL], { of: sold }))).toBeNull();
    expect(ofTheSale(traceFixture('nav', '27400000', [MARK]))).toBeNull();
  });
});

describe('a trace as a file', () => {
  it('holds each payment and value with its day and where it came from', async () => {
    const file = traceFile(traceFixture('nav', '25200000', [MARK, BACK]));
    expect(file).toMatchObject({ list: 'deal.figure', title: 'Parts of NAV', asOf: AS_OF });
    const { columns, lines } = await file.read();
    expect(columns).toEqual([
      ['What', 'text'],
      ['Day', 'day'],
      ['Amount', 'money'],
      ['Where from', 'text'],
    ]);
    expect(lines.map((line) => line.map(({ value }) => value))).toEqual([
      ['Locked value', AS_OF, '27400000', 'Meridian Q2 2025.pdf, page 7'],
      ['Distribution', '2025-07-02', '-2200000', null],
    ]);
  });

  it('holds every position of a pool, however many the panel shows', async () => {
    const parts: TraceLine[] = Array.from({ length: 60 }, (_, i) => ({
      kind: 'position',
      amount: String(60 - i),
      position: tracedPosition({ investmentNumber: `INV-${i}`, isActive: i > 0 }),
    }));
    const file = traceFile(traceFixture('nav', '1830', parts, { of: ofPool('portfolio') }));
    expect(file.list).toBe('portfolio.figure');
    const { lines } = await file.read();
    expect(lines).toHaveLength(60);
    expect(lines[0]!.map(({ value }) => value)).toEqual([
      'INV-0',
      'Meridian Data Partners',
      'Beach Co-Invest Fund I',
      'Realized',
      '60',
    ]);
  });

  it('holds what each position puts into a return, and the figures of a multiple', async () => {
    const of = ofPool('vehicle', pooledFixture());
    const back: TraceLine = {
      kind: 'return',
      position: tracedPosition(),
      payments: 2,
      paid: '6900000',
      received: '2200000',
      end: { amount: '27400000', on: AS_OF },
      grossIrr: '0.4',
      irrFlag: 'short_period',
    };
    const returns = await traceFile(traceFixture('grossIrr', '0.053', [back], { of })).read();
    // A return that means nothing is told as the pages tell it, not as the rate that came out.
    expect(returns.lines[0]!.map(({ value }) => value).slice(4)).toEqual([
      '2',
      '6900000',
      '2200000',
      '27400000',
      AS_OF,
      'NM',
    ]);
    const sums = await traceFile(
      traceFixture(
        'dpi',
        '0.3',
        [
          { kind: 'figure', figure: 'distributions', amount: '2200000' },
          { kind: 'figure', figure: 'invested', amount: null },
        ],
        { of },
      ),
    ).read();
    expect(sums.lines.map((line) => line.map(({ value }) => value))).toEqual([
      ['Distributions', '2200000'],
      ['Invested', null],
    ]);
  });
});

describe('the lines of a position', () => {
  it('leaves out what a pool or a multiple is made of', () => {
    const of = ofPosition();
    expect(
      recordLines(
        traceFixture('nav', '1', [CALL, { kind: 'figure', figure: 'nav', amount: '1' }], { of }),
      ),
    ).toEqual([CALL]);
    expect(investmentFixture().id).toBe(tracedPosition().id);
  });
});
