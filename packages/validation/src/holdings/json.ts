/*
 * A JSON reader that keeps every number as the text its source wrote (decision 0034, Option A,
 * slice A3). The platform's own reader turns a number into a float as it reads, so a figure such
 * as 20000.0000 or one of more than fifteen digits would reach a rule already changed. This one
 * reads the same language (RFC 8259) and hands a number over as its characters, for cells.ts to
 * make plain. It is stricter in one way: an object that holds a key twice is refused, because
 * which of the two values a reader would get is not something to guess.
 *
 * An object comes back as a Map, so a key such as "__proto__" is only a key. Nothing here reads a
 * file or contacts anything.
 */

/** A number of a JSON text, as the characters the text holds. */
export class ExactNumber {
  constructor(public readonly text: string) {}
}

export type ExactJson =
  null | boolean | string | ExactNumber | ExactJson[] | Map<string, ExactJson>;

/** The text is not JSON this reader takes; the message says why and repeats none of the text. */
export class ExactJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExactJsonError';
  }
}

/** The deepest nesting read: an answer of rows is three deep. */
const MAX_DEPTH = 32;

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WHITESPACE = /[ \t\n\r]*/y;
const HEX4 = /^[0-9a-fA-F]{4}$/;
const ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

/** Reads one JSON text. Refuses, with an ExactJsonError, anything that is not exactly one JSON value. */
export function parseExactJson(text: string): ExactJson {
  let at = 0;
  const fail = (what: string): never => {
    throw new ExactJsonError(`${what} at character ${at + 1}`);
  };
  const skip = (): void => {
    WHITESPACE.lastIndex = at;
    WHITESPACE.exec(text);
    at = WHITESPACE.lastIndex;
  };
  const literal = <Value>(word: string, value: Value): Value => {
    if (!text.startsWith(word, at)) fail('Something that is not a JSON value');
    at += word.length;
    return value;
  };
  const string = (): string => {
    at += 1;
    let out = '';
    for (;;) {
      const c = text[at];
      if (c === undefined) return fail('A string that does not end');
      if (c === '"') {
        at += 1;
        return out;
      }
      if (c === '\\') {
        const next = text[at + 1] ?? '';
        if (next === 'u') {
          const hex = text.slice(at + 2, at + 6);
          if (!HEX4.test(hex)) fail('An escape that is not four hexadecimal digits');
          out += String.fromCharCode(Number.parseInt(hex, 16));
          at += 6;
        } else {
          const plain = Object.hasOwn(ESCAPES, next) ? ESCAPES[next] : undefined;
          if (plain === undefined) return fail('An escape JSON does not have');
          out += plain;
          at += 2;
        }
      } else if (c < ' ') return fail('A control character inside a string');
      else {
        out += c;
        at += 1;
      }
    }
  };
  const value = (depth: number): ExactJson => {
    if (depth > MAX_DEPTH) fail(`A value nested more than ${MAX_DEPTH} deep`);
    skip();
    const c = text[at];
    if (c === '{') {
      at += 1;
      const out = new Map<string, ExactJson>();
      skip();
      if (text[at] === '}') {
        at += 1;
        return out;
      }
      for (;;) {
        skip();
        if (text[at] !== '"') fail('A key that is not a string');
        const key = string();
        if (out.has(key)) fail('A key an object holds twice');
        skip();
        if (text[at] !== ':') fail('A key with no colon after it');
        at += 1;
        out.set(key, value(depth + 1));
        skip();
        if (text[at] === ',') at += 1;
        else if (text[at] === '}') {
          at += 1;
          return out;
        } else fail('An object that does not end');
      }
    }
    if (c === '[') {
      at += 1;
      const out: ExactJson[] = [];
      skip();
      if (text[at] === ']') {
        at += 1;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        skip();
        if (text[at] === ',') at += 1;
        else if (text[at] === ']') {
          at += 1;
          return out;
        } else fail('A list that does not end');
      }
    }
    if (c === '"') return string();
    if (c === 't') return literal('true', true);
    if (c === 'f') return literal('false', false);
    if (c === 'n') return literal('null', null);
    NUMBER.lastIndex = at;
    const number = NUMBER.exec(text);
    if (number === null) return fail('Something that is not a JSON value');
    at = NUMBER.lastIndex;
    return new ExactNumber(number[0]);
  };
  const out = value(0);
  skip();
  if (at !== text.length) fail('Text after the end of the value');
  return out;
}
