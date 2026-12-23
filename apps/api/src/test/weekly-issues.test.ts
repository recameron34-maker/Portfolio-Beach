import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  auditPage,
  canonicalJson,
  issuedWeeklyReport,
  problemDetails,
  weeklyIssueContent,
  weeklyIssueDetail,
  weeklyIssueList,
  weeklyReport,
} from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import {
  PDF_MEDIA_TYPE,
  XLSX_MEDIA_TYPE,
  buildWeeklyIssueContent,
  issueLockOf,
  parseFileMaxBytes,
  parseWeeklyWords,
  pdfFigure,
  pdfSections,
  weeklyFileRenderer,
  weeklyTemplatesOf,
} from '@pb/report-engine';
import { readWorkbook } from '@pb/xlsx';
import type { FixedClock } from '@pb/adapters';
import { dateWords } from '@pb/calc';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const LIVE = '/api/v1/reports/weekly';
const ISSUES = `${LIVE}/issues`;

/**
 * The weekly issue (docs/04 M12, docs/18 section 23, decision 0031 D29). Operations issue the
 * weekly report: the issue is the report as its issuer read it, with its hash, and never
 * changes. It is read by whoever reads every position in it; anyone else gets 404 and still has
 * the live page. It tells each reader how many of the positions they can read on its as-of date
 * it holds, counted under their own row-level security when they read it, and nothing says how
 * many are on record (D29 as amended, SEC-5.3).
 */
describe('weekly issues', () => {
  let h: Harness;
  let first: WeeklyIssueDetail;
  let issuerReport: WeeklyReport;

  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-weekly-issue');
  const issue = (who: string, body: Record<string, unknown> = {}) =>
    h
      .http()
      .post(ISSUES)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-weekly-issue')
      .set('idempotency-key', `weekly-issue-${String(++keys).padStart(6, '0')}`)
      .send(body);
  const listed = async (who: string): Promise<string[]> =>
    weeklyIssueList.parse((await get(who, ISSUES).expect(200)).body).items.map((i) => i.id);
  const download = (who: string, id: string, format = 'xlsx') =>
    get(who, `${ISSUES}/${id}/files/${format}`).responseType('blob');
  const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
  /** The workbook among the issue's files. */
  const workbook = () => first.files.find((f) => f.format === 'xlsx')!;
  const missing = (): string =>
    (
      JSON.parse(readFileSync(join(h.runtime.config.PB_CONFIG_DIR, 'brand.json'), 'utf8')) as {
        missingValue: string;
      }
    ).missingValue;
  /** The word config gives an IRR that is not meaningful: the page's, and so the files'. */
  const irrWord = (): string =>
    (h.runtime.definitions as { irr: { displayShortPeriodAs: string } }).irr.displayShortPeriodAs;
  /**
   * What an issue reads beside the report, as the service reads it: the sentence the disclosure
   * library holds in effect on the as-of date (decision 0031, Group E) and the word of config.
   */
  let sentence = '';
  const settingsOf = () => ({
    notes: { classification: sentence },
    words: parseWeeklyWords(irrWord()),
  });
  const count = async (statement: string, params: unknown[] = []): Promise<number> =>
    (await h.runtime.db.query<{ n: number }>(statement, params))[0]?.n ?? -1;
  /**
   * The row's version of an issue: the order of its date's issues, counted over every one of
   * them, which the row alone keeps and no answer holds (decision 0031, D29 as amended).
   */
  const orderOf = (id: string): Promise<number> =>
    count('select version as n from rpt.weekly_issue where id = $1', [id]);
  /** The issue time as a file's name carries it: in UTC to the second, "20250630-120000-utc". */
  const stampOf = (issuedAt: string): string =>
    `${issuedAt.slice(0, 10).replace(/-/g, '')}-${issuedAt.slice(11, 19).replace(/:/g, '')}-utc`;
  /** Every position held on a date, walled or not, as the database's owner counts them. */
  const onRecord = (asOf: string): Promise<number> =>
    count(
      'select count(*)::int as n from core.investment where entry_date <= $1 and (exit_date is null or exit_date > $1)',
      [asOf],
    );
  /** How many positions held on a date a reader reads: their own live page, under their walls. */
  const liveHeld = async (who: string, asOf: string): Promise<number> =>
    weeklyReport
      .parse((await get(who, `${LIVE}?asOf=${asOf}`).expect(200)).body)
      .positions.filter((p) => p.held).length;
  /** An issue as every reader of it reads it alike: all but the count, which is each reader's. */
  const shared = ({ positionsReadable: _count, ...rest }: WeeklyIssueDetail) => rest;
  /** The issue as one reader reads it, and their count checked against their own live page. */
  const readAs = async (who: string, id: string): Promise<WeeklyIssueDetail> => {
    const answer = await get(who, `${ISSUES}/${id}`);
    expect(answer.status, who).toBe(200);
    const read = weeklyIssueDetail.parse(answer.body);
    expect(read.positionsReadable, who).toBe(await liveHeld(who, read.asOf));
    expect(read.positionsReadable, who).toBeGreaterThanOrEqual(read.positionsHeld);
    return read;
  };

  beforeAll(async () => {
    h = await startHarness();
    sentence =
      (
        await h.runtime.db.query<{ text: string }>(
          `select text from rpt.disclosure where code = 'weekly_classification' and state <> 'Draft'
             and effective_from <= $1 and (effective_to is null or $1 <= effective_to)`,
          [h.dataset.asOf],
        )
      )[0]?.text ?? '';
    issuerReport = weeklyReport.parse((await get('ops.one', LIVE).expect(200)).body);
    first = weeklyIssueDetail.parse((await issue('ops.one').expect(201)).body);
  });
  afterAll(async () => {
    await h.close();
  });

  it('an issue is the report as its issuer reads it, with its hash', async () => {
    expect(first.report).toEqual(issuerReport);
    expect(first.asOf).toBe(h.dataset.asOf);
    expect(first.periodEnd).toBe(issuerReport.periodEnd);
    // Named by its as-of date and its issue time: the clock's, when the issuer issued it.
    expect(first.issuedAt).toBe(h.runtime.adapters.clock.now());
    const issuer = h.dataset.users.find((u) => u.externalId === 'ops.one');
    expect(first.issuedBy).toBe(issuer?.displayName);
    expect(first.report.preparedFor).toBe(issuer?.displayName);
    // The hash is that of the content: the report with its positions as the lines.
    // With the sentence its files print, as config words it on the day (decision 0031, D15).
    const content = buildWeeklyIssueContent(issuedWeeklyReport.parse(first.report), settingsOf());
    expect(content.notes.map((n) => n.code)).toEqual(['classification']);
    // And with the word that stands for an IRR that is not meaningful, the page's own.
    expect(content.words).toEqual({ irrNotMeaningful: irrWord() });
    expect(first.contentHash).toBe(
      createHash('sha256').update(canonicalJson(content)).digest('hex'),
    );
    // The page ranks its movers with the ranking a package uses: read again, the issue is the same.
    const again = weeklyIssueDetail.parse(
      (await get('ops.one', `${ISSUES}/${first.id}`).expect(200)).body,
    );
    expect(again).toEqual(first);
  });

  it('tells its issuer it holds all the positions they can read, and nothing of a position they cannot (D29 as amended, SEC-5.3)', async () => {
    const held = first.report.positions.filter((p) => p.held).length;
    expect(first.positionsHeld).toBe(held);
    expect(first.positionsHeld).toBe(first.report.summary.activeInvestments);
    expect(first.positionsReadable).toBe(first.positionsHeld);
    // The seed walls a position operations do not read: more are on record than they are told of.
    const all = await onRecord(first.asOf);
    expect(all).toBe(first.positionsHeld + 1);
    // No field of the answer, of the issue or of a row of the list, carries the count on record.
    expect(first).not.toHaveProperty('positionsOnRecord');
    const { report: _report, files: _files, ...fields } = first;
    expect(Object.values(fields)).not.toContain(all);
    const row = weeklyIssueList
      .parse((await get('ops.one', ISSUES).expect(200)).body)
      .items.find((i) => i.id === first.id);
    expect(row).toMatchObject({ positionsHeld: held, positionsReadable: held });
    expect(row).not.toHaveProperty('positionsOnRecord');
    // Nor does its row in the database keep one (migration 0039): the system actor counts none.
    const stored = await h.runtime.db.query<{ positions_on_record: number | null }>(
      'select positions_on_record from rpt.weekly_issue where id = $1',
      [first.id],
    );
    expect(stored).toEqual([{ positions_on_record: null }]);
    // Every position the report names is listed: its movers, its stale marks, its notices.
    const refs = new Set(first.report.positions.map((p) => p.ref));
    for (const named of [
      ...first.report.movers,
      ...first.report.staleValuations,
      ...first.report.capitalActivity,
    ])
      if (named.investmentNumber !== null) expect(refs.has(named.investmentNumber)).toBe(true);
  });

  it('a second issue of a date is a new issue beside the first, an explicit date issues that date, and both are listed newest first', async () => {
    const second = weeklyIssueDetail.parse(
      (await issue('ops.one', { asOf: first.asOf }).expect(201)).body,
    );
    expect(second.id).not.toBe(first.id);
    const earlier = weeklyIssueDetail.parse(
      (await issue('ops.one', { asOf: '2025-05-15' }).expect(201)).body,
    );
    expect(earlier).toMatchObject({ asOf: '2025-05-15', periodEnd: '2025-03-31' });
    // The row keeps the order of each date's issues, which breaks the tie of one issue time.
    expect(await Promise.all([second, first, earlier].map((i) => orderOf(i.id)))).toEqual([
      2, 1, 1,
    ]);
    expect(await listed('ops.one')).toEqual([second.id, first.id, earlier.id]);
    // The first issue is as it was.
    expect((await get('ops.one', `${ISSUES}/${first.id}`).expect(200)).body).toEqual(first);
  });

  it('a repeat with the same Idempotency-Key answers the first issue and issues nothing', async () => {
    const send = () =>
      h
        .http()
        .post(ISSUES)
        .set('authorization', h.as('ops.one'))
        .set('idempotency-key', 'weekly-issue-repeat-01')
        .send({ asOf: '2025-02-14' });
    const one = await send().expect(201);
    const two = await send().expect(201);
    expect(two.body).toEqual(one.body);
    expect(
      await count("select count(*)::int as n from rpt.weekly_issue where as_of = '2025-02-14'"),
    ).toBe(1);
  });

  it('is issued by operations alone; a body that is not a date is refused', async () => {
    for (const who of ['viewer', 'deal.three', 'head.one', 'ir.one', 'audit.one']) {
      expect(problemDetails.parse((await issue(who).expect(403)).body).status, who).toBe(403);
    }
    await h.http().post(ISSUES).send({}).expect(401);
    await issue('ops.one', { asOf: 'yesterday' }).expect(400);
    await issue('ops.one', { asOf: first.asOf, note: 'extra' }).expect(400);
  });

  it('writes one audit event with the hash, and no version, no count and no content (D29 as amended)', async () => {
    const events = await h.runtime.db.query<{ details: Record<string, unknown>; actor_id: string }>(
      "select details, actor_id from audit.event where action = 'weekly_report.issue' and entity_id = $1",
      [first.id],
    );
    const issuer = h.dataset.users.find((u) => u.externalId === 'ops.one');
    expect(events).toHaveLength(1);
    expect(events[0]?.actor_id).toBe(issuer?.id);
    expect(events[0]?.details).toEqual({
      asOf: first.asOf,
      contentHash: first.contentHash,
      // No count and no version: an auditor reads every event, and either would say what a wall
      // hides.
      state: { before: 'NotIssued', after: 'Issued' },
      // The files made at the issue, by template: never what they hold.
      files: first.files.map((f) => ({
        code: f.code,
        templateVersion: f.templateVersion,
        sha256: f.sha256,
        bytes: f.bytes,
      })),
    });
  });

  /**
   * Runs `test` with a trigger whose `body` runs before each insert into rpt.weekly_issue,
   * written as the database's owner and dropped after: a stand-in that reads what the issue
   * step's transaction is when it writes its row, or stands for a fault there.
   */
  const withIssueStandIn = async (body: string, test: () => Promise<void>): Promise<void> => {
    await h.runtime.db.exec(
      `create function rpt.issue_stand_in() returns trigger language plpgsql as $stand$
       begin ${body} end $stand$;
       create trigger issue_stand_in before insert on rpt.weekly_issue
         for each row execute function rpt.issue_stand_in();`,
    );
    try {
      await test();
    } finally {
      await h.runtime.db.exec(
        'drop trigger issue_stand_in on rpt.weekly_issue; drop function rpt.issue_stand_in();',
      );
    }
  };

  it("writes its row under the lock of its date and at read committed, which together keep two issues of one date from one place in the date's order", async () => {
    // The lock orders two issues of a date only while each statement reads what is committed
    // when it starts: the order is read under the lock and sees the issue the lock waited for,
    // where one snapshot taken before the lock would miss it.
    await withIssueStandIn(
      `if current_setting('transaction_isolation') <> 'read committed' then
         raise exception 'the issue was made at %', current_setting('transaction_isolation');
       end if;
       if not exists (
         select 1 from pg_locks
          where locktype = 'advisory' and granted and pid = pg_backend_pid()
            and ((classid::bigint << 32) | objid::bigint)
              = hashtextextended('rpt.weekly_issue:' || new.as_of::text, 0)
       ) then
         raise exception 'the issue was made without the lock of its date';
       end if;
       return new;`,
      async () => {
        const made = weeklyIssueDetail.parse(
          (await issue('ops.one', { asOf: '2025-04-25' }).expect(201)).body,
        );
        expect(await orderOf(made.id)).toBe(1);
      },
    );
  });

  it('answers a fault at the place of an issue in words that name no other issue, and keeps nothing', async () => {
    const asOf = '2025-04-18';
    const events = (): Promise<number> =>
      count(
        "select count(*)::int as n from audit.event where action = 'weekly_report.issue' and details->>'asOf' = $1",
        [asOf],
      );
    // Two issues of a date never take one place under the lock; if a fault ever made them, the
    // second issuer may not be able to read the first, so the answer must not say it exists.
    await withIssueStandIn(
      `raise exception using errcode = 'unique_violation', message = 'a stand-in for a fault';`,
      async () => {
        const refused = problemDetails.parse((await issue('ops.one', { asOf }).expect(409)).body);
        expect(refused.type.endsWith('/problems/workflow-transition')).toBe(true);
        expect(refused.detail).toBe('The report could not be issued. Issue it again.');
        expect(refused.detail).not.toMatch(/moment|another|issued for this date|version/i);
      },
    );
    expect(
      await count('select count(*)::int as n from rpt.weekly_issue where as_of = $1', [asOf]),
    ).toBe(0);
    expect(await events()).toBe(0);
  });

  it("logs an issue by its event alone: no version, no count and no date, since the order of a date's issues counts those a wall hides (SEC-5.3)", async () => {
    const info = vi.spyOn(h.runtime.logger, 'info');
    let lines: unknown[];
    try {
      await issue('ops.one', { asOf: '2025-04-11' }).expect(201);
      lines = info.mock.calls
        .map((call) => call[0])
        .filter((line) => (line as { event?: unknown }).event === 'weekly.issued');
    } finally {
      info.mockRestore();
    }
    expect(lines).toEqual([{ event: 'weekly.issued' }]);
  });

  it('keeps its two files, a PDF and a workbook: made once at the issue, from the stored content, a template and the lock', async () => {
    expect(first.files).toEqual([
      {
        code: 'weekly_pdf',
        templateVersion: 4,
        format: 'pdf',
        title: 'Weekly report',
        fileName: `weekly-report-${first.asOf}-issued-${stampOf(first.issuedAt)}.pdf`,
        mediaType: PDF_MEDIA_TYPE,
        bytes: expect.any(Number) as number,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      },
      {
        code: 'weekly_workbook',
        templateVersion: 4,
        format: 'xlsx',
        title: 'Weekly report',
        fileName: `weekly-report-${first.asOf}-issued-${stampOf(first.issuedAt)}.xlsx`,
        mediaType: XLSX_MEDIA_TYPE,
        bytes: expect.any(Number) as number,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      },
    ]);
    // The list names the files too, so a reader reaches them from the list.
    const row = weeklyIssueList
      .parse((await get('ops.one', ISSUES).expect(200)).body)
      .items.find((i) => i.id === first.id);
    expect(row?.files).toEqual(first.files);
    // Each row is the issue's own: its content hash and its issue time, and no package.
    const kept = await h.runtime.db.query<Record<string, unknown>>(
      `select f.package_id, f.content_hash, f.byte_size, f.sha256, f.locked_at = w.issued_at as at_issue
         from rpt.report_file f join rpt.weekly_issue w on w.id = f.weekly_issue_id where w.id = $1
         order by f.code`,
      [first.id],
    );
    expect(kept).toEqual(
      first.files.map((file) => ({
        package_id: null,
        content_hash: first.contentHash,
        byte_size: file.bytes,
        sha256: file.sha256,
        at_issue: true,
      })),
    );
    // Same bytes twice: the shared renderer gives the hash on record for the same three inputs.
    const reporting = (h.runtime.definitions as { reporting: { fileMaxBytes?: unknown } })
      .reporting;
    const render = weeklyFileRenderer({
      maxBytes: parseFileMaxBytes(reporting.fileMaxBytes),
      missing: missing(),
    });
    const content = buildWeeklyIssueContent(issuedWeeklyReport.parse(first.report), settingsOf());
    for (const template of weeklyTemplatesOf(h.runtime.reportTemplates)) {
      const again = render(content, template, issueLockOf(first));
      expect('refused' in again ? again.refused : sha256(again.bytes), template.code).toBe(
        first.files.find((f) => f.code === template.code)?.sha256,
      );
    }
  });

  it('the file route answers the kept bytes as an attachment, never cached, and audits each download', async () => {
    const file = workbook();
    const before = await count(
      "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'",
    );
    for (const who of ['ops.one', 'viewer', 'audit.one']) {
      const res = await download(who, first.id).expect(200);
      expect(res.headers['content-type'], who).toBe(XLSX_MEDIA_TYPE);
      expect(res.headers['content-disposition'], who).toBe(
        `attachment; filename="${file.fileName}"`,
      );
      expect(res.headers['cache-control'], who).toBe('no-store');
      expect(sha256(res.body as Buffer), who).toBe(file.sha256);
    }
    const events = await h.runtime.db.query<{ details: unknown; entity: string; actor_id: string }>(
      "select details, entity, actor_id from audit.event where action = 'weekly_report.file_download' and entity_id = $1 order by id",
      [first.id],
    );
    expect(events).toHaveLength(before + 3);
    // Which file left the product, for whom: never what it holds (SEC-11.4).
    expect(events.at(-1)).toEqual({
      entity: 'weekly_issue',
      actor_id: h.dataset.users.find((u) => u.externalId === 'audit.one')?.id,
      details: { code: file.code, format: 'xlsx', sha256: file.sha256, bytes: file.bytes },
    });
    // The PDF is the other kept file, by its own format and media type.
    const pdf = first.files.find((f) => f.format === 'pdf')!;
    const res = await download('viewer', first.id, 'pdf').expect(200);
    expect(res.headers['content-type']).toBe(PDF_MEDIA_TYPE);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${pdf.fileName}"`);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(sha256(res.body as Buffer)).toBe(pdf.sha256);
    expect(
      (
        await h.runtime.db.query<{ details: unknown }>(
          "select details from audit.event where action = 'weekly_report.file_download' and entity_id = $1 order by id desc limit 1",
          [first.id],
        )
      )[0]?.details,
    ).toEqual({ code: 'weekly_pdf', format: 'pdf', sha256: pdf.sha256, bytes: pdf.bytes });
    // A format the issue keeps no file of, and an issue that does not exist, are not found.
    for (const path of [
      `${ISSUES}/${first.id}/files/docx`,
      `${ISSUES}/00000000-0000-4000-8000-000000000000/files/xlsx`,
      `${ISSUES}/not-an-id/files/xlsx`,
    ])
      expect(problemDetails.parse((await get('ops.one', path).expect(404)).body).detail).toBe(
        'Report file not found',
      );
    await h.http().get(`${ISSUES}/${first.id}/files/xlsx`).expect(401);
  });

  it("every figure of the PDF's vehicles, live deals and schedule equals the issue's content, rounded as the workbook shows it", async () => {
    const bytes = (await download('ops.one', first.id, 'pdf').expect(200)).body as Buffer;
    const document = await readPdf(new Uint8Array(bytes), { inflate: nodeInflate });
    const template = weeklyTemplatesOf(h.runtime.reportTemplates).find((t) => t.format === 'pdf')!;
    const sections = pdfSections(document, template);
    /** The figures that end where a column's header ends, as the page shows them. */
    const figures = (name: string, column: number): string[] => {
      const section = sections.find((s) => s.name === name)!;
      const header = section.header[column]!;
      const right = header.x + header.width;
      return section.body
        .filter((run) => Math.abs(run.x + run.width - right) < 0.01)
        .map((run) => run.text);
    };
    /** A stored figure as the PDF shows it: to the two places of the workbook's money style. */
    const shown = (value: string | null): string =>
      value === null ? missing() : pdfFigure(value, 'money');
    const { byVehicle } = first.report;
    expect(byVehicle.length).toBeGreaterThan(0);
    expect(figures('Vehicles', 1)).toEqual(byVehicle.map((v) => String(v.count)));
    expect(figures('Vehicles', 2)).toEqual(byVehicle.map((v) => shown(v.invested)));
    expect(figures('Vehicles', 4)).toEqual(byVehicle.map((v) => shown(v.nav)));
    expect(figures('Vehicles', 5)).toEqual(byVehicle.map((v) => shown(v.grossMoic)));
    // A multiple reads to two places, as the page and the workbook show it.
    for (const multiple of figures('Vehicles', 5).filter((text) => text !== missing()))
      expect(multiple).toMatch(/^-?[\d,]+\.\d{2}$/);
    // The live deals' targets and the schedule of investments of version 2, figure for figure.
    const { pipeline, schedule } = first.report;
    if (pipeline === undefined || schedule === undefined) throw new Error('a version 1 report');
    const held = schedule.flatMap((v) => v.lines);
    expect(held.length).toBeGreaterThan(0);
    expect(figures('Live deals', 5)).toEqual(
      pipeline.opportunities.map((d) => shown(d.targetCommitment)),
    );
    expect(figures('Schedule of investments', 3)).toEqual(held.map((l) => shown(l.invested)));
    expect(figures('Schedule of investments', 5)).toEqual(held.map((l) => shown(l.nav)));
    expect(figures('Schedule of investments', 6)).toEqual(held.map((l) => shown(l.grossMoic)));
    // The first page says what the issue holds, and its hash, and no count of the positions on record.
    expect(document.pages[0]?.text).toContain(`Content hash (SHA-256) ${first.contentHash}`);
    expect(document.pages[0]?.text).toContain(`Positions held ${first.positionsHeld}`);
    // The label versions 1 and 2 print the count under, not the bare words "on record", which a
    // note on a position with no Locked valuation rightly holds.
    expect(document.pages.map((page) => page.text).join(' ')).not.toContain('Positions on record');
    expect(document.info.title).toBe('Weekly report');
  });

  it("every figure in the file equals the issue's content (the tie-out of M12)", async () => {
    const bytes = (await download('ops.one', first.id).expect(200)).body as Buffer;
    const { sheets } = await readWorkbook(new Uint8Array(bytes), { inflateRaw: nodeInflateRaw });
    const rows = (name: string): string[][] => sheets.find((s) => s.name === name)?.rows ?? [];
    const under = (name: string): string[][] => rows(name).slice(1);
    const figure = (value: string | null): string => value ?? missing();
    const { summary, byVehicle, movers, capitalActivity, staleValuations } = first.report;
    const fields = new Map(rows('Summary').map((row) => [row[0], row[1]]));
    expect(fields.get('Positions held')).toBe(String(first.positionsHeld));
    // Version 3 prints no count of the positions on record (decision 0031, D29 as amended).
    expect(fields.has('Positions on record')).toBe(false);
    expect([...fields.values()]).not.toContain(String(await onRecord(first.asOf)));
    expect(fields.get('Content hash (SHA-256)')).toBe(first.contentHash);
    // An IRR that is not meaningful reads the page's word, never the placeholder of a missing one.
    const shownIrr =
      summary.irrFlag === 'short_period' || summary.irrFlag === 'multiple_irr'
        ? irrWord()
        : summary.grossIrr;
    expect(under('Totals')).toEqual([
      [
        String(summary.activeInvestments),
        figure(summary.invested),
        figure(summary.distributions),
        figure(summary.nav),
        figure(summary.dpi),
        figure(summary.rvpi),
        figure(summary.tvpi),
        figure(summary.grossMoic),
        figure(shownIrr),
      ],
    ]);
    // The seeded book gives every table rows to tie: none of the checks below runs over nothing.
    expect(byVehicle.length).toBeGreaterThan(0);
    expect(movers.length).toBeGreaterThan(0);
    expect(under('Vehicles')).toEqual(
      byVehicle.map((v) => [
        v.vehicleName,
        String(v.count),
        figure(v.invested),
        figure(v.distributions),
        figure(v.nav),
        figure(v.grossMoic),
      ]),
    );
    expect(under('Movers').map((row) => [row[0], ...row.slice(3)])).toEqual(
      movers.map((m) => [
        m.investmentNumber,
        figure(m.priorFairValue),
        m.fairValue,
        figure(m.changePct),
      ]),
    );
    expect(under('Capital activity').map((row) => [row[8], row[9], row[10]])).toEqual(
      capitalActivity.map((n) => [n.amount, n.currency, figure(n.settledAmount)]),
    );
    expect(under('Stale valuations').map((row) => row[0])).toEqual(
      staleValuations.map((v) => v.investmentNumber),
    );
    expect(under('Positions').map((row) => row[0])).toEqual(
      first.report.positions.map((p) => p.ref),
    );
    // The pipeline section and the schedule of version 2, row for row: a stage's counts once,
    // a row for each currency of its targets, and a flagged IRR the page's word.
    const { pipeline, schedule } = first.report;
    if (pipeline === undefined || schedule === undefined) throw new Error('a version 1 report');
    expect(pipeline.opportunities.length).toBeGreaterThan(0);
    expect(schedule.length).toBeGreaterThan(0);
    expect(under('Pipeline')).toEqual(
      pipeline.stages.flatMap((s) =>
        s.totals.length === 0
          ? [[s.stage, String(s.count), String(s.unrecorded), '', missing()]]
          : s.totals.map((t, i) =>
              i === 0
                ? [s.stage, String(s.count), String(s.unrecorded), t.currency, t.total]
                : [s.stage, '', '', t.currency, t.total],
            ),
      ),
    );
    expect(under('Live deals').map((row) => [row[0], ...row.slice(5, 9)])).toEqual(
      pipeline.opportunities.map((d) => [
        d.name,
        figure(d.targetCommitment),
        d.currency,
        String(d.daysInStage),
        String(d.agingDays),
      ]),
    );
    const moves = rows('Closed or passed');
    expect(moves[0]).toEqual(['Days to the as-of date', String(pipeline.activityDays)]);
    expect(moves.slice(3).map((row) => row[0])).toEqual(pipeline.moves.map((m) => m.name));
    expect(under('Schedule of investments')).toEqual(
      schedule.flatMap((v) =>
        v.lines.map((l) => [
          v.vehicleName,
          l.investmentNumber,
          l.companyName,
          figure(l.invested),
          figure(l.distributions),
          figure(l.nav),
          figure(l.grossMoic),
          l.irrFlag === 'short_period' || l.irrFlag === 'multiple_irr'
            ? irrWord()
            : figure(l.grossIrr),
        ]),
      ),
    );
    // No person is in the file: not the issuer, who is the one the page was prepared for.
    expect(JSON.stringify(sheets)).not.toContain(first.report.preparedFor);
  });

  it('an unknown issue is not found', async () => {
    await get('ops.one', `${ISSUES}/not-an-id`).expect(404);
    await get('ops.one', `${ISSUES}/00000000-0000-4000-8000-000000000000`).expect(404);
  });

  describe("once a notice in an issue is read through a client's separate account", () => {
    // A date of its own, so the issues of the other dates stand as the tests around count them.
    const AS_OF = '2025-05-14';
    // A platform admin reads no issue of content version 2 at all: its own test is below.
    const OUTSIDE = ['viewer', 'ir.one'];
    let kept: WeeklyIssueDetail;
    let commitmentId = '';
    beforeAll(async () => {
      const entitled = h.dataset.users.find((u) => u.externalId === 'ir.two');
      // Written as the database owner: the seed holds no notice on a separate account.
      const planted = await h.runtime.db.query<{ commitment_id: string }>(
        `insert into mon.capital_notice (notice_type, vehicle_id, commitment_id, issue_date, due_date, amount)
         select 'notice_type.capital_call', c.vehicle_id, c.id, $2::date - 7, $2::date + 7, 2500000
         from core.commitment c where c.client_id = $1::uuid and c.position_id is null
         order by c.id limit 1 returning commitment_id`,
        [entitled?.clientIds[0], AS_OF],
      );
      commitmentId = planted[0]?.commitment_id ?? '';
      kept = weeklyIssueDetail.parse((await issue('ops.one', { asOf: AS_OF }).expect(201)).body);
    });

    it('the issue holds the notice, which names no position, and keeps both files', () => {
      expect(commitmentId).not.toBe('');
      const keyed = kept.report.capitalActivity.filter((n) => n.commitmentId === commitmentId);
      expect(keyed).toHaveLength(1);
      expect(keyed[0]).toMatchObject({ investmentNumber: null, amount: '2500000.00' });
      expect(kept.files.map((f) => f.format).sort()).toEqual(['pdf', 'xlsx']);
    });

    it('a reader who is not entitled to the client gets 404 for the issue and both files, and still has the live page', async () => {
      const downloads =
        "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'";
      const before = await count(downloads);
      for (const who of OUTSIDE) {
        const refused = await get(who, `${ISSUES}/${kept.id}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Issued report not found');
        expect(await listed(who), who).not.toContain(kept.id);
        for (const format of ['xlsx', 'pdf']) {
          const file = await download(who, kept.id, format).expect(404);
          expect(file.headers['content-type'], who).toContain('application/problem+json');
        }
        // The live page is theirs as before, and holds no notice of that commitment.
        const live = weeklyReport.parse((await get(who, `${LIVE}?asOf=${AS_OF}`).expect(200)).body);
        expect(
          live.capitalActivity.filter((n) => n.commitmentId === commitmentId),
          who,
        ).toEqual([]);
        // An issue with no such notice is still theirs.
        expect(await listed(who), who).toContain(first.id);
      }
      expect(await count(downloads)).toBe(before);
    });

    it('a reader entitled to the client, or who reads every client, reads the issue and its files', async () => {
      for (const who of ['ir.two', 'audit.one', 'deal.one']) {
        const read = await readAs(who, kept.id);
        expect(shared(read), who).toEqual(shared(kept));
        for (const file of kept.files) {
          const res = await download(who, kept.id, file.format).expect(200);
          expect(sha256(res.body as Buffer), who).toBe(file.sha256);
        }
      }
    });
  });

  describe("a reader's count follows the seeded wall on a position (decision 0031, D29 as amended, SEC-5.3)", () => {
    // A date of its own, so the issues of the other dates stand as the tests around count them,
    // and more than the notice window after the separate account's notice planted above.
    const AS_OF = '2025-06-24';
    // Outside the wall: they read every position but the walled one, and every client, so a
    // notice read through a commitment in the issue's window is theirs too.
    const OUTSIDE = ['ops.one', 'audit.one', 'deal.one'];
    // The seeded wall's members, and the second operator put on it for this issue.
    const INSIDE = ['ops.two', 'deal.three', 'head.one'];
    let offWall: WeeklyIssueDetail;
    let onWall: WeeklyIssueDetail;
    let member: [string, string] = ['', ''];
    beforeAll(async () => {
      const wall = h.dataset.walls[0];
      const issuer = h.dataset.users.find((u) => u.externalId === 'ops.two');
      if (wall === undefined || issuer === undefined) throw new Error('the seed holds no wall');
      // An issue made outside the wall first; then the second operator joins the wall and issues.
      offWall = weeklyIssueDetail.parse((await issue('ops.one', { asOf: AS_OF }).expect(201)).body);
      // Written as the database owner: walls have no route in the prototype.
      member = [wall.id, issuer.id];
      await h.runtime.db.query(
        'insert into core.wall_member (wall_id, user_id) values ($1, $2)',
        member,
      );
      onWall = weeklyIssueDetail.parse((await issue('ops.two', { asOf: AS_OF }).expect(201)).body);
    });
    afterAll(async () => {
      await h.runtime.db.query(
        'delete from core.wall_member where wall_id = $1 and user_id = $2',
        member,
      );
    });

    it('an issue made outside the wall holds one position fewer than a member of the wall can read, and a member is told so', async () => {
      const all = await onRecord(AS_OF);
      expect(offWall.positionsHeld).toBe(all - 1);
      expect(offWall.positionsReadable).toBe(offWall.positionsHeld);
      for (const who of INSIDE) {
        const read = await readAs(who, offWall.id);
        expect(shared(read), who).toEqual(shared(offWall));
        expect([read.positionsHeld, read.positionsReadable], who).toEqual([all - 1, all]);
      }
      // Outside the wall each reader is told it holds all they can read, and nothing more.
      for (const who of OUTSIDE) {
        const read = await readAs(who, offWall.id);
        expect([read.positionsHeld, read.positionsReadable], who).toEqual([all - 1, all - 1]);
        expect(read).not.toHaveProperty('positionsOnRecord');
      }
    });

    it('an issue made inside the wall holds every position, is read by the wall alone, and tells its readers it holds all of theirs', async () => {
      const all = await onRecord(AS_OF);
      expect(await orderOf(onWall.id)).toBe((await orderOf(offWall.id)) + 1);
      expect([onWall.positionsHeld, onWall.positionsReadable]).toEqual([all, all]);
      for (const who of INSIDE) {
        const read = await readAs(who, onWall.id);
        expect(shared(read), who).toEqual(shared(onWall));
        expect(read.positionsReadable, who).toBe(all);
      }
      for (const who of OUTSIDE) {
        await get(who, `${ISSUES}/${onWall.id}`).expect(404);
        expect(await listed(who), who).not.toContain(onWall.id);
      }
      // Its audit event says no more of it than the one made outside the wall.
      const events = await h.runtime.db.query<{ details: Record<string, unknown> }>(
        "select details from audit.event where action = 'weekly_report.issue' and entity_id = any($1::uuid[]) order by id",
        [[offWall.id, onWall.id]],
      );
      expect(events.map((e) => Object.keys(e.details).sort())).toEqual([
        ['asOf', 'contentHash', 'files', 'state'],
        ['asOf', 'contentHash', 'files', 'state'],
      ]);
    });
  });

  describe('once the pipeline of an issue names a deal behind a wall (decision 0031, As built: S38)', () => {
    // A date of its own, so the issues of the other dates stand as the tests around count them.
    const AS_OF = '2025-06-27';
    const OUTSIDE = ['ops.one', 'viewer', 'audit.one', 'ir.one'];
    // The second operator, inside a wall of the deal alone, and the seeded wall's members.
    const INSIDE = ['ops.two', 'deal.three', 'head.one'];
    let kept: WeeklyIssueDetail;
    let deal = '';
    let member: [string, string] = ['', ''];
    beforeAll(async () => {
      deal = h.dataset.opportunities?.find((o) => o.scenarioTag === 'walled_opportunity')?.id ?? '';
      const issuer = h.dataset.users.find((u) => u.externalId === 'ops.two');
      if (deal === '' || issuer === undefined) throw new Error('the seed holds no walled deal');
      // Written as the database owner: walls have no route in the prototype. A wall of the deal
      // alone, so its member reads the deal and none of the seeded wall's positions.
      const wall = await h.runtime.db.query<{ id: string }>(
        "insert into core.wall (name, description) values ('Pipeline test wall', 'The walled deal alone.') returning id",
      );
      member = [wall[0]?.id ?? '', issuer.id];
      await h.runtime.db.query(
        "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'opportunity', $2)",
        [member[0], deal],
      );
      await h.runtime.db.query(
        'insert into core.wall_member (wall_id, user_id) values ($1, $2)',
        member,
      );
      kept = weeklyIssueDetail.parse((await issue('ops.two', { asOf: AS_OF }).expect(201)).body);
    });
    afterAll(async () => {
      await h.runtime.db.query(
        'delete from core.wall_member where wall_id = $1 and user_id = $2',
        member,
      );
    });

    it('lists the deal among the opportunities of its content, holds no walled position and keeps both files', async () => {
      expect(kept.report.pipeline?.opportunities.map((o) => o.opportunityId)).toContain(deal);
      const stored = await h.runtime.db.query<{ opportunities: string[] }>(
        "select content->'opportunities' as opportunities from rpt.weekly_issue where id = $1",
        [kept.id],
      );
      expect(stored[0]?.opportunities).toContain(deal);
      // The positions are every reader's: the deal alone decides who reads the issue.
      for (const who of OUTSIDE) {
        const live = weeklyReport.parse((await get(who, `${LIVE}?asOf=${AS_OF}`).expect(200)).body);
        expect(live.positions, who).toEqual(kept.report.positions);
        expect(
          live.pipeline?.opportunities.map((o) => o.opportunityId),
          who,
        ).not.toContain(deal);
      }
      expect(kept.files.map((f) => f.format).sort()).toEqual(['pdf', 'xlsx']);
    });

    it('a reader outside the wall gets 404 for the issue and both files and does not see it listed', async () => {
      const downloads =
        "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'";
      const before = await count(downloads);
      for (const who of OUTSIDE) {
        const refused = await get(who, `${ISSUES}/${kept.id}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Issued report not found');
        const list = await listed(who);
        expect(list, who).not.toContain(kept.id);
        // An issue that names no walled deal is still theirs.
        expect(list, who).toContain(first.id);
        for (const format of ['xlsx', 'pdf']) {
          const file = await download(who, kept.id, format).expect(404);
          expect(file.headers['content-type'], who).toContain('application/problem+json');
        }
      }
      expect(await count(downloads)).toBe(before);
    });

    it('a member of a wall of the deal reads the issue and both files, whatever their role', async () => {
      for (const who of INSIDE) {
        const read = await readAs(who, kept.id);
        expect(shared(read), who).toEqual(shared(kept));
        expect(await listed(who), who).toContain(kept.id);
        for (const file of kept.files) {
          const res = await download(who, kept.id, file.format).expect(200);
          expect(sha256(res.body as Buffer), who).toBe(file.sha256);
        }
      }
    });

    it('the next issue of the date, by an operator outside the wall, comes next in the order of its date and names no walled deal', async () => {
      const next = weeklyIssueDetail.parse(
        (await issue('ops.one', { asOf: AS_OF }).expect(201)).body,
      );
      // The row numbers the date's issues over every one of them, the walled one too, and no
      // answer holds the number.
      expect(await orderOf(next.id)).toBe((await orderOf(kept.id)) + 1);
      expect(next.report.pipeline?.opportunities.map((o) => o.opportunityId)).not.toContain(deal);
    });
  });

  it('a platform admin, whose role reads no deal, gets 404 for an issue that holds the pipeline and for both its files, and still has the live page without it (SEC-5.4)', async () => {
    const downloads =
      "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'";
    const before = await count(downloads);
    const refused = await get('admin.one', `${ISSUES}/${first.id}`).expect(404);
    expect(problemDetails.parse(refused.body).detail).toBe('Issued report not found');
    expect(await listed('admin.one')).not.toContain(first.id);
    for (const format of ['xlsx', 'pdf']) {
      const file = await download('admin.one', first.id, format).expect(404);
      expect(file.headers['content-type']).toContain('application/problem+json');
    }
    expect(await count(downloads)).toBe(before);
    // The positions are the admin's: the pipeline alone keeps the issue from them.
    const live = weeklyReport.parse(
      (await get('admin.one', `${LIVE}?asOf=${first.asOf}`).expect(200)).body,
    );
    expect(live.pipeline).toBeNull();
    expect(live.positions).toEqual(first.report.positions);
    // A viewer reads the same issue: the pipeline is theirs to read.
    expect(await listed('viewer')).toContain(first.id);
  });

  describe('once the pipeline of an issue names a sponsor behind a wall (decision 0031, As built: S38)', () => {
    // A date of its own, so the issues of the other dates stand as the tests around count them.
    const AS_OF = '2025-06-20';
    // Outside the wall, readers of every client, every position and every deal of the issue: the
    // sponsor alone decides whether they read it.
    const OUTSIDE = ['ops.one', 'deal.one', 'audit.one'];
    let kept: WeeklyIssueDetail;
    let sponsor = '';
    let deal = '';
    let walled: [string, string] = ['', ''];
    beforeAll(async () => {
      // The sponsor of a deal every reader reads, as the first operator reads the pipeline.
      const live = weeklyReport.parse(
        (await get('ops.one', `${LIVE}?asOf=${AS_OF}`).expect(200)).body,
      );
      const named = live.pipeline?.opportunities.find((o) => o.sponsorId !== null);
      const issuer = h.dataset.users.find((u) => u.externalId === 'ops.two');
      if (named === undefined || named.sponsorId === null || issuer === undefined)
        throw new Error('the seed holds no live deal with a sponsor');
      [sponsor, deal] = [named.sponsorId, named.opportunityId];
      // Written as the database owner: walls have no route in the prototype. A wall of the
      // sponsor alone, with the second operator on it.
      const wall = await h.runtime.db.query<{ id: string }>(
        "insert into core.wall (name, description) values ('Sponsor test wall', 'One sponsor alone.') returning id",
      );
      walled = [wall[0]?.id ?? '', sponsor];
      await h.runtime.db.query(
        "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
        walled,
      );
      await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
        walled[0],
        issuer.id,
      ]);
      kept = weeklyIssueDetail.parse((await issue('ops.two', { asOf: AS_OF }).expect(201)).body);
    });
    afterAll(async () => {
      // The sponsor comes out from behind the wall, so the issues around read as they did.
      await h.runtime.db.query(
        'delete from core.walled_record where wall_id = $1 and entity_id = $2',
        walled,
      );
    });

    it('lists the sponsor among the sponsors of its content, by the name its issuer read', async () => {
      const line = kept.report.pipeline?.opportunities.find((o) => o.opportunityId === deal);
      expect(line?.sponsorId).toBe(sponsor);
      expect(line?.sponsorName).not.toBe('Not visible');
      const stored = await h.runtime.db.query<{ sponsors: string[] }>(
        "select content->'sponsors' as sponsors from rpt.weekly_issue where id = $1",
        [kept.id],
      );
      expect(stored[0]?.sponsors).toContain(sponsor);
      // Outside the wall the deal is still theirs, its sponsor not visible and named by no id.
      for (const who of OUTSIDE) {
        const live = weeklyReport.parse((await get(who, `${LIVE}?asOf=${AS_OF}`).expect(200)).body);
        const theirs = live.pipeline?.opportunities.find((o) => o.opportunityId === deal);
        expect(theirs, who).toMatchObject({ sponsorName: 'Not visible', sponsorId: null });
      }
    });

    it('a reader outside the wall gets 404 for the issue and both files and does not see it listed', async () => {
      const downloads =
        "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'";
      const before = await count(downloads);
      for (const who of OUTSIDE) {
        const refused = await get(who, `${ISSUES}/${kept.id}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Issued report not found');
        expect(await listed(who), who).not.toContain(kept.id);
        for (const format of ['xlsx', 'pdf']) {
          const file = await download(who, kept.id, format).expect(404);
          expect(file.headers['content-type'], who).toContain('application/problem+json');
        }
      }
      expect(await count(downloads)).toBe(before);
    });

    it('a member of the wall reads the issue and both files', async () => {
      const read = weeklyIssueDetail.parse(
        (await get('ops.two', `${ISSUES}/${kept.id}`).expect(200)).body,
      );
      expect(read).toEqual(kept);
      expect(await listed('ops.two')).toContain(kept.id);
      for (const file of kept.files) {
        const res = await download('ops.two', kept.id, file.format).expect(200);
        expect(sha256(res.body as Buffer), file.format).toBe(file.sha256);
      }
    });

    it('the next issue of the date, by an operator outside the wall, names the deal and no sponsor of it, and the readers outside read it', async () => {
      const next = weeklyIssueDetail.parse(
        (await issue('ops.one', { asOf: AS_OF }).expect(201)).body,
      );
      expect(await orderOf(next.id)).toBe((await orderOf(kept.id)) + 1);
      const line = next.report.pipeline?.opportunities.find((o) => o.opportunityId === deal);
      expect(line).toMatchObject({ sponsorName: 'Not visible', sponsorId: null });
      for (const who of OUTSIDE) expect(await listed(who), who).toContain(next.id);
    });
  });

  describe('once an issue holds a position of a sponsor behind a wall (migration 0044, decision 0031 D17 as amended)', () => {
    // A date of its own, so the issues of the other dates stand as the tests around count them.
    const AS_OF = '2025-06-18';
    // Outside the wall, readers of every other position, every deal and every sponsor of the
    // issue: the sponsor of one position alone decides whether they read it.
    const OUTSIDE = ['ops.one', 'deal.one', 'audit.one'];
    let kept: WeeklyIssueDetail;
    let sponsor = '';
    let position = { id: '', number: '' };
    let walled: [string, string] = ['', ''];
    beforeAll(async () => {
      // A held position whose sponsor no deal of that day's pipeline names, so the content lists
      // no sponsor of it and only its line stands between the issue and a reader.
      const live = weeklyReport.parse(
        (await get('ops.one', `${LIVE}?asOf=${AS_OF}`).expect(200)).body,
      );
      const named = new Set(
        [...(live.pipeline?.opportunities ?? []), ...(live.pipeline?.moves ?? [])].map(
          (deal) => deal.sponsorId,
        ),
      );
      const heldRefs = new Set(live.positions.filter((p) => p.held).map((p) => p.ref));
      const pick = h.dataset.investments.find(
        (i) => heldRefs.has(i.investmentNumber) && !named.has(i.sponsorId),
      );
      const issuer = h.dataset.users.find((u) => u.externalId === 'ops.two');
      if (pick === undefined || issuer === undefined)
        throw new Error('the seed holds no position whose sponsor the pipeline does not name');
      sponsor = pick.sponsorId;
      position = { id: pick.id, number: pick.investmentNumber };
      // Written as the database owner: walls have no route in the prototype. A wall of the
      // sponsor alone, with the second operator on it.
      const wall = await h.runtime.db.query<{ id: string }>(
        "insert into core.wall (name, description) values ('Sponsor of a position test wall', 'One sponsor alone.') returning id",
      );
      walled = [wall[0]?.id ?? '', sponsor];
      await h.runtime.db.query(
        "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
        walled,
      );
      await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
        walled[0],
        issuer.id,
      ]);
      kept = weeklyIssueDetail.parse((await issue('ops.two', { asOf: AS_OF }).expect(201)).body);
    });
    afterAll(async () => {
      // The sponsor comes out from behind the wall, so the issues around read as they did.
      await h.runtime.db.query(
        'delete from core.walled_record where wall_id = $1 and entity_id = $2',
        walled,
      );
    });

    it('holds the position with its figures, as its issuer read it, and lists no sponsor of it', async () => {
      expect(kept.report.positions.map((p) => p.ref)).toContain(position.number);
      const line = kept.report.schedule
        ?.flatMap((vehicle) => vehicle.lines)
        .find((l) => l.investmentNumber === position.number);
      expect(line?.invested).not.toBeNull();
      const stored = await h.runtime.db.query<{ sponsors: string[] }>(
        "select content->'sponsors' as sponsors from rpt.weekly_issue where id = $1",
        [kept.id],
      );
      expect(stored[0]?.sponsors).not.toContain(sponsor);
    });

    it('no screen shows the position to a reader outside the wall of its sponsor', async () => {
      for (const who of OUTSIDE) {
        await get(who, `/api/v1/investments/${position.id}`).expect(404);
        const live = weeklyReport.parse((await get(who, `${LIVE}?asOf=${AS_OF}`).expect(200)).body);
        expect(
          live.positions.map((p) => p.ref),
          who,
        ).not.toContain(position.number);
      }
    });

    it('a reader outside the wall gets 404 for the issue and both files and does not see it listed', async () => {
      const downloads =
        "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'";
      const before = await count(downloads);
      for (const who of OUTSIDE) {
        const refused = await get(who, `${ISSUES}/${kept.id}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Issued report not found');
        expect(await listed(who), who).not.toContain(kept.id);
        for (const format of ['xlsx', 'pdf']) {
          const file = await download(who, kept.id, format).expect(404);
          expect(file.headers['content-type'], who).toContain('application/problem+json');
        }
      }
      expect(await count(downloads)).toBe(before);
    });

    it('a member of the wall reads the issue and both files', async () => {
      const read = await readAs('ops.two', kept.id);
      expect(read).toEqual(kept);
      expect(await listed('ops.two')).toContain(kept.id);
      for (const file of kept.files) {
        const res = await download('ops.two', kept.id, file.format).expect(200);
        expect(sha256(res.body as Buffer), file.format).toBe(file.sha256);
      }
    });

    it('the next issue of the date, by an operator outside the wall, holds no position of that sponsor, and the readers outside read it', async () => {
      const next = weeklyIssueDetail.parse(
        (await issue('ops.one', { asOf: AS_OF }).expect(201)).body,
      );
      expect(await orderOf(next.id)).toBe((await orderOf(kept.id)) + 1);
      expect(next.report.positions.map((p) => p.ref)).not.toContain(position.number);
      for (const who of OUTSIDE) {
        expect(await listed(who), who).toContain(next.id);
        await readAs(who, next.id);
      }
      // The member of the wall is told that issue holds fewer positions than they can read.
      const inside = await readAs('ops.two', next.id);
      expect(inside.positionsReadable).toBeGreaterThan(inside.positionsHeld);
    });
  });

  describe('once a position of the issue is behind a wall', () => {
    beforeAll(async () => {
      // Every signed-in reader of the open positions reads the issue until then.
      for (const who of ['viewer', 'audit.one', 'deal.three'])
        expect(await listed(who)).toContain(first.id);
      const ref = first.report.positions.find((p) => p.held)?.ref;
      if (ref === undefined) throw new Error('the issue holds no position');
      // Written as the database owner: walls have no route in the prototype.
      const wall = h.dataset.walls[0];
      if (wall === undefined) throw new Error('the seed holds no wall');
      await h.runtime.db.query(
        "insert into core.walled_record (wall_id, entity, entity_id) select $1::uuid, 'investment', i.id from core.investment i where i.investment_number = $2",
        [wall.id, ref],
      );
    });

    it('a reader who does not read every position in an issue gets 404 and still has the live page', async () => {
      for (const who of ['ops.one', 'viewer', 'audit.one', 'ir.one']) {
        const refused = await get(who, `${ISSUES}/${first.id}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Issued report not found');
        expect(await listed(who)).not.toContain(first.id);
        const live = weeklyReport.parse((await get(who, LIVE).expect(200)).body);
        expect(live.summary.activeInvestments).toBe(first.positionsHeld - 1);
      }
    });

    it('the file of the issue is not found for a reader outside the wall, and no download is audited', async () => {
      const downloads =
        "select count(*)::int as n from audit.event where action = 'weekly_report.file_download'";
      const before = await count(downloads);
      for (const who of ['ops.one', 'viewer', 'audit.one', 'ir.one'])
        for (const format of ['xlsx', 'pdf']) {
          const refused = await download(who, first.id, format).expect(404);
          expect(refused.headers['content-type'], who).toContain('application/problem+json');
        }
      expect(await count(downloads)).toBe(before);
      // A member of the wall takes the same bytes as before, of either file.
      for (const file of first.files) {
        const res = await download('head.one', first.id, file.format).expect(200);
        expect(sha256(res.body as Buffer), file.format).toBe(file.sha256);
      }
    });

    it('a reader inside the wall reads the issue as it was issued, whatever the live page shows now', async () => {
      // The seeded wall's members: a deal team member and the approver.
      for (const who of ['deal.three', 'head.one']) {
        const read = await readAs(who, first.id);
        expect(shared(read), who).toEqual(shared(first));
        // Both walled positions are theirs: the issue holds fewer than they can read.
        expect(read.positionsReadable, who).toBe(first.positionsHeld + 1);
        expect(await listed(who), who).toContain(first.id);
      }
    });

    it('the next issue of the date holds one position fewer, and tells each reader how many of theirs it holds', async () => {
      const next = weeklyIssueDetail.parse((await issue('ops.one').expect(201)).body);
      // The row numbers the date's issues over every one of them, read or not, and no answer
      // holds the number: the next test (decision 0031, D29 as amended, the version).
      expect(await orderOf(next.id)).toBe(3);
      expect(next.positionsHeld).toBe(first.positionsHeld - 1);
      expect(next.positionsReadable).toBe(next.positionsHeld);
      for (const who of ['deal.three', 'head.one'])
        expect((await readAs(who, next.id)).positionsReadable, who).toBe(next.positionsHeld + 2);
    });

    it('a reader outside the wall is told nothing that says an issue they cannot read exists: an issue is named by its as-of date and its issue time, and by no number (decision 0031, D29 as amended, the version)', async () => {
      await get('ops.one', `${ISSUES}/${first.id}`).expect(404);
      // One more issue of the date, at a time of its own, as two people's issues are made apart.
      const clock = h.runtime.adapters.clock as FixedClock;
      const at = `${first.asOf}T16:42:07.250Z`;
      clock.set(at);
      let made: Record<string, unknown>;
      try {
        made = (await issue('ops.one', { asOf: first.asOf }).expect(201)).body as Record<
          string,
          unknown
        >;
      } finally {
        clock.set(`${h.dataset.asOf}T12:00:00Z`);
      }
      // The answers as sent, before a contract reads them: the issue, the list and each page.
      expect(made).not.toHaveProperty('version');
      const answered = (await get('ops.one', ISSUES).expect(200)).body as {
        items: Record<string, unknown>[];
      };
      const mine = answered.items.filter((i) => i.asOf === first.asOf);
      expect(mine.map((i) => i.id)).not.toContain(first.id);
      expect(mine.map((i) => i.id)).toContain(made.id);
      for (const row of mine) {
        expect(row, String(row.id)).not.toHaveProperty('version');
        const page = (await get('ops.one', `${ISSUES}/${String(row.id)}`).expect(200))
          .body as Record<string, unknown>;
        expect(page, String(row.id)).not.toHaveProperty('version');
        // Each file is named by the date and the time of its issue: no name holds a number of it.
        const read = weeklyIssueDetail.parse(page);
        const stamp = stampOf(read.issuedAt);
        expect(
          read.files.map((f) => f.fileName),
          read.id,
        ).toEqual([
          `weekly-report-${read.asOf}-issued-${stamp}.pdf`,
          `weekly-report-${read.asOf}-issued-${stamp}.xlsx`,
        ]);
      }
      // Its files print the issue time where an earlier version of the templates printed a number.
      const kept = weeklyIssueDetail.parse(made);
      expect(kept.issuedAt).toBe(at);
      expect(kept.files.map((f) => f.templateVersion)).toEqual([4, 4]);
      const time = `${dateWords(first.asOf)} 16:42:07 UTC`;
      const book = (await download('ops.one', kept.id, 'xlsx').expect(200)).body as Buffer;
      const { sheets } = await readWorkbook(new Uint8Array(book), { inflateRaw: nodeInflateRaw });
      const fields = new Map(
        (sheets.find((s) => s.name === 'Summary')?.rows ?? []).map((row) => [row[0], row[1]]),
      );
      expect(fields.get('Issue time')).toBe(time);
      expect(fields.has('Version')).toBe(false);
      const pdf = (await download('ops.one', kept.id, 'pdf').expect(200)).body as Buffer;
      const document = await readPdf(new Uint8Array(pdf), { inflate: nodeInflate });
      expect(document.pages[0]?.text).toContain(`Issue time ${time}`);
      expect(document.pages.map((page) => page.text).join(' ')).not.toMatch(/\bVersion\b/);
      // Nor does the event of any issue of the date, the one they cannot read among them: an
      // auditor reads every event whatever the walls.
      const events = await h.runtime.db.query<{ id: string; details: Record<string, unknown> }>(
        `select w.id, e.details from audit.event e join rpt.weekly_issue w on w.id = e.entity_id
          where e.action = 'weekly_report.issue' and w.as_of = $1`,
        [first.asOf],
      );
      expect(events.map((e) => e.id)).toContain(first.id);
      for (const event of events)
        expect(Object.keys(event.details).sort(), event.id).toEqual([
          'asOf',
          'contentHash',
          'files',
          'state',
        ]);
      // The number stays in the row alone, as the order of the date's issues.
      const order = await h.runtime.db.query<{ id: string; version: number }>(
        'select id, version from rpt.weekly_issue where as_of = $1 order by version',
        [first.asOf],
      );
      expect(order.map((o) => o.version)).toEqual(order.map((_, i) => i + 1));
      expect([order[0]?.id, order.at(-1)?.id]).toEqual([first.id, kept.id]);
    });

    it("by design, at the owner's word of 2026-12-16 (decision 0031, D29 as amended, the audit trail): the trail lists the event of an issue to its roles whatever the walls, by its action, id, actor and time, and never its details", async () => {
      await get('ops.one', `${ISSUES}/${first.id}`).expect(404);
      // The audit trail lists every event to its roles whatever the walls (migration 0006): the
      // action, the id, the actor and the time of the issue, and never its details, read here
      // as the trail answers it, before a contract reads it. Its name and its changes are told
      // only to a reader who may open it (decision 0041, D18): both are empty here.
      const trail = (await get('ops.one', `/api/v1/audit/events?entityId=${first.id}`).expect(200))
        .body as { items: Record<string, unknown>[] };
      expect(auditPage.safeParse(trail).success).toBe(true);
      const event = trail.items.find((e) => e.action === 'weekly_report.issue');
      expect(event).toMatchObject({
        entity: 'weekly_issue',
        entityId: first.id,
        record: null,
        changes: [],
        taken: null,
      });
      expect(Object.keys(event ?? {}).sort()).toEqual([
        'action',
        'actorName',
        'actorType',
        'at',
        'changes',
        'entity',
        'entityId',
        'id',
        'reason',
        'record',
        'requestId',
        'taken',
      ]);
    });
  });

  it('the list answers every issue when one row holds less than the contract of a content asks: the count reads its lines alone', async () => {
    // A row the database accepts and the contract of a whole content does not: its lines, its
    // commitments and its dates, as the access fixture writes one. Written as the database's
    // owner, with the count on record of an issue made before migration 0039.
    const asOf = first.asOf;
    const ref = weeklyReport
      .parse((await get('ops.one', `${LIVE}?asOf=${asOf}`).expect(200)).body)
      .positions.find((p) => p.held)?.ref;
    if (ref === undefined) throw new Error('the reader holds no position');
    const content = {
      contentVersion: 1,
      lines: [{ ref, held: true }],
      commitments: [],
      report: { asOf, periodEnd: first.periodEnd },
    };
    expect(weeklyIssueContent.safeParse(content).success).toBe(false);
    const kept = await h.runtime.db.query<{ id: string }>(
      `insert into rpt.weekly_issue (as_of, period_end, version, content, content_hash, positions_held, positions_on_record, issued_by, issued_at)
       select $1::date, $2::date, 90, $3::jsonb, $4, 1, 1, w.issued_by, w.issued_at from rpt.weekly_issue w where w.id = $5
       returning id`,
      [asOf, first.periodEnd, JSON.stringify(content), first.contentHash, first.id],
    );
    const id = kept[0]?.id;
    if (id === undefined) throw new Error('the row was not kept');
    const before = await listed('ops.two');
    const list = weeklyIssueList.parse((await get('ops.one', ISSUES).expect(200)).body);
    const row = list.items.find((i) => i.id === id);
    expect(row).toMatchObject({ asOf, positionsHeld: 1 });
    expect(await orderOf(id)).toBe(90);
    expect(row?.positionsReadable).toBe(await liveHeld('ops.one', asOf));
    // Every other issue the reader reads is still listed beside it.
    expect(list.items.length).toBeGreaterThan(1);
    expect(before).toContain(id);
  });
});
