import { describe, expect, it } from 'vitest';
import { Lane } from './lane.js';

describe('who may work on the book at the same time', () => {
  /** Work that ends when it is told to, and a list of what began and ended. */
  const bench = () => {
    const log: string[] = [];
    const work = (name: string) => {
      let finish!: (error?: Error) => void;
      const end = new Promise<string>((resolve, reject) => {
        finish = (error) => {
          log.push(`${name} ends`);
          if (error === undefined) resolve(name);
          else reject(error);
        };
      });
      return {
        finish,
        run: (): Promise<string> => {
          log.push(`${name} begins`);
          return end;
        },
      };
    };
    return { log, work };
  };
  const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it('lets requests overlap, and gives each its own answer', async () => {
    const { log, work } = bench();
    const lane = new Lane();
    const [a, b] = [work('a'), work('b')];
    const answers = [lane.together(a.run), lane.together(b.run)];
    await turn();
    expect(log).toEqual(['a begins', 'b begins']);
    b.finish();
    a.finish();
    expect(await Promise.all(answers)).toEqual(['a', 'b']);
  });

  it('writes the book after what was asked before, and before what is asked after', async () => {
    const { log, work } = bench();
    const lane = new Lane();
    const [before, book, after, another] = [
      work('before'),
      work('book'),
      work('after'),
      work('another'),
    ];
    const all = [
      lane.together(before.run),
      lane.alone(book.run),
      lane.together(after.run),
      lane.alone(another.run),
    ];
    for (const next of [before, book, after, another]) {
      await turn();
      next.finish();
    }
    await Promise.all(all);
    expect(log).toEqual([
      'before begins',
      'before ends',
      'book begins',
      'book ends',
      'after begins',
      'after ends',
      'another begins',
      'another ends',
    ]);
  });

  it('goes on after a failure, which only its own caller sees', async () => {
    const { work } = bench();
    const lane = new Lane();
    const [request, book] = [work('request'), work('book')];
    const failed = [lane.together(request.run), lane.alone(book.run)];
    request.finish(new Error('no such record'));
    book.finish(new Error('no room'));
    await expect(failed[0]).rejects.toThrow('no such record');
    await expect(failed[1]).rejects.toThrow('no room');
    expect(await lane.together(() => Promise.resolve('on'))).toBe('on');
    expect(await lane.alone(() => Promise.resolve('on'))).toBe('on');
  });
});
