import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import type { ReportPackageContent } from '@pb/contracts';
import { DECK, DOCUMENT, KeptFilesFixture, WORKBOOK } from './fixtures.js';
import type { Kept } from './fixtures.js';
import { renderersFromConfig, verifyReportFiles } from './verify_report_files.js';
import type { ReportFileRenderers } from './verify_report_files.js';

/*
 * The runbook on a package of the content version the API generates today, which records the
 * code and version of each of its files: a file whose template version has left config is
 * checked by its hash alone, and its siblings still in config are made again and compared.
 */

const CONFIG_DIR = new URL('../../../config/', import.meta.url).pathname;

let handle: DbHandle;
let renderers: ReportFileRenderers;
let kept: Kept[];

const latest = (code: string): number =>
  Math.max(...renderers.templates.templates.filter((t) => t.code === code).map((t) => t.version));

beforeAll(async () => {
  handle = await createTestDb();
  renderers = renderersFromConfig(CONFIG_DIR);
  const fixture = await KeptFilesFixture.seed(handle, renderers);
  const base = fixture.packageContent('2025-03-31', '400000.00', '4400000.00');
  const recorded = {
    ...base,
    contentVersion: 5,
    lines: base.lines.map((l) => ({ ...l, realization: null })),
    notes: (base.notes ?? []).map((n) => ({ ...n, version: 1 })),
    template: { code: WORKBOOK, version: latest(WORKBOOK) },
    files: [WORKBOOK, DOCUMENT, DECK].map((code) => ({ code, version: latest(code) })),
    statistics: [],
  } as unknown as ReportPackageContent; // a version 5 content built from the fixture's version 2 one
  const id = await fixture.draftPackage('2025-03-31');
  kept = await fixture.approve(id, recorded, '2025-05-12T15:00:00.000Z');
});
afterAll(async () => {
  await handle.close();
});

describe('verify_report_files on a content that records its files', () => {
  it('with every template in config: every file is made again to the same bytes', async () => {
    const report = await verifyReportFiles(handle, renderers);
    expect(report.files).toBe(kept.length);
    expect(report.renderMatched).toBe(kept.length);
    expect(report.ok).toBe(true);
  });

  it('with the deck version gone from config: the deck by its hash, the rest made again', async () => {
    const deck = latest(DECK);
    const withoutDeck = {
      ...renderers,
      templates: {
        ...renderers.templates,
        templates: renderers.templates.templates.filter(
          (t) => !(t.code === DECK && t.version === deck),
        ),
      },
    };
    const report = await verifyReportFiles(handle, withoutDeck);
    const decks = kept.filter((k) => k.code === DECK).length;
    expect(report.notRendered.templateNotInConfig).toBe(decks);
    expect(report.notReproducible).toEqual([]);
    expect(report.rendered).toBe(kept.length - decks);
    expect(report.renderMatched).toBe(kept.length - decks);
    expect(report.ok).toBe(true);
  });
});
