import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nodeCrypto from 'node:crypto';
import * as nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { posix } from 'node:path';
import { Readable as NodeReadable } from 'node:stream';
import { inspect as nodeInspect, types as nodeTypes } from 'node:util';
import * as nodeZlib from 'node:zlib';
import { PageBuffer } from './buffer.js';
import * as crypto from './crypto.js';
import * as fs from './fs.js';
import { join } from './path.js';
import { AsyncResource, createRequire, platform } from './small.js';
import { Readable, Transform, finished } from './stream.js';
import { inspect, types } from './util.js';
import * as zlib from './zlib.js';

/*
 * What stands in for Node in a browser, against Node itself: the same question, the same answer.
 * The questions are drawn from a fixed seed, so a difference is found again.
 */

let seed = 20261222;
/** A whole number from 0 up to, and without, `below`. */
const draw = (below: number): number => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return Math.floor((seed / 0x80000000) * below);
};
const drawn = <T>(count: number, one: () => T): T[] => Array.from({ length: count }, one);
const text = (alphabet: readonly string[], most: number): string =>
  drawn(draw(most + 1), () => alphabet[draw(alphabet.length)] ?? '').join('');
const someBytes = (length: number): Uint8Array => Uint8Array.from({ length }, () => draw(256));

const WORDS = [
  ...'abcXYZ019 +/=-_\n\t\u00e9\u00fc\u20ac\ufeff\u0000',
  '\u{1f30a}',
  '\ud800',
  '\udc00',
];
const BASE64 = [...'ABCDwxyz0189+/-_', '=', ' ', '\n', '%', '\u00e9', '\u20ac'];
const HEX = [...'0123456789abcdefABCDEF', 'g', ' '];
const hexOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
/** What a call does, so that two of them can be compared: its answer, or that it is refused. */
const outcome = (run: () => unknown): unknown => {
  try {
    const answer = run();
    return answer instanceof Uint8Array ? hexOf(answer) : answer;
  } catch (error) {
    return { refused: error instanceof RangeError ? 'RangeError' : 'Error' };
  }
};

describe('Buffer', () => {
  it('reads text in every encoding as Node does, odd characters too', () => {
    for (const [encoding, alphabet] of [
      ['utf8', WORDS],
      ['latin1', WORDS],
      ['base64', BASE64],
      ['base64url', BASE64],
      ['hex', HEX],
    ] as const)
      for (const value of drawn(400, () => text(alphabet, 24)))
        expect(
          hexOf(PageBuffer.from(value, encoding)),
          `${encoding} ${JSON.stringify(value)}`,
        ).toBe(Buffer.from(value, encoding).toString('hex'));
  });

  it('writes bytes in every encoding as Node does, damaged text too', () => {
    for (const encoding of ['utf8', 'latin1', 'base64', 'base64url', 'hex'] as const)
      for (const bytes of drawn(200, () => someBytes(draw(40))))
        expect(PageBuffer.from(bytes).toString(encoding)).toBe(
          Buffer.from(bytes).toString(encoding),
        );
    expect(PageBuffer.from('\ufefffirst').toString()).toBe('\ufefffirst');
  });

  it('is a view of memory it is given, and a copy of bytes it is given', () => {
    const bytes = someBytes(20);
    const view = PageBuffer.from(bytes.buffer as ArrayBuffer, 4, 6);
    const copy = PageBuffer.from(bytes);
    bytes[4] = 1;
    bytes[5] = 2;
    expect([...view]).toEqual([...bytes.subarray(4, 10)]);
    expect(copy[4] === 1 && copy[5] === 2).toBe(false);
    expect(view.toString('hex')).toBe(hexOf(bytes.subarray(4, 10)));
    // A part of one is one too, as it is in Node, and shares its memory.
    expect(view.subarray(0, 2)).toBeInstanceOf(PageBuffer);
    const [part, nodePart] = [copy.slice(-6, -2), Buffer.from(copy).slice(-6, -2)];
    expect(hexOf(part)).toBe(hexOf(nodePart));
    part[0] = 7;
    expect(copy[14]).toBe(7);
  });

  it('finds a text, other bytes or one byte where Node does', () => {
    const alphabet = ['a', 'b', '\u00e9'];
    for (const value of drawn(400, () => text(alphabet, 12))) {
      const [mine, node] = [PageBuffer.from(value), Buffer.from(value)];
      const [looked, from] = [text(alphabet, 3), draw(40) - 20];
      const said = JSON.stringify({ value, looked, from });
      expect(mine.includes(looked), said).toBe(node.includes(looked));
      for (const encoding of ['utf8', 'latin1'] as const) {
        expect(mine.indexOf(looked, encoding), said).toBe(node.indexOf(looked, encoding));
        expect(mine.indexOf(looked, from, encoding), said).toBe(
          node.indexOf(looked, from, encoding),
        );
        expect(mine.includes(looked, from, encoding), said).toBe(
          node.includes(looked, from, encoding),
        );
      }
      expect(mine.indexOf(PageBuffer.from(looked), from), said).toBe(
        node.indexOf(Buffer.from(looked), from),
      );
      expect(mine.indexOf(0x61, from), said).toBe(node.indexOf(0x61, from));
    }
  });

  it('refuses what it would answer otherwise than Node, and does not guess', () => {
    // The API is compiled against Node's own types, so nothing but this stops such a call.
    const bytes = PageBuffer.from('abcabc') as unknown as Buffer;
    for (const call of [
      () => bytes.toString('utf16le'),
      () => PageBuffer.from('abc', 'ascii' as 'utf8'),
      () => bytes.indexOf('a', 0, 'ucs2'),
      () => bytes.lastIndexOf('a'),
      () => bytes.fill('x'),
    ])
      expect(call).toThrow('is not available inside the page');
    expect(bytes.lastIndexOf(0x61)).toBe(3);
    expect(hexOf(PageBuffer.from('abc').fill(0, 1))).toBe('610000');
  });

  it('joins and measures', () => {
    const parts = drawn(5, () => someBytes(draw(9)));
    expect(hexOf(PageBuffer.concat(parts))).toBe(Buffer.concat(parts).toString('hex'));
    for (const value of drawn(100, () => text(WORDS, 20)))
      expect(PageBuffer.byteLength(value, 'utf8')).toBe(Buffer.byteLength(value, 'utf8'));
  });
});

describe('crypto', () => {
  it('hashes text and bytes to what Node does, in one part or several', () => {
    for (const value of drawn(100, () => text(WORDS, 200)))
      expect(crypto.createHash('sha256').update(value, 'utf8').digest('hex')).toBe(
        nodeCrypto.createHash('sha256').update(value, 'utf8').digest('hex'),
      );
    const parts = drawn(4, () => someBytes(draw(300)));
    const [mine, node] = [crypto.createHash('sha256'), nodeCrypto.createHash('sha256')];
    for (const part of parts) {
      mine.update(part);
      node.update(part);
    }
    expect(hexOf(mine.digest())).toBe(node.digest('hex'));
  });

  it('hashes a text for what it says in its encoding, as Node does', () => {
    for (const encoding of ['utf8', 'latin1', 'hex', 'base64'] as const)
      for (const value of ['', '616263', 'YWJj', 'caf\u00e9'])
        expect(crypto.createHash('sha256').update(value, encoding).digest('hex')).toBe(
          nodeCrypto.createHash('sha256').update(value, encoding).digest('hex'),
        );
  });

  it('knows no other hash, and seals nothing', () => {
    expect(() => crypto.createHash('md5')).toThrow('sha256');
    for (const call of [crypto.createCipheriv, crypto.createDecipheriv, crypto.createHmac])
      expect(call).toThrow('is not available inside the page');
  });

  it('makes ids and random bytes of the kind Node makes', () => {
    const ids = drawn(50, crypto.randomUUID);
    expect(new Set(ids).size).toBe(50);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(crypto.randomBytes(32).toString('hex')).toMatch(/^[0-9a-f]{64}$/);
    expect(crypto.randomBytes(32)).not.toEqual(crypto.randomBytes(32));
  });

  it('compares as Node does, and refuses lengths that differ', () => {
    for (const [first, second] of [
      ['abc', 'abc'],
      ['abc', 'abd'],
      ['abc', 'ab'],
      ['', ''],
    ] as const) {
      const [a, b] = [Buffer.from(first), Buffer.from(second)];
      expect(outcome(() => crypto.timingSafeEqual(a, b))).toEqual(
        outcome(() => nodeCrypto.timingSafeEqual(a, b)),
      );
    }
  });
});

describe('zlib', () => {
  const samples = (): Uint8Array[] => [
    new Uint8Array(0),
    someBytes(1),
    someBytes(70_000),
    new Uint8Array(300_000),
    new TextEncoder().encode(text(WORDS, 4000).repeat(20)),
  ];
  const inflateRaw = (data: Uint8Array, maxOutputLength: number): Promise<unknown> =>
    new Promise((resolve) => {
      zlib.inflateRaw(data, { maxOutputLength }, (error, result) =>
        resolve(error === null ? hexOf(result) : { refused: error.constructor.name }),
      );
    });
  const nodeInflateRaw = (data: Uint8Array, maxOutputLength: number): Promise<unknown> =>
    new Promise((resolve) => {
      nodeZlib.inflateRaw(data, { maxOutputLength }, (error, result) =>
        resolve(error === null ? hexOf(result) : { refused: error.constructor.name }),
      );
    });

  it('inflates what Node deflated, up to the limit and not past it', async () => {
    for (const sample of samples())
      for (const level of [0, 1, 9]) {
        const wrapped = nodeZlib.deflateSync(sample, { level });
        const raw = nodeZlib.deflateRawSync(sample, { level });
        const exactly = Math.max(1, sample.length);
        expect(hexOf(zlib.inflateSync(wrapped, { maxOutputLength: exactly }))).toBe(hexOf(sample));
        expect(await inflateRaw(raw, exactly)).toBe(hexOf(sample));
        if (sample.length < 2) continue;
        const short = sample.length - 1;
        expect(outcome(() => zlib.inflateSync(wrapped, { maxOutputLength: short }))).toEqual(
          outcome(() => nodeZlib.inflateSync(wrapped, { maxOutputLength: short })),
        );
        expect(await inflateRaw(raw, short)).toEqual({ refused: 'RangeError' });
        expect(await nodeInflateRaw(raw, short)).toEqual({ refused: 'RangeError' });
      }
  });

  it('refuses what Node refuses: cut short, damaged, or no such data', async () => {
    const sample = new TextEncoder().encode('A made-up page of text. '.repeat(400));
    const wrapped = nodeZlib.deflateSync(sample);
    const raw = nodeZlib.deflateRawSync(sample);
    const limit = { maxOutputLength: 100_000 };
    const odd = [
      ...drawn(60, () => wrapped.subarray(0, draw(wrapped.length))),
      ...drawn(60, () => {
        const damaged = Uint8Array.from(wrapped);
        damaged[draw(damaged.length)] = draw(256);
        return damaged;
      }),
      Buffer.concat([wrapped, someBytes(9)]),
      someBytes(50),
      new Uint8Array(0),
    ];
    for (const data of odd)
      expect(
        outcome(() => zlib.inflateSync(data, limit)),
        hexOf(data),
      ).toEqual(outcome(() => nodeZlib.inflateSync(data, limit)));
    for (const data of [
      ...drawn(40, () => raw.subarray(0, draw(raw.length))),
      Buffer.concat([raw, someBytes(9)]),
      new Uint8Array(0),
      new Uint8Array([7, 1, 2, 3]),
    ])
      expect(await inflateRaw(data, 100_000), hexOf(data)).toEqual(
        await nodeInflateRaw(data, 100_000),
      );
  });

  it('stops a small file that inflates past the limit before it fills memory', () => {
    // 256 MB of nothing, in a quarter of a megabyte.
    const bomb = nodeZlib.deflateSync(new Uint8Array(256 * 1024 * 1024), { level: 9 });
    const before = process.memoryUsage().arrayBuffers;
    expect(outcome(() => zlib.inflateSync(bomb, { maxOutputLength: 1_000_000 }))).toEqual({
      refused: 'RangeError',
    });
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(64 * 1024 * 1024);
  });
});

describe('fs and path', () => {
  const folder = nodeFs.mkdtempSync(posix.join(tmpdir(), 'pb-engine-fs-'));
  const files = { 'one.json': '{"a":1}', 'two.sql': 'select 1;\n-- caf\u00e9', 'empty.json': '' };
  beforeAll(() => {
    fs.mountFiles(folder, files);
    for (const [name, content] of Object.entries(files))
      nodeFs.writeFileSync(posix.join(folder, name), content);
  });
  afterAll(() => {
    nodeFs.rmSync(folder, { recursive: true });
  });

  it('reads the files that were put there, as Node reads them from a folder', () => {
    expect(fs.readdirSync(folder).toSorted()).toEqual(nodeFs.readdirSync(folder).toSorted());
    for (const name of [...Object.keys(files), 'missing.json', '../missing', '.']) {
      const path = join(folder, name);
      expect(fs.existsSync(path), name).toBe(nodeFs.existsSync(path));
      expect(outcome(() => fs.readFileSync(path, 'utf8'))).toEqual(
        outcome(() => nodeFs.readFileSync(path, 'utf8')),
      );
    }
    expect(() => fs.readFileSync(join(folder, 'missing.json'), 'utf8')).toThrow(
      expect.objectContaining({ code: 'ENOENT' }) as Error,
    );
    expect(outcome(() => fs.readdirSync(join(folder, 'no-such-folder')))).toEqual({
      refused: 'Error',
    });
  });

  it('joins paths as Node does', () => {
    const pieces = ['a', 'b.json', '..', '.', '', '/', 'a/b', '/c/', '../d', 'e//f'];
    for (const parts of drawn(300, () =>
      drawn(1 + draw(4), () => pieces[draw(pieces.length)] ?? ''),
    ))
      expect(join(...parts), JSON.stringify(parts)).toBe(posix.join(...parts));
  });
});

describe('streams', () => {
  const bothKinds = [Readable, NodeReadable] as const;

  it('gives what was put in, once, and then is at its end', async () => {
    for (const Kind of bothKinds) {
      const stream = new Kind();
      stream.push(Buffer.from('one '));
      stream.push(Buffer.from('two'));
      stream.push(null);
      expect(stream.readableEnded).toBe(false);
      let read = '';
      for await (const chunk of stream) read += Buffer.from(chunk as Uint8Array).toString();
      expect([read, stream.readableEnded, stream.errored]).toEqual(['one two', true, null]);
    }
  });

  it('gives its error to whoever reads it and to whoever listens', async () => {
    for (const Kind of bothKinds) {
      const stream = new Kind();
      const heard: unknown[] = [];
      stream.on('error', (error: Error) => heard.push(error.message));
      stream.push(Buffer.from('half'));
      stream.destroy(new Error('the file broke off'));
      await expect(
        (async () => {
          for await (const chunk of stream) expect(chunk).toBeDefined();
        })(),
      ).rejects.toThrow('the file broke off');
      expect(heard).toEqual(['the file broke off']);
      expect(stream.errored?.message).toBe('the file broke off');
    }
  });

  it('has nothing for a page that is sent as it is made', () => {
    expect(() => new Transform()).toThrow('is not available inside the page');
    expect(finished).toThrow('is not available inside the page');
  });
});

describe('the small ones', () => {
  it('tells kinds of value apart as Node does', () => {
    const values = [
      new Uint8Array(1),
      Buffer.from('a'),
      new DataView(new ArrayBuffer(1)),
      new Float64Array(1),
      new ArrayBuffer(1),
      Promise.resolve(1),
      { then: () => undefined },
      [1],
      'text',
      null,
      undefined,
    ];
    for (const kind of ['isUint8Array', 'isTypedArray', 'isAnyArrayBuffer', 'isPromise'] as const)
      expect(
        values.map((value) => types[kind](value)),
        kind,
      ).toEqual(values.map((value) => nodeTypes[kind](value)));
  });

  it('shows a value in an error message', () => {
    expect(inspect('a')).toBe(nodeInspect('a'));
    expect(inspect({ path: 'x' })).toContain('path');
    expect(inspect(undefined)).toBe('undefined');
  });

  it('runs what it is given in place, and finds no package by name', () => {
    const scope = new AsyncResource('test');
    expect(scope.runInAsyncScope((a: number, b: number) => a + b, undefined, 2, 3)).toBe(5);
    expect(platform()).toBe('browser');
    expect(() => createRequire('file:///here')('left-pad')).toThrow('left-pad');
  });
});
