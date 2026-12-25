import { describe, expect, it } from 'vitest';
import { goesBackByEntry, goesBackTo } from './stack.js';
import type { Step, TakenBack } from './stack.js';

/** A value that was `first` and became each of the others at the time given with it. */
const story = (first: string, ...changes: readonly (readonly [at: number, value: string])[]) => {
  let before = first;
  return changes.map(([at, after]): Step => {
    const step = { at, before, after };
    before = after;
    return step;
  });
};
const of = (...times: number[]): ReadonlySet<number> => new Set(times);
const back = (at: number, ...times: number[]): TakenBack => ({ at, of: of(...times) });

describe('what a value goes back to', () => {
  it('is what was there before the file', () => {
    expect(goesBackTo(story('1', [10, '2']), of(10), [])).toEqual({
      what: 'back',
      from: '2',
      to: '1',
    });
  });

  it('is what was there before the first of its approvals, when it was approved in parts', () => {
    expect(goesBackTo(story('1', [10, '2'], [20, '3']), of(10, 20), [])).toEqual({
      what: 'back',
      from: '3',
      to: '1',
    });
  });

  it('is the value of another file that came before it', () => {
    expect(goesBackTo(story('1', [10, '2'], [20, '3']), of(20), [])).toEqual({
      what: 'back',
      from: '3',
      to: '2',
    });
  });

  it('is nothing when something later gave it another value, which stays', () => {
    expect(goesBackTo(story('1', [10, '2'], [20, '3']), of(10), [])).toEqual({
      what: 'keeps',
      since: 20,
      gave: '2',
      until: 20,
    });
    // What the file gave it is told with when it ended, however often it was changed since.
    const steps = story('1', [10, '2'], [20, '3'], [30, '4']);
    expect(goesBackTo(steps, of(10), [])).toEqual({
      what: 'keeps',
      since: 30,
      gave: '2',
      until: 20,
    });
  });

  it('is what a file gave that was taken back but for this record, where something rests on it', () => {
    // A gave 2, a list said so too, B gave 3. A was taken back and this record stayed with the list.
    const steps = story('1', [10, '2'], [20, '3']);
    expect(goesBackTo(steps, of(20), [{ ...back(30, 10), stayed: true }])).toEqual({
      what: 'back',
      from: '3',
      to: '2',
    });
    // Once the list is gone the rest of A can go too, and B goes back to what was there before.
    expect(
      goesBackTo(steps, of(20), [{ ...back(30, 10), stayed: true }, back(40, 10)]),
    ).toMatchObject({ to: '1' });
  });

  it('goes further back when the file before it was taken back while the later value stood', () => {
    // A gave 2, B gave 3, A was taken back and nothing changed; B taken back does not bring 2 again.
    expect(goesBackTo(story('1', [10, '2'], [20, '3']), of(20), [back(30, 10)])).toEqual({
      what: 'back',
      from: '3',
      to: '1',
    });
  });

  it('does not count what was put back as a change of its own', () => {
    // A gave 2 and was taken back, then B gave 3.
    const steps = story('1', [10, '2'], [30, '1'], [40, '3']);
    expect(goesBackTo(steps, of(40), [back(30, 10)])).toEqual({
      what: 'back',
      from: '3',
      to: '1',
    });
    expect(goesBackTo(steps, of(10), [back(30, 10)])).toEqual({ what: 'nothing' });
  });

  it('is told by the changes alone where a table keeps no values of what was put back', () => {
    // A gave 2 and B gave 3; B was taken back, and the trail says that it was and not to what.
    const steps: Step[] = [
      ...story('1', [10, '2'], [20, '3']),
      { at: 30, before: 'null', after: null },
    ];
    expect(goesBackTo(steps, of(10), [back(30, 20)])).toEqual({
      what: 'back',
      from: '2',
      to: '1',
    });
    expect(goesBackTo(steps, of(20), [back(30, 20)])).toEqual({ what: 'nothing' });
  });

  it('still takes back a value that stayed in an earlier correction because something rested on it', () => {
    expect(goesBackTo(story('1', [10, '2']), of(10), [back(30, 10)])).toEqual({
      what: 'back',
      from: '2',
      to: '1',
    });
  });

  it('is nothing for a value the file never gave, or gave as it was', () => {
    expect(goesBackTo(story('1', [10, '2']), of(20), [])).toEqual({ what: 'nothing' });
    expect(goesBackTo([], of(20), [])).toEqual({ what: 'nothing' });
    // Two writes of one approval that end where they began.
    const twice: Step[] = [
      { at: 10, before: '1', after: '2' },
      { at: 10, before: '2', after: '1' },
    ];
    expect(goesBackTo(twice, of(10), [])).toEqual({ what: 'nothing' });
  });

  it('is nothing when it says what was there before, which the file before it had changed and lost', () => {
    // A gave 2, B put it back to 1, A was taken back: without B it would be 1 as well.
    expect(goesBackTo(story('1', [10, '2'], [20, '1']), of(20), [back(30, 10)])).toEqual({
      what: 'nothing',
    });
  });

  it('ends at the value of the files that stand, in whatever order the others are taken back', () => {
    const orders = (left: readonly number[]): number[][] =>
      left.length === 0
        ? [[]]
        : left.flatMap((pick) =>
            orders(left.filter((one) => one !== pick)).map((rest) => [pick, ...rest]),
          );
    const lists = (length: number): string[][] =>
      length === 0
        ? [[]]
        : lists(length - 1).flatMap((list) =>
            ['0', '1', '2'].filter((v) => v !== (list.at(-1) ?? '0')).map((v) => [...list, v]),
          );
    // File k gives values[k] at the time 10 * (k + 1), each another than the one before it.
    const at = (k: number): number => 10 * (k + 1);
    let told = 0;
    for (const values of [1, 2, 3, 4, 5].flatMap(lists))
      for (const order of orders([...values.keys()])) {
        const steps = story('0', ...values.map((value, k) => [at(k), value] as const));
        const stand = new Set(values.keys());
        const corrections: TakenBack[] = [];
        let now = values.at(-1);
        order.forEach((pick, turn) => {
          const when = 1000 + turn;
          const answer = goesBackTo(steps, of(at(pick)), corrections);
          stand.delete(pick);
          if (answer.what === 'back') {
            expect(answer.from).toBe(now);
            steps.push({ at: when, before: answer.from, after: answer.to });
            now = answer.to;
          }
          corrections.push(back(when, at(pick)));
          const last = Math.max(-1, ...stand);
          expect(now, `${values.join()} taken back as ${order.join()}`).toBe(values[last] ?? '0');
          told += 1;
        });
      }
    expect(told).toBeGreaterThan(15_000);
  });
});

describe('what a column goes back to that keeps one thing for each of several', () => {
  const said = (of: Record<string, string>): string => JSON.stringify(of);
  const [first, second, third] = [
    said({ fee: 'letter one', carry: 'letter one' }),
    said({ fee: 'letter two', carry: 'letter two' }),
    said({ fee: 'letter two', carry: 'a call' }),
  ];

  it('is that of each by itself: what a later file gave stays beside it', () => {
    const steps = story(first, [10, second], [20, third]);
    expect(goesBackByEntry(steps, of(10), [])).toEqual({
      what: 'back',
      from: third,
      to: said({ fee: 'letter one', carry: 'a call' }),
    });
    expect(goesBackByEntry(steps, of(20), [])).toEqual({ what: 'back', from: third, to: second });
  });

  it('leaves out what was not there before the file', () => {
    const steps = story('null', [10, said({ fee: 'letter two' })]);
    expect(goesBackByEntry(steps, of(10), [])).toEqual({
      what: 'back',
      from: said({ fee: 'letter two' }),
      to: said({}),
    });
  });

  it('is nothing where all of it was given again since, and says when', () => {
    const steps = story(first, [10, second], [20, said({ fee: 'a call', carry: 'a call' })]);
    expect(goesBackByEntry(steps, of(10), [])).toMatchObject({ what: 'keeps', since: 20 });
    expect(goesBackByEntry(story(first, [10, first]), of(10), [])).toEqual({ what: 'nothing' });
  });
});
