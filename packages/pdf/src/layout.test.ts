import { describe, expect, it } from 'vitest';
import type { TextRun } from './content.js';
import { BASELINE_TOLERANCE, buildLines, groupRuns } from './layout.js';

const run = (x: number, y: number, text: string, over: Partial<TextRun> = {}): TextRun => ({
  x,
  y,
  width: text.length * 6,
  size: 12,
  font: 'Helvetica',
  text,
  ...over,
});

describe('buildLines', () => {
  it('groups runs by baseline within the tolerance and orders lines top to bottom', () => {
    const lines = buildLines([
      run(72, 700, 'Bottom', { y: 600 }),
      run(72, 700, 'Top'),
      run(200, 701.5, 'line'),
      run(72, 650, 'Middle'),
    ]);
    expect(lines).toEqual([
      { y: 700, text: 'Top line' },
      { y: 650, text: 'Middle' },
      { y: 600, text: 'Bottom' },
    ]);
  });

  it('starts a new line when the baseline differs by more than the tolerance', () => {
    const lines = buildLines([
      run(72, 700, 'a'),
      run(100, 700 - BASELINE_TOLERANCE, 'b'),
      run(72, 700 - BASELINE_TOLERANCE - 0.01, 'c'),
    ]);
    expect(lines.map((l) => l.text)).toEqual(['a b', 'c']);
  });

  it('orders the runs of a line left to right whatever their drawing order', () => {
    const lines = buildLines([run(200, 700, 'world'), run(72, 700, 'hello')]);
    expect(lines).toEqual([{ y: 700, text: 'hello world' }]);
  });

  it('inserts a space only when the gap exceeds a fifth of the font size', () => {
    const touching = buildLines([run(72, 700, 'ab'), run(84, 700, 'cd')]);
    expect(touching[0]?.text).toBe('abcd');
    const kerned = buildLines([run(72, 700, 'ab'), run(86.39999, 700, 'cd')]);
    expect(kerned[0]?.text).toBe('abcd');
    // Most fonts draw a space as wide as a quarter of their size, and some printers only move by it.
    const quarter = buildLines([run(72, 700, 'ab'), run(87, 700, 'cd')]);
    expect(quarter[0]?.text).toBe('ab cd');
    const spaced = buildLines([run(72, 700, 'ab'), run(100, 700, 'cd')]);
    expect(spaced[0]?.text).toBe('ab cd');
    const bigger = buildLines([run(72, 700, 'ab'), run(90, 700, 'cd', { size: 60 })]);
    expect(bigger[0]?.text).toBe('abcd');
  });

  it('does not double a space the text already carries', () => {
    expect(buildLines([run(72, 700, 'ab '), run(100, 700, 'cd')])[0]?.text).toBe('ab cd');
    expect(buildLines([run(72, 700, 'ab'), run(100, 700, ' cd')])[0]?.text).toBe('ab cd');
  });

  it('keeps undecodable runs in place without text and without a stray space', () => {
    const lines = buildLines([
      run(72, 700, 'ab'),
      run(84, 700, '', { undecodable: true, width: 30 }),
      run(114, 700, 'cd'),
    ]);
    expect(lines).toEqual([{ y: 700, text: 'abcd' }]);
    const only = buildLines([run(72, 700, '', { undecodable: true })]);
    expect(only).toEqual([{ y: 700, text: '' }]);
    const leading = buildLines([
      run(72, 700, '', { undecodable: true, width: 0 }),
      run(120, 700, 'cd'),
    ]);
    expect(leading[0]?.text).toBe('cd');
  });

  it('returns no lines for no runs', () => {
    expect(buildLines([])).toEqual([]);
  });
});

describe('groupRuns', () => {
  it('answers the runs of each line, line for line with buildLines, each left to right', () => {
    const runs = [
      run(72, 650, 'Middle'),
      run(200, 701.5, 'line'),
      run(72, 700, 'Top'),
      run(300, 650, '12.40'),
    ];
    const groups = groupRuns(runs);
    expect(groups.map((g) => g.map((r) => r.text))).toEqual([
      ['Top', 'line'],
      ['Middle', '12.40'],
    ]);
    expect(groups).toHaveLength(buildLines(runs).length);
    expect(buildLines(runs).map((l) => l.text)).toEqual(['Top line', 'Middle 12.40']);
  });

  it('sets the lines of text that is turned after the others, each in the order it is read', () => {
    const up = (x: number, y: number, text: string): TextRun => run(x, y, text, { turn: 90 });
    const runs = [
      up(40, 160, 'Trial'),
      up(40, 100, 'Cedar'),
      up(20, 100, 'First'),
      run(20, 100, 'across'),
      run(40, 40, 'upside', { turn: 180 }),
      run(-10, 40, 'down', { turn: 180 }),
    ];
    expect(groupRuns(runs).map((group) => group.map((each) => each.text))).toEqual([
      ['across'],
      ['First'],
      ['Cedar', 'Trial'],
      ['upside', 'down'],
    ]);
    expect(buildLines(runs).map(({ text }) => text)).toEqual([
      'across',
      'First',
      'Cedar Trial',
      'upside down',
    ]);
  });

  it('leaves out text that is not drawn, unless it is most of the page: the words of a scan', () => {
    const hidden = run(72, 700, 'Net gain', { hidden: true });
    expect(buildLines([hidden, run(72, 690, 'Net gain')])).toEqual([{ y: 690, text: 'Net gain' }]);
    expect(buildLines([hidden, run(72, 690, 'Copy')]).map(({ text }) => text)).toEqual([
      'Net gain',
      'Copy',
    ]);
    expect(groupRuns([hidden])).toEqual([[hidden]]);
  });

  it('keeps the drawing order of runs that start at the same place, and nothing for no runs', () => {
    expect(groupRuns([run(72, 700, 'a'), run(72, 700, 'b')])[0]?.map((r) => r.text)).toEqual([
      'a',
      'b',
    ]);
    expect(groupRuns([])).toEqual([]);
  });
});
