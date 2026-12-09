import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_STYLES, TEMPLATE_TOKENS, lintTemplates, templateKey } from './template.js';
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

/** A small template that passes, to change one thing in. */
const template = (blocks: TemplateBlock[], over: Partial<ReportTemplate> = {}): ReportTemplate => ({
  code: 'sample_workbook',
  version: 1,
  format: 'xlsx',
  title: 'Sample report',
  bases: ['gross'],
  sheets: [{ name: 'Cover', columnWidths: [20, 40, 20], blocks }],
  ...over,
});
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
