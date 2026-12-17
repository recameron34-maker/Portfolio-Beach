import { createHash } from 'node:crypto';
import definitions from '../../../../../config/definitions.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import { opsDropTemplate } from '@pb/contracts';
import { holdingsLimitsFrom, teamHoldingsConfig } from '@pb/validation';
import type { HoldingsField, TeamHoldingsWorkbookSource } from '@pb/validation';
import { readWorkbook, writeWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { describe, expect, it } from 'vitest';
import { matchTemplate } from '../../preview/routes/opsDrop.js';
import { platformSha256Hex } from '../sha256.js';
import type { HoldingsFetch } from './request.js';
import { TEMPLATE_UNIT_PROBLEM, readWorkbookShape, templateText } from './template.js';
import type { WorkbookShape } from './template.js';
import { readTeamWorkbook } from './workbook.js';

/*
 * The template view's read and its text (decision 0034, slice A5), on a made-up workbook behind a
 * fake Graph and a fake file host: nothing here reaches a network. The signature it shows is the
 * one the preview's own template match computes, and the text it writes is a template the
 * workbook reader then reads the workbook by.
 */

const CONFIG = teamHoldingsConfig.parse(workbookConfig);
const SOURCE = CONFIG.source as TeamHoldingsWorkbookSource;
const WORKBOOK = { ...CONFIG, source: SOURCE };
const LIMITS = holdingsLimitsFrom(definitions);
const TEMPLATE = SOURCE.template!;
const DOWNLOAD = `https://${SOURCE.fileHost}/download/synthetic-layout`;
const ROW = ['INV-0001', 'Meridian Data Partners', 'Synthetic Co-Invest Fund I', 'Software', 'USD'];
const BOOK = writeWorkbook([
  {
    name: 'Holdings',
    rows: [TEMPLATE.header, [...ROW, '1000000.00', '1250000.50', '2025-12-31']],
  },
  { name: 'Notes', rows: [['Made up for a test'], ['Second line']] },
]);
/** The field each column of the example's header carries, by the example's own mapping. */
const EXAMPLE_FIELDS: (HoldingsField | null)[] = [
  'investmentNumber',
  'companyName',
  'vehicle',
  null,
  'currency',
  'cost',
  'fairValue',
  'periodEnd',
];

function fakeFetch(bytes: Uint8Array = BOOK): { fetch: HoldingsFetch; calls: string[] } {
  const calls: string[] = [];
  const fetch: HoldingsFetch = (address) => {
    calls.push(address);
    if (address.startsWith('https://graph.microsoft.com/'))
      return Promise.resolve(
        new Response(
          JSON.stringify({
            '@microsoft.graph.downloadUrl': DOWNLOAD,
            size: bytes.length,
            name: 'synthetic-layout.xlsx',
            lastModifiedDateTime: '2026-01-05T10:00:00Z',
          }),
        ),
      );
    if (address === DOWNLOAD) return Promise.resolve(new Response(new Uint8Array(bytes)));
    return Promise.reject(new TypeError('no such host'));
  };
  return { fetch, calls };
}

const deps = (fetch: HoldingsFetch, overrides: object = {}) => ({
  fetch,
  wait: () => Promise.resolve(),
  graphToken: () => Promise.resolve('made-up-token'),
  inflateRaw: nodeInflateRaw,
  sha256Hex: platformSha256Hex(),
  ...overrides,
});

async function shapeOf(bytes: Uint8Array = BOOK): Promise<WorkbookShape> {
  const outcome = await readWorkbookShape(SOURCE, LIMITS, deps(fakeFetch(bytes).fetch));
  if (!outcome.ok) throw new Error(outcome.refusal.reason);
  return outcome.shape;
}

describe('the template view', () => {
  it("shows the sheets, each header row and the signature the preview's own template match computes", async () => {
    const shape = await shapeOf();
    expect(shape).toMatchObject({
      name: 'synthetic-layout.xlsx',
      modifiedAt: '2026-01-05T10:00:00Z',
    });
    expect(shape.sheets.map((sheet) => sheet.name)).toEqual(['Holdings', 'Notes']);
    const [holdings, notes] = shape.sheets;
    expect(holdings?.header).toEqual(TEMPLATE.header);
    // The example's signature, worked out apart from the page with node's own hash.
    expect(holdings?.signature).toBe(TEMPLATE.headerHash);
    const node = createHash('sha256').update(TEMPLATE.header.join('\u001f')).digest('hex');
    expect(holdings?.signature).toBe(node);
    expect(notes?.header).toEqual(['Made up for a test']);
    // No row below a header comes back.
    expect(JSON.stringify(shape)).not.toContain('Meridian');

    const { text, problems } = templateText(
      shape,
      { headerSheet: 'Holdings', fields: EXAMPLE_FIELDS, figuresIn: 'units' },
      WORKBOOK,
    );
    expect(problems).toEqual([]);
    const written = JSON.parse(text) as { template: unknown; layout: unknown };
    const template = opsDropTemplate.parse(written.template);
    const workbook = await readWorkbook(BOOK, { inflateRaw: nodeInflateRaw });
    const match = await matchTemplate(workbook, [template]);
    expect(match.template).toEqual(template);
    for (const [cell, column] of Object.entries(TEMPLATE.columns))
      if (cell !== 'Sector') expect(template.columns[cell]).toBe(column);
  });

  it('writes a template and a mapping the workbook reader then reads the rows by', async () => {
    const shape = await shapeOf();
    const { text } = templateText(
      shape,
      { headerSheet: 'Holdings', fields: EXAMPLE_FIELDS, figuresIn: 'thousands' },
      WORKBOOK,
    );
    const { template, layout } = JSON.parse(text) as { template: unknown; layout: unknown };
    const config = teamHoldingsConfig.parse({ ...CONFIG, source: { ...SOURCE, template, layout } });
    // The unit the reader chose goes into the mapping, for the page to show full amounts by.
    expect(config.source.layout.export.figuresIn).toBe('thousands');
    const outcome = await readTeamWorkbook(
      config.source as TeamHoldingsWorkbookSource,
      '2025-12-31',
      LIMITS,
      { ...deps(fakeFetch().fetch), now: () => '2026-01-06T09:00:00Z' },
    );
    expect(outcome.ok && outcome.read.check.rows.map(({ row }) => row.companyName)).toEqual([
      'Meridian Data Partners',
    ]);
  });

  it('says in plain words what keeps the text from being a template', async () => {
    const shape = await shapeOf();
    const none = templateText(
      shape,
      { headerSheet: 'Holdings', fields: [], figuresIn: null },
      WORKBOOK,
    );
    expect(none.problems).toHaveLength(8);
    expect(none.problems).toContain('No column is marked as the fair value.');
    expect(none.problems).toContain(TEMPLATE_UNIT_PROBLEM);
    // Every column marked and no unit chosen: the unit is all that is missing, and the text
    // leaves it empty rather than guess it.
    const unitless = templateText(
      shape,
      { headerSheet: 'Holdings', fields: EXAMPLE_FIELDS, figuresIn: null },
      WORKBOOK,
    );
    expect(unitless.problems).toEqual([TEMPLATE_UNIT_PROBLEM]);
    expect(
      (JSON.parse(unitless.text) as { layout: { export: { figuresIn: unknown } } }).layout.export
        .figuresIn,
    ).toBeNull();
    const twice = templateText(
      shape,
      {
        headerSheet: 'Holdings',
        fields: EXAMPLE_FIELDS.map((f) => (f === 'cost' ? 'fairValue' : f)),
        figuresIn: 'units',
      },
      WORKBOOK,
    );
    expect(twice.problems).toEqual([
      'More than one column is marked as the fair value.',
      'No column is marked as the cost.',
    ]);
    const odd = writeWorkbook([{ name: 'Holdings', rows: [['Company', '', 'Company', 'Cost']] }]);
    const oddShape = await shapeOf(odd);
    const header = templateText(
      oddShape,
      { headerSheet: 'Holdings', fields: [], figuresIn: 'units' },
      WORKBOOK,
    );
    expect(header.problems.slice(0, 2)).toEqual([
      'Column B of the header row is blank: a template names every header cell.',
      'Column C repeats an earlier header cell: a template names each cell once.',
    ]);
  });

  it('asks nothing when the platform cannot hash, and refuses a file that is not a workbook', async () => {
    const quiet = fakeFetch();
    expect(
      await readWorkbookShape(SOURCE, LIMITS, deps(quiet.fetch, { sha256Hex: null })),
    ).toMatchObject({ ok: false, refusal: { reason: 'cannot_check' } });
    expect(quiet.calls).toEqual([]);
    const signedOut = deps(quiet.fetch, { graphToken: () => Promise.resolve(null) });
    expect(await readWorkbookShape(SOURCE, LIMITS, signedOut)).toMatchObject({
      ok: false,
      refusal: { reason: 'sign_in' },
    });
    const junk = fakeFetch(new TextEncoder().encode('not a workbook'));
    expect(await readWorkbookShape(SOURCE, LIMITS, deps(junk.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'not_a_workbook' },
    });
  });
});
