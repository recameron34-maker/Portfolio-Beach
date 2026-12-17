import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STATISTIC_NAMES } from '@pb/contracts';
import {
  TEMPLATE_STYLES,
  TEMPLATE_TOKENS,
  lintTemplates,
  statisticsOf,
  templateContentVersion,
  templateKey,
} from './template.js';
import type { ReportTemplate, ReportTemplateFile, TemplateBlock } from './template.js';

/*
 * The template lint (decision 0031, D6; docs/04 M19: "a template cannot contain free-text
 * disclosure (lint)"). A template holds short labels, tokens of a closed list, styles of a
 * closed list and notes by code, so no sentence a client reads can be typed into one.
 */

const shipped = (): ReportTemplateFile =>
  JSON.parse(
    readFileSync(new URL('../../../config/report_templates.json', import.meta.url), 'utf8'),
  ) as ReportTemplateFile;

/** The sheet that prints a package's lock, which every file of a package prints once. */
const LOCK_SHEET: ReportTemplate['sheets'][number] = {
  name: 'Lock',
  columnWidths: [20, 40],
  blocks: [
    { kind: 'field', label: 'Content hash', token: 'lock.contentHash' },
    { kind: 'field', label: 'Approved on', token: 'lock.approvedOn' },
  ],
};

/** A small template that passes, to change one thing in; a package's also prints its lock. */
const template = (blocks: TemplateBlock[], over: Partial<ReportTemplate> = {}): ReportTemplate => {
  const sheets = over.sheets ?? [{ name: 'Cover', columnWidths: [20, 40, 20], blocks }];
  const ofPackage = (over.content ?? 'package') === 'package';
  const printed = new Set(
    sheets.flatMap((sheet) => sheet.blocks.map((b) => (b.kind === 'field' ? b.token : ''))),
  );
  const lock = {
    ...LOCK_SHEET,
    blocks: LOCK_SHEET.blocks.filter((b) => !printed.has(b.kind === 'field' ? b.token : '')),
  };
  return {
    code: 'sample_workbook',
    version: 1,
    format: 'xlsx',
    title: 'Sample report',
    bases: ['gross'],
    ...over,
    sheets: ofPackage ? [...sheets, lock] : sheets,
  };
};
const file = (...templates: ReportTemplate[]): ReportTemplateFile => ({
  labelMaxLength: 24,
  templates,
});
const lint = (
  blocks: TemplateBlock[],
  over: Partial<ReportTemplate> = {},
  labelMaxLength = 24,
): string[] => lintTemplates({ ...file(template(blocks, over)), labelMaxLength });

const FIELD: TemplateBlock = { kind: 'field', label: 'Client', token: 'client.name' };
const TABLE: TemplateBlock = {
  kind: 'table',
  columns: [
    { label: 'Investment number', token: 'line.ref', style: 'text' },
    { label: 'End NAV (USD)', token: 'line.endNav', style: 'money' },
  ],
};

/** JSON with every object's keys in order, so a hash does not move with the order they were typed in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/**
 * The hash of every template version in config/report_templates.json. A version is never
 * changed once a package may name it: a change is a new version beside the old one, with its
 * own line here, and the lines already here stay as they are.
 */
const ON_RECORD: Readonly<Record<string, string>> = {
  'client_quarterly_workbook.v1':
    '728c033e253b9a57a028fde3daeb848673c150601ef71b836a512c4d38ba2d77',
  'weekly_workbook.v1': '9cc56ce1d9427a87e4c240e47d73b3b00427a57af31995db4e3660f4227b72bf',
  'weekly_pdf.v1': '63555962a06d707b3e6fb6ba23ce522876f3c94110c5eb39562dbe0ae41741d2',
  'vehicle_quarterly_document.v1':
    '3518f108700b69187337841ab666a6464d2f5e41e23299939db3dc518fd5bfca',
  'client_summary_deck.v1': '1de5eec78be305f567e88d184c5c9df808d8f6c0ce31eaf219a1e3ad8059b1ad',
  'weekly_workbook.v2': 'fbd357bd1f9c4e4eb36e18c146f0927d6a67a6248234e4395534f358b5dbc3fc',
  'weekly_pdf.v2': 'd9be72f382524c7a453d74b4d26f64ffcb5a721b32970b3ad699ce88d4a4d4a4',
  'vehicle_quarterly_document.v2':
    '7dc85a64b76e97340f35ba905bb3fced74c1556b954a13c88437c1cb06990ded',
  'client_summary_deck.v2': 'b0079d33fcca1fffa95012e50b8be8b06a6735c0c58327dbf06b6bd3655fbf7b',
  'weekly_workbook.v3': 'f5869632e2a8f81b9b48301c00c6175e56cdf746b92ec40bbf748c59e9d86fee',
  'weekly_pdf.v3': '550e8bf9fff6e177c5e4cb9d1e75989d9e5229298bd71dc2e75d2d1431075a5f',
  'weekly_workbook.v4': '1ed5a1f2d035cdbaad93a38f127a08952d821d82d459ad0ee2eebf28510ce428',
  'weekly_pdf.v4': '5a9a983a3c396450091377a51dc8ac8e6b7dd89097ea886a79d72dcdd226d820',
};

describe('lintTemplates', () => {
  it('passes the shipped templates', () => {
    expect(lintTemplates(shipped())).toEqual([]);
  });

  it('passes a small template of every block kind', () => {
    const blocks: TemplateBlock[] = [
      { kind: 'title' },
      { kind: 'gap' },
      FIELD,
      { kind: 'note', code: 'classification' },
      TABLE,
    ];
    expect(lint(blocks)).toEqual([]);
  });

  it('refuses a label that ends a sentence, wherever the label is', () => {
    for (const end of ['.', '?', '!']) {
      expect(lint([{ ...FIELD, label: `Client${end}` }])).toEqual([
        expect.stringContaining(
          'sample_workbook v1, sheet Cover, block 1: the label ends a sentence',
        ),
      ]);
    }
    expect(lint([FIELD], { title: 'These figures are final.' })).toEqual([
      expect.stringContaining('sample_workbook v1: the title ends a sentence'),
    ]);
    const column = { label: 'Is it final?', token: 'line.ref', style: 'text' };
    expect(lint([{ kind: 'table', columns: [column] }])).toEqual([
      expect.stringContaining('block 1, column 1: the label ends a sentence'),
    ]);
  });

  it('refuses a label that holds the end of a sentence anywhere, whatever closes it', () => {
    for (const label of [
      'Not audited. See your agreement',
      'Is it final? Ask us',
      'Final (not audited.)',
      'Read "the terms." first',
    ]) {
      const problems = lint([{ ...FIELD, label }], undefined, 40);
      expect(problems, label).toEqual([
        expect.stringContaining('block 1: the label holds the end of a sentence'),
      ]);
      expect(problems.join(' '), label).not.toContain(label);
    }
    // A point inside a figure or a code ends nothing.
    expect(lint([{ ...FIELD, label: 'Content hash (SHA-256)' }])).toEqual([]);
    expect(lint([{ ...FIELD, label: 'Rate at 1.5x' }])).toEqual([]);
  });

  it('refuses a label of more words than a label has: a clause with a verb is a sentence without its point', () => {
    expect(
      lint([{ ...FIELD, label: 'Past results do not predict returns' }], undefined, 40),
    ).toEqual([expect.stringContaining('block 1: the label holds more than 5 words')]);
    // The longest label of the shipped file has four words.
    expect(lint([{ ...FIELD, label: 'Gain or loss (USD)' }])).toEqual([]);
    expect(lint([{ ...FIELD, label: 'One two three four five' }])).toEqual([]);
  });

  it('holds the limit to a ceiling of its own: a file cannot raise the limit it is linted with', () => {
    // Three sentences in 140 characters, closed by a bracket, under a limit of 5,000.
    const long =
      'These figures are not audited and may change. Past results say nothing of the future. Please read the full agreement before acting (see it.)';
    expect(long).toHaveLength(140);
    const problems = lint([{ ...FIELD, label: long }], undefined, 5000);
    expect(problems).toEqual([
      'labelMaxLength is 5000, above the 40 characters a label may hold',
      expect.stringContaining('block 1: the label is longer than 40 characters'),
    ]);
    expect(problems.join(' ')).not.toContain(long);
    expect(lint([FIELD], undefined, 40)).toEqual([]);
  });

  it('refuses a label longer than the limit, and never prints it', () => {
    const long = 'A label that runs on well past the limit';
    const problems = lint([{ ...FIELD, label: long }]);
    expect(problems).toEqual([expect.stringContaining('the label is longer than 24 characters')]);
    expect(problems.join(' ')).not.toContain(long);
    expect(lint([{ ...FIELD, label: 'x'.repeat(24) }])).toEqual([]);
  });

  it('refuses a token outside the closed list', () => {
    expect(lint([{ ...FIELD, token: 'package.changeLog' }])).toEqual([
      expect.stringContaining('block 1: "package.changeLog" is not a token'),
    ]);
    const column = { label: 'Reason', token: 'line.overrideReason', style: 'text' };
    expect(lint([{ kind: 'table', columns: [column] }])).toEqual([
      expect.stringContaining('column 1: "line.overrideReason" is not a token'),
    ]);
    expect(Object.keys(TEMPLATE_TOKENS)).not.toContain('package.changeLog');
  });

  it('holds a statistic token for each name of the register, and refuses any other (decision 0031 S29)', () => {
    const statistic = 'stat.co_investments_completed';
    expect(Object.keys(TEMPLATE_TOKENS).filter((t) => t.startsWith('stat.'))).toEqual(
      STATISTIC_NAMES.map((name) => `stat.${name}`),
    );
    expect(lint([{ ...FIELD, label: 'Co-investments completed', token: statistic }])).toEqual([]);
    expect(lint([{ ...FIELD, label: 'Deals closed', token: 'stat.deals_closed' }])).toEqual([
      expect.stringContaining('block 1: "stat.deals_closed" is not a token'),
    ]);
    // A statistic is about the package as a whole, so it is never a column of a table.
    const column = { label: 'Completed', token: statistic, style: 'text' };
    expect(lint([{ kind: 'table', columns: [column] }])).toEqual([
      expect.stringContaining(`column 1: "${statistic}" is not a token of a table`),
    ]);
  });

  it('names the statistics a template cites, and the first content version it can be made of', () => {
    const documents = shipped().templates.filter((t) => t.code === 'vehicle_quarterly_document');
    expect(documents.map((t) => [t.version, templateContentVersion(t), statisticsOf(t)])).toEqual([
      [1, 1, []],
      [2, 5, ['co_investments_completed']],
    ]);
    // Version 2 is version 1 with the one field citing the statistic, its label column two
    // characters wider to hold the label on one line, and nothing else changed.
    const [one, two] = documents;
    expect([one?.sheets[0]?.columnWidths, two?.sheets[0]?.columnWidths]).toEqual([
      [28, 86],
      [30, 84],
    ]);
    const blocks = (t: ReportTemplate | undefined) => t?.sheets[0]?.blocks ?? [];
    expect(
      blocks(two).filter((b) => !blocks(one).some((o) => JSON.stringify(o) === JSON.stringify(b))),
    ).toEqual([
      {
        kind: 'field',
        label: 'Firm co-investments completed',
        token: 'stat.co_investments_completed',
      },
    ]);
    expect(two?.sheets.slice(1)).toEqual(one?.sheets.slice(1));
    expect(templateContentVersion(template([FIELD]))).toBe(1);
  });

  it('refuses a field that takes a token of a table, and a table over two kinds of rows', () => {
    expect(lint([{ ...FIELD, token: 'line.ref' }])).toEqual([
      expect.stringContaining('block 1: "line.ref" is a token of a table'),
    ]);
    const columns = [
      { label: 'Investment number', token: 'line.ref', style: 'text' },
      { label: 'Share of NAV (USD)', token: 'clientLine.nav', style: 'money' },
      { label: 'Client', token: 'client.name', style: 'text' },
    ];
    expect(lint([{ kind: 'table', columns }])).toEqual([
      expect.stringContaining('column 2: "clientLine.nav" is not a token of the rows of column 1'),
      expect.stringContaining('column 3: "client.name" is not a token of a table'),
    ]);
  });

  it('refuses a note that is not a code, and the note that is filled line by line', () => {
    const sentence = 'Past performance is no guide to the future';
    const problems = lint([{ kind: 'note', code: sentence }]);
    expect(problems).toEqual([expect.stringContaining('block 1: the note is not a note code')]);
    expect(problems.join(' ')).not.toContain(sentence);
    expect(lint([{ kind: 'note', code: 'stale_valuation' }])).toEqual([
      expect.stringContaining('block 1: the note stale_valuation is filled line by line'),
    ]);
  });

  it('refuses two tables on a sheet, and any block after a table', () => {
    expect(lint([TABLE, TABLE])).toEqual([
      expect.stringContaining('block 2: a sheet holds one table, as its last block'),
    ]);
    expect(lint([TABLE, { kind: 'gap' }, FIELD])).toEqual([
      expect.stringContaining('block 2: a sheet holds one table, as its last block'),
      expect.stringContaining('block 3: a sheet holds one table, as its last block'),
    ]);
  });

  it('refuses a style outside the closed list, and one its token cannot take', () => {
    const column = (style: string, token = 'line.endNav') => ({ label: 'End NAV', token, style });
    expect(lint([{ kind: 'table', columns: [column('currency')] }])).toEqual([
      expect.stringContaining('column 1: "currency" is not a style'),
    ]);
    expect(lint([{ kind: 'table', columns: [column('text')] }])).toEqual([
      expect.stringContaining('column 1: the style text does not fit the token line.endNav'),
    ]);
    expect(lint([{ kind: 'table', columns: [column('money', 'line.ref')] }])).toEqual([
      expect.stringContaining('column 1: the style money does not fit the token line.ref'),
    ]);
    expect(TEMPLATE_STYLES).toContain('money');
  });

  it('refuses a version listed twice, a basis listed twice and a sheet name a workbook cannot hold', () => {
    const one = template([FIELD]);
    expect(lintTemplates(file(one, one))).toEqual([
      expect.stringContaining('sample_workbook v1 is listed twice'),
    ]);
    expect(lint([FIELD], { bases: ['gross', 'gross'] })).toEqual([
      expect.stringContaining('the basis gross is listed twice'),
    ]);
    const sheets = [
      { name: 'Cover', columnWidths: [20], blocks: [FIELD] },
      { name: 'cover', columnWidths: [20], blocks: [FIELD] },
      { name: 'A/B', columnWidths: [20], blocks: [FIELD] },
    ];
    expect(lint([], { sheets })).toEqual([
      expect.stringContaining('sheet cover: two sheets share the name'),
      expect.stringContaining('sheet A/B: a sheet name cannot contain /'),
    ]);
  });

  it('refuses a table wider than the widths its sheet gives', () => {
    const sheets = [{ name: 'Lines', columnWidths: [20], blocks: [TABLE] }];
    expect(lint([], { sheets })).toEqual([
      expect.stringContaining('sheet Lines, block 1: 2 columns over 1 width'),
    ]);
  });
});

describe('lintTemplates, a template of a weekly issue', () => {
  const weekly = (blocks: TemplateBlock[]): string[] => lint(blocks, { content: 'weekly_issue' });
  const table = (...columns: [token: string, style: string][]): TemplateBlock => ({
    kind: 'table',
    columns: columns.map(([token, style]) => ({ label: 'Column', token, style })),
  });

  it('takes the tokens and the note of an issue', () => {
    expect(
      weekly([
        { kind: 'field', label: 'As of', token: 'issue.asOf' },
        { kind: 'note', code: 'classification' },
        table(['mover.ref', 'text'], ['mover.fairValue', 'money'], ['mover.change', 'percent']),
      ]),
    ).toEqual([]);
  });

  it('refuses a token of a package, and a package refuses a token of an issue', () => {
    expect(weekly([FIELD])).toEqual([
      expect.stringContaining('block 1: "client.name" is not a token'),
    ]);
    expect(lint([{ kind: 'field', label: 'As of', token: 'issue.asOf' }])).toEqual([
      expect.stringContaining('block 1: "issue.asOf" is not a token'),
    ]);
  });

  it('refuses a note of a package, a field over a table token and a table over two kinds of rows', () => {
    expect(weekly([{ kind: 'note', code: 'basis_gross' }])).toEqual([
      expect.stringContaining('block 1: the note is not a note code'),
    ]);
    expect(weekly([{ kind: 'field', label: 'Company', token: 'mover.company' }])).toEqual([
      expect.stringContaining('"mover.company" is a token of a table'),
    ]);
    expect(weekly([table(['mover.ref', 'text'], ['vehicle.nav', 'money'])])).toEqual([
      expect.stringContaining('column 2: "vehicle.nav" is not a token of the rows of column 1'),
    ]);
  });

  it('writes a multiple in the two-place number style, and in no other', () => {
    expect(weekly([table(['vehicle.name', 'text'], ['vehicle.grossMoic', 'money'])])).toEqual([]);
    expect(weekly([table(['vehicle.name', 'text'], ['vehicle.grossMoic', 'percent'])])).toEqual([
      expect.stringContaining('the style percent does not fit the token vehicle.grossMoic'),
    ]);
  });

  it('refuses a PDF of a package: only a weekly issue has a PDF', () => {
    expect(lint([FIELD], { format: 'pdf' })).toEqual([
      'sample_workbook v1: a template of a package is a workbook or a document',
    ]);
  });

  it('refuses a template bound to a kind of content it does not know', () => {
    expect(lint([FIELD], { content: 'client_letter' as never })).toEqual([
      expect.stringContaining('sample_workbook v1: "client_letter" is not a kind of content'),
    ]);
  });
});

describe('lintTemplates, a document', () => {
  const PAGE = {
    width: 12240,
    height: 15840,
    margins: { top: 1440, right: 1200, bottom: 1440, left: 1200 },
  };
  const DOCUMENT = { format: 'docx', per: 'vehicle', page: PAGE, font: 'Calibri' } as const;
  const VEHICLE: TemplateBlock = { kind: 'field', label: 'Vehicle', token: 'file.vehicle' };
  const document = (blocks: TemplateBlock[], over: Partial<ReportTemplate> = {}): string[] =>
    lint(blocks, { ...DOCUMENT, ...over });

  it('takes a document of a package, made for each vehicle, with its page and its font', () => {
    expect(
      document([
        { kind: 'title' },
        FIELD,
        VEHICLE,
        { kind: 'gap' },
        { kind: 'note', code: 'classification' },
        TABLE,
      ]),
    ).toEqual([]);
  });

  it('refuses a document without a page or a font, and a page or a font on a workbook', () => {
    const { page: _page, ...unpaged } = DOCUMENT;
    const { font: _font, ...unnamed } = DOCUMENT;
    expect(lint([FIELD], unpaged)).toEqual([
      'sample_workbook v1: a document names its page and its font',
    ]);
    expect(lint([FIELD], unnamed)).toEqual([
      'sample_workbook v1: a document names its page and its font',
    ]);
    expect(lint([FIELD], { page: PAGE })).toEqual([
      'sample_workbook v1: only a document names a page or a font',
    ]);
    expect(lint([FIELD], { font: 'Calibri' })).toEqual([
      'sample_workbook v1: only a document names a page or a font',
    ]);
  });

  it('refuses columns wider than the text of the page', () => {
    // The page keeps 9840 twentieths of a point between its margins: 82 characters of 120.
    const sheets = (columnWidths: number[]) => [{ name: 'Cover', columnWidths, blocks: [FIELD] }];
    expect(document([], { sheets: sheets([20, 62]) })).toEqual([]);
    expect(document([], { sheets: sheets([20, 63]) })).toEqual([
      'sample_workbook v1, sheet Cover: the widths add up to 83 characters and the page holds 82',
    ]);
  });

  it('refuses a table straight after a field: a document keeps a paragraph between two tables', () => {
    expect(document([FIELD, TABLE])).toEqual([
      'sample_workbook v1, sheet Cover, block 2: a table follows a field with no gap between',
    ]);
    expect(lint([FIELD, TABLE])).toEqual([]);
  });

  it('refuses the vehicle of a file where a file is of the whole package, and a file per vehicle of an issue', () => {
    expect(lint([VEHICLE])).toEqual([
      'sample_workbook v1, sheet Cover, block 1: "file.vehicle" is a token of a template made for each vehicle',
    ]);
    expect(lint([VEHICLE], { per: 'vehicle' })).toEqual([]);
    expect(lint([{ kind: 'gap' }], { content: 'weekly_issue', per: 'vehicle' })).toEqual([
      'sample_workbook v1: only a template of a package is made for each vehicle',
    ]);
    expect(
      lint([{ kind: 'gap' }], { ...DOCUMENT, content: 'weekly_issue', per: undefined }),
    ).toEqual(['sample_workbook v1: a template of a weekly issue is a workbook or a PDF']);
  });
});

describe('lintTemplates, a deck', () => {
  const SLIDE = {
    width: 12192000,
    height: 6858000,
    margins: { top: 457200, right: 609600, bottom: 457200, left: 609600 },
    rowHeight: 320040,
  };
  const COLORS = {
    text: 'ui.text',
    muted: 'ui.muted',
    panel: 'brand.sand',
    track: 'brand.sand',
    bar: 'chartSeries.1',
    markCurrent: 'status.good',
    markCarried: 'status.watch',
    markNone: 'chartMuted',
  };
  const DECK = { format: 'pptx', slide: SLIDE, font: 'Calibri', colors: COLORS } as const;
  const BARS: TemplateBlock = {
    kind: 'table',
    columns: [
      { label: 'Investment number', token: 'line.ref', style: 'text' },
      { label: 'End NAV (USD)', token: 'line.endNav', style: 'money' },
    ],
    bar: { label: 'Share of largest', token: 'line.endNav' },
  };
  const deck = (blocks: TemplateBlock[], over: Partial<ReportTemplate> = {}): string[] =>
    lint(blocks, { ...DECK, ...over });

  it('takes a deck of a package with its slide, its font and its colours', () => {
    expect(deck([{ kind: 'title' }, FIELD, { kind: 'gap' }, TABLE])).toEqual([]);
    expect(deck([BARS])).toEqual([]);
    expect(
      deck([
        {
          kind: 'table',
          columns: [{ label: 'Mark', token: 'line.markStatus', style: 'text' }],
        },
      ]),
    ).toEqual([]);
  });

  it('refuses a deck without a slide, a font or its colours, those on another format, and a deck of an issue', () => {
    const says = ['sample_workbook v1: a deck names its slide, its font and its colours'];
    const { slide: _slide, ...unsized } = DECK;
    const { font: _font, ...unnamed } = DECK;
    const { colors: _colors, ...plain } = DECK;
    expect(lint([FIELD], unsized)).toEqual(says);
    expect(lint([FIELD], unnamed)).toEqual(says);
    expect(lint([FIELD], plain)).toEqual(says);
    expect(lint([FIELD], { slide: SLIDE })).toEqual([
      'sample_workbook v1: only a deck names a slide or colours',
    ]);
    expect(lint([FIELD], { colors: COLORS })).toEqual([
      'sample_workbook v1: only a deck names a slide or colours',
    ]);
    expect(lint([{ kind: 'gap' }], { ...DECK, content: 'weekly_issue' })).toEqual([
      'sample_workbook v1: a template of a weekly issue is a workbook or a PDF',
    ]);
  });

  it('refuses a colour that is no key of the brand, a role it does not know and a role left out', () => {
    const { bar: _bar, ...short } = COLORS;
    expect(deck([FIELD], { colors: { ...COLORS, bar: '4C72D9' } })).toEqual([
      'sample_workbook v1: the colour of bar is not a key of the brand colours',
    ]);
    expect(deck([FIELD], { colors: { ...COLORS, glow: 'ui.text' } })).toEqual([
      'sample_workbook v1: "glow" is not a colour a deck uses',
    ]);
    expect(deck([FIELD], { colors: short })).toEqual([
      'sample_workbook v1: the colour of bar is not named',
    ]);
  });

  it('refuses columns wider than the slide, and a row lower than a line of body text', () => {
    // The slide keeps 10972800 EMU between its margins: 123 characters of 88900.
    const sheets = (columnWidths: number[]) => [{ name: 'Cover', columnWidths, blocks: [FIELD] }];
    expect(deck([], { sheets: sheets([20, 103]) })).toEqual([]);
    expect(deck([], { sheets: sheets([20, 104]) })).toEqual([
      'sample_workbook v1, sheet Cover: the widths add up to 124 characters and the slide holds 123',
    ]);
    expect(deck([FIELD], { slide: { ...SLIDE, rowHeight: 274319 } })).toEqual([
      'sample_workbook v1: a row of the slide is lower than a line of body text',
    ]);
  });

  it('refuses a title below the top of its slide, more rows than the slide holds, and a table with no row under its header', () => {
    expect(deck([FIELD, { kind: 'title' }])).toEqual([
      'sample_workbook v1, sheet Cover, block 2: the title of a slide is its first block',
    ]);
    // 18 rows: two of the heading, then 16 blocks at most, or 14 above a table.
    const gaps = (count: number): TemplateBlock[] =>
      Array.from({ length: count }, (): TemplateBlock => ({ kind: 'gap' }));
    expect(deck(gaps(16))).toEqual([]);
    expect(deck(gaps(17))).toEqual([
      'sample_workbook v1, sheet Cover: the blocks take 19 rows and the slide holds 18',
    ]);
    expect(deck([...gaps(14), TABLE])).toEqual([]);
    expect(deck([...gaps(15), TABLE])).toEqual([
      'sample_workbook v1, sheet Cover: the slide leaves no row under the header of its table',
    ]);
  });

  it('refuses a label wider than its box: a label is never cut', () => {
    const sheets = (columnWidths: number[], blocks: TemplateBlock[]) => [
      { name: 'Cover', columnWidths, blocks },
    ];
    const long: TemplateBlock = {
      kind: 'field',
      label: 'Content hash (SHA-256)',
      token: 'lock.contentHash',
    };
    expect(deck([], { sheets: sheets([25, 40], [long]) })).toEqual([]);
    expect(deck([], { sheets: sheets([24, 40], [long]) })).toEqual([
      'sample_workbook v1, sheet Cover, block 1: the label is wider than its column',
    ]);
    // A header is small text: a column of 17 characters holds the 17 of this one.
    expect(deck([], { sheets: sheets([17, 20], [TABLE]) })).toEqual([]);
    expect(deck([], { sheets: sheets([16, 20], [TABLE]) })).toEqual([
      'sample_workbook v1, sheet Cover, block 1, column 1: the label is wider than its column',
    ]);
  });

  it('holds a bar to a deck, to a money column of its table and to a width of its own', () => {
    expect(lint([BARS])).toEqual([
      'sample_workbook v1, sheet Cover, block 1: only a deck draws a bar',
    ]);
    expect(deck([{ ...BARS, bar: { label: 'Share', token: 'line.ref' } }])).toEqual([
      'sample_workbook v1, sheet Cover, block 1: the bar is not drawn from a money column of its table',
    ]);
    expect(deck([{ ...BARS, bar: { label: 'Share', token: 'line.gainLoss' } }])).toEqual([
      'sample_workbook v1, sheet Cover, block 1: the bar is not drawn from a money column of its table',
    ]);
    const sheets = [{ name: 'Cover', columnWidths: [20, 40], blocks: [BARS] }];
    expect(deck([], { sheets })).toEqual([
      'sample_workbook v1, sheet Cover, block 1: the bar has no width of its own after the columns',
    ]);
    expect(deck([{ ...BARS, bar: { label: 'The share. Of what', token: 'line.endNav' } }])).toEqual(
      ['sample_workbook v1, sheet Cover, block 1, bar: the label holds the end of a sentence'],
    );
  });
});

describe('lintTemplates, the realization of a line (S24)', () => {
  const BOXED: TemplateBlock = {
    kind: 'table',
    columns: [
      { label: 'Investment number', token: 'line.ref', style: 'text' },
      { label: 'Realization', token: 'line.realization', style: 'text' },
    ],
  };
  const MARKS = { overrides: { realization: ['none', 'partial', 'full'] } } as const;
  const shippedDeck = (version: number): ReportTemplate =>
    shipped().templates.find((t) => t.code === 'client_summary_deck' && t.version === version)!;
  const slideOf = (columnWidths: number[], over: Partial<ReportTemplate> = {}) => {
    const deck = shippedDeck(1);
    return lint([], {
      format: 'pptx',
      slide: deck.slide,
      font: deck.font,
      colors: deck.colors,
      sheets: [{ name: 'Cover', columnWidths, blocks: [BOXED] }],
      ...over,
    });
  };

  it('holds the box of a deck to the longest of its words, so a realization is never cut', () => {
    // A box of 14 characters holds the 13 of "None expected" between its insets; of 13, only 11.
    expect(slideOf([17, 14])).toEqual([]);
    expect(slideOf([17, 13])).toEqual([
      'sample_workbook v1, sheet Cover, block 1, column 2: the box is narrower than the longest of its words',
    ]);
    // A workbook prints the words in a cell of its own, and draws no box.
    expect(lint([BOXED])).toEqual([]);
  });

  it('a template that marks an element prints it: an override changes what its file shows', () => {
    expect(slideOf([17, 14], MARKS)).toEqual([]);
    expect(lint([BOXED], MARKS)).toEqual([]);
    expect(lint([TABLE], MARKS)).toEqual([
      'sample_workbook v1: it marks the realization, which none of its tables prints',
    ]);
  });

  it('a template that prints the realization is made of content of version 4 or later, and one that does not of any', () => {
    expect(templateContentVersion(shippedDeck(1))).toBe(1);
    expect(templateContentVersion(shippedDeck(2))).toBe(4);
    expect(templateContentVersion(template([BOXED]))).toBe(4);
    expect(templateContentVersion(template([TABLE]))).toBe(1);
    // Only the deck of version 2 marks the realization, from its closed list.
    expect(
      shipped()
        .templates.filter((t) => t.overrides !== undefined)
        .map(templateKey),
    ).toEqual(['client_summary_deck.v2']);
    expect(shippedDeck(2).overrides).toEqual(MARKS.overrides);
  });
});

describe('the template versions on record', () => {
  it('each template version has the hash on record', () => {
    const found = Object.fromEntries(
      shipped().templates.map((t) => [
        templateKey(t),
        createHash('sha256').update(canonical(t)).digest('hex'),
      ]),
    );
    expect(found).toEqual(ON_RECORD);
  });
});

describe('lintTemplates, the lock and the font (review findings 9 and 22)', () => {
  const LOCKLESS = { ...LOCK_SHEET, blocks: [] };
  const COVER = { name: 'Cover', columnWidths: [20, 40, 20], blocks: [FIELD] };

  it('refuses a file of a package that does not print its lock exactly once', () => {
    const bare = { ...template([FIELD]), sheets: [COVER, LOCKLESS] };
    expect(lintTemplates(file(bare))).toEqual([
      'sample_workbook v1: a file of a package prints lock.contentHash once, not 0 times',
      'sample_workbook v1: a file of a package prints lock.approvedOn once, not 0 times',
    ]);
    const twice = {
      ...template([FIELD]),
      sheets: [COVER, LOCK_SHEET, { ...LOCK_SHEET, name: 'Lock two' }],
    };
    expect(lintTemplates(file(twice))).toEqual([
      'sample_workbook v1: a file of a package prints lock.contentHash once, not 2 times',
      'sample_workbook v1: a file of a package prints lock.approvedOn once, not 2 times',
    ]);
  });

  it('holds every package template version in config to its lock', () => {
    const packages = shipped().templates.filter((t) => (t.content ?? 'package') === 'package');
    expect(packages.length).toBeGreaterThan(0);
    for (const t of packages)
      expect(lintTemplates({ ...shipped(), templates: [t] }), `${t.code} v${t.version}`).toEqual(
        [],
      );
  });

  it('refuses a document in a font the figure measure does not cover', () => {
    const PAGE = {
      width: 12240,
      height: 15840,
      margins: { top: 1440, right: 1200, bottom: 1440, left: 1200 },
    };
    const doc = { format: 'docx', per: 'vehicle', page: PAGE } as const;
    for (const font of ['Calibri', 'Arial', 'Helvetica'])
      expect(lint([{ kind: 'title' }, FIELD], { ...doc, font })).toEqual([]);
    for (const font of ['Verdana', 'Courier New', 'Georgia'])
      expect(lint([{ kind: 'title' }, FIELD], { ...doc, font })).toEqual([
        "sample_workbook v1: a document's font is one the figure measure covers (Calibri, Arial, Helvetica)",
      ]);
  });
});
