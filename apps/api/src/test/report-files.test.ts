import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { REPORTING_ROUTES, problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import {
  DOCX_MEDIA_TYPE,
  PPTX_MEDIA_TYPE,
  XLSX_MEDIA_TYPE,
  contentVehicles,
  fileLockOf,
  packageFilesRenderer,
  parseFileMaxBytes,
  parseBrandColors,
} from '@pb/report-engine';
import { loadPackageFileRenderer } from '../composition.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';
const CODE = 'client_quarterly_workbook';
const DOCUMENT = 'vehicle_quarterly_document';
const DECK = 'client_summary_deck';
const FILE_NOT_FOUND = 'Report file not found';

/**
 * The kept file of an approved package (docs/04 M14, docs/18 section 18, decision 0031 D10 and
 * D11): made by the system step inside the approval's transaction, kept with the SHA-256 of
 * its bytes, served as an attachment to whoever reads the package and every position in it,
 * and audited at each download with no content.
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
  const download = (who: string, id: string, code = CODE) =>
    get(who, `${BASE}/${id}/files/${code}`).responseType('blob');
  /** The document of one vehicle of a package: the same route, with the vehicle in the query. */
  const documentPath = (id: string, vehicle: string) =>
    `${BASE}/${id}/files/${DOCUMENT}?vehicle=${encodeURIComponent(vehicle)}`;
  const downloadDocument = (who: string, id: string, vehicle: string) =>
    get(who, documentPath(id, vehicle)).responseType('blob');
  const documentsOf = (d: ReportPackageDetail) => d.files.filter((f) => f.code === DOCUMENT);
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
      vehicle_ref: string | null;
      sha256: string;
      taken: string;
      content_hash: string;
      byte_size: number;
      length: number;
      at_approval: boolean;
    }>(
      `select f.code, f.vehicle_ref, f.sha256, encode(sha256(f.bytes), 'hex') as taken, f.content_hash, f.byte_size, octet_length(f.bytes) as length, f.locked_at = p.approved_at as at_approval
         from rpt.report_file f join rpt.package p on p.id = f.package_id where f.package_id = $1
        order by f.code, f.vehicle_ref`,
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
    // The vehicle document cites a statistic of the register: one as of the oldest quarter here.
    await approveStatistic(h, containingQuarterEnd(addMonths(prior, -6)));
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

  it("approving a gross package of version 2 keeps its workbook and one document per vehicle, each with the SHA-256 of its bytes and the package's content hash", async () => {
    const before = await inReview('ir.one', clientA, period);
    expect(before.files).toEqual([]);
    expect(before.fileRefusal).toBeNull();
    const info = vi.spyOn(h.runtime.logger, 'info');
    approved = await approve(before.id);
    const made = telemetry(info, 'report_file.made');
    info.mockRestore();

    expect(approved.state).toBe('Approved');
    expect(approved.fileRefusal).toBeNull();
    // The workbook of the whole package first, then its summary deck, then one document for
    // each vehicle of the content.
    const vehicles = contentVehicles(approved.content as never);
    expect(vehicles.length).toBeGreaterThan(1);
    expect(approved.files.map((f) => [f.code, f.vehicleRef])).toEqual([
      [CODE, null],
      [DECK, null],
      ...vehicles.map((v) => [DOCUMENT, v.ref]),
    ]);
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
    // Version 2 of the vehicle document: the one that cites the statistic (decision 0031 S29).
    for (const document of documentsOf(approved)) {
      expect(document).toMatchObject({
        templateVersion: 2,
        format: 'docx',
        title: 'Quarterly report',
        mediaType: DOCX_MEDIA_TYPE,
      });
      // The vehicle's place, never its name.
      expect(document.fileName).toMatch(
        new RegExp(`^\\d{4}-q[1-4]-gross-v1-vehicle-${document.vehicleRef}\\.docx$`),
      );
    }
    expect(await keptRows(approved.id)).toEqual(
      approved.files.map((f) => ({
        code: f.code,
        vehicle_ref: f.vehicleRef,
        sha256: f.sha256,
        taken: f.sha256,
        content_hash: approved.contentHash,
        byte_size: f.bytes,
        length: f.bytes,
        at_approval: true,
      })),
    );

    // The bytes are the shared renderer's for this content, these templates and this lock.
    const brand = JSON.parse(
      readFileSync(join(h.runtime.config.PB_CONFIG_DIR, 'brand.json'), 'utf8'),
    ) as { missingValue: string; colors: unknown };
    const reporting = (h.runtime.definitions as { reporting: { fileMaxBytes?: unknown } })
      .reporting;
    const render = packageFilesRenderer({
      maxBytes: parseFileMaxBytes(reporting.fileMaxBytes),
      missing: brand.missingValue,
      brand: parseBrandColors(brand.colors),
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
    // Each file is the shared renderer's: a document for its vehicle, that vehicle's lines and
    // no other's. The renderer makes them in the templates' order; the package lists them by code.
    const rendered =
      'refused' in again
        ? []
        : again.map((f) => [f.code, f.vehicleRef, f.fileName, sha256(f.bytes)].join(' '));
    expect(rendered.sort()).toEqual(
      approved.files.map((f) => [f.code, f.vehicleRef, f.fileName, f.sha256].join(' ')).sort(),
    );
    expect(rendered).toHaveLength(vehicles.length + 2);

    // The approval's audit event lists the files made; the telemetry names each template and no more.
    const events = await h.runtime.db.query<{ details: { files?: unknown } }>(
      `select details from audit.event where action = 'report_package.approve' and entity_id = $1`,
      [approved.id],
    );
    // In the order they were made: the workbook, each vehicle's document, then the deck.
    const inOrder = [
      ...approved.files.filter((f) => f.code !== DECK),
      ...approved.files.filter((f) => f.code === DECK),
    ];
    expect(events.map((e) => e.details.files)).toEqual([
      inOrder.map((f) => ({
        code: f.code,
        // Content of version 5 takes version 2 of the deck, with its realization boxes (S24),
        // and version 2 of the document, which cites an approved statistic (S29).
        templateVersion: f.code === DECK || f.code === DOCUMENT ? 2 : 1,
        sha256: f.sha256,
        bytes: f.bytes,
        ...(f.vehicleRef === null ? {} : { vehicleRef: f.vehicleRef }),
      })),
    ]);
    expect(made).toHaveLength(approved.files.length);
    expect(made[0]).toMatchObject({ format: 'xlsx', code: CODE, template_version: 1 });
    expect(made[1]).toMatchObject({ format: 'docx', code: DOCUMENT, template_version: 2 });
    expect(made.at(-1)).toMatchObject({ format: 'pptx', code: DECK, template_version: 2 });
    for (const line of made)
      expect(Object.keys(line as object).sort()).toEqual(
        ['code', 'duration_ms', 'event', 'format', 'template_version'].sort(),
      );
  });

  it('the file route answers the document of each vehicle, by its place in the query', async () => {
    for (const document of documentsOf(approved)) {
      const res = await downloadDocument('ir.one', approved.id, document.vehicleRef!).expect(200);
      expect(res.headers['content-type']).toBe(DOCX_MEDIA_TYPE);
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename="${document.fileName}"`,
      );
      expect(res.headers['cache-control']).toBe('no-store');
      expect(sha256(res.body as Buffer)).toBe(document.sha256);
      expect((res.body as Buffer).subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
    }
    // A document is of one vehicle, the workbook and the deck of none: none answers for another.
    await download('ir.one', approved.id, DOCUMENT).expect(404);
    await get('ir.one', `${BASE}/${approved.id}/files/${CODE}?vehicle=1`).expect(404);
    const placed = await get('ir.one', `${BASE}/${approved.id}/files/${DECK}?vehicle=1`);
    expect(placed.status).toBe(404);
    expect(problemDetails.parse(placed.body).detail).toBe(FILE_NOT_FOUND);
    // A vehicle the package does not have is a file that is not kept.
    const absent = await get('ir.one', documentPath(approved.id, '99')).expect(404);
    expect(problemDetails.parse(absent.body).detail).toBe(FILE_NOT_FOUND);
    // A vehicle named in any way but its place is a query the route refuses, as every route
    // does, before it looks for anything: the answer is the same for a package nobody holds.
    for (const id of [approved.id, '00000000-0000-4000-8000-000000000000'])
      for (const vehicle of ['0', '01', 'Harbor Fund', '']) {
        const refused = await get('ir.one', documentPath(id, vehicle)).expect(400);
        expect(problemDetails.parse(refused.body).detail, vehicle).toBe('Invalid query');
      }
    await get('ir.one', `${BASE}/${approved.id}/files/${CODE}?name=1`).expect(400);
    // The download's audit event names the vehicle by its place, and nothing of the content.
    const last = (
      await h.runtime.db.query<{ details: unknown }>(
        `select details from audit.event where action = 'report_package.file_download' and entity_id = $1 order by id desc limit 1`,
        [approved.id],
      )
    )[0];
    const document = documentsOf(approved).at(-1)!;
    expect(last?.details).toEqual({
      code: DOCUMENT,
      format: 'docx',
      sha256: document.sha256,
      bytes: document.bytes,
      vehicleRef: document.vehicleRef,
    });
  });

  it('the file route answers the kept bytes with the attachment headers and no-store', async () => {
    const file = approved.files[0]!;
    for (const who of ['ir.one', 'head.one', 'ops.one', 'audit.one']) {
      const res = await download(who, approved.id).expect(200);
      expect(res.headers['content-type'], who).toBe(XLSX_MEDIA_TYPE);
      expect(res.headers['content-disposition'], who).toBe(
        `attachment; filename="${file.fileName}"`,
      );
      expect(res.headers['cache-control'], who).toBe('no-store');
      expect(res.headers['content-length'], who).toBe(String(file.bytes));
      expect(sha256(res.body as Buffer), who).toBe(file.sha256);
    }
    // The body is a zip, the container of a workbook.
    const bytes = (await download('ir.one', approved.id).expect(200)).body as Buffer;
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
    // The contract names the media type the route answers.
    const route = REPORTING_ROUTES.find((r) => r.path.endsWith('/files/{code}'));
    expect(route?.responseContentType).toEqual([XLSX_MEDIA_TYPE, DOCX_MEDIA_TYPE, PPTX_MEDIA_TYPE]);
  });

  it('the file route answers the one deck of the package, and its download is on the audit trail', async () => {
    const decks = approved.files.filter((f) => f.code === DECK);
    expect(decks.map((f) => [f.format, f.vehicleRef, f.templateVersion])).toEqual([
      ['pptx', null, 2],
    ]);
    const deck = decks[0]!;
    const info = vi.spyOn(h.runtime.logger, 'info');
    const res = await download('audit.one', approved.id, DECK).expect(200);
    const downloaded = telemetry(info, 'report_file.downloaded');
    info.mockRestore();
    expect(res.headers['content-type']).toBe(PPTX_MEDIA_TYPE);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${deck.fileName}"`);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-length']).toBe(String(deck.bytes));
    expect(sha256(res.body as Buffer)).toBe(deck.sha256);
    expect((res.body as Buffer).subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
    const last = (
      await h.runtime.db.query<{ details: unknown }>(
        `select details from audit.event where action = 'report_package.file_download' and entity_id = $1 order by id desc limit 1`,
        [approved.id],
      )
    )[0];
    expect(last?.details).toEqual({
      code: DECK,
      format: 'pptx',
      sha256: deck.sha256,
      bytes: deck.bytes,
    });
    expect(downloaded).toEqual([
      { event: 'report_file.downloaded', format: 'pptx', code: DECK, template_version: 2 },
    ]);
  });

  it('a download writes one audit event with code, format, SHA-256 and size, and no content', async () => {
    const file = approved.files[0]!;
    const count = async (): Promise<number> =>
      (
        await h.runtime.db.query<{ n: number }>(
          `select count(*)::int as n from audit.event where action = 'report_package.file_download' and entity_id = $1`,
          [approved.id],
        )
      )[0]?.n ?? -1;
    const before = await count();
    const info = vi.spyOn(h.runtime.logger, 'info');
    await download('audit.one', approved.id).expect(200);
    const downloaded = telemetry(info, 'report_file.downloaded');
    info.mockRestore();
    expect(await count()).toBe(before + 1);
    const auditor = h.dataset.users.find((u) => u.externalId === 'audit.one');
    const last = (
      await h.runtime.db.query<{
        actor_id: string;
        entity: string;
        details: unknown;
        reason: string | null;
      }>(
        `select actor_id, entity, details, reason from audit.event where action = 'report_package.file_download' and entity_id = $1 order by id desc limit 1`,
        [approved.id],
      )
    )[0];
    expect(last).toEqual({
      actor_id: auditor?.id,
      entity: 'rpt.package',
      details: { code: CODE, format: 'xlsx', sha256: file.sha256, bytes: file.bytes },
      reason: null,
    });
    expect(downloaded).toEqual([
      { event: 'report_file.downloaded', format: 'xlsx', code: CODE, template_version: 1 },
    ]);
    // A read that finds nothing writes nothing.
    await download('audit.one', approved.id, 'no_such_template').expect(404);
    expect(await count()).toBe(before + 1);
  });

  it('answers 404 for a file that is not kept, and 403 to a role that reads no package', async () => {
    const waiting = await inReview('ir.two', clientC, prior);
    for (const [id, code] of [
      [waiting.id, CODE],
      [waiting.id, DECK],
      [approved.id, 'client_quarterly_summary'],
      [approved.id, 'client_summary_decks'],
      [approved.id, 'Not A Code'],
      ['00000000-0000-4000-8000-00000000abcd', CODE],
      ['00000000-0000-4000-8000-00000000abcd', DECK],
      ['not-a-uuid', CODE],
    ] as const) {
      await download('head.one', id, encodeURIComponent(code)).expect(404);
    }
    const refused = await get('head.one', `${BASE}/${waiting.id}/files/${CODE}`).expect(404);
    expect(problemDetails.parse(refused.body)).toMatchObject({
      type: expect.stringContaining('not-found') as unknown,
      detail: FILE_NOT_FOUND,
    });
    await get('viewer.one', `${BASE}/${approved.id}/files/${CODE}`).expect(403);
    await get('viewer.one', `${BASE}/${approved.id}/files/${DECK}`).expect(403);
    await h.http().get(`${BASE}/${approved.id}/files/${CODE}`).expect(401);
    await h.http().get(`${BASE}/${approved.id}/files/${DECK}`).expect(401);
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
    // With the template as shipped the same approval goes through, with the files its client's
    // spec lists: the workbook and the deck.
    const done = await approve(waiting.id);
    expect([...new Set(done.files.map((f) => f.code))]).toEqual([CODE, DECK]);
  });

  it("a client's package becomes the files its spec lists for its basis, and a template version added after generation changes none of them", async () => {
    // config/client_reports.json gives this client the workbook and the deck, and no document.
    const waiting = await inReview('ir.two', clientC, containingQuarterEnd(addMonths(prior, -6)));
    const listed = [
      { code: CODE, version: 1 },
      { code: DECK, version: 2 },
    ];
    expect(waiting.content?.files).toEqual(listed);
    const copies = (d: ReportPackageDetail) =>
      d.reviewCopies.map((f) => [f.code, f.templateVersion]);
    expect(copies(waiting)).toEqual([
      [CODE, 1],
      [DECK, 2],
    ]);
    // The page names the same files before the approval (decision 8), with no name or size.
    expect(waiting.plannedFiles).toEqual([
      {
        code: CODE,
        templateVersion: 1,
        format: 'xlsx',
        title: 'Quarterly report',
        vehicleRef: null,
      },
      {
        code: DECK,
        templateVersion: 2,
        format: 'pptx',
        title: 'Quarterly summary',
        vehicleRef: null,
      },
    ]);
    // A later deck reaches the templates after generation: the package still becomes what it
    // recorded.
    const templates = h.runtime.reportTemplates.templates;
    const deck = templates.find((t) => t.code === DECK && t.version === 2);
    if (deck === undefined) throw new Error('the shipped templates hold version 2 of the deck');
    templates.push({ ...deck, version: 3 });
    try {
      expect(copies(await read('head.one', waiting.id))).toEqual(copies(waiting));
      const done = await approve(waiting.id);
      expect(done.files.map((f) => [f.code, f.templateVersion, f.vehicleRef])).toEqual([
        [CODE, 1, null],
        [DECK, 2, null],
      ]);
      expect((await keptRows(done.id)).map((row) => row.code)).toEqual([CODE, DECK]);
      // From the approval on the files are the package's own: none is planned any more.
      expect(done.plannedFiles).toEqual([]);
    } finally {
      templates.pop();
    }
  });

  it('a name a document cannot keep (a tab, a line break) ends the approval with a 422 naming the place and the position, and no file is kept', async () => {
    // A client whose spec lists the document: the default's.
    const waiting = await inReview('ir.one', clientA, containingQuarterEnd(addMonths(prior, -6)));
    const ref = waiting.content!.lines[0]!.ref;
    const stored = waiting.content!.names!.lines[ref]!.company;
    const setCompany = (company: string) =>
      h.runtime.db.query(
        `update rpt.package set content = jsonb_set(content, array['names','lines',$2::text,'company'], to_jsonb($3::text)) where id = $1`,
        [waiting.id, ref, company],
      );
    for (const broken of [`${stored}\tLtd`, `${stored}\nLtd`]) {
      await setCompany(broken);
      const refused = await command('head.one', waiting.id, { command: 'approve' }).expect(422);
      const problem = problemDetails.parse(refused.body);
      expect(problem.type).toMatch(/report-file-not-writable$/);
      expect(problem.detail).toBe(
        `The document cannot be made: the row of ${ref} in the section Positions (row 1 of its table, column 2) holds text a document cannot keep as it is stored.`,
      );
      expect(problem.detail).not.toContain(stored);
      // The workbook, which keeps such text, is not kept either: the files of an approval are one step.
      expect(await read('head.one', waiting.id)).toMatchObject({ state: 'InReview', files: [] });
      expect(await keptRows(waiting.id)).toEqual([]);
    }
    await setCompany(stored);
    expect((await approve(waiting.id)).files.length).toBeGreaterThan(1);
  });

  it('approving a net package, or content of version 1, keeps no file and the detail says why', async () => {
    const net = await inReview('ir.one', clientA, period, 'net');
    // The reason is known as soon as the package has content, before anyone approves it: its
    // client's spec lists no file for a net basis.
    expect(net.content?.files).toEqual([]);
    expect(net.fileRefusal).toBe('net_basis');
    expect(net.plannedFiles).toEqual([]);
    const old = await inReview('ir.one', clientA, prior);
    // Content as it was stored before names, notes, realizations and files (version 1),
    // written as the database owner.
    await h.runtime.db.exec(
      `update rpt.package set content = (content - 'contentVersion' - 'calcVersion' - 'totals' - 'sinceInception' - 'names' - 'notes' - 'statistics' - 'template' - 'files')
        || jsonb_build_object('lines', (select coalesce(jsonb_agg(l.line - 'realization' order by l.n), '[]'::jsonb)
          from jsonb_array_elements(content -> 'lines') with ordinality as l(line, n)))
        where id = '${old.id}'`,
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
      await download('head.one', d.id).expect(404);
    }
    expect(refused).toEqual([
      { event: 'report_file.refused', reason: 'net_basis' },
      { event: 'report_file.refused', reason: 'content_before_files' },
    ]);
  });

  it('a Released package serves the file of its approval', async () => {
    const file = approved.files[0]!;
    const released = detailOf(
      (await command('ops.one', approved.id, { command: 'release' }).expect(200)).body,
    );
    expect(released.state).toBe('Released');
    expect(released.files).toEqual(approved.files);
    const res = await download('ir.one', approved.id).expect(200);
    expect(sha256(res.body as Buffer)).toBe(file.sha256);
    const document = documentsOf(approved)[0]!;
    const kept = await downloadDocument('ir.one', approved.id, document.vehicleRef!).expect(200);
    expect(sha256(kept.body as Buffer)).toBe(document.sha256);
    expect(await keptRows(approved.id)).toHaveLength(approved.files.length);
  });

  it('a client whose ownership share is not a round number gets its share of NAV to the cent, and a figure the workbook cannot hold ends the approval with a named 422', async () => {
    // A third, to the eight places the record keeps, on every commitment of the client.
    const shares = await h.runtime.db.query<{ id: string; pct: string | null }>(
      'select id, ownership_pct::text as pct from core.lp_commitment where client_id = $1',
      [clientC],
    );
    await h.runtime.db.query(
      'update core.lp_commitment set ownership_pct = 0.33333333 where client_id = $1',
      [clientC],
    );
    let uneven: ReportPackageDetail;
    try {
      // Two quarters back: no package of this client is in progress there.
      uneven = await inReview('ir.two', clientC, containingQuarterEnd(addMonths(prior, -3)));
    } finally {
      for (const share of shares)
        await h.runtime.db.query(
          'update core.lp_commitment set ownership_pct = $2::numeric where id = $1',
          [share.id, share.pct],
        );
    }
    const clientLines = uneven.content?.clientLines ?? [];
    expect(clientLines.length).toBeGreaterThan(0);
    for (const line of clientLines) {
      expect(line.ownershipPct, line.ref).toBe('0.33333333');
      expect(line.nav, line.ref).toMatch(/^-?\d+(\.\d{1,2})?$/);
    }
    expect(uneven.fileRefusal).toBeNull();

    // A figure of more digits than a spreadsheet keeps, written as the database owner.
    const stored = uneven.content!.clientLines[0]!.nav;
    const setNav = (nav: string) =>
      h.runtime.db.query(
        `update rpt.package set content = jsonb_set(content, '{clientLines,0,nav}', to_jsonb($2::text)) where id = $1`,
        [uneven.id, nav],
      );
    await setNav('4115226.2621810703');
    const refused = await command('head.one', uneven.id, { command: 'approve' }).expect(422);
    const problem = problemDetails.parse(refused.body);
    expect(problem.type).toMatch(/report-file-not-writable$/);
    // The cell and its sheet are named; the figure is not told.
    expect(problem.detail).toMatch(/cell D2 on sheet Client share /);
    expect(problem.detail).not.toMatch(/4115226/);
    expect(await read('head.one', uneven.id)).toMatchObject({
      state: 'InReview',
      contentHash: null,
      approvedAt: null,
      files: [],
    });
    expect(await keptRows(uneven.id)).toEqual([]);

    // With the content as it was generated, the approval keeps its file.
    await setNav(stored);
    const done = await approve(uneven.id);
    expect(done.state).toBe('Approved');
    expect(done.files[0]?.code).toBe(CODE);
    expect(done.fileRefusal).toBeNull();
  });

  it('a reader outside the wall on the sponsor of a position in the package gets 404 from the detail and every file route, and a member of that wall is served as before (migration 0044)', async () => {
    const ref = approved.content?.lines[0]?.ref;
    const sponsorId = h.dataset.investments.find((i) => i.investmentNumber === ref)?.sponsorId;
    if (sponsorId === undefined) throw new Error('no position');
    const document = documentsOf(approved)[0]!;
    const deck = approved.files.find((f) => f.code === DECK)!;
    // Written as the database owner: walls have no route in the prototype. A wall of the
    // sponsor alone, with the second operator on it, who reads every client.
    const wall = await h.runtime.db.query<{ id: string }>(
      "insert into core.wall (name, description) values ('Sponsor of a position test wall', 'One sponsor alone.') returning id",
    );
    const walled = [wall[0]?.id ?? '', sponsorId];
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      walled,
    );
    await h.runtime.db.query(
      "insert into core.wall_member (wall_id, user_id) select $1, id from core.app_user where external_id = 'ops.two'",
      [walled[0]],
    );
    try {
      // The preparer, operations, the auditor and the approver are outside the sponsor's wall.
      for (const who of ['ir.one', 'ops.one', 'audit.one', 'head.one']) {
        await get(who, `${BASE}/${approved.id}`).expect(404);
        const refused = await get(who, `${BASE}/${approved.id}/files/${CODE}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe(FILE_NOT_FOUND);
        for (const kept of documentsOf(approved)) {
          const hidden = await get(who, documentPath(approved.id, kept.vehicleRef!)).expect(404);
          expect(problemDetails.parse(hidden.body).detail, who).toBe(FILE_NOT_FOUND);
        }
        const slides = await get(who, `${BASE}/${approved.id}/files/${DECK}`).expect(404);
        expect(problemDetails.parse(slides.body).detail, who).toBe(FILE_NOT_FOUND);
      }
      expect((await read('ops.two', approved.id)).files).toEqual(approved.files);
      const res = await download('ops.two', approved.id).expect(200);
      expect(sha256(res.body as Buffer)).toBe(approved.files[0]!.sha256);
      const inside = await downloadDocument('ops.two', approved.id, document.vehicleRef!).expect(
        200,
      );
      expect(sha256(inside.body as Buffer)).toBe(document.sha256);
      const slides = await download('ops.two', approved.id, DECK).expect(200);
      expect(sha256(slides.body as Buffer)).toBe(deck.sha256);
    } finally {
      // The sponsor comes out from behind the wall, so the test below starts as it did.
      await h.runtime.db.query(
        'delete from core.walled_record where wall_id = $1 and entity_id = $2',
        walled,
      );
    }
    expect((await read('ir.one', approved.id)).files).toEqual(approved.files);
  });

  it('a reader not entitled to the client, or outside a wall of any position in the package, gets 404 from the detail and the file route', async () => {
    // Investor relations of another client: the package and its file do not exist for them.
    await get('ir.two', `${BASE}/${approved.id}`).expect(404);
    const other = await get('ir.two', `${BASE}/${approved.id}/files/${CODE}`).expect(404);
    expect(problemDetails.parse(other.body).detail).toBe(FILE_NOT_FOUND);
    const document = documentsOf(approved)[0]!;
    const vehicle = document.vehicleRef!;
    const otherDocument = await get('ir.two', documentPath(approved.id, vehicle)).expect(404);
    expect(problemDetails.parse(otherDocument.body).detail).toBe(FILE_NOT_FOUND);
    const deck = approved.files.find((f) => f.code === DECK)!;
    const otherDeck = await get('ir.two', `${BASE}/${approved.id}/files/${DECK}`).expect(404);
    expect(problemDetails.parse(otherDeck.body).detail).toBe(FILE_NOT_FOUND);

    // The seeded wall is placed on one position of the package, as the database owner.
    const wall = h.dataset.walls[0];
    const ref = approved.content?.lines[0]?.ref;
    if (wall === undefined || ref === undefined) throw new Error('no wall or no position');
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) select $1::uuid, 'investment', i.id from core.investment i where i.investment_number = $2",
      [wall.id, ref],
    );
    for (const who of ['ir.one', 'ops.one', 'audit.one']) {
      await get(who, `${BASE}/${approved.id}`).expect(404);
      const refused = await get(who, `${BASE}/${approved.id}/files/${CODE}`).expect(404);
      expect(problemDetails.parse(refused.body).detail, who).toBe(FILE_NOT_FOUND);
      // Every document of the package is behind the wall, whichever vehicle holds the position.
      for (const kept of documentsOf(approved)) {
        const hidden = await get(who, documentPath(approved.id, kept.vehicleRef!)).expect(404);
        expect(problemDetails.parse(hidden.body).detail, who).toBe(FILE_NOT_FOUND);
      }
      // The deck names every position of the package: it is behind the wall with them.
      const walled = await get(who, `${BASE}/${approved.id}/files/${DECK}`).expect(404);
      expect(problemDetails.parse(walled.body).detail, who).toBe(FILE_NOT_FOUND);
    }
    // The seeded wall names a deal team member and the approver: both still read the file.
    for (const who of ['deal.three', 'head.one']) {
      expect((await read(who, approved.id)).files, who).toEqual(approved.files);
      const res = await download(who, approved.id).expect(200);
      expect(sha256(res.body as Buffer), who).toBe(approved.files[0]!.sha256);
      const inside = await downloadDocument(who, approved.id, vehicle).expect(200);
      expect(sha256(inside.body as Buffer), who).toBe(document.sha256);
      const slides = await download(who, approved.id, DECK).expect(200);
      expect(sha256(slides.body as Buffer), who).toBe(deck.sha256);
    }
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
