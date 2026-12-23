import { describe, expect, it } from 'vitest';
import {
  NO_FUND_TERMS,
  canonicalJson,
  issuedWeeklyReport,
  weeklyIssueDetail,
  weeklyIssueList,
} from '@pb/contracts';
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
import { readPdf } from '@pb/pdf';
import { readWorkbook } from '@pb/xlsx';
import { addDays, dateWords } from '@pb/calc';
import type { DisclosureVersion } from '@pb/contracts';
import type { WeeklyContentSettings } from '@pb/report-engine';
import { disclosureCiter } from '@pb/workflows';
import { disclosureLibraryFixture } from '../test-fixtures.js';
import brand from '../../../../../config/brand.json';
import definitions from '../../../../../config/definitions.json';
import { browserInflate, browserInflateRaw } from '../../lib/inflate.js';
import { previewReportTemplates } from './reportPackages.js';
import { OPENING_ISSUE_ID, previewWeeklyWords } from './weeklyIssues.js';
import { generateDataset, previewBook } from '@pb/synthetic';
import { parseBook } from '../book.js';
import type { PreviewFixtures } from '../fixtures.js';
import { sha256Hex } from '../hash.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState, SimWeeklyIssue } from '../state.js';
import { USERS, generatedWorld, problemOf, send } from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';

/**
 * The weekly issue in the static preview (docs/04 M12, docs/18 section 23, decision 0031 D29),
 * against what the API does (apps/api/src/test/weekly-issues.test.ts): the issue is the report
 * its issuer's recording holds, with the content and the hash the engine and the contracts give
 * both sides; operations alone issue; a reader who cannot open every position in an issue, or
 * whose own pipeline does not name every deal in it, gets 404 and still has the live page.
 * Nothing is recorded: an issue lives in the session.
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
/** The positions a reader outside the wall reads. */
const outside = onRecord.filter((ref) => ref !== WALLED);
/** The deal behind the same wall, and a deal every reader reads. */
const WALLED_DEAL = dataset.scenarios.walled_opportunity?.[0] ?? '';
const OPEN_DEAL = '60000000-0000-4000-8000-0000000000d1';
/** The open deal's sponsor as most readers read it, and a sponsor behind a wall of its own. */
const SPONSOR = { sponsorName: 'Test Sponsor', sponsorId: 'e0000000-0000-4000-8000-0000000000d1' };
const WALLED_SPONSOR = {
  sponsorName: 'Walled Sponsor',
  sponsorId: 'e0000000-0000-4000-8000-0000000000d2',
};
/** The name a reader who may not read a sponsor is given for it, as the API gives it. */
const HIDDEN_SPONSOR = { sponsorName: 'Not visible', sponsorId: null };
const idOf = (ref: string): string =>
  book.investments.find((i) => i.investmentNumber === ref)?.id ?? '';

/**
 * A reader's weekly report: the positions they read, a pipeline naming the open deal (a live
 * line, under its sponsor as the reader reads it) and, for a reader of the walled deal, its
 * pass in the window, and a schedule line per position.
 */
const reportFor = (
  name: string,
  refs: readonly string[],
  {
    walledDeal = false,
    sponsor = SPONSOR,
  }: {
    walledDeal?: boolean;
    sponsor?: { sponsorName: string; sponsorId: string | null };
  } = {},
): WeeklyReport => ({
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
  pipeline: {
    activityDays: 7,
    stages: [{ stage: 'Diligence', count: 1, totals: [], unrecorded: 1 }],
    opportunities: [
      {
        opportunityId: OPEN_DEAL,
        name: 'Project Open',
        companyName: 'Open Company',
        ...sponsor,
        dealTypeLabel: 'Co-investment',
        stage: 'Diligence',
        targetCommitment: null,
        currency: 'USD',
        stageEnteredOn: AS_OF,
        daysInStage: 0,
        agingDays: 90,
        aging: false,
      },
    ],
    moves: walledDeal
      ? [
          {
            opportunityId: WALLED_DEAL,
            name: 'Project Walled',
            companyName: 'Walled Company',
            ...SPONSOR,
            fromStage: 'Diligence',
            toStage: 'Passed',
            movedOn: AS_OF,
            passReason: 'Valuation too high',
          },
        ]
      : [],
  },
  schedule: [
    {
      vehicleId: '30000000-0000-4000-8000-0000000000d1',
      vehicleName: 'Test Vehicle',
      lines: refs.map((ref) => ({
        investmentId: idOf(ref),
        investmentNumber: ref,
        companyName: `Company ${ref}`,
        invested: '100.00',
        distributions: null,
        nav: '120.00',
        grossMoic: '1.2',
        grossIrr: null,
        irrFlag: null,
      })),
    },
  ],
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
      terms: NO_FUND_TERMS,
      clientName: 'Client Gamma Insurance',
      amount: '10000000.00',
      called: null,
      distributed: null,
      recallable: null,
      unfunded: null,
      commitmentDate: '2022-03-31',
      commitmentDateKnown: true,
      positionId: null,
      investmentNumber: null,
      nav: null,
      navDate: null,
      navSource: null,
      reported: null,
      payments: 'dated',
      stated: null,
      markReason: null,
      dpi: null,
      tvpi: null,
      irr: null,
      irrFlag: 'no_valuation',
    },
  ],
  totals: { amount: '10000000.00', called: null, distributed: null, unfunded: null },
  calcVersion: '0.1.0',
};

/** Records the body a reader's GET of a path answered with 200, over what was recorded before. */
function recordAs(world: PreviewFixtures, who: string, path: string, body: unknown): void {
  const key = `${path}-${who}`;
  world.bodies[key] = JSON.stringify(body);
  world.responses[getKey(who, path)] = { status: 200, contentType: 'application/json', body: key };
}

/**
 * The world of the other preview tests, with each reader's own weekly report recorded: the wall's
 * members read the walled position and the walled deal, the others neither. With `account`, the
 * second operator's report holds a notice read through a client's separate account, and the list
 * of commitments recorded for the readers of every client holds that account; a viewer's and a
 * platform admin's lists do not.
 */
function fixtures(account = false): PreviewFixtures {
  const world = generatedWorld(book, walledId);
  const record = (who: string, path: string, body: unknown): void =>
    recordAs(world, who, path, body);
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
    [USERS.deal, outside],
    [USERS.all, onRecord],
    [USERS.dealWall, onRecord],
    [USERS.head, onRecord],
  ] as const)
    record(
      user.externalId,
      LIVE,
      reportFor(user.displayName, refs, { walledDeal: refs === onRecord }),
    );
  return world;
}

interface Session {
  f: typeof fetch;
  state: PreviewState;
}
function session(account = false): Session {
  return sessionWith(fixtures(account));
}
function sessionWith(world: PreviewFixtures, now: () => string = () => NOW): Session {
  const state = createPreviewState();
  let ids = 0;
  const env = {
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    now,
  };
  // The tests of the gate start from no issue: the one the area opens on has its own test.
  return {
    f: createPreviewFetch(world, never, { env, state, book, openingPackage: false }),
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
/** An issue as every reader of it reads it alike: all but the count, which is each reader's. */
const shared = ({ positionsReadable: _count, ...rest }: WeeklyIssueDetail) => rest;
/** The issue as one reader reads it: 200, parsed. */
const readAs = async (f: typeof fetch, who: string, id: string): Promise<WeeklyIssueDetail> => {
  const answer = await read(f, who, id);
  expect(answer.status, who).toBe(200);
  return weeklyIssueDetail.parse(answer.json);
};

describe('weekly issues in the preview', () => {
  it('the book holds the walled position among those on record, and the generator a walled deal', () => {
    expect(onRecord).toContain(WALLED);
    expect(onRecord.length).toBeGreaterThan(1);
    expect(WALLED_DEAL).not.toBe('');
  });

  it('an issue is the report as its issuer reads it, with the hash the API takes of the same content', async () => {
    const { f } = session();
    const ops = USERS.ops.externalId;
    const live = issuedWeeklyReport.parse((await send(f, ops, 'GET', LIVE)).json);
    const first = issued(await issue(f, ops));
    expect(first.report).toEqual(live);
    expect(first).toMatchObject({
      asOf: AS_OF,
      periodEnd: AS_OF,
      issuedBy: USERS.ops.displayName,
      issuedAt: NOW,
    });
    const content = buildWeeklyIssueContent(live, previewWeeklySettings());
    expect(first.contentHash).toBe(await sha256Hex(canonicalJson(content)));
    // Both sections are the recording's, and the content lists the deal its pipeline names.
    expect(first.report.pipeline?.opportunities.map((d) => d.opportunityId)).toEqual([OPEN_DEAL]);
    expect(first.report.schedule?.[0]?.lines.map((l) => l.investmentNumber)).toEqual(outside);
    expect(content.opportunities).toEqual([OPEN_DEAL]);
    // It tells its issuer, outside the wall, that it holds all the positions they can read, and
    // nothing of the walled one: no count of the positions on record (D29 as amended, SEC-5.3).
    expect([first.positionsHeld, first.positionsReadable]).toEqual([
      outside.length,
      outside.length,
    ]);
    expect(first).not.toHaveProperty('positionsOnRecord');
    expect(weeklyIssueDetail.parse((await read(f, ops, first.id)).json)).toEqual(first);
  });

  it('tells each reader how many of the positions they can read an issue holds, counted for them as the API counts (decision 0031, D29 as amended)', async () => {
    const { f } = session();
    const made = issued(await issue(f, USERS.ops.externalId));
    // Outside the wall: all the positions they can read, and no word of the walled one.
    for (const who of [USERS.ops, USERS.viewer, USERS.deal]) {
      const got = await readAs(f, who.externalId, made.id);
      expect([got.positionsHeld, got.positionsReadable], who.externalId).toEqual([
        outside.length,
        outside.length,
      ]);
      const row = weeklyIssueList
        .parse((await send(f, who.externalId, 'GET', ISSUES)).json)
        .items.find((i) => i.id === made.id);
      expect(row?.positionsReadable, who.externalId).toBe(outside.length);
      expect(row, who.externalId).not.toHaveProperty('positionsOnRecord');
    }
    // Inside the wall: the issue made outside it holds one position fewer than they can read.
    for (const who of [USERS.all, USERS.dealWall, USERS.head]) {
      const got = await readAs(f, who.externalId, made.id);
      expect(shared(got), who.externalId).toEqual(shared(made));
      expect([got.positionsHeld, got.positionsReadable], who.externalId).toEqual([
        outside.length,
        onRecord.length,
      ]);
    }
    // An issue made inside the wall holds every position, and tells its readers it holds them all.
    const inside = issued(await issue(f, USERS.all.externalId));
    for (const who of [USERS.all, USERS.dealWall, USERS.head]) {
      const got = await readAs(f, who.externalId, inside.id);
      expect([got.positionsHeld, got.positionsReadable], who.externalId).toEqual([
        onRecord.length,
        onRecord.length,
      ]);
    }
  });

  it('a second issue of the date is a new issue beside the first; the list is newest first and the first is as it was', async () => {
    const { f, state } = session();
    const ops = USERS.ops.externalId;
    const first = issued(await issue(f, ops));
    const second = issued(await issue(f, ops, { asOf: AS_OF }));
    // The session keeps the order of the date's issues, which breaks the tie of one issue time.
    expect([first.id, second.id].map((id) => state.weeklyIssues.get(id)?.version)).toEqual([1, 2]);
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
    const live = issuedWeeklyReport.parse((await send(f, ops, 'GET', LIVE)).json);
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
    // A wall member reads it, whatever their role, and is told it holds all they can read.
    expect(inside.positionsReadable).toBe(onRecord.length);
    expect(await readAs(f, USERS.dealWall.externalId, inside.id)).toEqual(inside);
    expect(await listed(f, USERS.dealWall.externalId)).toEqual([inside.id]);
  });

  it('an issue is named by its as-of date and its issue time, and by no number: an operator outside the wall, whose list is empty, is told nothing that says an issue of the date exists (decision 0031, D29 as amended, the version)', async () => {
    // The clock moves between the two issues, as it does between two people's clicks.
    let now = NOW;
    const { f, state } = sessionWith(fixtures(), () => now);
    const ops = USERS.ops.externalId;
    const insideAnswer = await issue(f, USERS.all.externalId);
    const inside = issued(insideAnswer);
    expect(insideAnswer.json).not.toHaveProperty('version');
    expect(await listed(f, ops)).toEqual([]);
    now = '2025-07-04T09:41:27.000Z';
    const answer = await issue(f, ops);
    const next = issued(answer);
    // The answers as sent, before a contract reads them: the issue, the list and its page.
    expect(answer.json).not.toHaveProperty('version');
    const rows = ((await send(f, ops, 'GET', ISSUES)).json as { items: Record<string, unknown>[] })
      .items;
    expect(rows.map((row) => row.id)).toEqual([next.id]);
    expect(rows[0]).not.toHaveProperty('version');
    expect((await read(f, ops, next.id)).json).not.toHaveProperty('version');
    // Each issue's files are named by its date and its own issue time.
    expect(inside.files.map((file) => file.fileName)).toEqual([
      `weekly-report-${AS_OF}-issued-20250704-093000-utc.pdf`,
      `weekly-report-${AS_OF}-issued-20250704-093000-utc.xlsx`,
    ]);
    expect(next.files.map((file) => file.fileName)).toEqual([
      `weekly-report-${AS_OF}-issued-20250704-094127-utc.pdf`,
      `weekly-report-${AS_OF}-issued-20250704-094127-utc.xlsx`,
    ]);
    // Its files print the issue time where an earlier version of the templates printed a number.
    const workbook = await readWorkbook((await fileOf(f, ops, filePath(next.id))).bytes, {
      inflateRaw: browserInflateRaw,
    });
    const fields = new Map(
      (workbook.sheets.find((sheet) => sheet.name === 'Summary')?.rows ?? []).map((row) => [
        row[0],
        row[1],
      ]),
    );
    expect(fields.get('Issue time')).toBe('Jul 4, 2025 09:41:27 UTC');
    expect(fields.has('Version')).toBe(false);
    const pdf = await readPdf((await fileOf(f, ops, filePath(next.id, 'pdf'))).bytes, {
      inflate: browserInflate,
    });
    expect(pdf.pages[0]?.text).toContain('Issue time Jul 4, 2025 09:41:27 UTC');
    expect(pdf.pages.map((page) => page.text).join(' ')).not.toMatch(/\bVersion\b/);
    // Nor does the activity say it of either issue.
    const events = state.audit.filter((e) => e.action === 'weekly_report.issue');
    expect(events.map((e) => e.entityId)).toEqual([inside.id, next.id]);
    for (const event of events)
      expect(Object.keys(event.details ?? {}).sort()).toEqual(['asOf', 'contentHash', 'files']);
    // The number stays in the session's row alone, as the order of the date's issues.
    expect([inside.id, next.id].map((id) => state.weeklyIssues.get(id)?.version)).toEqual([1, 2]);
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
      expect(shared(await readAs(f, who.externalId, kept.id))).toEqual(shared(kept));
      expect(await listed(f, who.externalId)).toEqual([kept.id]);
      expect((await fileOf(f, who.externalId, filePath(kept.id, 'pdf'))).status).toBe(200);
    }
  });

  it('a reader whose own pipeline does not name every deal in an issue gets 404 for it and for both files', async () => {
    const world = fixtures();
    // An operator on a wall that holds the deal alone: every position in the issue is everyone's.
    recordAs(
      world,
      USERS.ops2.externalId,
      LIVE,
      reportFor(USERS.ops2.displayName, outside, { walledDeal: true }),
    );
    const { f } = sessionWith(world);
    const kept = issued(await issue(f, USERS.ops2.externalId));
    expect(kept.report.positions.map((p) => p.ref)).toEqual(outside);
    expect(kept.report.pipeline?.moves.map((m) => m.opportunityId)).toEqual([WALLED_DEAL]);
    for (const who of [USERS.ops, USERS.viewer, USERS.deal]) {
      const refused = await read(f, who.externalId, kept.id);
      expect(refused.status, who.externalId).toBe(404);
      expect(problemOf(refused)).toEqual({ code: 'not-found', detail: 'Issued report not found' });
      expect(await listed(f, who.externalId)).toEqual([]);
      for (const format of ['xlsx', 'pdf'])
        expect((await fileOf(f, who.externalId, filePath(kept.id, format))).status).toBe(404);
      expect((await send(f, who.externalId, 'GET', LIVE)).status).toBe(200);
    }
    for (const who of [USERS.ops2, USERS.dealWall, USERS.head, USERS.all]) {
      expect(shared(await readAs(f, who.externalId, kept.id))).toEqual(shared(kept));
      expect(await listed(f, who.externalId)).toEqual([kept.id]);
    }
  });

  it('a reader whose own pipeline does not name every sponsor in an issue gets 404 for it and for both files', async () => {
    const world = fixtures();
    // The open deal's sponsor is behind a wall the second operator and the approver are on: the
    // others read the deal, and its sponsor as not visible.
    for (const who of [USERS.ops2, USERS.head])
      recordAs(
        world,
        who.externalId,
        LIVE,
        reportFor(who.displayName, who === USERS.head ? onRecord : outside, {
          walledDeal: who === USERS.head,
          sponsor: WALLED_SPONSOR,
        }),
      );
    for (const who of [USERS.ops, USERS.viewer, USERS.deal])
      recordAs(
        world,
        who.externalId,
        LIVE,
        reportFor(who.displayName, outside, { sponsor: HIDDEN_SPONSOR }),
      );
    const { f } = sessionWith(world);
    const kept = issued(await issue(f, USERS.ops2.externalId));
    expect(kept.report.pipeline?.opportunities.map((d) => d.sponsorName)).toEqual([
      WALLED_SPONSOR.sponsorName,
    ]);
    for (const who of [USERS.ops, USERS.viewer, USERS.deal]) {
      const refused = await read(f, who.externalId, kept.id);
      expect(refused.status, who.externalId).toBe(404);
      expect(problemOf(refused)).toEqual({ code: 'not-found', detail: 'Issued report not found' });
      expect(await listed(f, who.externalId)).toEqual([]);
      for (const format of ['xlsx', 'pdf'])
        expect((await fileOf(f, who.externalId, filePath(kept.id, format))).status).toBe(404);
    }
    expect(shared(await readAs(f, USERS.head.externalId, kept.id))).toEqual(shared(kept));
    expect(await listed(f, USERS.head.externalId)).toEqual([kept.id]);
    // An issue by a reader outside the sponsor's wall names no sponsor, and they all read it.
    const unnamed = issued(await issue(f, USERS.ops.externalId));
    expect(unnamed.report.pipeline?.opportunities.map((d) => d.sponsorId)).toEqual([null]);
    for (const who of [USERS.ops, USERS.viewer, USERS.deal, USERS.head])
      expect(await listed(f, who.externalId), who.externalId).toContain(unnamed.id);
  });

  it('a platform admin, whose recorded report leaves the pipeline out, gets 404 for an issue that holds it and for both files (SEC-5.4)', async () => {
    const world = fixtures();
    recordAs(world, USERS.admin.externalId, LIVE, {
      ...reportFor(USERS.admin.displayName, outside),
      pipeline: null,
    });
    const { f } = sessionWith(world);
    const kept = issued(await issue(f, USERS.ops.externalId));
    // The admin opens every position in it: the pipeline alone keeps the issue from them.
    for (const ref of outside)
      expect(
        (await send(f, USERS.admin.externalId, 'GET', `/api/v1/investments/${idOf(ref)}`)).status,
        ref,
      ).toBe(200);
    const refused = await read(f, USERS.admin.externalId, kept.id);
    expect(refused.status).toBe(404);
    expect(problemOf(refused)).toEqual({ code: 'not-found', detail: 'Issued report not found' });
    expect(await listed(f, USERS.admin.externalId)).toEqual([]);
    for (const format of ['xlsx', 'pdf'])
      expect((await fileOf(f, USERS.admin.externalId, filePath(kept.id, format))).status).toBe(404);
    expect(await listed(f, USERS.viewer.externalId)).toEqual([kept.id]);
  });

  it('an issue kept at content version 1 reads as it was kept, with neither section', async () => {
    const { f, state } = session();
    const live = issuedWeeklyReport.parse((await send(f, USERS.ops.externalId, 'GET', LIVE)).json);
    const { pipeline: _pipeline, schedule: _schedule, ...before } = live;
    const {
      opportunities: _deals,
      sponsors: _sponsors,
      ...fields
    } = buildWeeklyIssueContent(live, previewWeeklySettings());
    const { pipeline: _kept, schedule: _held, ...report } = fields.report;
    const kept: SimWeeklyIssue = {
      id: '00000000-0000-4000-8000-0000000000e1',
      asOf: AS_OF,
      periodEnd: AS_OF,
      version: 1,
      contentHash: 'ab12'.repeat(16),
      positionsHeld: outside.length,
      issuedBy: USERS.ops.displayName,
      issuedAt: NOW,
      files: [],
      content: { ...fields, contentVersion: 1, report },
    };
    state.weeklyIssues.set(kept.id, kept);
    for (const who of [USERS.ops, USERS.viewer]) {
      const got = weeklyIssueDetail.parse((await read(f, who.externalId, kept.id)).json);
      expect(got.report).toEqual(before);
      expect(got.report.pipeline).toBeUndefined();
      expect(got.positionsReadable).toBe(outside.length);
    }
  });

  it('opens on the issue of the operator whose report names the fewest positions, then the fewest deals', async () => {
    const world = fixtures();
    recordAs(
      world,
      USERS.ops.externalId,
      LIVE,
      reportFor(USERS.ops.displayName, outside, { walledDeal: true }),
    );
    recordAs(world, USERS.ops2.externalId, LIVE, reportFor(USERS.ops2.displayName, outside));
    const f = createPreviewFetch(world, never, {
      env: { now: () => NOW },
      state: createPreviewState(),
      book,
    });
    const items = weeklyIssueList.parse(
      (await send(f, USERS.viewer.externalId, 'GET', ISSUES)).json,
    ).items;
    expect(items.map((i) => [i.id, i.issuedBy])).toEqual([
      [OPENING_ISSUE_ID, USERS.ops2.displayName],
    ]);
  });

  it('an unknown issue is not found, and an issue is recorded in the activity with no content and no count', async () => {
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
    });
    // As the API's event: a count would say what a wall hides from a reader of the activity.
    expect(state.audit[0]?.details).toEqual({
      asOf: AS_OF,
      contentHash: first.contentHash,
      files: 2,
    });
  });

  it('an issue keeps its PDF and its workbook: the bytes the API keeps for the same content and lock', async () => {
    let now = NOW;
    const { f } = sessionWith(fixtures(), () => now);
    const ops = USERS.ops.externalId;
    const first = issued(await issue(f, ops));
    const content = buildWeeklyIssueContent(
      issuedWeeklyReport.parse(first.report),
      previewWeeklySettings(),
    );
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
        templateVersion: 4,
        format: 'pdf',
        title: 'Weekly report',
        fileName: `weekly-report-${AS_OF}-issued-20250704-093000-utc.pdf`,
        mediaType: PDF_MEDIA_TYPE,
        bytes: pdf.bytes.length,
        sha256: await sha256Hex(pdf.bytes),
      },
      {
        code: 'weekly_workbook',
        templateVersion: 4,
        format: 'xlsx',
        title: 'Weekly report',
        fileName: `weekly-report-${AS_OF}-issued-20250704-093000-utc.xlsx`,
        mediaType: WORKBOOK_MEDIA_TYPE,
        bytes: rendered.bytes.length,
        sha256: await sha256Hex(rendered.bytes),
      },
    ]);
    // The list row and a later read carry the same file; a second issue keeps its own.
    expect(weeklyIssueList.parse((await send(f, ops, 'GET', ISSUES)).json).items[0]?.files).toEqual(
      first.files,
    );
    now = '2025-07-04T09:45:00.000Z';
    const second = issued(await issue(f, ops));
    expect(second.files.map((file) => file.fileName)).toEqual([
      `weekly-report-${AS_OF}-issued-20250704-094500-utc.pdf`,
      `weekly-report-${AS_OF}-issued-20250704-094500-utc.xlsx`,
    ]);
    expect(weeklyIssueDetail.parse((await read(f, ops, first.id)).json).files).toEqual(first.files);

    const got = await fileOf(f, ops, filePath(first.id));
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe(WORKBOOK_MEDIA_TYPE);
    expect(got.headers.get('content-disposition')).toBe(
      `attachment; filename="weekly-report-${AS_OF}-issued-20250704-093000-utc.xlsx"`,
    );
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect(got.bytes).toEqual(rendered.bytes);
    // The PDF by its own format: the same bytes, under its own media type and name.
    const gotPdf = await fileOf(f, ops, filePath(first.id, 'pdf'));
    expect(gotPdf.status).toBe(200);
    expect(gotPdf.headers.get('content-type')).toBe(PDF_MEDIA_TYPE);
    expect(gotPdf.headers.get('content-disposition')).toBe(
      `attachment; filename="weekly-report-${AS_OF}-issued-20250704-093000-utc.pdf"`,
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

  it("the area opens on an issue the simulation makes itself: operations' own, with its two files, before anyone issues", async () => {
    const state = createPreviewState();
    const f = createPreviewFetch(fixtures(), never, { env: { now: () => NOW }, state, book });
    const ops = USERS.ops.externalId;
    const first = weeklyIssueList.parse((await send(f, ops, 'GET', ISSUES)).json).items;
    // Of the people who may issue, the one whose report names the fewest positions: the issue
    // is then read by the readers within the wall and by those outside it.
    expect(first.map((i) => [i.id, i.issuedBy, i.positionsHeld, i.issuedAt])).toEqual([
      [OPENING_ISSUE_ID, USERS.ops.displayName, onRecord.length - 1, NOW],
    ]);
    expect(first[0]?.files.map((file) => file.format)).toEqual(['pdf', 'xlsx']);
    for (const who of [USERS.viewer, USERS.all, USERS.dealWall]) {
      expect(await listed(f, who.externalId), who.externalId).toEqual([OPENING_ISSUE_ID]);
      const pdf = await fileOf(f, who.externalId, filePath(OPENING_ISSUE_ID, 'pdf'));
      expect(pdf.status, who.externalId).toBe(200);
    }
    // It is made once, through the route a person's issue takes, and is on the activity.
    expect(state.audit.filter((e) => e.action === 'weekly_report.issue')).toHaveLength(1);
    // A person's issue of the date comes next in the order of its date, which no answer holds.
    const mine = issued(await issue(f, ops));
    expect(state.weeklyIssues.get(mine.id)?.version).toBe(2);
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
