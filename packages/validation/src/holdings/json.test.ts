import { describe, expect, it } from 'vitest';
import { ExactJsonError, ExactNumber, parseExactJson } from './json.js';
import type { ExactJson } from './json.js';

/*
 * The JSON reader that keeps a number as its source wrote it (decision 0034, slice A3). Every
 * value below is invented for its case.
 */

/** A value as plain data, each number as its text in angle brackets, to compare with. */
function shown(value: ExactJson): unknown {
  if (value instanceof ExactNumber) return `<${value.text}>`;
  if (value instanceof Map)
    return Object.fromEntries([...value].map(([key, held]) => [key, shown(held)]));
  if (Array.isArray(value)) return value.map(shown);
  return value;
}

describe('parseExactJson', () => {
  it('keeps every number as the characters the text holds', () => {
    const text =
      '{"cost": 20000.0000, "big": 123456789012345678901234567890, "small": 1.5E-7, "n": -0, "tail": 0.30000000000000004}';
    expect(shown(parseExactJson(text))).toEqual({
      cost: '<20000.0000>',
      big: '<123456789012345678901234567890>',
      small: '<1.5E-7>',
      n: '<-0>',
      tail: '<0.30000000000000004>',
    });
  });

  it('reads every kind of value, with white space between them', () => {
    const text = ' { "a" : [ 1 , "two" , true , false , null , { } , [ ] ] ,\n\t"b" : "x" } \r\n';
    expect(shown(parseExactJson(text))).toEqual({
      a: ['<1>', 'two', true, false, null, {}, []],
      b: 'x',
    });
    expect(parseExactJson('"alone"')).toBe('alone');
    expect(parseExactJson('null')).toBeNull();
  });

  it('reads the escapes of a string as the platform reader does', () => {
    const text = '"quote \\" slash \\\\ \\/ \\b\\f\\n\\r\\t \\u00e9 \\ud83d\\ude00 plain é"';
    expect(parseExactJson(text)).toBe(JSON.parse(text));
  });

  it('holds a key such as __proto__ as a key and nothing more', () => {
    const value = parseExactJson('{"__proto__": {"polluted": true}, "constructor": 1}');
    expect(value).toBeInstanceOf(Map);
    expect((value as Map<string, ExactJson>).has('__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('agrees with the platform reader on everything but numbers', () => {
    const text = JSON.stringify({
      value: [{ name: 'Meridian Data Partners', tags: ['a', 'b'], none: null, on: true }],
      next: 'https://synthetic-team.crm.dynamics.example/next',
      nested: { deep: { deeper: [[], {}, ''] } },
    });
    expect(shown(parseExactJson(text))).toEqual(JSON.parse(text));
  });

  it('refuses what is not exactly one JSON value', () => {
    const refused = [
      '',
      '   ',
      '{',
      '[1,',
      '[1,]',
      '{"a":1,}',
      '{"a" 1}',
      '{a:1}',
      "{'a':1}",
      '[1 2]',
      '{} {}',
      '[] x',
      'undefined',
      'NaN',
      'Infinity',
      '-',
      '01',
      '1.',
      '.5',
      '+1',
      '1e',
      '0x10',
      'tru',
      'nulll',
      '"open',
      '"bad \\x escape"',
      '"bad \\u12 escape"',
      '"line\nbreak"',
      '// comment\n1',
    ];
    for (const text of refused)
      expect(() => parseExactJson(text), JSON.stringify(text)).toThrow(ExactJsonError);
  });

  it('refuses an object that holds a key twice, since which value a reader gets is a guess', () => {
    expect(() => parseExactJson('{"cost": 1, "cost": 2}')).toThrow(/twice/);
    expect(() => parseExactJson('{"a": {"b": 1, "b": 1}}')).toThrow(ExactJsonError);
  });

  it('refuses a value nested deeper than an answer of rows ever is', () => {
    expect(shown(parseExactJson(`${'['.repeat(32)}${']'.repeat(32)}`))).toBeDefined();
    expect(() => parseExactJson(`${'['.repeat(40)}${']'.repeat(40)}`)).toThrow(/nested/);
    // Far too deep to recurse into: refused at the limit, never a stack overflow.
    expect(() => parseExactJson('['.repeat(200_000))).toThrow(ExactJsonError);
  });

  it('says where the text went wrong and repeats none of it', () => {
    let message = '';
    try {
      parseExactJson('{"secretName": tru}');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/at character 16$/);
    expect(message).not.toContain('secretName');
  });
});
