import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import {
  XLSX_MEDIA_TYPE,
  fileLockOf,
  packageFileRenderer,
  parseFileMaxBytes,
} from '@pb/report-engine';
import { loadPackageFileRenderer } from '../composition.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';
const CODE = 'client_quarterly_workbook';

/**
 * The kept file of an approved package (docs/04 M14, docs/18 section 18, decision 0031 D10 and
 * D11): made by the system step inside the approval's transaction and kept with the SHA-256 of
 * its bytes; a package that can have no file is approved all the same, and says why.
 */
describe('reporting packages: the kept file', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let clientA: string;
  let clientC: string;
  let approved: ReportPackageDetail;

  const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-pkg-file');
  const post = (who: string, path: string, body: Record<string, unknown>) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-file')
      .set('idempotency-key', `pkg-file-${String(++keys).padStart(6, '0')}`)
      .send(body);
  const command = (who: string, id: string, body: Record<string, unknown>) =>
    post(who, `${BASE}/${id}/commands`, body);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const read = async (who: string, id: string): Promise<ReportPackageDetail> =>
    detailOf((await get(who, `${BASE}/${id}`).expect(200)).body);
  /** A package of `who`'s client taken to In review: generated, the gate overridden if it failed, submitted. */
  const inReview = async (
    who: string,
    clientId: string,
    periodEnd: string,
    basis = 'gross',
  ): Promise<ReportPackageDetail> => {
    const body = { clientId, periodEnd, asOf: h.dataset.asOf, basis, label: 'preliminary' };
    const { id } = detailOf((await post(who, BASE, body).expect(201)).body);
    const generated = detailOf((await command(who, id, { command: 'generate' }).expect(200)).body);
    if (generated.state === 'QAFailed')
      await command('head.one', id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations; the breaks are understood',
      }).expect(200);
    return detailOf((await command(who, id, { command: 'submit' }).expect(200)).body);
  };
  const approve = async (id: string): Promise<ReportPackageDetail> =>
    detailOf((await command('head.one', id, { command: 'approve' }).expect(200)).body);
  const keptRows = (id: string) =>
    h.runtime.db.query<{
      code: string;
      sha256: string;
      taken: string;
      content_hash: string;
      byte_size: number;
      length: number;
      at_approval: boolean;
    }>(
      `select f.code, f.sha256, encode(sha256(f.bytes), 'hex') as taken, f.content_hash, f.byte_size, octet_length(f.bytes) as length, f.locked_at = p.approved_at as at_approval
         from rpt.report_file f join rpt.package p on p.id = f.package_id where f.package_id = $1`,
      [id],
    );
  /** The telemetry lines of one event, as the logger was handed them. */
  const telemetry = (spy: { mock: { calls: unknown[][] } }, event: string): unknown[] =>
    spy.mock.calls
      .map((call) => call[0])
      .filter((line) => (line as { event?: unknown }).event === event);

  beforeAll(async () => {
    h = await startHarness();
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
    const entitled = (externalId: string): string => {
      const id = h.dataset.users.find((u) => u.externalId === externalId)?.clientIds[0];
      if (id === undefined) throw new Error(`${externalId} has no client`);
      return id;
    };
    clientA = entitled('ir.one');
    clientC = entitled('ir.two');
  });
  afterAll(async () => {
    await h.close();
  });

  it("approving a gross package of version 2 keeps one file whose SHA-256 is that of its bytes and whose content hash is the package's", async () => {
    const before = await inReview('ir.one', clientA, period);
    expect(before.files).toEqual([]);
    expect(before.fileRefusal).toBeNull();
    const info = vi.spyOn(h.runtime.logger, 'info');
    approved = await approve(before.id);
    const made = telemetry(info, 'report_file.made');
    info.mockRestore();

    expect(approved.state).toBe('Approved');
    expect(approved.fileRefusal).toBeNull();
    expect(approved.files).toHaveLength(1);
    const file = approved.files[0]!;
    expect(file).toMatchObject({
      code: CODE,
      templateVersion: 1,
      format: 'xlsx',
      title: 'Quarterly report',
      mediaType: XLSX_MEDIA_TYPE,
    });
    // The name tells the period, the basis and the version, and never the client (D11).
    expect(file.fileName).toMatch(/^\d{4}-q[1-4]-gross-v1\.xlsx$/);
    expect(await keptRows(approved.id)).toEqual([
      {
        code: CODE,
        sha256: file.sha256,
        taken: file.sha256,
        content_hash: approved.contentHash,
        byte_size: file.bytes,
        length: file.bytes,
        at_approval: true,
      },
    ]);

    // The bytes are the shared renderer's for this content, these templates and this lock.
    const brand = JSON.parse(
      readFileSync(join(h.runtime.config.PB_CONFIG_DIR, 'brand.json'), 'utf8'),
    ) as { missingValue: string };
    const reporting = (h.runtime.definitions as { reporting: { fileMaxBytes?: unknown } })
      .reporting;
    const render = packageFileRenderer({
      maxBytes: parseFileMaxBytes(reporting.fileMaxBytes),
      missing: brand.missingValue,
    });
    const again = render(
      approved.content!,
      h.runtime.reportTemplates,
      fileLockOf({
        version: approved.version,
        contentHash: approved.contentHash!,
        approvedAt: approved.approvedAt!,
      }),
    );
    expect('refused' in again ? again.refused : sha256(again.bytes)).toBe(file.sha256);

    // The approval's audit event lists the file made; the telemetry names the template and no more.
    const events = await h.runtime.db.query<{ details: { files?: unknown } }>(
      `select details from audit.event where action = 'report_package.approve' and entity_id = $1`,
      [approved.id],
    );
    expect(events.map((e) => e.details.files)).toEqual([
      [{ code: CODE, templateVersion: 1, sha256: file.sha256, bytes: file.bytes }],
    ]);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ format: 'xlsx', code: CODE, template_version: 1 });
    expect(Object.keys(made[0] as object).sort()).toEqual(
      ['code', 'duration_ms', 'event', 'format', 'template_version'].sort(),
    );
  });

  it('the approval and its file are one transaction: a render that throws leaves the package In review', async () => {
    const waiting = await inReview('ir.two', clientC, period);
    // A block the binder cannot fill stands in the template for this one approval.
    const blocks = h.runtime.reportTemplates.templates[0]!.sheets[0]!.blocks;
    blocks.unshift({ kind: 'field', label: 'Broken', token: 'no.such.token' } as never);
    try {
      await command('head.one', waiting.id, { command: 'approve' }).expect(500);
    } finally {
      blocks.shift();
    }
    const after = await read('head.one', waiting.id);
    expect(after).toMatchObject({
      state: 'InReview',
      contentHash: null,
      approvedAt: null,
      reviewer: null,
      rowVersion: waiting.rowVersion,
      files: [],
    });
    expect(await keptRows(waiting.id)).toEqual([]);
    // With the template as shipped the same approval goes through, with its file.
    const done = await approve(waiting.id);
    expect(done.files.map((f) => f.code)).toEqual([CODE]);
  });

  it('approving a net package, or content of version 1, keeps no file and the detail says why', async () => {
    const net = await inReview('ir.one', clientA, period, 'net');
    // The reason is known as soon as the package has content, before anyone approves it.
    expect(net.fileRefusal).toBe('net_basis');
    const old = await inReview('ir.one', clientA, prior);
    // Content as it was stored before names and notes (version 1), written as the database owner.
    await h.runtime.db.exec(
      `update rpt.package set content = content - 'contentVersion' - 'names' - 'notes' - 'template' where id = '${old.id}'`,
    );
    expect((await read('ir.one', old.id)).fileRefusal).toBe('content_before_files');

    const info = vi.spyOn(h.runtime.logger, 'info');
    const netApproved = await approve(net.id);
    const oldApproved = await approve(old.id);
    const refused = telemetry(info, 'report_file.refused');
    info.mockRestore();
    for (const [d, reason] of [
      [netApproved, 'net_basis'],
      [oldApproved, 'content_before_files'],
    ] as const) {
      expect(d.state).toBe('Approved');
      expect(d.contentHash).toMatch(/^[0-9a-f]{64}$/);
      expect(d.files).toEqual([]);
      expect(d.fileRefusal).toBe(reason);
      expect(await keptRows(d.id)).toEqual([]);
    }
    expect(refused).toEqual([
      { event: 'report_file.refused', reason: 'net_basis' },
      { event: 'report_file.refused', reason: 'content_before_files' },
    ]);
  });
});

describe("the renderer of a package's files, made at start from config", () => {
  const configDir = join(import.meta.dirname, '../../../../config');
  const definitions = JSON.parse(readFileSync(join(configDir, 'definitions.json'), 'utf8')) as {
    reporting: Record<string, unknown>;
  };

  it('is made from reporting.fileMaxBytes and the missing-value placeholder of the brand config', () => {
    expect(typeof loadPackageFileRenderer(configDir, definitions)).toBe('function');
  });

  it('refuses to start without the size limit, naming the key, and without a brand config', () => {
    const { fileMaxBytes: _limit, ...reporting } = definitions.reporting;
    expect(() => loadPackageFileRenderer(configDir, { ...definitions, reporting })).toThrow(
      /reporting\.fileMaxBytes/,
    );
    expect(() => loadPackageFileRenderer(configDir, {})).toThrow(/reporting\.fileMaxBytes/);
    expect(() => loadPackageFileRenderer(join(configDir, 'no-such-dir'), definitions)).toThrow(
      /config file is missing: brand\.json/,
    );
  });
});
