import { childElements, firstChild } from '@pb/xlsx/opc';
import { parseXml, type XmlElement } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { DocumentError } from './errors.js';
import {
  CELL_STYLE_ID,
  PARAGRAPH_STYLES,
  isParagraphStyle,
  styleIdOf,
  styleOfId,
  stylesXml,
} from './styles.js';

const parse = (xml: string): XmlElement =>
  parseXml(xml, { maxDepth: 16, maxNodes: 10_000, part: 'word/styles.xml' });
const names = (element: XmlElement | null | undefined): string[] =>
  (element?.children ?? []).map((c) => (c as XmlElement).name);

describe('the closed list of paragraph styles (decision 0031, D22)', () => {
  it('is five styles, each with its own id, and a style id outside it is none of them', () => {
    expect(PARAGRAPH_STYLES).toEqual(['title', 'heading1', 'heading2', 'body', 'note']);
    expect(PARAGRAPH_STYLES.map(styleIdOf)).toEqual([
      'Title',
      'Heading1',
      'Heading2',
      'Normal',
      'Note',
    ]);
    for (const name of PARAGRAPH_STYLES) expect(styleOfId(styleIdOf(name))).toBe(name);
    expect(styleOfId(CELL_STYLE_ID)).toBeNull();
    expect(styleOfId('Heading9')).toBeNull();
    expect(isParagraphStyle('body')).toBe(true);
    expect(isParagraphStyle('cell')).toBe(false);
    expect(isParagraphStyle(1)).toBe(false);
  });
});

describe('stylesXml', () => {
  it('names the font once, for every script, and embeds none', () => {
    const styles = parse(stylesXml('Aptos & "Co"'));
    expect(styles.name).toBe('w:styles');
    expect(names(styles)[0]).toBe('w:docDefaults');
    const defaults = firstChild(styles, 'docDefaults')!;
    expect(names(defaults)).toEqual(['w:rPrDefault', 'w:pPrDefault']);
    const run = firstChild(firstChild(defaults, 'rPrDefault')!, 'rPr')!;
    expect(names(run)).toEqual(['w:rFonts', 'w:sz', 'w:szCs']);
    expect(firstChild(run, 'rFonts')?.attributes).toEqual({
      'w:ascii': 'Aptos & "Co"',
      'w:hAnsi': 'Aptos & "Co"',
      'w:eastAsia': 'Aptos & "Co"',
      'w:cs': 'Aptos & "Co"',
    });
    expect(stylesXml('Calibri')).not.toMatch(/embed|fontTable|panose/i);
    expect(stylesXml('Calibri')).toBe(stylesXml('Calibri'));
  });

  it('writes each style once, the default first, with the names Word knows its headings by', () => {
    const list = childElements(parse(stylesXml('Calibri')), 'style');
    const ids = list.map((s) => s.attributes['w:styleId']);
    expect(ids).toEqual(['Normal', 'Title', 'Heading1', 'Heading2', 'Note', 'TableText']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(list.map((s) => s.attributes['w:default'])).toEqual(['1', ...Array(5).fill(undefined)]);
    expect(list.map((s) => firstChild(s, 'name')?.attributes['w:val'])).toEqual([
      'Normal',
      'Title',
      'heading 1',
      'heading 2',
      'Note',
      'Table Text',
    ]);
    expect(list.every((s) => s.attributes['w:type'] === 'paragraph')).toBe(true);
  });

  it('keeps the order the schema sets inside a style, and gives a heading its outline level', () => {
    const list = childElements(parse(stylesXml('Calibri')), 'style');
    const [normal, , heading1, heading2, note] = list;
    expect(names(normal)).toEqual(['w:name', 'w:qFormat', 'w:pPr', 'w:rPr']);
    expect(names(heading1)).toEqual([
      'w:name',
      'w:basedOn',
      'w:next',
      'w:qFormat',
      'w:pPr',
      'w:rPr',
    ]);
    expect(names(firstChild(heading1!, 'pPr'))).toEqual([
      'w:keepNext',
      'w:spacing',
      'w:outlineLvl',
    ]);
    expect(firstChild(firstChild(heading1!, 'pPr')!, 'outlineLvl')?.attributes).toEqual({
      'w:val': '0',
    });
    expect(firstChild(firstChild(heading2!, 'pPr')!, 'outlineLvl')?.attributes).toEqual({
      'w:val': '1',
    });
    expect(names(firstChild(heading1!, 'rPr'))).toEqual(['w:b', 'w:sz', 'w:szCs']);
    expect(names(firstChild(note!, 'rPr'))).toEqual(['w:i', 'w:sz', 'w:szCs']);
    expect(firstChild(firstChild(note!, 'pPr')!, 'spacing')?.attributes).toEqual({
      'w:before': '0',
      'w:after': '80',
    });
  });
});

describe('DocumentError', () => {
  it('carries a code and, for a refusal of the writer, where in the input it is', () => {
    const cause = new Error('inner');
    const error = new DocumentError('Block 2 is refused', 'invalid_input', {
      cause,
      at: { block: 1, row: 0, column: 2 },
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DocumentError');
    expect(error.code).toBe('invalid_input');
    expect(error.at).toEqual({ block: 1, row: 0, column: 2 });
    expect(error.cause).toBe(cause);
    expect(new DocumentError('The file is damaged', 'corrupt').at).toBeUndefined();
  });
});
