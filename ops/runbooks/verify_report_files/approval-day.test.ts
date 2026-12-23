import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { DECK, KeptFilesFixture, idOf } from './fixtures.js';
import { renderersFromConfig, verifyReportFiles } from './verify_report_files.js';
import type { ReportFileRenderers } from './verify_report_files.js';

/*
 * A client's file prints the day it was approved on where the portal was set to (decision 0041,
 * D47), and no row keeps which zone that was. A moment has at most three days on earth: the runbook
 * finds the one the files of an approval were kept with, and judges every one of them by it.
 */

const CONFIG_DIR = new URL('../../../config/', import.meta.url).pathname;

let handle: DbHandle;
let renderers: ReportFileRenderers;
let fixture: KeptFilesFixture;

beforeAll(async () => {
  handle = await createTestDb();
  renderers = renderersFromConfig(CONFIG_DIR);
  fixture = await KeptFilesFixture.seed(handle, renderers);
});
afterAll(async () => {
  await handle.close();
});

/** An approval of a quarter at half past ten in the morning in UTC, when three days are on earth. */
const approved = async (
  periodEnd: string,
  options: Parameters<KeptFilesFixture['approve']>[3],
): ReturnType<KeptFilesFixture['approve']> =>
  fixture.approve(
    await fixture.draftPackage(periodEnd),
    fixture.packageContent(periodEnd, '400000.00', '4400000.00'),
    '2025-08-13T10:30:00.000Z',
    options,
  );

describe('verify_report_files on files approved in another zone', () => {
  it('makes them again with the day they print, the day before it and the day after it in UTC', async () => {
    const kept = [
      ...(await approved('2024-03-31', { lock: { zone: 'Etc/GMT+12' } })),
      ...(await approved('2024-06-30', { lock: { zone: 'America/Chicago' } })),
      ...(await approved('2024-09-30', { lock: { zone: 'Pacific/Kiritimati' } })),
    ];
    const report = await verifyReportFiles(handle, renderers);
    expect(report).toMatchObject({ files: kept.length, rendered: kept.length, ok: true });
    expect(report.renderMatched).toBe(kept.length);
  });

  it('still names a file that was altered, and those that print a day the approval never had', async () => {
    const altered = await approved('2024-12-31', {
      alter: [DECK, null],
      lock: { zone: 'Etc/GMT+12' },
    });
    const elsewhere = await approved('2025-03-31', {
      lock: { approvedAt: '2025-08-15T10:30:00.000Z' },
    });
    const { renderMismatched, ok } = await verifyReportFiles(handle, renderers);
    expect(renderMismatched).toEqual([idOf(altered, DECK), ...elsewhere.map((k) => k.id)].sort());
    expect(ok).toBe(false);
  });
});
