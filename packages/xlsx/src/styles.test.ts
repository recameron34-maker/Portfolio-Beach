import { describe, expect, it } from 'vitest';
import { WorkbookError } from './errors.js';
import {
  NUMBER_STYLES,
  STYLED_STYLES_XML,
  STYLE_NAMES,
  TEXT_STYLES,
  isStyleName,
  numberFormatOf,
  styleIndex,
} from './styles.js';
import { writeStyledWorkbook, type StyledCell } from './write.js';

function refusal(cell: unknown): WorkbookError {
  try {
    writeStyledWorkbook({ sheets: [{ name: 'Figures', rows: [[cell as StyledCell]] }] });
  } catch (error) {
    expect(error).toBeInstanceOf(WorkbookError);
    return error as WorkbookError;
  }
  throw new Error('expected a WorkbookError');
}

describe('the closed list of styles (decision 0031, D4)', () => {
  it('is eight names, five for text and three for numbers, each with a fixed place', () => {
    expect(STYLE_NAMES).toEqual([
      'text',
      'label',
      'title',
      'header',
      'note',
      'money',
      'percent',
      'integer',
    ]);
    expect(TEXT_STYLES).toEqual(['text', 'label', 'title', 'header', 'note']);
    expect(NUMBER_STYLES).toEqual(['money', 'percent', 'integer']);
    expect(STYLE_NAMES.map(styleIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(isStyleName('money')).toBe(true);
    expect(isStyleName('currency')).toBe(false);
    expect(isStyleName(5)).toBe(false);
  });

  it('gives each number style a built-in number format and each text style none', () => {
    expect(numberFormatOf('money')).toBe('#,##0.00');
    expect(numberFormatOf('percent')).toBe('0.00%');
    expect(numberFormatOf('integer')).toBe('#,##0');
    for (const name of TEXT_STYLES) expect(numberFormatOf(name), name).toBe('General');
  });

  it('writes one cell format per style, in list order, with no fill beyond the two required and no border', () => {
    expect(STYLED_STYLES_XML).toContain('<cellXfs count="8">');
    expect(
      STYLED_STYLES_XML.match(/<xf numFmtId="[0-9]+" fontId="[0-9]+"[^>]*xfId="0"/g),
    ).toHaveLength(8);
    expect(STYLED_STYLES_XML).toContain('<fills count="2">');
    expect(STYLED_STYLES_XML).toContain('<borders count="1">');
    expect(STYLED_STYLES_XML).not.toContain('<numFmts');
    expect(STYLED_STYLES_XML).toContain(
      '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    );
  });

  it('refuses a style outside the closed list, with the address of the cell', () => {
    const error = refusal({ t: 'text', v: 'a', style: 'currency' });
    expect(error.code).toBe('invalid_input');
    expect(error.message).toContain('Cell A1 on sheet Figures');
    expect(error.message).toContain('currency');
  });

  it('refuses a number style on text, a text style on a number, a number with no style and an unknown kind of cell', () => {
    expect(refusal({ t: 'text', v: 'a', style: 'money' }).message).toContain('Cell A1');
    expect(refusal({ t: 'number', v: '1', style: 'label' }).message).toContain('Cell A1');
    expect(refusal({ t: 'number', v: '1' }).message).toContain('Cell A1');
    expect(refusal({ t: 'formula', v: '=A1' }).message).toContain('Cell A1');
    expect(refusal('a').message).toContain('Cell A1');
    expect(refusal({ t: 'text', v: 5 }).message).toContain('Cell A1');
  });
});
