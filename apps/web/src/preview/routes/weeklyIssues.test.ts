import { describe, expect, it } from 'vitest';
import { canonicalJson, weeklyIssueDetail, weeklyIssueList, weeklyReport } from '@pb/contracts';
import type { CommitmentList, WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { PDF_MEDIA_TYPE, WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import {
  buildWeeklyIssueContent,
  issueLockOf,
  parseFileMaxBytes,
  weeklyFileRenderer,
  weeklyNotesOf,
  weeklyTemplatesOf,
} from '@pb/report-engine';
import { readWorkbook } from '@pb/xlsx';
import { addDays, dateWords } from '@pb/calc';
import type { DisclosureVersion } from '@pb/contracts';
import type { WeeklyContentSettings } from '@pb/report-engine';
import { disclosureCiter } from '@pb/workflows';
import { disclosureLibraryFixture } from '../test-fixtures.js';
import brand from '../../../../../config/brand.json';
import definitions from '../../../../../config/definitions.json';
import { browserInflateRaw } from '../../lib/inflate.js';
import { previewReportTemplates } from './reportPackages.js';
import { OPENING_ISSUE_ID, previewWeeklyWords } from './weeklyIssues.js';
import { generateDataset, previewBook } from '@pb/synthetic';
import { parseBook } from '../book.js';
import type { PreviewFixtures } from '../fixtures.js';
import { sha256Hex } from '../hash.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import { USERS, generatedWorld, problemOf, send } from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';

/**
 * The weekly issue in the static preview (docs/04 M12, docs/18 section 23, decision 0031 D29),
 * against what the API does (apps/api/src/test/weekly-issues.test.ts): the issue is the report
 * its issuer's recording holds, with the content and the hash the engine and the contracts give
 * both sides; operations alone issue; a reader who cannot open every position in an issue gets
 * 404 and still has the live page. Nothing is recorded: an issue lives in the session.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
const LIVE = '/api/v1/reports/weekly';
const ISSUES = `${LIVE}/issues`;
const NOW = '2025-07-04T09:30:00.000Z';

// The generator's own book (seed 42, small), recorded the way the build records it: each
// user's sign-in and the one-pager of every position they may open, the walled one for the
// wall's members only.
const dataset = generateDataset({ profile: 'small', seed: 42 });
const book = parseBook(JSON.parse(JSON.stringify(previewBook(dataset))));
const AS_OF = book.asOf;
const walledId = dataset.scenarios.walled_deal?.[0] ?? '';
const WALLED = book.investments.find((i) => i.id === walledId)?.investmentNumber ?? '';
/** The positions on record on the as-of date, walled or not: what the system actor counts. */
const onRecord = book.investments
  .filter((i) => i.entryDate <= AS_OF && (i.exitDate === null || i.exitDate > AS_OF))
  .map((i) => i.investmentNumber)
  .sort();

const reportFor = (name: string, refs: readonly string[]): WeeklyReport => ({
  asOf: AS_OF,
  periodEnd: AS_OF,
  preparedFor: name,
  positions: refs.map((ref) => ({
    ref,
    companyName: `Company ${ref}`,
    vehicleName: 'Test Vehicle',
    held: true,
  })),
  summary: {
    count: refs.length,
    invested: '100.00',
    distributions: null,
    nav: '120.00',
    dpi: null,
    rvpi: null,
    tvpi: null,
    grossMoic: '1.2',
    grossIrr: null,
    irrFlag: null,
    activeInvestments: refs.length,
  },
  byVehicle: [],
  movers: [],
  staleValuations: [],
  capitalActivity: [],
  commentary: { paragraphs: ['A test paragraph.'], source: 'template', aiDraft: false },
  footnotes: ['Figures are gross, before fees and carry.'],
  calcVersion: '0.1.0',
});

/** A separate account commitment of one client, and the notice read through it. */
const SEPARATE_ACCOUNT = '50000000-0000-4000-8000-0000000000c1';
const accountNotice: WeeklyReport['capitalActivity'][number] = {
  id: '70000000-0000-4000-8000-0000000000c1',
  noticeType: 'notice_type.capital_call',
  state: 'Received',
  vehicleId: '30000000-0000-4000-8000-0000000000c1',
  vehicleName: 'Test Separate Account',
  investmentId: null,
  investmentNumber: null,
  companyName: null,
  commitmentId: SEPARATE_ACCOUNT,
  sponsorFundName: 'Skerry Growth Fund II',
  issueDate: AS_OF,
  dueDate: AS_OF,
  amount: '2500000.00',
  currency: 'USD',
  split: {},
  scenarioTag: null,
  settledAmount: null,
  daysToDue: 0,
  rowVersion: 1,
};
/** The list of commitments a reader of every client is answered: the separate account is in it. */
const commitmentsWithAccount: CommitmentList = {
  asOf: AS_OF,
  items: [
    {
      id: SEPARATE_ACCOUNT,
      vehicleId: accountNotice.vehicleId,
      vehicleName: accountNotice.vehicleName,
      vehicleType: 'vehicle_type.sma',
      sponsorId: '10000000-0000-4000-8000-0000000000c1',
      sponsorName: 'Skerry Capital',
      sponsorFundId: '20000000-0000-4000-8000-0000000000c1',
      sponsorFundName: 'Skerry Growth Fund II',
      vintage: 2022,
      strategy: null,
      clientName: 'Client Gamma Insurance',
      amount: '10000000.00',
      called: null,
      distributed: null,
      recallable: null,
      unfunded: null,
      commitmentDate: '2022-03-31',
      positionId: null,
      investmentNumber: null,
      nav: null,
      navDate: null,
      markReason: null,
    },
  ],
  totals: { amount: '10000000.00', called: null, distributed: null, unfunded: null },
  calcVersion: '0.1.0',
};

/**
 * The world of the other preview tests, with each reader's own weekly report recorded. With
 * `account`, the second operator's report holds a notice read through a client's separate
 * account, and the list of commitments recorded for the readers of every client holds that
 * account; a viewer's and a platform admin's lists do not.
 */
function fixtures(account = false): PreviewFixtures {
  const world = generatedWorld(book, walledId);
  const outside = onRecord.filter((ref) => ref !== WALLED);
  const record = (who: string, path: string, body: unknown): void => {
    const key = `${path}-${who}`;
    world.bodies[key] = JSON.stringify(body);
    world.responses[getKey(who, path)] = {
      status: 200,
      contentType: 'application/json',
      body: key,
    };
  };
  if (account) {
    record(USERS.ops2.externalId, LIVE, {
      ...reportFor(USERS.ops2.displayName, outside),
      capitalActivity: [accountNotice],
    });
    for (const reader of [USERS.ops2, USERS.deal, USERS.head])
      record(reader.externalId, '/api/v1/commitments', commitmentsWithAccount);
    for (const reader of [USERS.viewer, USERS.admin])
      record(reader.externalId, '/api/v1/commitments', {
        ...commitmentsWithAccount,
        items: [],
        totals: { amount: null, called: null, distributed: null, unfunded: null },
      });
  }
  for (const [user, refs] of [
    [USERS.ops, outside],
    [USERS.viewer, outside],
    [USERS.all, onRecord],
    [USERS.dealWall, onRecord],
  ] as const) {
    const key = `weekly-${user.externalId}`;
    world.bodies[key] = JSON.stringify(reportFor(user.displayName, refs));
    world.responses[getKey(user.externalId, LIVE)] = {
      status: 200,
      contentType: 'application/json',
      body: key,
    };
  }
  return world;
}

interface Session {
  f: typeof fetch;
  state: PreviewState;
}
function session(account = false): Session {
  const state = createPreviewState();
  let ids = 0;
  const env = {
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    now: () => NOW,
  };
  // The tests of the gate start from no issue: the one the area opens on has its own test.
  return {
    f: createPreviewFetch(fixtures(account), never, { env, state, book, openingPackage: false }),
    state,
  };
}
const issue = (f: typeof fetch, who: string, body: Record<string, unknown> = {}): Promise<Answer> =>
  send(f, who, 'POST', ISSUES, body);
const read = (f: typeof fetch, who: string, id: string): Promise<Answer> =>
  send(f, who, 'GET', `${ISSUES}/${id}`);
const listed = async (f: typeof fetch, who: string): Promise<string[]> =>
  weeklyIssueList.parse((await send(f, who, 'GET', ISSUES)).json).items.map((i) => i.id);
/** The renderer as the API makes it at start: the size limit and the placeholder of config. */
const renderAsTheApi = weeklyFileRenderer({
  maxBytes: parseFileMaxBytes(definitions.reporting.fileMaxBytes),
  missing: brand.missingValue,
});
/** The library every user's sign-in records, which a session starts from: the reference wording. */
const REFERENCE: DisclosureVersion[] = disclosureLibraryFixture().codes.flatMap((c) => c.versions);
/** The recorded library with the weekly classification line ended the day before the book's date. */
const lineEnded = (): Map<string, DisclosureVersion> =>
  new Map(
    REFERENCE.map((v) => [
      v.id,
      v.code === 'weekly_classification'
        ? { ...v, state: 'Retired' as const, effectiveTo: addDays(AS_OF, -1) }
        : v,
    ]),
  );
/**
 * What an issue of the book's date reads beside the report, as the issuing route reads it: the
 * sentence the session's library cites on the date (here the recorded one) and the word config
 * gives for an IRR that is not meaningful.
 */
const previewWeeklySettings = (): WeeklyContentSettings => ({
  notes: weeklyNotesOf(disclosureCiter(REFERENCE), AS_OF, previewReportTemplates()),
  words: previewWeeklyWords(),
});
const filePath = (id: string, format = 'xlsx'): string => `${ISSUES}/${id}/files/${format}`;
/** One read of the file route, with the body as bytes. */
async function fileOf(
  f: typeof fetch,
  who: string,
  path: string,
): Promise<{ status: number; headers: Headers; bytes: Uint8Array }> {
  const res = await f(path, {
    headers: { accept: WORKBOOK_MEDIA_TYPE, authorization: `Bearer ${who}` },
  });
  return {
    status: res.status,
    headers: res.headers,
    bytes: new Uint8Array(await res.arrayBuffer()),
  };
}
const issued = (answer: Answer): WeeklyIssueDetail => {
  expect(answer.status).toBe(201);
  return weeklyIssueDetail.parse(answer.json);
};

describe('weekly issues in the preview', () => {
  it('the book holds the walled position among those on record', () => {
    expect(onRecord).toContain(WALLED);
    expect(onRecord.length).toBeGreaterThan(1);
  });

  it('an issue is the report as its issuer reads it, with the hash the API takes of the same content', async () => {
    const { f } = session();
    const ops = USERS.ops.externalId;
    const live = weeklyReport.parse((await send(f, ops, 'GET', LIVE)).json);
    const first = issued(await issue(f, ops));
    expect(first.report).toEqual(live);
    expect(first).toMatchObject({
      asOf: AS_OF,
      periodEnd: AS_OF,
      version: 1,
      issuedBy: USERS.ops.displayName,
      issuedAt: NOW,
    });
    expect(first.contentHash).toBe(
      await sha256Hex(canonicalJson(buildWeeklyIssueContent(live, previewWeeklySettings()))),
    );
    // It says how many positions it holds of how many on record: the walled one is not held.
    expect(first.positionsOnRecord).toBe(onRecord.length);
    expect(first.positionsHeld).toBe(onRecord.length - 1);
    expect(weeklyIssueDetail.parse((await read(f, ops, first.id)).json)).toEqual(first);
  });

  it('a second issue of the date is a new version; the list is newest first and the first is as it was', async () => {
    const { f } = session();
    const ops = USERS.ops.externalId;
    const first = issued(await issue(f, ops));
    const second = issued(await issue(f, ops, { asOf: AS_OF }));
    expect(second.version).toBe(2);
    expect(await listed(f, ops)).toEqual([second.id, first.id]);
    expect(weeklyIssueDetail.parse((await read(f, ops, first.id)).json)).toEqual(first);
  });

  it('is issued by operations alone, for the date the preview holds the report of', async () => {
    const { f, state } = session();
    for (const who of [USERS.viewer, USERS.deal, USERS.head, USERS.admin]) {
      const refused = await issue(f, who.externalId);
      expect(refused.status, who.externalId).toBe(403);
    }
    const other = await issue(f, USERS.ops.externalId, { asOf: '2025-05-15' });
    expect(other.status).toBe(422);
    expect(problemOf(other)).toEqual({
      code: 'workflow-precondition',
      detail: `The preview holds the weekly report of ${AS_OF} only, so only that date can be issued here.`,
    });
    expect((await issue(f, USERS.ops.externalId, { asOf: 'yesterday' })).status).toBe(400);
    expect(state.weeklyIssues.size).toBe(0);
  });

  it("an issue cites the sentence the session's library holds in effect on its date, as written and approved in the session", async () => {
    const { f, state } = session();
    const ops = USERS.ops.externalId;
    const first = REFERENCE.find((v) => v.code === 'weekly_classification');
    if (first === undefined) throw new Error('the recorded library has no weekly classification');
    // Version 1 ends the day before the date; version 2, written and approved here, starts on it.
    const second: DisclosureVersion = {
      ...first,
      id: 'f2000000-0000-4000-8000-000000000002',
      version: 2,
      text: 'Highly Confidential: internal report, prepared for the investment team alone.',
      effectiveFrom: AS_OF,
      origin: 'written',
      writtenBy: { id: USERS.all.userId, name: USERS.all.displayName },
      approvedBy: { id: USERS.head.userId, name: USERS.head.displayName },
      approvedAt: NOW,
    };
    state.disclosures = lineEnded().set(second.id, second);
    const live = weeklyReport.parse((await send(f, ops, 'GET', LIVE)).json);
    const kept = issued(await issue(f, ops));
    // The issue's own code, which its content keeps, with the library's words on the date.
    expect(state.weeklyIssues.get(kept.id)?.content.notes).toEqual([
      { code: 'classification', text: second.text },
    ]);
    const settings = { ...previewWeeklySettings(), notes: { classification: second.text } };
    expect(kept.contentHash).toBe(
      await sha256Hex(canonicalJson(buildWeeklyIssueContent(live, settings))),
    );
  });

  it('an issue of a date the library has no Approved version in effect on is refused by name, and nothing is kept', async () => {
    const { f, state } = session();
    state.disclosures = lineEnded();
    const refused = await issue(f, USERS.ops.externalId);
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `No Approved version of weekly_classification is in effect on ${dateWords(AS_OF)}, so the weekly report cannot cite it. An approver approves one in the disclosure library first.`,
    });
    expect(state.weeklyIssues.size).toBe(0);
  });

  it('the area opens on no issue when the library cites no sentence on the date, and logs no fault', async () => {
    const state = createPreviewState();
    state.disclosures = lineEnded();
    const f = createPreviewFetch(fixtures(), never, { env: { now: () => NOW }, state, book });
    const faults: unknown[] = [];
    const log = console.error;
    console.error = (...args: unknown[]) => {
      faults.push(args);
    };
    try {
      expect(await listed(f, USERS.ops.externalId)).toEqual([]);
    } finally {
      console.error = log;
    }
    expect(faults).toEqual([]);
    expect(state.weeklyIssues.size).toBe(0);
  });

  it('a reader who does not read every position in an issue gets 404 and still has the live page', async () => {
    const { f } = session();
    // Issued by a person who holds operations and sits inside the wall: the walled position is a line.
    const inside = issued(await issue(f, USERS.all.externalId));
    expect(inside.positionsHeld).toBe(onRecord.length);
    expect(inside.report.positions.map((p) => p.ref)).toContain(WALLED);
    for (const who of [USERS.ops, USERS.viewer]) {
      const refused = await read(f, who.externalId, inside.id);
      expect(refused.status, who.externalId).toBe(404);
      expect(problemOf(refused)).toEqual({ code: 'not-found', detail: 'Issued report not found' });
      expect(await listed(f, who.externalId)).toEqual([]);
      expect((await send(f, who.externalId, 'GET', LIVE)).status).toBe(200);
    }
    // A wall member reads it, whatever their role.
    expect(
      weeklyIssueDetail.parse((await read(f, USERS.dealWall.externalId, inside.id)).json),
    ).toEqual(inside);
    expect(await listed(f, USERS.dealWall.externalId)).toEqual([inside.id]);
    // Versions count every issue of the date, read or not.
    expect(issued(await issue(f, USERS.ops.externalId)).version).toBe(2);
  });

  it("a reader who does not read a client's separate account gets 404 for an issue whose notice is read through it, and for both files", async () => {
    const { f } = session(true);
    const kept = issued(await issue(f, USERS.ops2.externalId));
    expect(kept.report.capitalActivity.map((n) => n.commitmentId)).toEqual([SEPARATE_ACCOUNT]);
    expect(kept.files.map((file) => file.format).sort()).toEqual(['pdf', 'xlsx']);
    // The position lines are every reader's: the commitment alone decides (SEC-5.2, SEC-5.4).
    // A viewer and a platform admin read no client; the first operator has no recorded list.
    for (const who of [USERS.viewer, USERS.admin, USERS.ops]) {
      const refused = await read(f, who.externalId, kept.id);
      expect(refused.status, who.externalId).toBe(404);
      expect(problemOf(refused)).toEqual({ code: 'not-found', detail: 'Issued report not found' });
      expect(await listed(f, who.externalId)).toEqual([]);
      for (const format of ['xlsx', 'pdf'])
        expect((await fileOf(f, who.externalId, filePath(kept.id, format))).status).toBe(404);
    }
    expect((await send(f, USERS.viewer.externalId, 'GET', LIVE)).status).toBe(200);
    for (const who of [USERS.ops2, USERS.deal, USERS.head]) {
      expect(weeklyIssueDetail.parse((await read(f, who.externalId, kept.id)).json)).toEqual(kept);
      expect(await listed(f, who.externalId)).toEqual([kept.id]);
      expect((await fileOf(f, who.externalId, filePath(kept.id, 'pdf'))).status).toBe(200);
    }
  });

  it('an unknown issue is not found, and an issue is recorded in the activity with no content', async () => {
    const { f, state } = session();
    const ops = USERS.ops.externalId;
    expect((await read(f, ops, '00000000-0000-4000-8000-00000000abcd')).status).toBe(404);
    const first = issued(await issue(f, ops));
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({
      action: 'weekly_report.issue',
      entity: 'weekly_issue',
      entityId: first.id,
      actorId: USERS.ops.userId,
      from: 'NotIssued',
      to: 'Issued',
      details: {
        asOf: AS_OF,
        version: 1,
        contentHash: first.contentHash,
        positionsHeld: first.positionsHeld,
        positionsOnRecord: first.positionsOnRecord,
        files: 2,
      },
    });
  });

  it('an issue keeps its PDF and its workbook: the bytes the API keeps for the same content and lock', async () => {
    const { f } = session();
    const ops = USERS.ops.externalId;
    const first = issued(await issue(f, ops));
    const content = buildWeeklyIssueContent(first.report, previewWeeklySettings());
    const renderedAs = (format: string) => {
      const template = weeklyTemplatesOf(previewReportTemplates()).find((t) => t.format === format);
      if (template === undefined) throw new Error(`the templates file holds no weekly ${format}`);
      const made = renderAsTheApi(content, template, issueLockOf(first));
      if ('refused' in made) throw new Error('the fixture renders');
      return made;
    };
    const rendered = renderedAs('xlsx');
    const pdf = renderedAs('pdf');
    expect(first.files).toEqual([
      {
        code: 'weekly_pdf',
        templateVersion: 1,
        format: 'pdf',
        title: 'Weekly report',
        fileName: `weekly-report-${AS_OF}-v1.pdf`,
        mediaType: PDF_MEDIA_TYPE,
        bytes: pdf.bytes.length,
        sha256: await sha256Hex(pdf.bytes),
      },
      {
        code: 'weekly_workbook',
        templateVersion: 1,
        format: 'xlsx',
        title: 'Weekly report',
        fileName: `weekly-report-${AS_OF}-v1.xlsx`,
        mediaType: WORKBOOK_MEDIA_TYPE,
        bytes: rendered.bytes.length,
        sha256: await sha256Hex(rendered.bytes),
      },
    ]);
    // The list row and a later read carry the same file; a second issue keeps its own.
    expect(weeklyIssueList.parse((await send(f, ops, 'GET', ISSUES)).json).items[0]?.files).toEqual(
      first.files,
    );
    const second = issued(await issue(f, ops));
    expect(second.files.map((file) => file.fileName)).toEqual([
      `weekly-report-${AS_OF}-v2.pdf`,
      `weekly-report-${AS_OF}-v2.xlsx`,
    ]);
    expect(weeklyIssueDetail.parse((await read(f, ops, first.id)).json).files).toEqual(first.files);

    const got = await fileOf(f, ops, filePath(first.id));
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe(WORKBOOK_MEDIA_TYPE);
    expect(got.headers.get('content-disposition')).toBe(
      `attachment; filename="weekly-report-${AS_OF}-v1.xlsx"`,
    );
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect(got.bytes).toEqual(rendered.bytes);
    // The PDF by its own format: the same bytes, under its own media type and name.
    const gotPdf = await fileOf(f, ops, filePath(first.id, 'pdf'));
    expect(gotPdf.status).toBe(200);
    expect(gotPdf.headers.get('content-type')).toBe(PDF_MEDIA_TYPE);
    expect(gotPdf.headers.get('content-disposition')).toBe(
      `attachment; filename="weekly-report-${AS_OF}-v1.pdf"`,
    );
    expect(gotPdf.bytes).toEqual(pdf.bytes);
    // A figure in the file is the content's own decimal string: the pooled totals, read back.
    const book = await readWorkbook(got.bytes, { inflateRaw: browserInflateRaw });
    const totals = book.sheets.find((sheet) => sheet.name === 'Totals');
    expect(totals?.rows[1]?.slice(0, 4)).toEqual([
      String(first.report.summary.activeInvestments),
      first.report.summary.invested,
      brand.missingValue,
      first.report.summary.nav,
    ]);
  });

  it("the area opens on an issue the simulation makes itself: operations' own, version 1, with its two files, before anyone issues", async () => {
    const state = createPreviewState();
    const f = createPreviewFetch(fixtures(), never, { env: { now: () => NOW }, state, book });
    const ops = USERS.ops.externalId;
    const first = weeklyIssueList.parse((await send(f, ops, 'GET', ISSUES)).json).items;
    // Of the people who may issue, the one whose report names the fewest positions: the issue
    // is then read by the readers within the wall and by those outside it.
    expect(first.map((i) => [i.id, i.version, i.issuedBy, i.positionsHeld])).toEqual([
      [OPENING_ISSUE_ID, 1, USERS.ops.displayName, onRecord.length - 1],
    ]);
    expect(first[0]?.files.map((file) => file.format)).toEqual(['pdf', 'xlsx']);
    for (const who of [USERS.viewer, USERS.all, USERS.dealWall]) {
      expect(await listed(f, who.externalId), who.externalId).toEqual([OPENING_ISSUE_ID]);
      const pdf = await fileOf(f, who.externalId, filePath(OPENING_ISSUE_ID, 'pdf'));
      expect(pdf.status, who.externalId).toBe(200);
    }
    // It is made once, through the route a person's issue takes, and is on the activity.
    expect(state.audit.filter((e) => e.action === 'weekly_report.issue')).toHaveLength(1);
    // A person's issue of the date is the next version.
    const mine = issued(await issue(f, ops));
    expect(mine.version).toBe(2);
    expect(await listed(f, ops)).toEqual([mine.id, OPENING_ISSUE_ID]);
  });

  it('the file is not found for another format, an unknown issue or a reader outside the wall, and a download is recorded', async () => {
    const { f, state } = session();
    const inside = issued(await issue(f, USERS.all.externalId));
    for (const [who, path] of [
      [USERS.all, filePath(inside.id, 'docx')],
      [USERS.ops, filePath(inside.id, 'pdf')],
      [USERS.all, filePath('00000000-0000-4000-8000-00000000abcd')],
      [USERS.ops, filePath(inside.id)],
      [USERS.viewer, filePath(inside.id)],
    ] as const) {
      const refused = await send(f, who.externalId, 'GET', path);
      expect(refused.status, path).toBe(404);
      expect(problemOf(refused)).toEqual({ code: 'not-found', detail: 'Report file not found' });
    }
    expect(state.audit).toHaveLength(1);
    expect((await fileOf(f, USERS.dealWall.externalId, filePath(inside.id))).status).toBe(200);
    expect(state.audit).toHaveLength(2);
    const file = inside.files.find((kept) => kept.format === 'xlsx');
    expect(state.audit[1]).toMatchObject({
      action: 'weekly_report.file_download',
      entity: 'weekly_issue',
      entityId: inside.id,
      actorId: USERS.dealWall.userId,
      details: { code: file?.code, format: 'xlsx', sha256: file?.sha256, bytes: file?.bytes },
    });
  });
});
