import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDocumentLayout } from '@pb/docx';
import type { DocumentLayout } from '@pb/docx';
import { readDeckLayout, textSizeOf } from '@pb/pptx';
import type { DeckLayout } from '@pb/pptx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { paperDeck, paperDocument, paperLook, wrapWords } from './deal-paper.js';
import type { DealPaper } from './deal-paper.js';
import { parseBrandColors } from './deck-page.js';
import type { ReportTemplateFile } from './template.js';

/*
 * A paper about one deal as a Word document and as slides (docs/04 M5, decision 0041 D33). The
 * names are made up. What is held here: both say the same words, nothing a person wrote is cut,
 * whatever its length, and the look is the newest of the report files'.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const BRAND = parseBrandColors((config('brand.json') as { colors: unknown }).colors);
const CODES = { document: 'vehicle_quarterly_document', deck: 'client_summary_deck' };
const LOOK = paperLook(TEMPLATES, CODES, BRAND);

const paper = (over: Partial<DealPaper> = {}): DealPaper => ({
  title: 'Trial Cedar Holdings',
  lead: ['Paper for the investment committee, version 2', 'As of Mar 31, 2026'],
  sections: [
    {
      heading: 'The deal',
      blocks: [
        {
          kind: 'fields',
          rows: [
            { label: 'Sponsor', value: 'Example Growth Partners' },
            { label: 'Answer by', value: 'Apr 17, 2026' },
          ],
        },
      ],
    },
    {
      heading: 'Shares',
      blocks: [
        {
          kind: 'table',
          columns: [
            { label: 'Vehicle', width: 5 },
            { label: 'Share', width: 2, align: 'right' },
          ],
          rows: [
            ['Sample Beach Co-Invest I', 'USD 7,500,000'],
            ['Sample Beach Co-Invest II', 'USD 5,000,000'],
          ],
        },
        { kind: 'note', text: 'Shares are rounded down to USD 1,000.' },
      ],
    },
  ],
  ...over,
});

const wordsOf = (layout: DocumentLayout): string[] =>
  layout.blocks.flatMap((block) =>
    block.kind === 'paragraph'
      ? [block.runs.map((run) => run.text).join('')]
      : block.rows.flatMap((row) => row.map((cell) => cell.text)),
  );
const linesOf = (layout: DeckLayout): string[][] =>
  layout.slides.map((slide) =>
    slide.shapes.flatMap((shape) =>
      shape.kind === 'textBox'
        ? shape.paragraphs.map((p) => p.runs.map((run) => run.text).join(''))
        : [],
    ),
  );
const asDocument = (p: DealPaper): Promise<DocumentLayout> =>
  readDocumentLayout(paperDocument(p, LOOK.document), { inflateRaw: nodeInflateRaw });
const asDeck = (p: DealPaper): Promise<DeckLayout> =>
  readDeckLayout(paperDeck(p, LOOK.deck), { inflateRaw: nodeInflateRaw });

describe('the look of a paper', () => {
  it('takes the page of the newest document template, stood upright, and the slide of the newest deck', () => {
    expect(LOOK.document.page).toMatchObject({ width: 12_240, height: 15_840 });
    expect(LOOK.document.font).toBe('Calibri');
    expect(LOOK.deck.slide).toMatchObject({ width: 12_192_000, height: 6_858_000 });
    expect(LOOK.deck.colors.text).toBe(BRAND['ui.text']);
  });

  it('refuses a code that names no template of its kind', () => {
    expect(() =>
      paperLook(TEMPLATES, { ...CODES, document: 'client_summary_deck' }, BRAND),
    ).toThrow('look names no docx template client_summary_deck');
    expect(() => paperLook(TEMPLATES, { ...CODES, deck: 'no_such_deck' }, BRAND)).toThrow(
      'look names no pptx template no_such_deck',
    );
  });
});

describe('a paper as a Word document', () => {
  it('sets the title, the lines under it, each section under its heading and its rows in order', async () => {
    expect(wordsOf(await asDocument(paper())).filter((line) => line !== '')).toEqual([
      'Trial Cedar Holdings',
      'Paper for the investment committee, version 2',
      'As of Mar 31, 2026',
      'The deal',
      'Sponsor',
      'Example Growth Partners',
      'Answer by',
      'Apr 17, 2026',
      'Shares',
      'Vehicle',
      'Share',
      'Sample Beach Co-Invest I',
      'USD 7,500,000',
      'Sample Beach Co-Invest II',
      'USD 5,000,000',
      'Shares are rounded down to USD 1,000.',
    ]);
  });

  it('makes a paragraph of each line a person wrote, and a space of what no file can keep', async () => {
    const text = 'First line.\r\n\r\nSecond\tline\u0007 here. \n';
    const layout = await asDocument(
      paper({ sections: [{ heading: 'Why this deal', blocks: [{ kind: 'text', text }] }] }),
    );
    expect(wordsOf(layout).slice(4)).toEqual(['First line.', 'Second line  here.']);
  });

  it('gives the same bytes for the same paper', () => {
    expect(paperDocument(paper(), LOOK.document)).toEqual(paperDocument(paper(), LOOK.document));
    expect(paperDeck(paper(), LOOK.deck)).toEqual(paperDeck(paper(), LOOK.deck));
  });
});

describe('a paper as slides', () => {
  it('puts the first section under the title and each further one on a slide of its own', async () => {
    const slides = linesOf(await asDeck(paper()));
    expect(slides).toHaveLength(2);
    expect(slides[0]).toEqual([
      'Trial Cedar Holdings',
      'Paper for the investment committee, version 2',
      'As of Mar 31, 2026',
      'Sponsor',
      'Example Growth Partners',
      'Answer by',
      'Apr 17, 2026',
    ]);
    expect(slides[1]?.[0]).toBe('Shares');
  });

  it('sets nothing on a slide smaller than 12 points, so that it is read across a table', async () => {
    const deck = await asDeck(paper());
    const sizes = deck.slides.flatMap((slide) =>
      slide.shapes.flatMap((shape) =>
        shape.kind === 'textBox'
          ? shape.paragraphs.flatMap((p) =>
              p.runs.map(({ size }) => (size === null ? 0 : textSizeOf(size))),
            )
          : [],
      ),
    );
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBe(1200);
  });

  it('carries long words on to further slides and leaves none of them out', async () => {
    const words = Array.from({ length: 900 }, (_, i) => `word${i}`);
    const deck = await asDeck(
      paper({
        sections: [{ heading: 'Why this deal', blocks: [{ kind: 'text', text: words.join(' ') }] }],
      }),
    );
    const slides = linesOf(deck);
    expect(slides.length).toBeGreaterThan(1);
    for (const slide of slides.slice(1)) expect(slide[0]).toBe('Why this deal, continued');
    const said = slides.flatMap((slide, i) => slide.slice(i === 0 ? 3 : 1)).join(' ');
    expect(said.split(' ')).toEqual(words);
  });

  it('repeats the header of a table over the lines that go on, each line whole', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`Sample vehicle ${i + 1}`, `USD ${i + 1}`]);
    const columns = [
      { label: 'Vehicle', width: 5 },
      { label: 'Share', width: 2, align: 'right' as const },
    ];
    const slides = linesOf(
      await asDeck(
        paper({ sections: [{ heading: 'Shares', blocks: [{ kind: 'table', columns, rows }] }] }),
      ),
    );
    expect(slides.length).toBeGreaterThan(2);
    for (const slide of slides.slice(1))
      expect(slide.slice(0, 3)).toEqual(['Shares, continued', 'Vehicle', 'Share']);
    expect(slides.flatMap((s) => s.filter((line) => line.startsWith('Sample')))).toEqual(
      rows.map((row) => row[0]),
    );
  });

  it('breaks a line of a table that is taller than a slide, and keeps every word of it', async () => {
    const words = Array.from({ length: 600 }, (_, i) => `reason${i}`);
    const slides = linesOf(
      await asDeck(
        paper({
          sections: [
            {
              heading: 'Earlier deals',
              blocks: [
                {
                  kind: 'table',
                  columns: [
                    { label: 'Deal', width: 3 },
                    { label: 'Why', width: 2 },
                  ],
                  rows: [['Trial Birch Holdings', words.join(' ')]],
                },
              ],
            },
          ],
        }),
      ),
    );
    const said = slides
      .flatMap((slide) => slide.filter((line) => line.startsWith('reason')))
      .join(' ');
    expect(said.split(' ')).toEqual(words);
  });
});

describe('wrapWords', () => {
  it('fills each line with whole words and breaks only a word longer than a line', () => {
    expect(wrapWords('one two three four', 9)).toEqual(['one two', 'three', 'four']);
    expect(wrapWords('abcdefghij kl', 4)).toEqual(['abcd', 'efgh', 'ij', 'kl']);
    expect(wrapWords('', 9)).toEqual(['']);
  });
});
