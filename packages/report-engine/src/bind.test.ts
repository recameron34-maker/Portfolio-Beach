import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StyledCell } from '@pb/xlsx';
import { bindTemplate, fileNotes, markStateOf } from './bind.js';
import { CHANGED_CONTENT, FIXED_CONTENT, FIXED_LOCK } from './fixtures/package-content.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { BASIS_WORDS, LABEL_WORDS, MARK_WORDS } from './words.js';

/*
 * The binder (decision 0031, D6 and D16): every token of a template becomes a typed cell from
 * the content and the lock. A figure is the content's decimal string, a missing one the
 * placeholder as text, a date words. Fictional names throughout.
 */

const MISSING = '-';
const V1 = (
  JSON.parse(
    readFileSync(new URL('../../../config/report_templates.json', import.meta.url), 'utf8'),
  ) as ReportTemplateFile
).templates[0]!;

const bound = (content = FIXED_CONTENT, template: ReportTemplate = V1) =>
  bindTemplate(template, content, FIXED_LOCK, { missing: MISSING });
const sheet = (name: string, content = FIXED_CONTENT) => {
  const found = bound(content).sheets.find((s) => s.name === name);
  if (found === undefined) throw new Error(`no sheet ${name}`);
  return found;
};
const text = (v: string, style?: string): StyledCell =>
  (style === undefined ? { t: 'text', v } : { t: 'text', v, style }) as StyledCell;
const money = (v: string): StyledCell => ({ t: 'number', v, style: 'money' });

describe('bindTemplate', () => {
  it('binds the cover: the title, each field beside its label, the lock in words and the notes', () => {
    const cover = sheet('Cover');
    expect(cover.columnWidths).toEqual([26, 72]);
    expect(cover.frozenRows).toBe(0);
    expect(cover.rows).toEqual([
      [text('Quarterly report', 'title')],
      [],
      [text('Client', 'label'), text('Harbor Light Pension Plan', 'text')],
      [text('Period', 'label'), text('Q2 2025', 'text')],
      [text('Period end', 'label'), text('Jun 30, 2025', 'text')],
      [text('As of', 'label'), text('Aug 9, 2025', 'text')],
      [text('Basis', 'label'), text('Gross', 'text')],
      [text('Status', 'label'), text('Final', 'text')],
      [text('Version', 'label'), { t: 'number', v: '1', style: 'integer' }],
      [text('Positions', 'label'), { t: 'number', v: '4', style: 'integer' }],
      [],
      [text('Content hash (SHA-256)', 'label'), text(FIXED_LOCK.contentHash, 'text')],
      [text('Approved on', 'label'), text('Aug 12, 2025', 'text')],
      [],
      [text(FIXED_CONTENT.notes[0]!.text, 'note')],
      [text(FIXED_CONTENT.notes[1]!.text, 'note')],
    ]);
    expect(BASIS_WORDS.gross).toBe('Gross');
    expect(LABEL_WORDS.preliminary).toBe('Preliminary');
  });

  it('writes a line from the content: names, each figure as its decimal string, the mark date in words', () => {
    const positions = sheet('Positions');
    expect(positions.frozenRows).toBe(1);
    expect(positions.rows[0]?.map((c) => (c.t === 'text' ? [c.v, c.style] : c))).toEqual(
      V1.sheets[1]!.blocks[0]!.kind === 'table'
        ? V1.sheets[1]!.blocks[0]!.columns.map((c) => [c.label, 'header'])
        : [],
    );
    expect(positions.rows[1]).toEqual([
      text('INV-0101', 'text'),
      text('Cobalt Reef Holdings', 'text'),
      text('Harbor Co-Invest Fund I', 'text'),
      text('Tidewater Capital', 'text'),
      money('12450950.25'),
      money('250000.00'),
      money('0'),
      money('1310499.75'),
      money('14011450.00'),
      text('Jun 30, 2025', 'text'),
      { t: 'empty' },
    ]);
    expect(positions.rows).toHaveLength(1 + FIXED_CONTENT.lines.length);
  });

  it('writes the placeholder as text for a missing figure and a missing date, never zero and never empty', () => {
    const rows = sheet('Positions').rows;
    const [entered, unmarked] = [rows[3], rows[4]];
    expect(entered?.[4]).toEqual(text(MISSING, 'text'));
    expect(unmarked?.slice(7, 10)).toEqual([
      text(MISSING, 'text'),
      text(MISSING, 'text'),
      text(MISSING, 'text'),
    ]);
    // A figure on record that is zero is the number, as stored.
    expect(rows[2]?.[5]).toEqual(money('0'));
  });

  it('writes the placeholder for what was paid in and received when nothing says it (docs/08 section 7)', () => {
    const [first, ...rest] = FIXED_CONTENT.lines;
    const unknown = { ...first!, contributions: null, distributions: null, gainLoss: null };
    const row = sheet('Positions', { ...FIXED_CONTENT, lines: [unknown, ...rest] }).rows[1];
    expect(row?.slice(4, 9)).toEqual([
      money('12450950.25'),
      text(MISSING, 'text'),
      text(MISSING, 'text'),
      text(MISSING, 'text'),
      money('14011450.00'),
    ]);
  });

  it('numbers the notes of the lines in line order, and prints each line its marks', () => {
    expect(fileNotes(FIXED_CONTENT, MISSING)).toEqual([
      {
        mark: '1',
        ref: 'INV-0102',
        code: 'stale_valuation',
        sentence: 'Carried at the mark of Mar 28, 2025, rolled forward for cash flows since.',
      },
      {
        mark: '2',
        ref: 'INV-0103',
        code: 'entered_in_period',
        sentence: FIXED_CONTENT.notes[3]!.text,
      },
      { mark: '3', ref: 'INV-0104', code: 'no_mark', sentence: FIXED_CONTENT.notes[4]!.text },
    ]);
    expect(
      sheet('Positions')
        .rows.slice(1)
        .map((row) => row[10]),
    ).toEqual([{ t: 'empty' }, text('1', 'text'), text('2', 'text'), text('3', 'text')]);
    expect(sheet('Notes').rows.slice(1)).toEqual([
      [
        text('1', 'text'),
        text('INV-0102', 'text'),
        text('Juniper Vale Group', 'text'),
        text('Carried at the mark of Mar 28, 2025, rolled forward for cash flows since.', 'text'),
      ],
      [
        text('2', 'text'),
        text('INV-0103', 'text'),
        text('Saltmarsh Logistics', 'text'),
        text(FIXED_CONTENT.notes[3]!.text, 'text'),
      ],
      [
        text('3', 'text'),
        text('INV-0104', 'text'),
        text('Pinecrest Diagnostics', 'text'),
        text(FIXED_CONTENT.notes[4]!.text, 'text'),
      ],
    ]);
    // A content that cites no note about a line has a notes table of its header alone.
    const uncited = { ...CHANGED_CONTENT, notes: CHANGED_CONTENT.notes.slice(0, 2) };
    expect(sheet('Notes', uncited).rows).toHaveLength(1);
  });

  it("writes the client's share as stored, in the content's order", () => {
    expect(sheet('Client share').rows.slice(1)).toEqual([
      [
        text('INV-0101', 'text'),
        text('Cobalt Reef Holdings', 'text'),
        { t: 'number', v: '0.25', style: 'percent' },
        money('3502862.5'),
      ],
      [
        text('INV-0102', 'text'),
        text('Juniper Vale Group', 'text'),
        { t: 'number', v: '0.25', style: 'percent' },
        money('2043749.88'),
      ],
      [
        text('INV-0103', 'text'),
        text('Saltmarsh Logistics', 'text'),
        { t: 'number', v: '0.1', style: 'percent' },
        money('515000'),
      ],
    ]);
  });

  it('prints nothing for a note the content does not cite, and keeps its cell', () => {
    const uncited = { ...FIXED_CONTENT, notes: FIXED_CONTENT.notes.slice(1) };
    expect(sheet('Cover', uncited).rows[14]).toEqual([text('', 'note')]);
  });

  it('refuses a template the lint would refuse, naming the token', () => {
    const off: ReportTemplate = {
      ...V1,
      sheets: [
        {
          name: 'Cover',
          columnWidths: [20, 20],
          blocks: [{ kind: 'field', label: 'Log', token: 'package.changeLog' }],
        },
      ],
    };
    expect(() => bound(FIXED_CONTENT, off)).toThrow(/package\.changeLog/);
  });
});

describe('the mark status of a line', () => {
  it('is no mark without an end NAV, carried forward where the content footnotes it, and current otherwise', () => {
    expect(FIXED_CONTENT.lines.map((line) => markStateOf(FIXED_CONTENT, line))).toEqual([
      'current',
      'carried',
      'current',
      'none',
    ]);
    // Without the footnote the same line stands on a current mark.
    const unnoted = { ...FIXED_CONTENT, footnotes: [] };
    expect(markStateOf(unnoted, FIXED_CONTENT.lines[1]!)).toBe('current');
    const marks: ReportTemplate = {
      ...V1,
      sheets: [
        {
          name: 'Marks',
          columnWidths: [20],
          blocks: [
            {
              kind: 'table',
              columns: [{ label: 'Mark', token: 'line.markStatus', style: 'text' }],
            },
          ],
        },
      ],
    };
    const rows = bound(FIXED_CONTENT, marks).sheets[0]?.rows.slice(1);
    expect(rows?.map((row) => row[0])).toEqual(
      [MARK_WORDS.current, MARK_WORDS.carried, MARK_WORDS.current, MARK_WORDS.none].map((v) =>
        text(v, 'text'),
      ),
    );
  });
});
