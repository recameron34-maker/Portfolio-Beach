import { writeDocument } from '@pb/docx';
import type { BlockInput, CellInput } from '@pb/docx';
import { TEXT_INSET, textSizeOf, writeDeck } from '@pb/pptx';
import type { ShapeInput, SlideInput, TextSizeName } from '@pb/pptx';
import { oneLineProblem } from '@pb/xlsx/opc';
import {
  DECK_CHARACTER,
  DECK_OPENING_ROWS,
  boxCharacters,
  deckCharacters,
  deckRows,
} from './deck-page.js';
import type { BrandColors, DeckColorRole, DeckSlide } from './deck-page.js';
import { deckColors, slideOf } from './deck.js';
import type { Colors } from './deck.js';
import { DOCX_CHARACTER, documentCharacters } from './document-page.js';
import type { DocumentPage } from './document-page.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';

/*
 * A paper about one deal (docs/04 M5, decision 0041 D33): the paper for the committee, the first
 * look, the minute of a decision and the memo of a closing. What it says is put together once,
 * from the record and from what people wrote, as the few kinds of block below; this file sets
 * those blocks as a Word document or as slides in the look of the report files. Words are wrapped
 * and never cut: a reader of a paper has nothing beside it to look a cut word up in. Nothing here
 * reads a clock or a record: the same paper gives the same bytes.
 */

export interface PaperColumn {
  label: string;
  /** Its part of the width: the columns of a table fill the page between them. */
  width: number;
  align?: 'left' | 'right';
}

export type PaperBlock =
  /** What a person wrote, or a sentence: every line of it is a paragraph. */
  | { kind: 'text'; text: string }
  /** A quiet line: where a figure is from, or that there is nothing on record. */
  | { kind: 'note'; text: string }
  | { kind: 'fields'; rows: readonly { label: string; value: string }[] }
  | {
      kind: 'table';
      columns: readonly PaperColumn[];
      rows: readonly (readonly string[])[];
    };

export interface PaperSection {
  heading: string;
  blocks: readonly PaperBlock[];
}

export interface DealPaper {
  title: string;
  /** The lines under the title: what the paper is, of which day, and who sent it. */
  lead: readonly string[];
  sections: readonly PaperSection[];
}

/** The page of a document and the slide of a deck, as the newest templates of the report files have them. */
export interface PaperLook {
  document: { page: DocumentPage; font: string };
  deck: { slide: DeckSlide; font: string; colors: Colors };
}

/** The template codes a paper takes its look from (config/deal_papers.json, `look`). */
export interface PaperLookCodes {
  document: string;
  deck: string;
}

function newest(file: ReportTemplateFile, code: string, format: 'docx' | 'pptx'): ReportTemplate {
  const found = file.templates
    .filter((t) => t.code === code && t.format === format)
    .sort((a, b) => b.version - a.version)[0];
  if (found === undefined)
    throw new Error(`config/deal_papers.json: look names no ${format} template ${code}`);
  return found;
}

/** A paper is read as pages of text, so its page stands upright whichever way the template's lies. */
function upright(page: DocumentPage): DocumentPage {
  const { width, height } = page;
  return { ...page, width: Math.min(width, height), height: Math.max(width, height) };
}

/** The look of the papers. A code that names no template of its kind stops the process (rule 9). */
export function paperLook(
  file: ReportTemplateFile,
  codes: PaperLookCodes,
  brand: BrandColors,
): PaperLook {
  const document = newest(file, codes.document, 'docx');
  const deck = newest(file, codes.deck, 'pptx');
  if (document.page === undefined || document.font === undefined)
    throw new Error(
      `config/deal_papers.json: the template ${codes.document} has no page or no font`,
    );
  return {
    document: { page: upright(document.page), font: document.font },
    deck: { ...slideOf(deck), colors: deckColors(deck, brand) },
  };
}

/** Words as a file takes them: a character no file can keep is a space. */
function lineOf(text: string): string {
  if (oneLineProblem(text) === null) return text;
  return Array.from(text, (c) => (oneLineProblem(c) === null ? c : ' ')).join('');
}

/** What a person wrote, as paragraphs of one line each. */
const paragraphsOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => lineOf(line).trim())
    .filter((line) => line !== '');

/** The columns of a table fill the width, each by its part of the whole. */
function widthsOf(parts: readonly number[], total: number): number[] {
  const sum = parts.reduce((a, b) => a + b, 0);
  return parts.map((part) => Math.floor((total * part) / sum));
}

const FIELD_PARTS = [3, 7] as const;

/* ---- As a Word document ---- */

const paragraph = (style: 'title' | 'heading1' | 'body' | 'note', text: string): BlockInput => ({
  kind: 'paragraph',
  style,
  runs: [{ text }],
});
const gap: BlockInput = { kind: 'paragraph', style: 'body', runs: [] };

function documentBlocks(block: PaperBlock, total: number): BlockInput[] {
  switch (block.kind) {
    case 'text':
      return paragraphsOf(block.text).map((line) => paragraph('body', line));
    case 'note':
      return paragraphsOf(block.text).map((line) => paragraph('note', line));
    case 'fields':
      return [
        {
          kind: 'table',
          columnWidths: widthsOf(FIELD_PARTS, total),
          rows: block.rows.map(({ label, value }): CellInput[] => [
            { text: lineOf(label), bold: true },
            { text: lineOf(value) },
          ]),
        },
        gap,
      ];
    case 'table': {
      const cells = (row: readonly string[], bold: boolean): CellInput[] =>
        block.columns.map(({ align }, i) => ({
          text: lineOf(row[i] ?? ''),
          ...(align === undefined ? {} : { align }),
          ...(bold ? { bold } : {}),
        }));
      return [
        {
          kind: 'table',
          columnWidths: widthsOf(
            block.columns.map((c) => c.width),
            total,
          ),
          headerRows: 1,
          rows: [
            cells(
              block.columns.map((c) => c.label),
              true,
            ),
            ...block.rows.map((row) => cells(row, false)),
          ],
        },
        gap,
      ];
    }
  }
}

/** The paper as a Word document. */
export function paperDocument(paper: DealPaper, look: PaperLook['document']): Uint8Array {
  const total = documentCharacters(look.page) * DOCX_CHARACTER;
  return writeDocument({
    ...look,
    blocks: [
      paragraph('title', lineOf(paper.title)),
      ...paper.lead.map((line) => paragraph('note', lineOf(line))),
      ...paper.sections.flatMap(({ heading, blocks }) => [
        paragraph('heading1', lineOf(heading)),
        ...blocks.flatMap((block) => documentBlocks(block, total)),
      ]),
    ],
  });
}

/* ---- As slides ---- */

/** Words set in lines of so many characters; one longer than a line is broken where the line ends. */
export function wrapWords(text: string, room: number): string[] {
  const lines: string[] = [];
  let line = '';
  const width = Math.max(1, room);
  for (const word of text.split(' ')) {
    const joined = line === '' ? word : `${line} ${word}`;
    if (Array.from(joined).length <= width) {
      line = joined;
      continue;
    }
    if (line !== '') lines.push(line);
    const letters = Array.from(word);
    while (letters.length > width) lines.push(letters.splice(0, width).join(''));
    line = letters.join('');
  }
  if (line !== '' || lines.length === 0) lines.push(line);
  return lines;
}

interface BoxStyle {
  size: TextSizeName;
  color: DeckColorRole;
  bold?: boolean;
  align?: 'left' | 'right';
}

/** A piece of a section on a slide: the rows of the grid it takes, and what it draws there. */
interface Strip {
  rows: number;
  /** Shapes by their kind; each takes its place on the slide into its name when it is put there. */
  draw: (row: number) => ShapeInput[];
  /** The piece in two, the first no taller than so many rows; null when not one line fits. */
  split: (rows: number) => [Strip, Strip] | null;
  /** The header of a table, drawn again above the lines that go on to the next slide. */
  header?: Strip;
  /** A line of a table is broken only when it is taller than a slide. */
  isKept?: boolean;
}

/** Sets the sections of a paper on slides of one grid. */
class SlideSetter {
  private readonly slides: ShapeInput[][] = [];
  /** The width between the margins, and the rows between them. */
  private readonly width: number;
  private readonly perSlide: number;
  private row = 0;

  constructor(private readonly slide: DeckSlide) {
    this.width = deckCharacters(slide) * DECK_CHARACTER;
    this.perSlide = deckRows(slide);
  }

  result(): SlideInput[] {
    return this.slides.map((shapes) => ({ shapes }));
  }

  /** The height of so many lines of a size: each stands at 1.2 of it, and a point is 12,700 units. */
  private heightOf(lines: number, size: TextSizeName): number {
    return (lines * textSizeOf(size) * 127 * 12) / 10;
  }

  private rowsOf(lines: number, size: TextSizeName): number {
    const height = this.heightOf(lines, size) + 2 * TEXT_INSET.y;
    return Math.max(1, Math.ceil(height / this.slide.rowHeight));
  }

  private linesIn(rows: number, size: TextSizeName): number {
    const height = rows * this.slide.rowHeight - 2 * TEXT_INSET.y;
    return Math.floor(height / this.heightOf(1, size));
  }

  /** Words side by side, each in a column of its own and as tall as the tallest of them. */
  private strip(
    kind: string,
    texts: readonly string[],
    widths: readonly number[],
    styles: readonly BoxStyle[],
    band = false,
  ): Strip {
    const { margins, rowHeight } = this.slide;
    const cells = texts.map((text, i) => {
      const width = widths[i] ?? 0;
      const style: BoxStyle = styles[i] ?? { size: 'body', color: 'text' };
      const x = margins.left + widths.slice(0, i).reduce((a, b) => a + b, 0);
      return { width, style, x, lines: wrapWords(text, boxCharacters(width, style.size)) };
    });
    const rows = Math.max(1, ...cells.map((c) => this.rowsOf(c.lines.length, c.style.size)));
    return {
      rows,
      draw: (row) => {
        const y = margins.top + row * rowHeight;
        const height = rows * rowHeight;
        const across = widths.reduce((a, b) => a + b, 0);
        const behind: ShapeInput = {
          kind: 'rectangle',
          name: 'band',
          offset: { x: margins.left, y },
          extent: { width: across, height },
          fill: 'panel',
        };
        return [
          ...(band ? [behind] : []),
          ...cells.map(({ x, width, style, lines }): ShapeInput => {
            const { size, color, bold, align } = style;
            const text = lines.join(' ');
            const run = { text, size, color, ...(bold === true ? { bold } : {}) };
            return {
              kind: 'textBox',
              name: kind,
              offset: { x, y },
              extent: { width, height },
              anchor: 'top',
              paragraphs: [
                {
                  runs: text === '' ? [] : [run],
                  ...(align === 'right' ? { align } : {}),
                },
              ],
            };
          }),
        ];
      },
      split: (room) => {
        const fits = Math.min(...cells.map((c) => this.linesIn(room, c.style.size)));
        if (fits < 1 || cells.every((c) => c.lines.length <= fits)) return null;
        const part = (from: number, to?: number): Strip =>
          this.strip(
            kind,
            cells.map((c) => c.lines.slice(from, to).join(' ')),
            widths,
            styles,
            band,
          );
        return [part(0, fits), part(fits)];
      },
    };
  }

  private put(strip: Strip): void {
    const shapes = this.slides.at(-1) ?? [];
    for (const shape of strip.draw(this.row))
      shapes.push({ ...shape, name: `${shape.name}.${shapes.length + 1}` });
    this.row += strip.rows;
  }

  private newSlide(heading: string, size: 'title' | 'heading'): void {
    this.slides.push([]);
    this.row = 0;
    const strip = this.strip(size, [heading], [this.width], [{ size, color: 'text', bold: true }]);
    this.put({ ...strip, rows: Math.max(DECK_OPENING_ROWS, strip.rows) });
  }

  /** Puts a piece on the slide, or on a further one under the same heading when it has no room. */
  private place(strip: Strip, heading: string): void {
    let left = strip;
    let isFresh = false;
    for (;;) {
      const room = this.perSlide - this.row;
      const parts =
        left.rows <= room || (strip.isKept === true && !isFresh) ? null : left.split(room);
      if (left.rows <= room || (isFresh && parts === null)) {
        this.put(left);
        return;
      }
      if (parts !== null) {
        this.put(parts[0]);
        left = parts[1];
      }
      this.newSlide(`${heading}, continued`, 'heading');
      if (strip.header !== undefined) this.put(strip.header);
      isFresh = true;
    }
  }

  private strips(block: PaperBlock): Strip[] {
    switch (block.kind) {
      case 'text':
      case 'note': {
        const style: BoxStyle =
          block.kind === 'text'
            ? { size: 'body', color: 'text' }
            : { size: 'small', color: 'muted' };
        return paragraphsOf(block.text).map((line) =>
          this.strip(block.kind, [line], [this.width], [style]),
        );
      }
      case 'fields': {
        const widths = widthsOf(FIELD_PARTS, this.width);
        const styles: BoxStyle[] = [
          { size: 'body', color: 'muted' },
          { size: 'body', color: 'text' },
        ];
        return block.rows.map(({ label, value }) => ({
          ...this.strip('field', [lineOf(label), lineOf(value)], widths, styles),
          isKept: true,
        }));
      }
      case 'table': {
        const widths = widthsOf(
          block.columns.map((c) => c.width),
          this.width,
        );
        const styles = block.columns.map(({ align }): BoxStyle => ({
          size: 'small',
          color: 'text',
          ...(align === undefined ? {} : { align }),
        }));
        const header = this.strip(
          'head',
          block.columns.map((c) => lineOf(c.label)),
          widths,
          styles.map((style) => ({ ...style, bold: true })),
          true,
        );
        return [
          header,
          ...block.rows.map((row) => ({
            ...this.strip(
              'cell',
              block.columns.map((_, i) => lineOf(row[i] ?? '')),
              widths,
              styles,
            ),
            header,
            isKept: true,
          })),
        ];
      }
    }
  }

  set(paper: DealPaper): void {
    const title = lineOf(paper.title);
    this.newSlide(title, 'title');
    for (const line of paper.lead)
      for (const strip of this.strips({ kind: 'note', text: line })) this.place(strip, title);
    paper.sections.forEach((section, i) => {
      const heading = lineOf(section.heading);
      if (i > 0) this.newSlide(heading, 'heading');
      for (const block of section.blocks)
        for (const strip of this.strips(block)) this.place(strip, heading);
    });
  }
}

/** The paper as slides: its first section under the title, and each further one on a slide of its own. */
export function paperDeck(paper: DealPaper, look: PaperLook['deck']): Uint8Array {
  const { slide, font, colors } = look;
  const setter = new SlideSetter(slide);
  setter.set(paper);
  return writeDeck({
    size: { width: slide.width, height: slide.height },
    font,
    colors,
    slides: setter.result(),
  });
}
