import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writeDocument } from '@pb/docx';
import type { DocumentInput } from '@pb/docx';
import { writeDeck } from '@pb/pptx';
import type { DeckInput } from '@pb/pptx';
import { cellReference, numberFormatOf, writeStyledWorkbook } from '@pb/xlsx';
import type { StyledWorkbookInput } from '@pb/xlsx';
import { bindTemplate, markStateOf } from './bind.js';
import type { FileContent } from './bind.js';
import { bindDeck } from './deck.js';
import { bindDocument } from './document.js';
import { FIXED_CONTENT, FIXED_LOCK } from './fixtures/package-content.js';
import { packageFilesRenderer, renderSettingsOf } from './render.js';
import type { PackageFile } from './render.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { contentVehicles, vehicleContent } from './vehicles.js';

/*
 * The samples the Python readers open (decision 0031, D2; slice S26). The engine makes three
 * files of its fixed fixture content with the kept lock its own tests use: the client workbook,
 * the document of the content's second vehicle (whose lines have missing figures) and the
 * summary deck. expected.json is written here from the very cells, blocks and boxes those files
 * are written from, never typed by hand: for the workbook, each figure's cell, decimal string and
 * number format, each missing figure's cell and each text; for the document, its blocks in order
 * and each figure's decimal string and style; for the deck, each text box by slide and name.
 * apps/worker-py/tests/test_report_files.py opens the files with openpyxl, python-docx and
 * python-pptx and compares what each reads with it.
 *
 * A committed sample that is not what the engine makes today fails here, by its name. The
 * command in REWRITE writes them all again, as a snapshot is updated.
 */

const REWRITE =
  'PB_WRITE_PYTHON_SAMPLES=1 pnpm exec vitest run packages/report-engine/src/python-samples.test.ts';
const WRITE = process.env.PB_WRITE_PYTHON_SAMPLES === '1';
const SAMPLES = new URL('../../../apps/worker-py/tests/samples/', import.meta.url);

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const SETTINGS = renderSettingsOf(config('definitions.json'), config('brand.json'));
const CONTENT: FileContent = FIXED_CONTENT;

/** The files of the fixed content as an approval keeps them, made by the renderer the API and the preview use. */
function madeFiles(): PackageFile[] {
  const made = packageFilesRenderer(SETTINGS)(FIXED_CONTENT, TEMPLATES, FIXED_LOCK);
  if ('refused' in made) throw new Error(`the fixture makes no file: ${made.refused}`);
  return made;
}
const MADE = madeFiles();
/** The vehicle whose document is the sample: the content's second, which has missing figures. */
const VEHICLE = contentVehicles(CONTENT).find((v) => v.ref === '2')!;

function fileOf(code: string, vehicleRef: string | null = null): PackageFile {
  const file = MADE.find((f) => f.code === code && f.vehicleRef === vehicleRef);
  if (file === undefined) throw new Error(`the renderer made no ${code} file`);
  return file;
}
function templateOf(file: PackageFile): ReportTemplate {
  const template = TEMPLATES.templates.find(
    (t) => t.code === file.code && t.version === file.templateVersion,
  );
  if (template === undefined) throw new Error(`no ${file.code} version ${file.templateVersion}`);
  return template;
}

const WORKBOOK = fileOf('client_quarterly_workbook');
const DOCUMENT = fileOf('vehicle_quarterly_document', VEHICLE.ref);
const DECK = fileOf('client_summary_deck');
const CUT = vehicleContent(CONTENT, VEHICLE.name);

/** The cells a template binds of a content: what every format of the file is written from. */
const cellsOf = (file: PackageFile, content: FileContent): StyledWorkbookInput =>
  bindTemplate(templateOf(file), content, FIXED_LOCK, SETTINGS);
const WORKBOOK_CELLS = cellsOf(WORKBOOK, CONTENT);
const DOCUMENT_CELLS = cellsOf(DOCUMENT, CUT);
const DECK_CELLS = cellsOf(DECK, CONTENT);
const DOCUMENT_INPUT: DocumentInput = bindDocument(templateOf(DOCUMENT), DOCUMENT_CELLS).document;
const DECK_INPUT: DeckInput = bindDeck(templateOf(DECK), DECK_CELLS, {
  brand: SETTINGS.brand,
  states: CONTENT.lines.map((line) => markStateOf(CONTENT, line)),
}).deck;

const NAMES = {
  workbook: 'client_quarterly_workbook.xlsx',
  document: 'vehicle_quarterly_document.docx',
  deck: 'client_summary_deck.pptx',
} as const;

/** Every cell of the workbook that holds something, by its sheet and its cell reference. */
function workbookSays(cells: StyledWorkbookInput) {
  const figures: { sheet: string; cell: string; decimal: string; format: string }[] = [];
  const missing: { sheet: string; cell: string }[] = [];
  const texts: { sheet: string; cell: string; text: string }[] = [];
  for (const sheet of cells.sheets)
    sheet.rows.forEach((row, r) =>
      row.forEach((cell, column) => {
        const at = { sheet: sheet.name, cell: cellReference({ row: r, column }) };
        if (cell.t === 'number')
          figures.push({ ...at, decimal: cell.v, format: numberFormatOf(cell.style) });
        else if (cell.t === 'text' && cell.v === SETTINGS.missing) missing.push(at);
        else if (cell.t === 'text') texts.push({ ...at, text: cell.v });
      }),
    );
  return { sheets: cells.sheets.map((s) => s.name), figures, missing, texts };
}

/** Every figure of a file's cells, as its decimal string and the style it is shown in. */
const figuresOf = (cells: StyledWorkbookInput): { decimal: string; style: string }[] =>
  cells.sheets.flatMap((sheet) =>
    sheet.rows.flatMap((row) =>
      row.flatMap((cell) => (cell.t === 'number' ? [{ decimal: cell.v, style: cell.style }] : [])),
    ),
  );

const EXPECTED = {
  placeholder: SETTINGS.missing,
  workbook: { file: NAMES.workbook, ...workbookSays(WORKBOOK_CELLS) },
  document: {
    file: NAMES.document,
    blocks: DOCUMENT_INPUT.blocks.map((block) =>
      block.kind === 'paragraph'
        ? { paragraph: block.runs.map((run) => run.text).join('') }
        : { table: block.rows.map((row) => row.map((cell) => cell.text)) },
    ),
    figures: figuresOf(DOCUMENT_CELLS),
  },
  deck: {
    file: NAMES.deck,
    slides: DECK_INPUT.slides.map((slide) =>
      slide.shapes.flatMap((shape) =>
        shape.kind === 'textBox'
          ? [
              {
                name: shape.name,
                text: shape.paragraphs
                  .map((p) => p.runs.map((run) => run.text).join(''))
                  .join('\n'),
              },
            ]
          : [],
      ),
    ),
  },
};

const SAMPLE_FILES: readonly [string, Uint8Array][] = [
  [NAMES.workbook, WORKBOOK.bytes],
  [NAMES.document, DOCUMENT.bytes],
  [NAMES.deck, DECK.bytes],
  ['expected.json', new TextEncoder().encode(`${JSON.stringify(EXPECTED, null, 2)}\n`)],
];

// The rewrite: the samples are written before they are compared, and nothing else is left beside them.
if (WRITE) {
  mkdirSync(SAMPLES, { recursive: true });
  const kept = new Set(SAMPLE_FILES.map(([name]) => name));
  for (const name of readdirSync(SAMPLES)) if (!kept.has(name)) rmSync(new URL(name, SAMPLES));
  for (const [name, bytes] of SAMPLE_FILES) writeFileSync(new URL(name, SAMPLES), bytes);
}

describe('the samples the Python readers open (decision 0031, D2)', () => {
  it('describes the bytes it keeps: each file is written from the cells, blocks and boxes expected.json is', () => {
    expect(writeStyledWorkbook(WORKBOOK_CELLS)).toEqual(WORKBOOK.bytes);
    expect(writeDocument(DOCUMENT_INPUT)).toEqual(DOCUMENT.bytes);
    expect(writeDeck(DECK_INPUT)).toEqual(DECK.bytes);
  });

  it('covers a figure of each style, a missing figure and a text in every file', () => {
    const { figures, missing, texts } = EXPECTED.workbook;
    expect(new Set(figures.map((f) => f.format)).size).toBe(3);
    expect(missing.length).toBeGreaterThan(0);
    expect(texts.length).toBeGreaterThan(0);
    expect(new Set(EXPECTED.document.figures.map((f) => f.style))).toEqual(
      new Set(['money', 'percent', 'integer']),
    );
    expect(JSON.stringify(EXPECTED.document.blocks)).toContain(JSON.stringify(SETTINGS.missing));
    expect(EXPECTED.deck.slides.flat().some((box) => box.text !== '')).toBe(true);
  });

  it('keeps the four samples and nothing else beside them', () => {
    const held = existsSync(SAMPLES) ? readdirSync(SAMPLES).sort() : [];
    expect(
      held,
      `apps/worker-py/tests/samples is not the four samples; rewrite with: ${REWRITE}`,
    ).toEqual(SAMPLE_FILES.map(([name]) => name).sort());
  });

  it.each(SAMPLE_FILES)('%s is what the engine makes of its fixture content', (name, bytes) => {
    const at = new URL(name, SAMPLES);
    const kept = existsSync(at) ? new Uint8Array(readFileSync(at)) : null;
    expect(
      kept !== null && Buffer.compare(kept, bytes) === 0,
      `apps/worker-py/tests/samples/${name} is missing or not what the engine makes; rewrite the samples with: ${REWRITE}`,
    ).toBe(true);
  });
});
