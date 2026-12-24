import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UTC,
  addDays,
  addMonths,
  containingQuarterEnd,
  dateWords,
  dayIn,
  latestQuarterEndOnOrBefore,
  zoneHere,
} from '@pb/calc';
import {
  DECK_MEDIA_TYPE,
  DOCUMENT_MEDIA_TYPE,
  STATISTIC_REGISTRY,
  WORKBOOK_MEDIA_TYPE,
  canonicalJson,
  disclosureVersion,
  isPackageRun,
  reportPackageContent,
  reportPackageDetail,
  reportPackageDistribution,
  reportPackageList,
  realizationOutlookCode,
  reportPackageRow,
  seesAllClients,
  statisticLabel,
  statisticRegister,
  valuationRow,
} from '@pb/contracts';
import type {
  ClientList,
  InvestmentDetail,
  ReportPackageDetail,
  ReportPackageDistribution,
} from '@pb/contracts';
import {
  QA_RULES,
  STALE_FOOTNOTE,
  buildPackageContent,
  buildPackageSnapshot,
  contentVehicles,
  fileLockOf,
  packageFilesFor,
  packageFilesRenderer,
  packageNoteCiter,
  packagePositionCount,
  packageStatisticCiter,
  parseFileMaxBytes,
  parseBrandColors,
  plannedPackageFiles,
  qaPassed,
  reviewLockOf,
  runReportQa,
  snapshotRequestOf,
} from '@pb/report-engine';
import type { PackageContent, QaFinding, SnapshotSource } from '@pb/report-engine';
import { failingPackageCase, generateDataset, previewBook } from '@pb/synthetic';
import {
  PACKAGE_POSITIONS_PROBLEM,
  PACKAGE_POSITIONS_UNREAD,
  PACKAGE_PRIOR_RELEASE_PROBLEM,
  PACKAGE_PRIOR_RELEASE_UNREAD,
  disclosureCiter,
  statisticCiter,
} from '@pb/workflows';
import brand from '../../../../../config/brand.json';
import definitions from '../../../../../config/definitions.json';
import { parseBook } from '../book.js';
import type { PreviewBook } from '../book.js';
import type { PreviewFixtures, PreviewUser } from '../fixtures.js';
import { sha256Hex } from '../hash.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { VALUATIONS_PATH, createPreviewState } from '../state.js';
import { DISCLOSURES_PATH } from './disclosures.js';
import { previewClientReports, previewReportTemplates } from './reportPackages.js';
import { STATISTICS_PATH } from './statistics.js';
import type { PreviewState } from '../state.js';
import {
  FixtureBuilder,
  IDS,
  USERS,
  buildWorld,
  disclosureLibraryFixture,
  investmentFixture,
  notFoundBody,
  problemOf,
  recordStatistics,
  send,
  statisticRegisterOf,
  testBook,
} from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';
import { readWorkbook } from '@pb/xlsx';
import { browserInflateRaw } from '../../lib/inflate.js';
import { computerIn } from '../../test/zone.js';

/**
 * Reporting packages in the static preview (docs/04 M14, docs/18 section 5, docs/08 section 7,
 * decision 0024), against what the API does for the same book
 * (apps/api/src/test/report-packages.test.ts): who starts and reads a package, the refusals in
 * the API's words, the snapshot and the findings, the gate from Draft to Released, the hash and
 * the tie-out. Nothing is recorded: every package here is started in the test's own session.
 *
 * Two worlds. The first is the generator's own book (seed 42, small), recorded the way the build
 * records it: each user's sign-in, their clients, and the one-pager of every position they may
 * open. What the preview builds through those recordings is compared with the snapshot built
 * straight from the dataset by the same shared rule. The second is the small hand-built world of
 * the other preview tests, where a mark is locked and another reopened inside the session.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
const BASE = '/api/v1/report-packages';
const NO_SUCH_ID = '00000000-0000-4000-8000-00000000abcd';
const APPROVED = 'record_status.approved';
const SETTINGS = {
  toleranceUsd: String(definitions.rollForwardToleranceUsd),
  moversCount: definitions.reporting.weeklyMoversCount,
};
/** How far a mark may be dated from the quarter end it reports for: the key the API reads. */
const TOLERANCE_DAYS = definitions.priorYearPeriodEndToleranceDays;
/** The disclosure library as the build records it: the reference wording the migration seeds. */
const LIBRARY = disclosureLibraryFixture().codes.flatMap((c) => c.versions);
/** The reference version of a code, as the library holds it before anything is written. */
const referenceOf = (code: string) => {
  const found = LIBRARY.find((v) => v.code === code && v.version === 1);
  if (found === undefined) throw new Error(`no reference version of ${code}`);
  return found;
};

/* ---- The generator's world ---- */

const dataset = generateDataset({ profile: 'small', seed: 42 });
/**
 * The seed seats ir.two on the wall of the walled deal its client holds (docs/14 section 3), so
 * ir.two reads every position of that client and prepares its package (decision 0031 S11). The
 * tests add, as the API's do, investor relations entitled to the same client and on no wall: the
 * preparer outside the wall. Added before anything is built from the dataset, so the book and
 * the recordings know them.
 */
const WALL_MEMBER = 'ir.two';
const OUTSIDER = 'ir.outside';
{
  const two = dataset.users.find((u) => u.externalId === WALL_MEMBER);
  if (two === undefined) throw new Error(`no user ${WALL_MEMBER}`);
  dataset.users.push({
    ...two,
    id: '5f000000-0000-4000-8000-000000000001',
    externalId: OUTSIDER,
    displayName: 'Test ir outside',
    email: `${OUTSIDER}@portfolio-beach.example`,
  });
}
const book = parseBook(JSON.parse(JSON.stringify(previewBook(dataset))));
const period = latestQuarterEndOnOrBefore(dataset.asOf);
const prior = containingQuarterEnd(addMonths(period, -3));

type DatasetUser = (typeof dataset.users)[number];
type DatasetInvestment = (typeof dataset.investments)[number];
const userOf = (externalId: string): DatasetUser => {
  const user = dataset.users.find((u) => u.externalId === externalId);
  if (user === undefined) throw new Error(`no user ${externalId}`);
  return user;
};
const clientOf = (externalId: string, index = 0): string => {
  const id = userOf(externalId).clientIds[index];
  if (id === undefined) throw new Error(`${externalId} has no client ${index}`);
  return id;
};
const clientA = clientOf('ir.one');
const clientB = clientOf('ir.one', 1);
const clientC = clientOf('ir.two');
const numberOf = (scenario: string): string => {
  const number = dataset.investments.find(
    (i) => i.id === dataset.scenarios[scenario]?.[0],
  )?.investmentNumber;
  if (number === undefined) throw new Error(`the book has no ${scenario} position`);
  return number;
};
const STALE = numberOf('stale_valuation');
const BREAK = numberOf('roll_forward_break');
const WALLED = numberOf('walled_deal');

/** Whether the user may open the position: everyone may, unless it sits behind a wall they are not on. */
const walledIds = new Set(
  dataset.walls.flatMap((w) =>
    w.records.filter((r) => r.entity === 'investment').map((r) => r.entityId),
  ),
);
const opens = (user: DatasetUser, investmentId: string): boolean =>
  !walledIds.has(investmentId) ||
  dataset.walls.some(
    (w) => w.memberUserIds.includes(user.id) && w.records.some((r) => r.entityId === investmentId),
  );

/** The outlook on record of a position (mon.realization_outlook), or null where none is. */
const outlookRow = (investmentId: string) =>
  dataset.realizationOutlooks.find((o) => o.investmentId === investmentId);
const outlookOnRecord = (investmentId: string) => {
  const row = outlookRow(investmentId);
  return row === undefined ? null : realizationOutlookCode.parse(row.outlook.split('.').pop());
};

/** A position as the record holds it: its names, every version of its marks, its approved flows and its outlook. */
const positionOf = (inv: (typeof dataset.investments)[number]) => ({
  ref: inv.investmentNumber,
  vehicleRef: inv.vehicleId,
  companyName: dataset.portfolioCompanies.find((c) => c.id === inv.portfolioCompanyId)?.name ?? '',
  vehicleName: dataset.vehicles.find((v) => v.id === inv.vehicleId)?.name ?? '',
  sponsorName: dataset.sponsors.find((x) => x.id === inv.sponsorId)?.name ?? '',
  entryDate: inv.entryDate,
  entryDateKnown: true,
  exitDate: inv.exitDate,
  valuations: dataset.valuations
    .filter((v) => v.investmentId === inv.id)
    .sort((a, b) =>
      a.periodEnd === b.periodEnd ? a.version - b.version : a.periodEnd < b.periodEnd ? -1 : 1,
    )
    .map(({ periodEnd, version, state, fairValue, method }) => ({
      periodEnd,
      version,
      state,
      fairValue,
      method,
    })),
  flows: dataset.cashFlows
    .filter((f) => f.investmentId === inv.id && f.status === APPROVED)
    .sort((a, b) => (a.flowDate < b.flowDate ? -1 : a.flowDate > b.flowDate ? 1 : 0))
    .map((f) => ({ date: f.flowDate, flowType: f.flowType, amount: f.amount })),
  statements: [],
  outlook: outlookOnRecord(inv.id),
});

/** The one-pager the API records for a position (GET /investments/{id}). */
function onePager(inv: (typeof dataset.investments)[number]): InvestmentDetail {
  const listed = book.investments.find((i) => i.id === inv.id);
  if (listed === undefined) throw new Error(`the book has no ${inv.investmentNumber}`);
  const record = positionOf(inv);
  return investmentFixture(inv.id, {
    investmentNumber: inv.investmentNumber,
    companyName: listed.companyName,
    sponsorName: record.sponsorName,
    dealType: inv.dealType,
    vehicleId: inv.vehicleId,
    vehicleName: listed.vehicleName,
    entryDate: inv.entryDate,
    exitDate: inv.exitDate,
    isActive: inv.isActive,
    cashFlows: record.flows,
    valuations: record.valuations,
  });
}

/**
 * The clients a user reads (GET /clients): every client for the roles that read them all, the
 * entitled ones for investor relations, none for anyone else. The commitments are listed last
 * vehicle first, so nothing here leans on the order a recording happens to carry.
 */
function clientsRead(user: DatasetUser): ClientList {
  const vehicle = new Map(dataset.vehicles.map((v) => [v.id, v]));
  return {
    asOf: dataset.asOf,
    calcVersion: 'test',
    items: dataset.clients
      .filter((c) => seesAllClients(user.roles) || user.clientIds.includes(c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        status: null,
        reportingBases: c.reportingBases,
        reportingCadence: c.reportingCadence,
        vehicles: dataset.lpCommitments
          .filter((l) => l.clientId === c.id)
          .sort((a, b) => (a.vehicleId < b.vehicleId ? 1 : a.vehicleId > b.vehicleId ? -1 : 0))
          .map((l) => ({
            vehicleId: l.vehicleId,
            vehicleName: vehicle.get(l.vehicleId)?.name ?? '',
            vehicleType: vehicle.get(l.vehicleId)?.vehicleType ?? '',
            commitment: l.amount,
            closingNumber: l.closingNumber,
            ownershipPct: l.ownershipPct,
            commitmentDate: l.commitmentDate,
            invested: null,
            distributions: null,
            nav: null,
            grossMoic: null,
            positions: 0,
            coverage: null,
          })),
        ownCommitments: [],
        totals: {
          commitment: null,
          invested: null,
          distributions: null,
          nav: null,
          grossMoic: null,
        },
      })),
  };
}

/**
 * The register as the API lists it to its readers: the statistic the seed approves, and one as of
 * the quarter before it, which investor relations proposed and another person approved for the
 * packages of that quarter (the API's tests approve the same), its figure the register's rule.
 */
const EARLIER = containingQuarterEnd(addMonths(prior, -3));
const REGISTER = statisticRegisterOf(
  dataset.asOf,
  [
    ...dataset.approvedStatistics,
    {
      id: '5a000000-0000-4000-8000-0000000000e1',
      name: 'co_investments_completed',
      queryCode: 'co_investments_completed_v1',
      value: STATISTIC_REGISTRY.co_investments_completed.valueAt(
        dataset.investments.map((i) => ({
          dealType: i.dealType,
          entryDate: i.entryDate,
          walled: walledIds.has(i.id),
        })),
        EARLIER,
      ),
      unit: 'count',
      asOf: EARLIER,
      expiresAt: '2030-06-30',
      state: 'Approved',
      proposedBy: userOf('ir.one').id,
      proposedAt: `${addDays(EARLIER, 10)}T14:00:00.000Z`,
      approverId: userOf('head.one').id,
      approvedAt: `${addDays(EARLIER, 12)}T10:00:00.000Z`,
    },
  ],
  (id) => dataset.users.find((u) => u.id === id)?.displayName ?? '',
);

const previewUsers: PreviewUser[] = dataset.users.map((u) => ({
  externalId: u.externalId,
  roles: u.roles,
  userId: u.id,
  displayName: u.displayName,
}));

function generatedFixtures(): PreviewFixtures {
  const b = new FixtureBuilder(previewUsers, dataset.asOf);
  for (const user of dataset.users) {
    const c = user.externalId;
    b.add(c, '/api/v1/auth/me', {
      userId: user.id,
      externalId: c,
      displayName: user.displayName,
      roles: user.roles,
      clientIds: user.clientIds,
      mockIdentity: true,
    });
    b.add(c, '/api/v1/clients', clientsRead(user));
    b.add(c, DISCLOSURES_PATH, disclosureLibraryFixture());
    recordStatistics(b, user, REGISTER);
    // No version changes in these sessions, so the board the simulation would seed from is empty.
    b.add(c, VALUATIONS_PATH, { items: [], nextCursor: null, asOf: dataset.asOf, periods: [] });
    for (const inv of dataset.investments) {
      const path = `/api/v1/investments/${inv.id}`;
      const outlookPath = `/api/v1/monitoring/outlook/${inv.id}`;
      if (!opens(user, inv.id)) {
        b.notFound(c, path);
        b.notFound(c, outlookPath);
        continue;
      }
      b.add(c, path, onePager(inv));
      // The outlook as the API answers it: the row on record with the time it was set, or the
      // default of no row, which has none.
      const row = outlookRow(inv.id);
      b.add(c, outlookPath, {
        investmentId: inv.id,
        investmentNumber: inv.investmentNumber,
        companyName: onePager(inv).companyName,
        outlook: outlookOnRecord(inv.id) ?? 'none',
        horizonMonths: row?.horizonMonths ?? 18,
        note: row?.note ?? null,
        setBy: null,
        setAt: row?.setAt ?? null,
      });
    }
  }
  return b.build();
}
const generated = generatedFixtures();

const clientNameOf = (clientId: string): string =>
  dataset.clients.find((c) => c.id === clientId)?.name ?? '';

/**
 * The content of a package built straight from the dataset, as the API builds it from its
 * tables: the positions the preparer may open, the client's commitments, the releases before
 * it, the names on record, the files its client's spec gives it, the notes the seeded library
 * cites and the statistics the seeded register cites for them.
 */
function contentFromDataset(
  preparer: string,
  request: Pick<SnapshotSource, 'clientRef' | 'periodEnd' | 'label' | 'basis'> &
    Partial<Pick<SnapshotSource, 'released' | 'explanations'>>,
): PackageContent {
  const user = userOf(preparer);
  const templates = previewReportTemplates();
  const client = clientNameOf(request.clientRef);
  const files = packageFilesFor(previewClientReports(), templates, client, request.basis);
  return buildPackageContent(
    {
      clientName: clientNameOf(request.clientRef),
      asOf: dataset.asOf,
      commitments: dataset.lpCommitments
        .filter((l) => l.clientId === request.clientRef)
        .map((l) => ({ vehicleRef: l.vehicleId, ownershipPct: l.ownershipPct })),
      positions: dataset.investments.filter((i) => opens(user, i.id)).map(positionOf),
      released: [],
      explanations: {},
      moversCount: SETTINGS.moversCount,
      toleranceDays: TOLERANCE_DAYS,
      ...request,
    },
    {
      notes: packageNoteCiter(disclosureCiter(LIBRARY), templates, request.basis, files),
      files,
      statistics: packageStatisticCiter(
        statisticCiter(REGISTER.statistics, dataset.asOf, statisticLabel),
        templates,
        request.basis,
        files,
      ),
    },
  );
}

/** The findings in the order the API answers them: failed first, then by rule, then by what they are about. */
const inAnswerOrder = (findings: readonly QaFinding[]): QaFinding[] => {
  const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...findings].sort(
    (a, b) =>
      Number(a.passed) - Number(b.passed) ||
      byText(a.rule, b.rule) ||
      byText(a.entityRef, b.entityRef),
  );
};

/* ---- Sessions ---- */

let ids = 0;
let ticks = 0;
const env = {
  newId: (): string => `8a000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => new Date(Date.UTC(2025, 6, 1, 9, 0, 0) + ++ticks * 1000).toISOString(),
};

interface Session {
  f: typeof fetch;
  state: PreviewState;
}
/**
 * A page session. The tests of the gate start from no package, so the package the demo opens on
 * is made only where a test asks for it (the last block of this file).
 */
function session(
  fixtures: PreviewFixtures = generated,
  withBook: PreviewBook | null = book,
  openingPackage = false,
  clock: Pick<typeof env, 'now'> = env,
  make: typeof createPreviewFetch = createPreviewFetch,
): Session {
  const state = createPreviewState();
  return {
    f: make(fixtures, never, {
      env: { ...env, ...clock },
      state,
      book: withBook,
      openingPackage,
    }),
    state,
  };
}

const create = (f: typeof fetch, who: string, body: Record<string, unknown>): Promise<Answer> =>
  send(f, who, 'POST', BASE, body);
const command = (
  f: typeof fetch,
  who: string,
  id: string,
  body: Record<string, unknown>,
  extra: Record<string, string> = {},
): Promise<Answer> => send(f, who, 'POST', `${BASE}/${id}/commands`, body, extra);
const detailOf = (answer: Answer, status = 200): ReportPackageDetail => {
  expect(answer.status, answer.text).toBe(status);
  expect(answer.headers.get('x-pb-simulated')).toBe('true');
  return reportPackageDetail.parse(answer.json);
};
const started = async (
  f: typeof fetch,
  who: string,
  clientId: string,
  periodEnd: string,
  over: Record<string, unknown> = {},
): Promise<ReportPackageDetail> =>
  detailOf(
    await create(f, who, { clientId, periodEnd, basis: 'gross', label: 'preliminary', ...over }),
    201,
  );
const run = async (
  f: typeof fetch,
  who: string,
  id: string,
  body: Record<string, unknown>,
): Promise<ReportPackageDetail> => detailOf(await command(f, who, id, body));
const contentOf = (d: ReportPackageDetail): NonNullable<ReportPackageDetail['content']> => {
  if (d.content === null) throw new Error('a generated package has content');
  return d.content;
};
const failedOf = (d: ReportPackageDetail): Set<string> =>
  new Set(d.findings.filter((f) => !f.passed).map((f) => `${f.rule} ${f.entityRef}`));

/** Generates, has the approver override a failed gate, and takes the package to Released. */
async function released(
  f: typeof fetch,
  who: { preparer: string; approver: string; releaser: string },
  id: string,
): Promise<ReportPackageDetail> {
  let d = await run(f, who.preparer, id, { command: 'generate' });
  if (d.state === 'QAFailed')
    d = await run(f, who.approver, id, {
      command: 'overrideQa',
      reason: 'Reviewed with operations; the breaks are understood',
    });
  expect(d.state).toBe('QAPassed');
  await run(f, who.preparer, id, { command: 'submit' });
  await run(f, who.approver, id, { command: 'approve' });
  return run(f, who.releaser, id, { command: 'release' });
}
const TEAM = { preparer: 'ir.one', approver: 'head.one', releaser: 'ops.one' };

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('reporting packages in the preview: who starts and who reads', () => {
  it('is started by investor relations for a client they are entitled to, and by nobody else', async () => {
    const { f } = session();
    const body = { clientId: clientA, periodEnd: prior, basis: 'gross', label: 'final' };
    for (const who of ['deal.one', 'ops.one', 'head.one', 'audit.one'])
      expect((await create(f, who, body)).status, who).toBe(403);
    expect((await send(f, 'viewer.one', 'GET', BASE)).status).toBe(403);
    expect((await send(f, 'admin.one', 'GET', BASE)).status).toBe(403);
    // A client the caller is not entitled to does not exist for it.
    const other = await create(f, 'ir.one', { ...body, clientId: clientC });
    expect(other.status).toBe(404);
    expect(problemOf(other)).toEqual({ code: 'not-found', detail: 'Client not found' });
    expect((await create(f, 'ir.one', { ...body, clientId: NO_SUCH_ID })).status).toBe(404);

    const bad = await create(f, 'ir.one', { ...body, periodEnd: '2025-02-28' });
    expect(bad.status).toBe(400);
    expect(bad.json).toMatchObject({
      detail: 'Invalid body',
      errors: [{ path: 'periodEnd', message: 'A package period is a calendar quarter end' }],
    });
    const early = await create(f, 'ir.one', { ...body, asOf: '2020-01-01' });
    expect(early.status).toBe(400);
    expect(early.json).toMatchObject({
      errors: [{ path: 'asOf', message: 'The as-of date is on or after the period end' }],
    });
    // The contract's own body: a field it does not know is refused at the boundary.
    expect((await create(f, 'ir.one', { ...body, state: 'Released' })).status).toBe(400);

    const answer = await create(f, 'ir.one', { ...body, basis: 'net' });
    const draft = detailOf(answer, 201);
    expect(answer.headers.get('etag')).toBe('"1"');
    expect(draft).toMatchObject({
      client: { id: clientA, name: dataset.clients.find((c) => c.id === clientA)?.name },
      periodEnd: prior,
      // No as-of date was sent: it is the date of the recordings, the preview's own date.
      asOf: dataset.asOf,
      state: 'Draft',
      version: 1,
      basis: 'net',
      label: 'final',
      preparedBy: { id: userOf('ir.one').id, name: userOf('ir.one').displayName },
      reviewer: null,
      releasedBy: null,
      correctionReason: null,
      content: null,
      findings: [],
      qa: { runNo: null, findings: 0, failed: 0, overridden: 0 },
      contentHash: null,
      tieOutExplanations: {},
      changeLog: [],
      rowVersion: 1,
    });
    // One in progress per client, period and basis.
    const second = await create(f, 'ir.one', { ...body, basis: 'net' });
    expect(second.status).toBe(409);
    expect(problemOf(second)).toEqual({
      code: 'workflow-transition',
      detail: 'A package for this client, period and basis is already in progress',
    });
    // Another basis is another package.
    await started(f, 'ir.one', clientA, prior);

    // Who reads it: the roles that read every client, and investor relations entitled to it.
    for (const who of ['ops.one', 'deal.one', 'head.one', 'audit.one', 'ir.one']) {
      const read = await send(f, who, 'GET', `${BASE}/${draft.id}`);
      expect(detailOf(read), who).toEqual(draft);
      expect(read.headers.get('etag')).toBe('"1"');
    }
    const unseen = await send(f, 'ir.two', 'GET', `${BASE}/${draft.id}`);
    expect(unseen.status).toBe(404);
    expect(problemOf(unseen)).toEqual({
      code: 'not-found',
      detail: 'Reporting package not found',
    });
    const mine = reportPackageList.parse((await send(f, 'ir.two', 'GET', BASE)).json);
    expect(mine.items).toEqual([]);
    expect((await send(f, 'ops.one', 'GET', `${BASE}/${NO_SUCH_ID}`)).status).toBe(404);
    expect((await send(f, 'ops.one', 'GET', `${BASE}/not-a-uuid`)).status).toBe(404);
    expect((await send(f, '', 'GET', BASE)).status).toBe(401);
    // A command on a package the caller cannot see is 404 as well, whatever the command.
    expect((await command(f, 'ir.two', draft.id, { command: 'generate' })).status).toBe(404);
    expect((await command(f, 'ir.one', NO_SUCH_ID, { command: 'generate' })).status).toBe(404);
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it("refuses an as-of date after the preview's own date, so a quarter that has not ended is never packaged", async () => {
    const { f } = session();
    // The preview's date is the date of its recordings, as the API's is its clock's.
    const today = dataset.asOf;
    const tomorrow = addDays(today, 1);
    // The quarter tomorrow is in has not ended.
    const nextQuarter = containingQuarterEnd(tomorrow);
    const body = { clientId: clientB, basis: 'net', label: 'preliminary' };
    for (const [periodEnd, asOf] of [
      [nextQuarter, nextQuarter],
      [period, tomorrow],
      ['2031-12-31', '2031-12-31'],
    ] as const) {
      const refused = await create(f, 'ir.one', { ...body, periodEnd, asOf });
      expect(refused.status, `${periodEnd} ${asOf}`).toBe(400);
      expect(refused.json).toMatchObject({
        detail: 'Invalid body',
        errors: [{ path: 'asOf', message: 'The as-of date is not after today' }],
      });
    }
    // Without an as-of date a quarter that has not ended is refused as before.
    expect((await create(f, 'ir.one', { ...body, periodEnd: nextQuarter })).status).toBe(400);
    expect(reportPackageList.parse((await send(f, 'ops.one', 'GET', BASE)).json).items).toEqual([]);
    // Today itself is an as-of date like any earlier one.
    expect((await started(f, 'ir.one', clientB, period, { basis: 'net', asOf: today })).asOf).toBe(
      today,
    );
  });

  it('lists the packages a reader may see, newest period first, with the counts of the latest run', async () => {
    const { f } = session();
    const a = await started(f, 'ir.one', clientA, prior);
    const b = await started(f, 'ir.one', clientB, period, { basis: 'net' });
    const c = await started(f, 'ir.two', clientC, period);
    const generatedA = await run(f, 'ir.one', a.id, { command: 'generate' });

    const all = reportPackageList.parse((await send(f, 'audit.one', 'GET', BASE)).json).items;
    // The later quarter first; within a quarter by client name.
    const names = new Map(dataset.clients.map((x) => [x.id, x.name]));
    const byName = [b, c].sort((x, y) =>
      (names.get(x.client.id) ?? '') < (names.get(y.client.id) ?? '') ? -1 : 1,
    );
    expect(all.map((p) => p.id)).toEqual([...byName.map((p) => p.id), a.id]);
    const row = all.find((p) => p.id === a.id);
    expect(row?.qa).toEqual(generatedA.qa);
    expect(row).toMatchObject({ state: generatedA.state, rowVersion: generatedA.rowVersion });
    // A row is the row of the contract and nothing more: the content and the findings are the
    // detail's.
    expect(Object.keys(row ?? {}).sort()).toEqual(Object.keys(reportPackageRow.shape).sort());

    const one = reportPackageList.parse((await send(f, 'ir.one', 'GET', BASE)).json).items;
    expect(one.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    const two = reportPackageList.parse((await send(f, 'ir.two', 'GET', BASE)).json).items;
    expect(two.map((p) => p.id)).toEqual([c.id]);
  });
});

describe('reporting packages in the preview: generating and the QA gate', () => {
  it('writes the content the API writes for the same book, and finds exactly what the rules find on it', async () => {
    const { f } = session();
    const draft = await started(f, 'ir.one', clientA, period);
    const answer = await command(f, 'ir.one', draft.id, { command: 'generate' });
    const d = detailOf(answer);
    // Two writes: the snapshot as the preparer, the QA outcome as the system.
    expect(d.rowVersion).toBe(3);
    expect(answer.headers.get('etag')).toBe('"3"');

    const content = contentOf(d);
    const fromDataset = contentFromDataset('ir.one', {
      clientRef: clientA,
      periodEnd: period,
      label: 'preliminary',
      basis: 'gross',
    });
    expect(content).toEqual(fromDataset);
    // Version 5 (decision 0031, D5 and D7, Group E, S24 and S29): the client and every line by
    // name, as the record names them, each note the package cites as the library cites it, each
    // line's realization, and the statistic its vehicle document cites, the seeded one as of the
    // quarter before.
    expect(content.contentVersion).toBe(5);
    expect(content.statistics?.map((s) => [s.name, s.asOf])).toEqual([
      ['co_investments_completed', prior],
    ]);
    // The template its file is made from, chosen at generation as the API chooses it (D6).
    expect(content.template).toEqual({ code: 'client_quarterly_workbook', version: 1 });
    expect(content.names?.client).toBe(clientNameOf(clientA));
    expect(Object.keys(content.names?.lines ?? {}).sort()).toEqual(
      content.lines.map((l) => l.ref).sort(),
    );
    const first = dataset.investments.find((i) => i.investmentNumber === content.lines[0]?.ref);
    expect(first).toBeDefined();
    expect(content.names?.lines[first?.investmentNumber ?? '']).toEqual({
      company: dataset.portfolioCompanies.find((c) => c.id === first?.portfolioCompanyId)?.name,
      vehicle: dataset.vehicles.find((v) => v.id === first?.vehicleId)?.name,
      sponsor: dataset.sponsors.find((x) => x.id === first?.sponsorId)?.name,
    });
    expect((content.notes ?? []).slice(0, 2)).toEqual([
      { code: 'classification', version: 1, text: referenceOf('classification').text },
      { code: 'basis_gross', version: 1, text: referenceOf('basis_gross').text },
    ]);
    expect(content.lines.length).toBeGreaterThan(0);
    expect(content.clientLines.length).toBeGreaterThan(0);
    expect(content.clientLines.every((c) => c.clientRef === clientA)).toBe(true);

    // The findings are the rules over that snapshot, nothing more or less, failed first.
    const again = runReportQa(content, SETTINGS);
    expect(d.findings.map(({ id: _id, runNo: _runNo, override: _override, ...f }) => f)).toEqual(
      inAnswerOrder(again),
    );
    expect(d.state).toBe(qaPassed(again) ? 'QAPassed' : 'QAFailed');
    expect(d.qa).toEqual({
      runNo: 1,
      findings: again.length,
      failed: again.filter((x) => !x.passed).length,
      overridden: 0,
    });
    expect(new Set(d.findings.map((x) => x.id)).size).toBe(d.findings.length);
    for (const finding of d.findings) {
      expect(QA_RULES).toContain(finding.rule);
      expect(finding).toMatchObject({ runNo: 1, override: null });
    }
    expect(d.changeLog).toEqual([
      {
        at: expect.stringMatching(/^2025-07-01T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as string,
        by: { id: userOf('ir.one').id, name: userOf('ir.one').displayName },
        runNo: 1,
        lines: content.lines.length,
        findings: again.length,
        failed: again.filter((x) => !x.passed).length,
      },
    ]);
    // Reading it back is the same answer.
    expect(detailOf(await send(f, 'audit.one', 'GET', `${BASE}/${draft.id}`))).toEqual(d);
  });

  it('catches the reporting scenarios of the synthetic book', async () => {
    const { f } = session();
    let seen = 0;
    for (const [who, clients] of [
      ['ir.one', userOf('ir.one').clientIds],
      ['ir.two', userOf('ir.two').clientIds],
    ] as const) {
      for (const clientId of clients) {
        const draft = await started(f, who, clientId, period, { basis: 'net', label: 'final' });
        const d = await run(f, who, draft.id, { command: 'generate' });
        const failed = failedOf(d);
        const lines = contentOf(d).lines;
        if (lines.some((l) => l.ref === STALE)) {
          seen += 1;
          // stale_valuation: no mark for the quarter, so the last one is rolled forward and
          // footnoted, and a package that carries it cannot be labelled final.
          expect(lines.find((l) => l.ref === STALE)?.endNavPeriodEnd).not.toBe(period);
          expect(contentOf(d).footnotes).toContainEqual({ ref: STALE, code: STALE_FOOTNOTE });
          expect(failed.has('QA-LBL-01 status')).toBe(true);
          expect(d.findings.find((x) => x.rule === 'QA-LBL-01' && !x.passed)).toMatchObject({
            expected: 'preliminary',
            actual: 'final',
          });
          expect(d.state).toBe('QAFailed');
        }
        if (lines.some((l) => l.ref === BREAK)) {
          seen += 1;
          // roll_forward_break: no Locked mark at the end of the prior quarter.
          expect(lines.find((l) => l.ref === BREAK)).toMatchObject({
            beginNav: null,
            gainLoss: null,
          });
          expect(failed.has(`QA-QTD-01 ${BREAK}`)).toBe(true);
          expect(failed.has(`QA-RF-01 ${BREAK}`)).toBe(true);
          expect(d.state).toBe('QAFailed');
        }
      }
    }
    // Every client of the book carries at least one of the two: the test is not vacuous.
    expect(seen).toBeGreaterThanOrEqual(3);
  });

  it("reads a sponsor's early close as the quarter's mark: a begin NAV, a gain, no footnote and no failed check (period_end_shift)", async () => {
    // The position whose sponsor closes its books a few days before each quarter end.
    const shifted = dataset.investments.find(
      (i) => i.id === dataset.scenarios.period_end_shift?.[0],
    );
    if (shifted === undefined) throw new Error('the book has a period_end_shift position');
    const ref = shifted.investmentNumber;
    const locked = dataset.valuations
      .filter((v) => v.investmentId === shifted.id && v.state === 'Locked')
      .sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1));
    const markFor = (quarterEnd: string) =>
      locked.find(
        (v) => v.periodEnd < quarterEnd && v.periodEnd >= addDays(quarterEnd, -TOLERANCE_DAYS),
      );
    const [begin, end] = [markFor(prior), markFor(period)];
    if (begin === undefined || end === undefined)
      throw new Error('the shifted position is marked for both quarters');
    // No mark of it is dated on a quarter end: only the quarter rule finds one.
    expect(locked.filter((v) => v.periodEnd === prior || v.periodEnd === period)).toEqual([]);

    // A client committed to its vehicle, and investor relations entitled to that client who
    // read every position of it, as only they generate its package (decision 0031 S11).
    const committed = new Set(
      dataset.lpCommitments.filter((l) => l.vehicleId === shifted.vehicleId).map((l) => l.clientId),
    );
    const fits = (u: DatasetUser, clientId: string): boolean => {
      const vehicles = new Set(
        dataset.lpCommitments.filter((l) => l.clientId === clientId).map((l) => l.vehicleId),
      );
      return (
        committed.has(clientId) &&
        dataset.investments.every((i) => !vehicles.has(i.vehicleId) || opens(u, i.id))
      );
    };
    const who = dataset.users.find(
      (u) =>
        u.roles.length === 1 &&
        u.roles[0] === 'investor_relations' &&
        u.clientIds.some((id) => fits(u, id)),
    );
    if (who === undefined)
      throw new Error('investor relations are entitled to a client that holds the position');
    const clientId = who.clientIds.find((id) => fits(who, id));
    if (clientId === undefined) throw new Error('the reader has no such client');

    const { f } = session();
    const draft = await started(f, who.externalId, clientId, period, { label: 'final' });
    const d = await run(f, who.externalId, draft.id, { command: 'generate' });
    const content = contentOf(d);
    const line = content.lines.find((l) => l.ref === ref);
    expect(line).toMatchObject({
      enteredInPeriod: false,
      // The quarter the mark reports for, and the day the sponsor closed its books.
      endNavPeriodEnd: period,
      endNavMarkDate: end.periodEnd,
    });
    // The gain is what the two marks and the flows between the two closes give: the API's own
    // test works it out from the dataset, and the shared rule gives the same line here.
    expect(line).toEqual(
      contentFromDataset(who.externalId, {
        clientRef: clientId,
        periodEnd: period,
        label: 'final',
        basis: 'gross',
      }).lines.find((l) => l.ref === ref),
    );
    expect(Number(line?.beginNav)).toBe(Number(begin.fairValue));
    expect(Number(line?.endNav)).toBe(Number(end.fairValue));
    expect(line?.gainLoss).not.toBeNull();
    // Not stale: no footnote, and no check fails on it, labelled final as it is.
    expect(content.footnotes.filter((n) => n.ref === ref)).toEqual([]);
    expect(
      d.findings.filter(
        (x) => !x.passed && (x.entityRef === ref || x.entityRef.endsWith(`:${ref}`)),
      ),
    ).toEqual([]);
    expect(d.findings.find((x) => x.rule === 'QA-STALE-01' && x.entityRef === ref)).toMatchObject({
      passed: true,
      expected: period,
      actual: period,
    });
    // Labelled preliminary, this client's package passes every check: nothing is left to override.
    const preliminary = await started(f, who.externalId, clientId, period, { basis: 'net' });
    expect(await run(f, who.externalId, preliminary.id, { command: 'generate' })).toMatchObject({
      state: 'QAPassed',
      qa: { failed: 0, overridden: 0 },
    });
  });

  it('fails the gate for the package the generator names as failing, on the position it names', async () => {
    const found = failingPackageCase(dataset);
    if (found === null) throw new Error('the book has no failing package case');
    const { f } = session();
    const who = found.user.externalId;
    const ref = found.positionNumber;
    // Preliminary, so the label check passes: what fails is the record of the position alone.
    const draft = await started(f, who, found.client.id, period);
    const d = await run(f, who, draft.id, { command: 'generate' });
    expect(d.state).toBe('QAFailed');
    expect([...failedOf(d)].sort()).toEqual([
      `QA-QTD-01 ${ref}`,
      `QA-RF-01 ${ref}`,
      `QA-SIGN-01 ${ref}`,
    ]);
    // The line is in the package with no begin NAV and no gain, never a zero, and the client's
    // share of its end NAV is there: the case names a client with a share of the vehicle.
    const content = contentOf(d);
    const line = content.lines.find((l) => l.ref === ref);
    expect(line).toMatchObject({ beginNav: null, gainLoss: null, enteredInPeriod: false });
    expect(line?.endNav).not.toBeNull();
    expect(content.clientLines.some((c) => c.ref === ref)).toBe(true);
    // Labelled final it fails on the same position, whatever else the label adds.
    const final = await started(f, who, found.client.id, period, { basis: 'net', label: 'final' });
    const failed = failedOf(await run(f, who, final.id, { command: 'generate' }));
    expect(failed.has(`QA-QTD-01 ${ref}`)).toBe(true);
  });

  it("refuses generate, 422, to a preparer outside a wall on a position of the client, in the API's words, and a wall member generates it with every position (decision 0031 S11)", async () => {
    const { f, state } = session();
    const walled = dataset.investments.find((i) => i.investmentNumber === WALLED);
    // The walled position sits in a vehicle this client is committed to, and is held this quarter.
    expect(
      dataset.lpCommitments.some(
        (l) => l.clientId === clientC && l.vehicleId === walled?.vehicleId,
      ),
    ).toBe(true);
    expect(opens(userOf(OUTSIDER), walled?.id ?? '')).toBe(false);
    expect(opens(userOf(WALL_MEMBER), walled?.id ?? '')).toBe(true);
    const asMember = buildPackageSnapshot(
      snapshotRequestOf({
        clientRef: clientC,
        clientName: clientNameOf(clientC),
        periodEnd: period,
        asOf: dataset.asOf,
        label: 'preliminary',
        basis: 'gross',
        commitments: dataset.lpCommitments
          .filter((l) => l.clientId === clientC)
          .map((l) => ({ vehicleRef: l.vehicleId, ownershipPct: l.ownershipPct })),
        positions: dataset.investments.map(positionOf),
        released: [],
        explanations: {},
        moversCount: SETTINGS.moversCount,
        toleranceDays: TOLERANCE_DAYS,
      }),
    );
    expect(asMember.lines.map((l) => l.ref)).toContain(WALLED);

    // The outsider starts the package and is refused its generation: the sentence says who must
    // prepare it, and names no position, company, deal or wall, and no count.
    const draft = await started(f, OUTSIDER, clientC, period);
    const refused = await command(f, OUTSIDER, draft.id, { command: 'generate' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: PACKAGE_POSITIONS_PROBLEM,
      detail: PACKAGE_POSITIONS_UNREAD,
    });
    const company = dataset.portfolioCompanies.find((c) => c.id === walled?.portfolioCompanyId);
    for (const name of [WALLED, company?.name ?? WALLED, ...dataset.walls.map((w) => w.name)])
      expect(JSON.stringify(refused.json)).not.toContain(name);
    expect(problemOf(refused).detail).not.toMatch(/\d/);
    // Nothing changed and nothing is on the activity.
    expect(detailOf(await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`))).toEqual(draft);
    expect(state.audit.filter((e) => e.entityId === draft.id).map((e) => e.action)).not.toContain(
      'report_package.generate',
    );
    // A wall member entitled to the client generates it: every position, the walled one too.
    const d = await run(f, WALL_MEMBER, draft.id, { command: 'generate' });
    expect(contentOf(d).lines.map((l) => l.ref)).toEqual(asMember.lines.map((l) => l.ref));
    expect(contentOf(d).lines.map((l) => l.ref)).toContain(WALLED);
  });

  it('answers a start over a package the caller cannot read as the API answers it: 409 while that package is in progress, 422 without a reason once it is released, the next version with one (decision 0031)', async () => {
    const { f } = session();
    const body = { clientId: clientC, periodEnd: period, basis: 'net', label: 'preliminary' };
    const held = await started(f, WALL_MEMBER, clientC, period, { basis: 'net' });
    const made = await run(f, WALL_MEMBER, held.id, { command: 'generate' });
    expect(contentOf(made).lines.map((l) => l.ref)).toContain(WALLED);
    expect((await send(f, OUTSIDER, 'GET', `${BASE}/${held.id}`)).status).toBe(404);
    expect(reportPackageList.parse((await send(f, OUTSIDER, 'GET', BASE)).json).items).toEqual([]);

    // One package is in progress per client, quarter and basis, whoever reads it.
    for (const who of [OUTSIDER, WALL_MEMBER]) {
      const refused = await create(f, who, body);
      expect(refused.status, who).toBe(409);
      expect(problemOf(refused), who).toEqual({
        code: 'workflow-transition',
        detail: 'A package for this client, period and basis is already in progress',
      });
      expect(JSON.stringify(refused.json)).not.toContain(WALLED);
    }

    // Released by the members of the wall, the key takes a new version, with a reason.
    if (made.state === 'QAFailed')
      await run(f, 'head.one', held.id, { command: 'overrideQa', reason: 'Reviewed' });
    await run(f, WALL_MEMBER, held.id, { command: 'submit' });
    await run(f, 'head.one', held.id, { command: 'approve' });
    expect((await run(f, WALL_MEMBER, held.id, { command: 'release' })).state).toBe('Released');
    expect((await send(f, OUTSIDER, 'GET', `${BASE}/${held.id}`)).status).toBe(404);
    for (const who of [OUTSIDER, WALL_MEMBER]) {
      const refused = await create(f, who, body);
      expect(refused.status, who).toBe(422);
      expect(problemOf(refused), who).toEqual({
        code: 'workflow-precondition',
        detail:
          'A package for this client, period and basis was released; a new version needs a reason',
      });
    }
    const next = detailOf(
      await create(f, OUTSIDER, { ...body, correctionReason: 'Restated after the release' }),
      201,
    );
    expect(next).toMatchObject({ version: 2, state: 'Draft', content: null });
    expect((await create(f, WALL_MEMBER, { ...body, correctionReason: 'Another' })).status).toBe(
      409,
    );
  });

  it('moves through the gate: an approver overrides a failed QA with a reason, reviews, and the package is released', async () => {
    const { f, state } = session();
    // The stale position makes a final package of this client fail its label check.
    const draft = await started(f, 'ir.one', clientA, period, { label: 'final' });
    // Nothing moves before it is generated.
    for (const [who, cmd] of [
      ['ir.one', 'submit'],
      ['head.one', 'approve'],
      ['ir.one', 'release'],
      ['ir.one', 'regenerate'],
    ] as const) {
      const refused = await command(f, who, draft.id, { command: cmd });
      expect(refused.status, cmd).toBe(409);
      expect(problemOf(refused)).toEqual({
        code: 'workflow-transition',
        detail: `reporting_package: ${cmd} is not allowed from Draft`,
      });
    }
    const notOps = await command(f, 'ops.one', draft.id, { command: 'generate' });
    expect(notOps.status).toBe(403);
    expect(problemOf(notOps).detail).toBe(
      'reporting_package: generate from Draft requires one of: investor_relations, service',
    );
    // The roles outside the route never reach the machine.
    for (const who of ['deal.one', 'audit.one', 'viewer.one', 'admin.one'])
      expect((await command(f, who, draft.id, { command: 'generate' })).status, who).toBe(403);
    // The QA outcome is the system's: no person states it.
    for (const cmd of ['qaPass', 'qaFail'])
      expect((await command(f, 'ir.one', draft.id, { command: cmd })).status, cmd).toBe(400);

    let d = await run(f, 'ir.one', draft.id, { command: 'generate' });
    expect(d.state).toBe('QAFailed');
    const failed = d.qa.failed;
    expect(failed).toBeGreaterThan(0);
    expect((await command(f, 'ir.one', draft.id, { command: 'submit' })).status).toBe(409);
    // The override is the approver's, and needs a reason.
    const notMine = await command(f, 'ir.one', draft.id, {
      command: 'overrideQa',
      reason: 'Looks fine to me',
    });
    expect(notMine.status).toBe(403);
    expect((await command(f, 'head.one', draft.id, { command: 'overrideQa' })).status).toBe(400);
    expect(
      (await command(f, 'head.one', draft.id, { command: 'overrideQa', reason: 'ok' })).status,
    ).toBe(400);
    const findingsBefore = d.findings;
    d = await run(f, 'head.one', draft.id, {
      command: 'overrideQa',
      reason: 'Timing differences agreed with the client',
    });
    expect(d.state).toBe('QAPassed');
    expect(d.rowVersion).toBe(4);
    expect(d.qa).toMatchObject({ failed, overridden: failed });
    const overridden = d.findings.filter((x) => x.override !== null);
    expect(overridden).toHaveLength(failed);
    expect(overridden.every((x) => !x.passed)).toBe(true);
    for (const finding of overridden)
      expect(finding.override).toEqual({
        reason: 'Timing differences agreed with the client',
        approver: { id: userOf('head.one').id, name: userOf('head.one').displayName },
        at: expect.stringMatching(/^2025-07-01T/) as string,
      });
    // What the rules found is not edited: only the override is added.
    expect(d.findings.map(({ override: _override, ...x }) => x)).toEqual(
      findingsBefore.map(({ override: _override, ...x }) => x),
    );
    // The override is not a run.
    expect(d.changeLog).toHaveLength(1);

    // A stale row version is refused before anything else.
    const stale = await command(
      f,
      'ir.one',
      draft.id,
      { command: 'submit' },
      { 'if-match': `"${d.rowVersion + 7}"` },
    );
    expect(stale.status).toBe(412);
    expect(problemOf(stale)).toEqual({
      code: 'stale-row-version',
      detail: `reporting_package: the record changed since it was read (it is now at row version ${d.rowVersion}); open it again`,
    });
    // Even for a command the machine would refuse.
    expect(
      (
        await command(
          f,
          'ir.one',
          draft.id,
          { command: 'release' },
          { 'if-match': `"${d.rowVersion + 7}"` },
        )
      ).status,
    ).toBe(412);
    d = detailOf(
      await command(
        f,
        'ir.one',
        draft.id,
        { command: 'submit' },
        { 'if-match': `"${d.rowVersion}"` },
      ),
    );
    expect(d).toMatchObject({ state: 'InReview', rowVersion: 5, contentHash: null });

    // The review is the approver's; investor relations cannot approve their own package.
    expect((await command(f, 'ir.one', draft.id, { command: 'approve' })).status).toBe(403);
    expect((await command(f, 'ops.one', draft.id, { command: 'approve' })).status).toBe(403);
    d = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(d).toMatchObject({
      state: 'Approved',
      rowVersion: 6,
      reviewer: { id: userOf('head.one').id, name: userOf('head.one').displayName },
    });
    expect(d.approvedAt).toMatch(/^2025-07-01T/);
    // SHA-256 over the canonical JSON of the content: the text the API hashes.
    expect(d.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(d.contentHash).toBe(await sha256Hex(canonicalJson(contentOf(d))));

    expect((await command(f, 'head.one', draft.id, { command: 'release' })).status).toBe(403);
    const hash = d.contentHash;
    d = await run(f, 'ops.one', draft.id, { command: 'release' });
    expect(d).toMatchObject({
      state: 'Released',
      rowVersion: 7,
      contentHash: hash,
      releasedBy: { id: userOf('ops.one').id, name: userOf('ops.one').displayName },
    });
    expect(d.releasedAt).toMatch(/^2025-07-01T/);

    // Released is the end: nothing moves it.
    for (const cmd of ['generate', 'regenerate', 'submit', 'release'])
      expect((await command(f, 'ir.one', draft.id, { command: cmd })).status, cmd).toBe(409);
    for (const body of [{ command: 'overrideQa', reason: 'Once more' }, { command: 'approve' }])
      expect((await command(f, 'head.one', draft.id, body)).status).toBe(409);
    expect(detailOf(await send(f, 'audit.one', 'GET', `${BASE}/${draft.id}`))).toEqual(d);

    // A correction is a new version, with a reason.
    const body = { clientId: clientA, periodEnd: period, basis: 'gross', label: 'final' };
    const again = await create(f, 'ir.one', body);
    expect(again.status).toBe(422);
    expect(problemOf(again)).toEqual({
      code: 'workflow-precondition',
      detail:
        'A package for this client, period and basis was released; a new version needs a reason',
    });
    const v2 = detailOf(
      await create(f, 'ir.one', {
        ...body,
        correctionReason: 'Sponsor restated one position after release',
      }),
      201,
    );
    expect(v2).toMatchObject({
      version: 2,
      state: 'Draft',
      correctionReason: 'Sponsor restated one position after release',
      content: null,
      changeLog: [],
    });
    // And while it is in progress there is no third.
    expect(
      (await create(f, 'ir.one', { ...body, correctionReason: 'Another correction' })).status,
    ).toBe(409);

    // The session's activity names each step with the state before and after, and counts only.
    const steps = state.audit.filter((e) => e.entity === 'report_package' && e.entityId === d.id);
    expect(steps.map((e) => `${e.action} ${String(e.from)} > ${String(e.to)}`)).toEqual([
      'report_package.create null > Draft',
      'report_package.generate Draft > QAFailed',
      'report_package.overrideQa QAFailed > QAPassed',
      'report_package.submit QAPassed > InReview',
      'report_package.approve InReview > Approved',
      'report_package.release Approved > Released',
    ]);
    expect(steps[1]?.details).toEqual({ runNo: 1, findings: d.qa.findings, failed });
    expect(steps[2]).toMatchObject({
      reason: 'Timing differences agreed with the client',
      details: { overridden: failed },
    });
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it('ties a package to the last one released in the session, and takes an explanation where it does not tie', async () => {
    const { f } = session();
    const first = await started(f, 'ir.one', clientB, prior);
    const firstReleased = await released(f, TEAM, first.id);
    expect(firstReleased.state).toBe('Released');

    const next = await started(f, 'ir.one', clientB, period);
    let d = await run(f, 'ir.one', next.id, { command: 'generate' });
    const priorEnd = Object.fromEntries(
      contentOf(firstReleased).lines.flatMap((l) => (l.endNav === null ? [] : [[l.ref, l.endNav]])),
    );
    expect(contentOf(d).priorRelease).toEqual({ endNav: priorEnd, explanations: {} });
    const ties = d.findings.filter((x) => x.rule === 'QA-TIE-01');
    // One finding per line, none for "no package before this one".
    expect(ties.map((x) => x.entityRef)).not.toContain('package');
    expect(ties.length).toBe(contentOf(d).lines.length);
    // A held position starts where the released package ended it.
    const tied = ties.filter((x) => x.passed && x.expected !== null && x.actual !== null);
    expect(tied.length).toBeGreaterThan(0);
    for (const x of tied)
      expect(Math.abs(Number(x.expected) - Number(x.actual))).toBeLessThanOrEqual(1);

    // The position with no Locked mark at the quarter start has no begin NAV to tie.
    const broken = ties.find((x) => x.entityRef === BREAK);
    expect(broken).toMatchObject({
      passed: false,
      expected: priorEnd[BREAK],
      actual: null,
      detail: 'The line shows no begin NAV to tie to the last released package.',
    });
    expect(d.state).toBe('QAFailed');
    d = await run(f, 'ir.one', next.id, {
      command: 'regenerate',
      explanations: { [BREAK]: 'Carried at the rolled-forward value last quarter' },
    });
    expect(d.qa.runNo).toBe(2);
    expect(d.rowVersion).toBe(5);
    expect(d.tieOutExplanations).toEqual({
      [BREAK]: 'Carried at the rolled-forward value last quarter',
    });
    expect(d.findings.find((x) => x.rule === 'QA-TIE-01' && x.entityRef === BREAK)).toMatchObject({
      passed: true,
      runNo: 2,
      detail: 'One side of the tie-out is missing and an explanation is recorded.',
    });
    // The findings shown are those of the latest run, and the log lists both runs.
    expect(d.findings.every((x) => x.runNo === 2)).toBe(true);
    expect(d.changeLog.filter(isPackageRun).map((r) => r.runNo)).toEqual([1, 2]);
    // An explanation stays on the package: a later run without one keeps it.
    d = await run(f, 'ir.one', next.id, { command: 'regenerate' });
    expect(d.qa.runNo).toBe(3);
    expect(d.tieOutExplanations[BREAK]).toBe('Carried at the rolled-forward value last quarter');
    expect(contentOf(d).priorRelease?.explanations).toEqual(d.tieOutExplanations);
    // An explanation is bounded plain text, keyed by a position number.
    expect(
      (
        await command(f, 'ir.one', next.id, {
          command: 'regenerate',
          explanations: { [BREAK]: 'x' },
        })
      ).status,
    ).toBe(400);
  });
});

describe('reporting packages in the preview: the notes the disclosure library cites (decision 0031, Group E)', () => {
  const NEW_BASIS = 'Every figure in this package is gross of fees and carry.';
  const disclosureCommand = async (f: typeof fetch, id: string, body: Record<string, unknown>) => {
    const answer = await send(f, 'head.one', 'POST', `${DISCLOSURES_PATH}/${id}/commands`, body);
    expect(answer.status, answer.text).toBe(200);
    return disclosureVersion.parse(answer.json);
  };
  const noteOf = (d: ReportPackageDetail, code: string) =>
    contentOf(d).notes?.find((n) => n.code === code);

  it('generation takes the version an approver approved in the session, the one in effect at the period end', async () => {
    const { f } = session();
    // Version 1 of the basis sentence ends with the prior quarter; version 2 starts the day after.
    await disclosureCommand(f, referenceOf('basis_gross').id, {
      command: 'retire',
      effectiveTo: prior,
    });
    const written = await send(f, 'ir.one', 'POST', DISCLOSURES_PATH, {
      code: 'basis_gross',
      text: NEW_BASIS,
      effectiveFrom: addDays(prior, 1),
    });
    expect(written.status, written.text).toBe(201);
    const second = await disclosureCommand(f, disclosureVersion.parse(written.json).id, {
      command: 'approve',
    });
    expect(second).toMatchObject({ version: 2, state: 'Approved' });

    const now = await run(f, 'ir.one', (await started(f, 'ir.one', clientA, period)).id, {
      command: 'generate',
    });
    expect(noteOf(now, 'basis_gross')).toEqual({
      code: 'basis_gross',
      version: 2,
      text: NEW_BASIS,
    });
    expect(noteOf(now, 'classification')).toEqual({
      code: 'classification',
      version: 1,
      text: referenceOf('classification').text,
    });
    const before = await run(f, 'ir.one', (await started(f, 'ir.one', clientA, prior)).id, {
      command: 'generate',
    });
    expect(noteOf(before, 'basis_gross')).toEqual({
      code: 'basis_gross',
      version: 1,
      text: referenceOf('basis_gross').text,
    });
  });

  it('a cited code with no Approved version in effect refuses generation by name, in the words of the API, and writes nothing', async () => {
    const { f } = session();
    await disclosureCommand(f, referenceOf('classification').id, {
      command: 'retire',
      effectiveTo: prior,
    });
    const draft = await started(f, 'ir.one', clientA, period);
    const refused = await command(f, 'ir.one', draft.id, { command: 'generate' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `No Approved version of classification is in effect on ${dateWords(period)}, so the package cannot cite it. An approver approves one in the disclosure library first.`,
    });
    const after = detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`));
    expect(after).toMatchObject({ state: 'Draft', content: null, rowVersion: 1, findings: [] });
  });

  it('judges the library again at the approval, in the words of the API, and keeps no file when a note has moved', async () => {
    const { f } = session();
    const draft = await started(f, 'ir.one', clientA, period);
    const review = await inReview(f, draft.id);
    expect(noteOf(review, 'basis_gross')?.version).toBe(1);
    const approve = () => command(f, 'head.one', draft.id, { command: 'approve' });

    // The cited version retired before the period end: none is in effect then.
    await disclosureCommand(f, referenceOf('basis_gross').id, {
      command: 'retire',
      effectiveTo: prior,
    });
    let refused = await approve();
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `No Approved version of basis_gross is in effect on ${dateWords(period)}, so the package cannot cite it. An approver approves one in the disclosure library first.`,
    });

    // Version 2 approved from the day after: the package still cites version 1.
    const written = await send(f, 'ir.one', 'POST', DISCLOSURES_PATH, {
      code: 'basis_gross',
      text: NEW_BASIS,
      effectiveFrom: addDays(prior, 1),
    });
    expect(written.status, written.text).toBe(201);
    await disclosureCommand(f, disclosureVersion.parse(written.json).id, { command: 'approve' });
    refused = await approve();
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `The package cites version 1 of basis_gross, and version 2 is the one in effect on ${dateWords(period)}. Send the package back and generate it again to cite it.`,
    });
    const after = detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`));
    expect(after).toMatchObject({
      state: 'InReview',
      contentHash: null,
      files: [],
      rowVersion: review.rowVersion,
    });
  });
});

describe('reporting packages in the preview: what a person writes on a package', () => {
  it('refuses a reason of spaces for a new version and starts nothing, and keeps a real one trimmed', async () => {
    const { f } = session();
    const first = await started(f, 'ir.one', clientA, prior);
    expect((await released(f, TEAM, first.id)).state).toBe('Released');
    const body = { clientId: clientA, periodEnd: prior, basis: 'gross', label: 'preliminary' };
    // Text of spaces is no reason: 400 at the boundary, as the API answers, and no version 2.
    for (const correctionReason of ['    ', ' ab ']) {
      const refused = await create(f, 'ir.one', { ...body, correctionReason });
      expect(refused.status, correctionReason).toBe(400);
      expect(refused.json).toMatchObject({ errors: [{ path: 'correctionReason' }] });
    }
    const listed = reportPackageList.parse((await send(f, 'ops.one', 'GET', BASE)).json).items;
    expect(listed.map((p) => `${p.version} ${p.state}`)).toEqual(['1 Released']);
    const v2 = detailOf(
      await create(f, 'ir.one', { ...body, correctionReason: '  Corrected figures  ' }),
      201,
    );
    expect(v2).toMatchObject({ version: 2, state: 'Draft', correctionReason: 'Corrected figures' });
  });

  it('keeps an explanation only for a position the package holds, never a blank one, and trims what it keeps', async () => {
    const { f } = session();
    // Labelled final over the stale position, so the gate fails and the package can be run again.
    const draft = await started(f, 'ir.one', clientA, period, { label: 'final' });
    let d = await run(f, 'ir.one', draft.id, { command: 'generate' });
    expect(d.state).toBe('QAFailed');
    const ref = contentOf(d).lines[0]?.ref;
    if (ref === undefined) throw new Error('the package holds a position');

    // A position the package does not hold: refused, and nothing is run or kept.
    for (const unknown of ['INV-9999', 'constructor']) {
      const refused = await command(f, 'ir.one', draft.id, {
        command: 'regenerate',
        explanations: { [unknown]: 'Not a position of this package' },
      });
      expect(refused.status, unknown).toBe(400);
      expect(refused.json).toMatchObject({
        detail: 'Invalid body',
        errors: [
          {
            path: 'explanations',
            message: 'An explanation names a position the package does not hold',
          },
        ],
      });
    }
    // Text of spaces is no explanation.
    expect(
      (
        await command(f, 'ir.one', draft.id, {
          command: 'regenerate',
          explanations: { [ref]: '     ' },
        })
      ).status,
    ).toBe(400);
    expect(detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`))).toEqual(d);

    d = await run(f, 'ir.one', draft.id, {
      command: 'regenerate',
      explanations: { [ref]: '  Restated by the sponsor  ' },
    });
    expect(d.tieOutExplanations).toEqual({ [ref]: 'Restated by the sponsor' });
    // A blank one sent later is refused, so the one on record stays.
    expect(
      (
        await command(f, 'ir.one', draft.id, {
          command: 'regenerate',
          explanations: { [ref]: '   ' },
        })
      ).status,
    ).toBe(400);
    expect(
      detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`)).tieOutExplanations,
    ).toEqual({ [ref]: 'Restated by the sponsor' });

    // An override reason is kept without the spaces around it too.
    d = await run(f, 'head.one', draft.id, {
      command: 'overrideQa',
      reason: '  agreed with ops  ',
    });
    expect(d.findings.find((x) => x.override !== null)?.override?.reason).toBe('agreed with ops');
  });
});

describe('reporting packages in the preview: which release a package ties to', () => {
  it('picks the latest earlier quarter released to the same client on the same basis, and nothing else', async () => {
    const { f } = session();
    const earlier = containingQuarterEnd(addMonths(prior, -3));
    const endNavOf = (d: ReportPackageDetail): Record<string, string> =>
      Object.fromEntries(
        contentOf(d).lines.flatMap((l) => (l.endNav === null ? [] : [[l.ref, l.endNav]])),
      );
    // Two quarters back, released: the only release this client has on this basis so far.
    const old = await released(f, TEAM, (await started(f, 'ir.one', clientB, earlier)).id);
    // None of these is a prior release of the gross package below: another basis, another
    // client, and the quarter before it still in progress.
    await released(f, TEAM, (await started(f, 'ir.one', clientB, prior, { basis: 'net' })).id);
    await released(
      f,
      { preparer: WALL_MEMBER, approver: 'head.one', releaser: WALL_MEMBER },
      (await started(f, WALL_MEMBER, clientC, prior)).id,
    );
    const inProgress = await started(f, 'ir.one', clientB, prior);
    const generatedOnly = await run(f, 'ir.one', inProgress.id, { command: 'generate' });

    const next = await started(f, 'ir.one', clientB, period);
    let d = await run(f, 'ir.one', next.id, { command: 'generate' });
    expect(contentOf(d).priorRelease?.endNav).toEqual(endNavOf(old));
    expect(d.state).toBe('QAFailed');

    // Once the quarter before it is released, that is the one it ties to.
    if (generatedOnly.state === 'QAFailed')
      await run(f, 'head.one', inProgress.id, { command: 'overrideQa', reason: 'Understood' });
    await run(f, 'ir.one', inProgress.id, { command: 'submit' });
    await run(f, 'head.one', inProgress.id, { command: 'approve' });
    const latest = await run(f, 'ops.one', inProgress.id, { command: 'release' });
    expect(endNavOf(latest)).not.toEqual(endNavOf(old));
    d = await run(f, 'ir.one', next.id, { command: 'regenerate' });
    expect(contentOf(d).priorRelease?.endNav).toEqual(endNavOf(latest));

    // A package never ties to itself or to a later quarter: the first quarter has none before it.
    const back = await started(f, 'ir.one', clientB, earlier, {
      correctionReason: 'Restated after the release',
    });
    const corrected = await run(f, 'ir.one', back.id, { command: 'generate' });
    expect(contentOf(corrected).priorRelease).toBeNull();
    expect(
      corrected.findings.find((x) => x.rule === 'QA-TIE-01' && x.entityRef === 'package'),
    ).toMatchObject({ passed: true });
  });
});

/**
 * The generator's world with the walled position otherwise: the book and every recording built
 * again from the record with it, as a later build would record them. The preview has no route
 * that sells a position or moves it to another vehicle.
 */
function worldWith(
  change: Partial<Pick<DatasetInvestment, 'exitDate' | 'isActive' | 'vehicleId'>>,
): { fixtures: PreviewFixtures; book: PreviewBook } {
  const walled = dataset.investments.find((i) => i.investmentNumber === WALLED);
  if (walled === undefined) throw new Error('the book has no walled position');
  const before = { ...walled };
  Object.assign(walled, change);
  try {
    return {
      fixtures: generatedFixtures(),
      book: parseBook(JSON.parse(JSON.stringify(previewBook(dataset)))),
    };
  } finally {
    Object.assign(walled, before);
  }
}

describe('reporting packages in the preview: the true last release or no package (decision 0031, Amended: S11)', () => {
  const WALL_TEAM = { preparer: WALL_MEMBER, approver: 'head.one', releaser: WALL_MEMBER };
  const net = { basis: 'net' };
  // A quarter before the walled position was entered: its package holds no walled position.
  const OLDER = '2022-12-31';
  const endNavOf = (d: ReportPackageDetail): Record<string, string> =>
    Object.fromEntries(
      contentOf(d).lines.flatMap((l) => (l.endNav === null ? [] : [[l.ref, l.endNav]])),
    );
  const expectRefused = (
    refused: Answer,
    as = { code: PACKAGE_PRIOR_RELEASE_PROBLEM, detail: PACKAGE_PRIOR_RELEASE_UNREAD },
  ): void => {
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual(as);
    // The sentence names no position, company or wall, and no quarter, version or count.
    const walled = dataset.investments.find((i) => i.investmentNumber === WALLED);
    const company = dataset.portfolioCompanies.find((c) => c.id === walled?.portfolioCompanyId);
    for (const name of [WALLED, company?.name ?? WALLED, ...dataset.walls.map((w) => w.name)])
      expect(JSON.stringify(refused.json)).not.toContain(name);
    expect(problemOf(refused).detail).not.toMatch(/\d/);
  };

  it('refuses a preparer outside the wall of a position sold before the quarter: something may still be owed for it (migration 0056 of the API)', async () => {
    const world = worldWith({ exitDate: '2023-11-15', isActive: false });
    const { f } = session(world.fixtures, world.book);
    const draft = await started(f, OUTSIDER, clientC, period, net);
    expectRefused(await command(f, OUTSIDER, draft.id, { command: 'generate' }), {
      code: PACKAGE_POSITIONS_PROBLEM,
      detail: PACKAGE_POSITIONS_UNREAD,
    });
  });

  it("refuses generate and regenerate, 422, to a preparer who cannot read the last release though they read every position of the client, in the API's words; the package never ties to an older release or to none", async () => {
    // The walled position is held in the quarter before the latest, so the package of that
    // quarter holds it. Then it leaves for a vehicle the client holds nothing of.
    const walled = dataset.investments.find((i) => i.investmentNumber === WALLED);
    expect((walled?.entryDate ?? '') > OLDER).toBe(true);
    const committed = dataset.lpCommitments
      .filter((l) => l.clientId === clientC)
      .map((l) => l.vehicleId);
    const elsewhere = dataset.vehicles.find((v) => !committed.includes(v.id));
    if (elsewhere === undefined) throw new Error('the client is in every vehicle');

    // The wall members release that quarter. Theirs ties to nothing: none was released before it.
    const held = session();
    const last = await released(
      held.f,
      WALL_TEAM,
      (await started(held.f, WALL_MEMBER, clientC, prior, net)).id,
    );
    expect(contentOf(last).lines.map((l) => l.ref)).toContain(WALLED);
    expect(contentOf(last).priorRelease).toBeNull();
    // The same release in the world after the move.
    const world = worldWith({ vehicleId: elsewhere.id });
    const { f, state } = session(world.fixtures, world.book);
    for (const [id, kept] of held.state.reportPackages) state.reportPackages.set(id, kept);
    expect((await send(f, OUTSIDER, 'GET', `${BASE}/${last.id}`)).status).toBe(404);

    // The outsider reads every position of the client's vehicles, so "every position or no
    // package" lets them through, and the last release decides.
    const draft = await started(f, OUTSIDER, clientC, period, net);
    expectRefused(await command(f, OUTSIDER, draft.id, { command: 'generate' }));
    expect(detailOf(await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`))).toEqual(draft);

    // An older release the outsider does read changes nothing: it is never tied to in place of
    // the last one.
    const older = await released(
      f,
      WALL_TEAM,
      (await started(f, WALL_MEMBER, clientC, OLDER, net)).id,
    );
    expect(contentOf(older).lines.map((l) => l.ref)).not.toContain(WALLED);
    expect((await send(f, OUTSIDER, 'GET', `${BASE}/${older.id}`)).status).toBe(200);
    expectRefused(await command(f, OUTSIDER, draft.id, { command: 'generate' }));
    expect(detailOf(await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`))).toEqual(draft);
    expect(state.audit.filter((e) => e.entityId === draft.id).map((e) => e.action)).toEqual([
      'report_package.create',
    ]);

    // regenerate is held to the same rule: the draft is put at QA failed with the content of
    // the older release, whose positions the outsider reads.
    const sim = state.reportPackages.get(draft.id);
    if (sim === undefined) throw new Error('no package in the session');
    Object.assign(sim, { state: 'QAFailed', content: contentOf(older) });
    const failed = detailOf(await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`));
    expectRefused(await command(f, OUTSIDER, draft.id, { command: 'regenerate' }));
    expect(detailOf(await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`))).toEqual(failed);

    // A member of the wall generates it: every begin NAV ties to the release of the quarter
    // before, not to the older one and not to nothing.
    const d = await run(f, WALL_MEMBER, draft.id, { command: 'regenerate' });
    expect(contentOf(d).priorRelease?.endNav).toEqual(endNavOf(last));
    expect(Object.keys(endNavOf(last)).length).toBeGreaterThan(0);
    const ties = d.findings.filter((x) => x.rule === 'QA-TIE-01');
    expect(ties.length).toBeGreaterThan(0);
    expect(ties.filter((x) => !x.passed)).toEqual([]);
    expect(ties.map((x) => x.entityRef)).not.toContain('package');
  });
});

describe('reporting packages in the preview: what the page session keeps', () => {
  it('replays a repeated start for the same key, and refuses the key with another body', async () => {
    const { f } = session();
    const body = { clientId: clientA, periodEnd: period, basis: 'gross', label: 'preliminary' };
    const key = { 'idempotency-key': 'package-start-0001' };
    const first = await send(f, 'ir.one', 'POST', BASE, body, key);
    const draft = detailOf(first, 201);
    const again = await send(f, 'ir.one', 'POST', BASE, body, key);
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotency-replayed')).toBe('true');
    expect(reportPackageDetail.parse(again.json)).toEqual(draft);
    expect((await send(f, 'ir.one', 'POST', BASE, { ...body, basis: 'net' }, key)).status).toBe(
      422,
    );
    expect(reportPackageList.parse((await send(f, 'ir.one', 'GET', BASE)).json).items).toHaveLength(
      1,
    );

    // A command repeated with its key runs once: one run, not two.
    const generate = { 'idempotency-key': 'package-generate-0001' };
    const path = `${BASE}/${draft.id}/commands`;
    const ran = detailOf(await send(f, 'ir.one', 'POST', path, { command: 'generate' }, generate));
    const replay = await send(f, 'ir.one', 'POST', path, { command: 'generate' }, generate);
    expect(replay.headers.get('idempotency-replayed')).toBe('true');
    expect(reportPackageDetail.parse(replay.json)).toEqual(ran);
    expect(detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`)).changeLog).toHaveLength(
      1,
    );
  });

  it('forgets every package on reset', async () => {
    const { f, state } = session();
    await started(f, 'ir.one', clientA, period);
    expect(state.reportPackages.size).toBe(1);
    expect((await send(f, 'ir.one', 'POST', '/api/v1/preview/reset')).status).toBe(200);
    expect(state.reportPackages.size).toBe(0);
    expect(reportPackageList.parse((await send(f, 'ops.one', 'GET', BASE)).json).items).toEqual([]);
    // And the client, quarter and basis are free again.
    await started(f, 'ir.one', clientA, period);
  });

  it('answers 503 for a generate while the preview carries no book, and changes nothing', async () => {
    const { f } = session(generated, null);
    const draft = await started(f, 'ir.one', clientA, period);
    const refused = await command(f, 'ir.one', draft.id, { command: 'generate' });
    expect(refused.status).toBe(503);
    expect(problemOf(refused).code).toBe('unavailable');
    expect(detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`))).toEqual(draft);
    // The machine still speaks first: a role it refuses is 403, not 503.
    expect((await command(f, 'ops.one', draft.id, { command: 'generate' })).status).toBe(403);
  });

  it('answers 503 for an approval where the browser offers no SHA-256, never an invented hash', async () => {
    const { f } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    if ((await run(f, 'ir.one', draft.id, { command: 'generate' })).state === 'QAFailed')
      await run(f, 'head.one', draft.id, { command: 'overrideQa', reason: 'Understood' });
    const d = await run(f, 'ir.one', draft.id, { command: 'submit' });
    const real = globalThis.crypto;
    // A page opened over plain http has no SubtleCrypto.
    vi.stubGlobal('crypto', {
      getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a),
    });
    try {
      const refused = await command(f, 'head.one', draft.id, { command: 'approve' });
      expect(refused.status).toBe(503);
      expect(problemOf(refused).code).toBe('unavailable');
      // The refusals of the machine come first, as everywhere.
      expect((await command(f, 'ir.one', draft.id, { command: 'approve' })).status).toBe(403);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`))).toEqual(d);
    // On a secure page the same approval goes through.
    expect((await run(f, 'head.one', draft.id, { command: 'approve' })).contentHash).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });
});

/* ---- The hand-built world: marks that change inside the session ---- */

const person = (
  n: number,
  externalId: string,
  displayName: string,
  roles: string[],
): PreviewUser => ({
  externalId,
  userId: `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  displayName,
  roles,
});
const IR = person(21, 'ir.test', 'Test Investor Relations', ['investor_relations']);
/** Holds both roles, so the rule that the reviewer is never the preparer is the only thing in the way. */
const IR_HEAD = person(22, 'ir.head', 'Test Preparer And Approver', [
  'investor_relations',
  'approver',
]);
/** Reads every client through a second role, and is entitled to none. */
const IR_DEAL = person(23, 'ir.deal', 'Test Unentitled', ['investor_relations', 'deal_team']);
/** A second investor relations user entitled to the client. */
const IR_TWO = person(24, 'ir.second', 'Test Second Investor Relations', ['investor_relations']);
/** Investor relations and approver, entitled to no client: reads every client as an approver. */
const IR_HEAD_OUT = person(25, 'ir.head.out', 'Test Unentitled Approver', [
  'investor_relations',
  'approver',
]);
/** Investor relations and operations, entitled to no client. */
const IR_OPS = person(26, 'ir.ops', 'Test Unentitled Operations', [
  'investor_relations',
  'operations',
]);
const UNENTITLED = [IR_DEAL, IR_HEAD_OUT, IR_OPS];
const ADDED = [IR, IR_HEAD, IR_TWO, ...UNENTITLED];
const Q2 = '2025-06-30';
const Q1 = '2025-03-31';

/**
 * A one-pager with the payment behind what it says was paid in, and behind the sale of one that
 * was sold: a package says what moved in a quarter only where the payments are on record.
 */
const withPayments = (inv: InvestmentDetail): InvestmentDetail => ({
  ...inv,
  cashFlows: [
    { date: inv.entryDate, flowType: 'flow_type.contribution', amount: inv.invested! },
    ...(inv.exitDate === null
      ? []
      : [{ date: inv.exitDate, flowType: 'flow_type.distribution', amount: inv.nav! }]),
  ],
});

/**
 * The hand-built world of the other preview tests, with six investor relations users added:
 * their sign-ins, the one client (a fifth of the one vehicle every position is in) and the
 * one-pagers they may open, which is every position but the walled one. The book of this world
 * leaves the walled position out: a package is generated only by someone who reads every
 * position of its client (decision 0031 S11), which the generator's world above tests, and this
 * world is about marks that change inside the session.
 */
function handBuilt(): { fixtures: PreviewFixtures; book: PreviewBook } {
  const world = buildWorld();
  const fixtures: PreviewFixtures = {
    ...world.fixtures,
    users: [...world.fixtures.users, ...ADDED],
    bodies: { ...world.fixtures.bodies },
    responses: { ...world.fixtures.responses },
  };
  let n = 0;
  const add = (credential: string, path: string, body: unknown, status = 200): void => {
    const hash = `packages-${++n}`;
    fixtures.bodies[hash] = JSON.stringify(body);
    fixtures.responses[getKey(credential, path)] = {
      status,
      contentType: status === 200 ? 'application/json' : 'application/problem+json',
      body: hash,
    };
  };
  const clients: ClientList = {
    asOf: Q2,
    calcVersion: 'test',
    items: [
      {
        id: IDS.client,
        name: 'Test Client One',
        status: null,
        reportingBases: ['gross'],
        reportingCadence: 'quarterly',
        vehicles: [
          {
            vehicleId: IDS.vehicle,
            vehicleName: 'Test Vehicle I',
            vehicleType: 'vehicle_type.co_invest_fund',
            commitment: '5000.00',
            closingNumber: 1,
            ownershipPct: '0.20000000',
            commitmentDate: '2022-06-30',
            invested: null,
            distributions: null,
            nav: null,
            grossMoic: null,
            positions: 0,
            coverage: null,
          },
        ],
        ownCommitments: [],
        totals: {
          commitment: null,
          invested: null,
          distributions: null,
          nav: null,
          grossMoic: null,
        },
      },
    ],
  };
  for (const user of ADDED) {
    const c = user.externalId;
    add(c, '/api/v1/auth/me', {
      userId: user.userId,
      externalId: c,
      displayName: user.displayName,
      roles: user.roles,
      clientIds: UNENTITLED.includes(user) ? [] : [IDS.client],
      mockIdentity: true,
    });
    add(c, '/api/v1/clients', clients);
    for (const inv of Object.values(world.investments)) {
      const path = `/api/v1/investments/${inv.id}`;
      if (inv.id === IDS.walled) add(c, path, notFoundBody(path), 404);
      else add(c, path, withPayments(inv));
    }
  }
  // The book names the positions; the figures still come from each reader's own recordings.
  const blank = testBook();
  const listed = Object.values(world.investments)
    .filter((inv) => inv.id !== IDS.walled)
    .map((inv) => ({
      id: inv.id,
      investmentNumber: inv.investmentNumber,
      companyName: inv.companyName,
      canonicalName: inv.companyName.toLowerCase(),
      aliases: [],
      dealType: inv.dealType,
      currency: 'USD',
      entryDate: inv.entryDate,
      exitDate: inv.exitDate,
      isActive: inv.isActive,
      sector: null,
      geography: null,
      sponsorId: inv.sponsorId,
      sponsorName: inv.sponsorName,
      sponsorFundId: inv.sponsorFundId,
      vehicleId: inv.vehicleId,
      vehicleName: inv.vehicleName,
    }));
  return { fixtures, book: { ...blank, investments: listed } };
}

function handSession(): Session {
  const world = handBuilt();
  return session(world.fixtures, world.book);
}
const lineOf = (d: ReportPackageDetail, ref: string) =>
  contentOf(d).lines.find((l) => l.ref === ref);
const HAND_TEAM = {
  preparer: IR.externalId,
  approver: USERS.head.externalId,
  releaser: USERS.ops.externalId,
};

describe('reporting packages in the preview: the record as the session leaves it', () => {
  it('reads a mark locked in the session when the package is generated again', async () => {
    const { f } = handSession();
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    let d = await run(f, IR.externalId, draft.id, { command: 'generate' });
    // No Locked mark for the quarter: the March mark of 1,000.00 is carried, with its footnote.
    expect(lineOf(d, 'INV-0001')).toMatchObject({
      beginNav: '1000',
      endNav: '1000',
      endNavPeriodEnd: Q1,
      gainLoss: '0',
    });
    expect(contentOf(d).footnotes).toContainEqual({ ref: 'INV-0001', code: STALE_FOOTNOTE });
    // A fifth of 1,000.00 is the client's.
    expect(contentOf(d).clientLines).toContainEqual({
      clientRef: IDS.client,
      ref: 'INV-0001',
      ownershipPct: '0.20000000',
      nav: '200',
    });
    // The walled position is not in this world's book; the exited one left before the quarter.
    expect(contentOf(d).lines.map((l) => l.ref)).toEqual([
      'INV-0001',
      'INV-LOCK',
      'INV-STATES',
      'INV-TWO',
    ]);
    expect(d.state).toBe('QAFailed');

    // Operations prepare the June mark, the deal team approves it and the approver locks it.
    const mark = valuationRow.parse(
      (
        await send(f, USERS.ops.externalId, 'POST', '/api/v1/valuations', {
          investmentId: IDS.open,
          periodEnd: Q2,
          method: 'valuation_method.sponsor_mark',
          fairValue: '1200.00',
        })
      ).json,
    );
    const step = async (who: string, cmd: string): Promise<void> => {
      const answer = await send(f, who, 'POST', `/api/v1/valuations/${mark.id}/commands`, {
        command: cmd,
      });
      expect(answer.status, `${cmd}: ${answer.text}`).toBe(200);
    };
    await step(USERS.ops.externalId, 'prepare');
    // Not Locked yet: a mark on its way is not a mark a package may read.
    d = await run(f, IR.externalId, draft.id, { command: 'regenerate' });
    expect(lineOf(d, 'INV-0001')).toMatchObject({ endNav: '1000', endNavPeriodEnd: Q1 });
    await step(USERS.deal.externalId, 'dealTeamApprove');
    await step(USERS.head.externalId, 'lock');

    // The package stands as generated until it is generated again.
    expect(
      lineOf(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`)), 'INV-0001'),
    ).toMatchObject({ endNav: '1000' });
    d = await run(f, IR.externalId, draft.id, { command: 'regenerate' });
    // 1,200.00 - 1,000.00 - 0.00 + 0.00 = 200.00, and a fifth of 1,200.00 is 240.00.
    expect(lineOf(d, 'INV-0001')).toMatchObject({
      beginNav: '1000',
      endNav: '1200',
      endNavPeriodEnd: Q2,
      gainLoss: '200',
    });
    expect(contentOf(d).footnotes.map((n) => n.ref)).not.toContain('INV-0001');
    expect(contentOf(d).clientLines.find((c) => c.ref === 'INV-0001')?.nav).toBe('240');
    expect(d.qa.runNo).toBe(3);
  });

  it('fails the tie-out of a position whose start mark was reopened after the release, until it is explained', async () => {
    const { f } = handSession();
    // The March package is released with the position at its Locked mark of 1,000.00.
    const first = await started(f, IR.externalId, IDS.client, Q1);
    const firstReleased = await released(f, HAND_TEAM, first.id);
    expect(lineOf(firstReleased, 'INV-0001')?.endNav).toBe('1000');

    // The approver then reopens that mark: the position has no Locked mark at the quarter start.
    const reopened = await send(
      f,
      USERS.head.externalId,
      'POST',
      `/api/v1/valuations/${IDS.valuation.openPrior}/commands`,
      { command: 'reopen', reason: 'Restated by the sponsor' },
    );
    expect(reopened.status, reopened.text).toBe(200);

    const next = await started(f, IR.externalId, IDS.client, Q2);
    let d = await run(f, IR.externalId, next.id, { command: 'generate' });
    expect(contentOf(d).priorRelease?.endNav['INV-0001']).toBe('1000');
    // Nothing to start from and nothing to carry: the missing value, never zero.
    expect(lineOf(d, 'INV-0001')).toMatchObject({ beginNav: null, endNav: null, gainLoss: null });
    const tie = (x: ReportPackageDetail) =>
      x.findings.find((y) => y.rule === 'QA-TIE-01' && y.entityRef === 'INV-0001');
    expect(tie(d)).toMatchObject({
      passed: false,
      expected: '1000',
      actual: null,
      detail: 'The line shows no begin NAV to tie to the last released package.',
    });

    d = await run(f, IR.externalId, next.id, {
      command: 'regenerate',
      explanations: { 'INV-0001': 'The March mark was reopened after the release' },
    });
    expect(tie(d)).toMatchObject({
      passed: true,
      detail: 'One side of the tie-out is missing and an explanation is recorded.',
    });
    expect(d.tieOutExplanations).toEqual({
      'INV-0001': 'The March mark was reopened after the release',
    });
    // The explanation answers the tie-out only: the line still has no figures, so the gate stays shut.
    expect(failedOf(d).has('QA-RDY-01 INV-0001')).toBe(true);
    expect(d.state).toBe('QAFailed');
  });

  it('refuses the preparer as the reviewer, whatever roles they hold', async () => {
    const { f } = handSession();
    const draft = await started(f, IR_HEAD.externalId, IDS.client, Q2);
    expect((await run(f, IR_HEAD.externalId, draft.id, { command: 'generate' })).state).toBe(
      'QAFailed',
    );
    await run(f, USERS.head.externalId, draft.id, { command: 'overrideQa', reason: 'Agreed' });
    let d = await run(f, IR_HEAD.externalId, draft.id, { command: 'submit' });
    const own = await command(f, IR_HEAD.externalId, draft.id, { command: 'approve' });
    expect(own.status).toBe(422);
    expect(problemOf(own)).toEqual({
      code: 'workflow-precondition',
      detail: 'reporting_package: the package preparer cannot approve it (SEC-5.6)',
    });
    expect(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(d);
    d = await run(f, USERS.head.externalId, draft.id, { command: 'approve' });
    expect(d).toMatchObject({ state: 'Approved', reviewer: { id: USERS.head.userId } });
  });

  const refusalOf = async (
    f: typeof fetch,
    who: PreviewUser,
    id: string,
    body: Record<string, unknown>,
    status: number,
  ): Promise<string | undefined> => {
    const answer = await command(f, who.externalId, id, body);
    expect(answer.status, `${String(body.command)} as ${who.externalId}`).toBe(status);
    return problemOf(answer).detail;
  };
  const overridden = (f: typeof fetch, id: string): Promise<ReportPackageDetail> =>
    run(f, USERS.head.externalId, id, { command: 'overrideQa', reason: 'Agreed' });

  it('refuses the override and the approval of whoever ran a generation of the package, whoever started it (SEC-5.6)', async () => {
    const { f } = handSession();
    // The investor relations user starts it; a second person, also an approver, generates it.
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    let d = await run(f, IR_HEAD.externalId, draft.id, { command: 'generate' });
    expect(d.state).toBe('QAFailed');
    expect(d.changeLog.map((r) => r.by.id)).toEqual([IR_HEAD.userId]);
    // The figures are that person's reading: they do not override the checks that failed on it.
    expect(
      await refusalOf(f, IR_HEAD, draft.id, { command: 'overrideQa', reason: 'Fine' }, 422),
    ).toBe(
      'reporting_package: whoever ran a generation of the package cannot override its failed checks (SEC-5.6)',
    );
    expect(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(d);
    await overridden(f, draft.id);
    await run(f, IR.externalId, draft.id, { command: 'submit' });
    expect(await refusalOf(f, IR_HEAD, draft.id, { command: 'approve' }, 422)).toBe(
      'reporting_package: whoever ran a generation of the package cannot approve it (SEC-5.6)',
    );
    d = await run(f, USERS.head.externalId, draft.id, { command: 'approve' });
    expect(d).toMatchObject({ state: 'Approved', reviewer: { id: USERS.head.userId } });
  });

  it('refuses the override of whoever started the package, though somebody else generated it (SEC-5.6)', async () => {
    const { f } = handSession();
    const draft = await started(f, IR_HEAD.externalId, IDS.client, Q2);
    const d = await run(f, IR_TWO.externalId, draft.id, { command: 'generate' });
    expect(d.state).toBe('QAFailed');
    expect(
      await refusalOf(f, IR_HEAD, draft.id, { command: 'overrideQa', reason: 'Fine' }, 422),
    ).toBe('reporting_package: the package preparer cannot override its failed checks (SEC-5.6)');
    expect(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(d);
    expect((await overridden(f, draft.id)).state).toBe('QAPassed');
  });

  it('keeps who submitted a package, and refuses that person its approval (SEC-5.6)', async () => {
    const { f, state } = handSession();
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    await run(f, IR.externalId, draft.id, { command: 'generate' });
    await overridden(f, draft.id);
    // A third person, entitled to the client and also an approver, submits it for review.
    let d = await run(f, IR_HEAD.externalId, draft.id, { command: 'submit' });
    expect(d.state).toBe('InReview');
    expect(state.reportPackages.get(draft.id)?.submittedBy).toBe(IR_HEAD.userId);
    // The session keeps it for the machine; an answer is the detail of the contract and nothing more.
    const answer = await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`);
    expect(Object.keys(answer.json as object).sort()).toEqual(
      Object.keys(reportPackageDetail.shape).sort(),
    );
    expect(await refusalOf(f, IR_HEAD, draft.id, { command: 'approve' }, 422)).toBe(
      'reporting_package: whoever submitted the package for review cannot approve it (SEC-5.6)',
    );
    expect(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(d);
    d = await run(f, USERS.head.externalId, draft.id, { command: 'approve' });
    expect(d.state).toBe('Approved');
  });

  it('holds the steps of investor relations to the clients they are entitled to, whatever second role they hold (SEC-5.2)', async () => {
    const { f } = handSession();
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    // Each reads the package through the second role, and is entitled to no client: the steps
    // the table gives to investor relations are not theirs to take for this client.
    for (const who of UNENTITLED) {
      expect(detailOf(await send(f, who.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(draft);
      expect(await refusalOf(f, who, draft.id, { command: 'generate' }, 404)).toBe(
        'Reporting package not found',
      );
    }
    expect(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(draft);
    let d = await run(f, IR.externalId, draft.id, { command: 'generate' });
    expect(d.state).toBe('QAFailed');
    await refusalOf(f, IR_OPS, draft.id, { command: 'regenerate' }, 404);
    // An approver overrides for every client: that step is the approver's, not investor relations'.
    d = await run(f, IR_HEAD_OUT.externalId, draft.id, { command: 'overrideQa', reason: 'Agreed' });
    expect(d.state).toBe('QAPassed');
    for (const who of [IR_HEAD_OUT, IR_OPS])
      await refusalOf(f, who, draft.id, { command: 'submit' }, 404);
    await run(f, IR.externalId, draft.id, { command: 'submit' });
    d = await run(f, IR_HEAD_OUT.externalId, draft.id, { command: 'approve' });
    expect(d).toMatchObject({ state: 'Approved', reviewer: { id: IR_HEAD_OUT.userId } });
    // Release is investor relations' for their clients and operations' for every client.
    await refusalOf(f, IR_HEAD_OUT, draft.id, { command: 'release' }, 404);
    d = await run(f, IR_OPS.externalId, draft.id, { command: 'release' });
    expect(d).toMatchObject({ state: 'Released', releasedBy: { id: IR_OPS.userId } });
  });

  it('holds investor relations to their own clients, even one who reads every client through another role', async () => {
    const { f } = handSession();
    // Not entitled: the client is not theirs to prepare for.
    const refused = await create(f, IR_DEAL.externalId, {
      clientId: IDS.client,
      periodEnd: Q2,
      basis: 'gross',
      label: 'preliminary',
    });
    expect(refused.status).toBe(404);
    expect(problemOf(refused).detail).toBe('Client not found');
    // They read the package through the role that reads every client, and cannot move it.
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    expect(detailOf(await send(f, IR_DEAL.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(
      draft,
    );
    expect((await command(f, IR_DEAL.externalId, draft.id, { command: 'generate' })).status).toBe(
      404,
    );
    expect(detailOf(await send(f, IR.externalId, 'GET', `${BASE}/${draft.id}`))).toEqual(draft);
  });
});

/* ---- The file of an approval (decision 0031, D10, D11, D13) ---- */

const FILE_NOT_FOUND = 'Report file not found';
const WORKBOOK = 'client_quarterly_workbook';
const DOCUMENT = 'vehicle_quarterly_document';
const DECK = 'client_summary_deck';
const filePath = (id: string, code = WORKBOOK): string => `${BASE}/${id}/files/${code}`;
/** The document of one vehicle, by the vehicle's place in the query. */
const documentPath = (id: string, vehicle: string): string =>
  `${filePath(id, DOCUMENT)}?vehicle=${encodeURIComponent(vehicle)}`;
/** The renderer as the API makes it at start: the size limit and the placeholder of config. */
const renderAsTheApi = packageFilesRenderer({
  maxBytes: parseFileMaxBytes(definitions.reporting.fileMaxBytes),
  missing: brand.missingValue,
  brand: parseBrandColors(brand.colors),
});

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

/** Generates and takes a package to In review, an approver overriding a failed gate on the way. */
async function inReview(f: typeof fetch, id: string): Promise<ReportPackageDetail> {
  const d = await run(f, 'ir.one', id, { command: 'generate' });
  if (d.state === 'QAFailed')
    await run(f, 'head.one', id, { command: 'overrideQa', reason: 'Reviewed with operations' });
  return run(f, 'ir.one', id, { command: 'submit' });
}

const downloadsOf = (state: PreviewState, id: string): PreviewState['audit'] =>
  state.audit.filter((e) => e.action === 'report_package.file_download' && e.entityId === id);

describe('reporting packages in the preview: the file of an approval', () => {
  it('keeps at the approval the same bytes the API keeps for the same content, template and lock, and serves them with the headers of the API', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    const before = await inReview(f, draft.id);
    // Nothing is made before the approval, and nothing says a package can have no file.
    expect(before).toMatchObject({ state: 'InReview', files: [], fileRefusal: null });
    const early = await send(f, 'ir.one', 'GET', filePath(draft.id));
    expect(early.status).toBe(404);
    expect(problemOf(early)).toEqual({ code: 'not-found', detail: FILE_NOT_FOUND });

    const d = await run(f, 'head.one', draft.id, { command: 'approve' });
    // What the API renders for this approval: the shared renderer, the templates and the lock.
    const rendered = renderAsTheApi(
      contentOf(d),
      previewReportTemplates(),
      fileLockOf({
        version: d.version,
        contentHash: d.contentHash ?? '',
        approvedAt: d.approvedAt ?? '',
        zone: zoneHere(),
      }),
    );
    if ('refused' in rendered) throw new Error(`no file: ${rendered.refused}`);
    const titleOf = (code: string): string | undefined =>
      previewReportTemplates().templates.find((t) => t.code === code)?.title;
    // The workbook, then a document for each vehicle of the content, by its place, then the deck.
    const made = contentOf(d);
    if (made.names === undefined) throw new Error('the content names no vehicle');
    const vehicles = contentVehicles({ lines: made.lines, names: made.names });
    expect(vehicles.length).toBeGreaterThan(0);
    expect(rendered.map((file) => [file.code, file.vehicleRef])).toEqual([
      [WORKBOOK, null],
      ...vehicles.map((v) => [DOCUMENT, v.ref]),
      [DECK, null],
    ]);
    // The package lists its files by code, then by the vehicle's place.
    const listed = [...rendered].sort((a, b) =>
      a.code === b.code ? Number(a.vehicleRef) - Number(b.vehicleRef) : a.code < b.code ? -1 : 1,
    );
    expect(d.files).toEqual(
      await Promise.all(
        listed.map(async (file) => ({
          code: file.code,
          templateVersion: file.templateVersion,
          format: file.format,
          vehicleRef: file.vehicleRef,
          title: titleOf(file.code),
          fileName: file.fileName,
          mediaType: file.mediaType,
          bytes: file.bytes.length,
          sha256: await sha256Hex(file.bytes),
        })),
      ),
    );
    expect(d.fileRefusal).toBeNull();
    const [workbook] = rendered;
    const documents = rendered.filter((file) => file.code === DOCUMENT);
    const deck = rendered.find((file) => file.code === DECK);
    if (workbook === undefined || deck === undefined) throw new Error('no workbook or no deck');
    expect(workbook.fileName).toMatch(/^\d{4}-q[1-4]-gross-v1\.xlsx$/);
    for (const file of rendered)
      expect(file.bytes.length).toBeLessThanOrEqual(definitions.reporting.fileMaxBytes);

    // The document of each vehicle answers by the vehicle's place, with its own bytes.
    for (const document of documents) {
      expect(document.fileName).toMatch(/^\d{4}-q[1-4]-gross-v1-vehicle-[1-9]\d*\.docx$/);
      const read = await fileOf(f, 'ops.one', documentPath(draft.id, document.vehicleRef ?? ''));
      expect(read.status).toBe(200);
      expect(read.headers.get('content-type')).toBe(DOCUMENT_MEDIA_TYPE);
      expect(read.headers.get('content-disposition')).toBe(
        `attachment; filename="${document.fileName}"`,
      );
      expect(read.bytes).toEqual(document.bytes);
    }

    // The deck answers by its code alone, with its own bytes and its media type.
    const slides = await fileOf(f, 'ops.one', filePath(draft.id, DECK));
    expect(slides.status).toBe(200);
    expect(slides.headers.get('content-type')).toBe(DECK_MEDIA_TYPE);
    expect(slides.headers.get('content-disposition')).toBe(
      `attachment; filename="${deck.fileName}"`,
    );
    expect(deck.fileName).toMatch(/^\d{4}-q[1-4]-gross-v1\.pptx$/);
    expect(slides.bytes).toEqual(deck.bytes);

    const got = await fileOf(f, 'audit.one', filePath(draft.id));
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe(WORKBOOK_MEDIA_TYPE);
    expect(got.headers.get('content-disposition')).toBe(
      `attachment; filename="${workbook.fileName}"`,
    );
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect(got.headers.get('content-length')).toBe(String(workbook.bytes.length));
    expect(got.headers.get('x-pb-simulated')).toBe('true');
    expect(got.bytes).toEqual(workbook.bytes);

    // A Released package serves the files of its approval, and lists them unchanged.
    const out = await run(f, 'ops.one', draft.id, { command: 'release' });
    expect(out.files).toEqual(d.files);
    expect((await fileOf(f, 'ir.one', filePath(draft.id))).bytes).toEqual(workbook.bytes);

    // Each download is one event that names the file and holds nothing of it (SEC-11.4): a
    // document's names its vehicle by its place, the workbook's names none.
    const downloads = downloadsOf(state, draft.id);
    expect(downloads.map((e) => e.actorExternalId)).toEqual([
      ...documents.map(() => 'ops.one'),
      'ops.one',
      'audit.one',
      'ir.one',
    ]);
    expect(downloads[documents.length]?.details).toEqual({
      code: DECK,
      format: 'pptx',
      sha256: await sha256Hex(deck.bytes),
      bytes: deck.bytes.length,
    });
    expect(downloads[0]).toMatchObject({
      entity: 'report_package',
      reason: null,
      from: null,
      to: null,
    });
    expect(downloads[0]?.details).toEqual({
      code: DOCUMENT,
      format: 'docx',
      sha256: d.files.find((file) => file.code === DOCUMENT)?.sha256,
      bytes: documents[0]?.bytes.length,
      vehicleRef: '1',
    });
    expect(downloads.at(-1)?.details).toEqual({
      code: WORKBOOK,
      format: 'xlsx',
      sha256: d.files[0]?.sha256,
      bytes: workbook.bytes.length,
    });
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it('answers 404 for a file the reader does not read or the package does not have, and writes no event for it', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    await inReview(f, draft.id);
    await run(f, 'head.one', draft.id, { command: 'approve' });
    // Investor relations of another client, a code the package has no file of, no such package;
    // a document with no vehicle, the workbook with one, and a vehicle the content does not have.
    for (const [who, path] of [
      ['ir.two', filePath(draft.id)],
      ['ir.two', documentPath(draft.id, '1')],
      ['ir.one', filePath(draft.id, 'client_quarterly_deck')],
      ['ir.one', filePath(NO_SUCH_ID)],
      ['ir.one', filePath(draft.id, DOCUMENT)],
      ['ir.one', `${filePath(draft.id)}?vehicle=1`],
      ['ir.one', documentPath(draft.id, '99')],
      ['ir.one', documentPath(NO_SUCH_ID, '1')],
    ] as const) {
      const refused = await send(f, who, 'GET', path);
      expect(refused.status, `${who} ${path}`).toBe(404);
      expect(problemOf(refused)).toEqual({ code: 'not-found', detail: FILE_NOT_FOUND });
    }
    // A vehicle named in any way but its place is a query the route refuses, as the API does.
    for (const vehicle of ['0', '01', 'Harbor Fund', '']) {
      const refused = await send(f, 'ir.one', 'GET', documentPath(draft.id, vehicle));
      expect(refused.status, vehicle).toBe(400);
      expect(problemOf(refused)).toEqual({ code: 'validation', detail: 'Invalid query' });
    }
    // The roles that read no package never reach the route.
    for (const who of ['viewer.one', 'admin.one']) {
      expect((await send(f, who, 'GET', filePath(draft.id))).status, who).toBe(403);
      expect((await send(f, who, 'GET', documentPath(draft.id, '1'))).status, who).toBe(403);
    }
    expect(downloadsOf(state, draft.id)).toEqual([]);
  });

  it('reads an approved package that kept no file even when a render of it now fails, and tells no reason', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    await inReview(f, draft.id);
    await run(f, 'head.one', draft.id, { command: 'approve' });
    // As if the approval kept none and a later template could not hold a name it stores.
    const sim = state.reportPackages.get(draft.id)!;
    const [ref, names] = Object.entries(sim.content!.names!.lines)[0]!;
    sim.content!.names!.lines[ref] = { ...names, company: 'Saltmarsh\tLogistics' };
    sim.files = [];
    const read = await send(f, 'head.one', 'GET', `${BASE}/${draft.id}`);
    expect(read.status).toBe(200);
    expect(detailOf(read)).toMatchObject({ state: 'Approved', files: [], fileRefusal: null });
  });

  it('keeps no file for a net package and says why, before the approval and after it', async () => {
    const { f } = session();
    const draft = await started(f, 'ir.one', clientB, prior, { basis: 'net' });
    const before = await inReview(f, draft.id);
    expect(before).toMatchObject({ files: [], fileRefusal: 'net_basis' });
    const d = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(d).toMatchObject({ state: 'Approved', files: [], fileRefusal: 'net_basis' });
    expect((await send(f, 'ir.one', 'GET', filePath(draft.id))).status).toBe(404);
  });

  it('answers a 422 naming the cell, and never its value, for a figure the workbook cannot hold, and leaves the package In review', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    await inReview(f, draft.id);
    const sim = state.reportPackages.get(draft.id);
    const line = sim?.content?.clientLines[0];
    if (sim === undefined || line === undefined) throw new Error('no client line to change');
    // The share to the cent, as the snapshot writes it (decision 0031, D16).
    for (const c of sim.content?.clientLines ?? []) expect(c.nav).toMatch(/^-?\d+(\.\d{1,2})?$/);
    const stored = line.nav;
    // More digits than a spreadsheet keeps exactly, put into the stored content.
    line.nav = '4115226.2621810703';
    const refused = await command(f, 'head.one', draft.id, { command: 'approve' });
    expect(refused.status).toBe(422);
    const problem = problemOf(refused);
    expect(problem.code).toBe('report-file-not-writable');
    expect(problem.detail).toMatch(/cell D2 on sheet Client share /);
    expect(problem.detail).not.toMatch(/4115226/);
    expect(sim).toMatchObject({ state: 'InReview', contentHash: null, files: [] });
    line.nav = stored;
    const d = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(d.files[0]?.code).toBe(WORKBOOK);
  });

  it('answers a 422 naming the position, and never the text, for a name a document cannot keep, and keeps no file at all', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    await inReview(f, draft.id);
    const sim = state.reportPackages.get(draft.id);
    const ref = sim?.content?.lines[0]?.ref ?? '';
    const names = sim?.content?.names?.lines[ref];
    if (sim === undefined || names === undefined) throw new Error('no line to change');
    const stored = names.company;
    for (const broken of [`${stored}\tLtd`, `${stored}\nLtd`]) {
      // A tab or a line break inside a name: a workbook keeps it, a document does not.
      names.company = broken;
      const refused = await command(f, 'head.one', draft.id, { command: 'approve' });
      expect(refused.status).toBe(422);
      const problem = problemOf(refused);
      expect(problem.code).toBe('report-file-not-writable');
      expect(problem.detail).toBe(
        `The document cannot be made: the row of ${ref} in the section Positions (row 1 of its table, column 2) holds text a document cannot keep as it is stored.`,
      );
      expect(problem.detail).not.toContain(stored);
      // The workbook, which keeps such text, is not kept either.
      expect(sim).toMatchObject({ state: 'InReview', contentHash: null, files: [] });
    }
    names.company = stored;
    const d = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(d.files.map((file) => file.format)).toContain('docx');
  });

  it('hides a package that holds a position behind a wall, and its file, from an entitled reader outside the wall', async () => {
    const { f, state } = session();
    const draft = await started(f, WALL_MEMBER, clientC, period);
    const made = await run(f, WALL_MEMBER, draft.id, { command: 'generate' });
    const sim = state.reportPackages.get(draft.id);
    if (sim === undefined || sim.content === null) throw new Error('no generated package');
    // Its preparer is on the wall, so the package holds the walled position (decision 0031 S11).
    expect(contentOf(made).lines.map((l) => l.ref)).toContain(WALLED);
    // Outside the wall the package is not there at all, whatever the client entitlement says.
    for (const who of [OUTSIDER, 'ops.one', 'audit.one']) {
      const refused = await send(f, who, 'GET', `${BASE}/${draft.id}`);
      expect(refused.status, who).toBe(404);
      expect(problemOf(refused).detail).toBe('Reporting package not found');
      expect(reportPackageList.parse((await send(f, who, 'GET', BASE)).json).items).toEqual([]);
      expect((await send(f, who, 'GET', filePath(draft.id))).status, who).toBe(404);
    }
    // Nor does anyone outside the wall move it.
    for (const who of [OUTSIDER, 'ops.one'])
      expect((await command(f, who, draft.id, { command: 'regenerate' })).status, who).toBe(404);
    // A wall member who reads the client reads it.
    const read = detailOf(await send(f, 'head.one', 'GET', `${BASE}/${draft.id}`));
    expect(contentOf(read).lines.map((l) => l.ref)).toContain(WALLED);
    expect(
      reportPackageList.parse((await send(f, 'head.one', 'GET', BASE)).json).items,
    ).toHaveLength(1);

    // The walled position as a key of the prior release only, no longer a line: still hidden.
    // The content is the package as the outsider reads the book, which holds no line of it.
    const outside = contentFromDataset(OUTSIDER, {
      clientRef: clientC,
      periodEnd: period,
      label: 'preliminary',
      basis: 'gross',
    });
    expect(JSON.stringify(outside)).not.toContain(WALLED);
    sim.content = reportPackageContent.parse({
      ...outside,
      priorRelease: { endNav: { [WALLED]: '1' }, explanations: {} },
    });
    expect((await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`)).status).toBe(404);
    expect((await send(f, 'head.one', 'GET', `${BASE}/${draft.id}`)).status).toBe(200);
  });

  it('keeps a package inside the wall while its change log names an override on a walled position its lines no longer hold, as the API does (migration 0044)', async () => {
    const { f, state } = session();
    const draft = await started(f, WALL_MEMBER, clientC, period);
    let made = await run(f, WALL_MEMBER, draft.id, { command: 'generate' });
    // An override is set while the package is Draft or QA failed.
    if (made.state === 'QAPassed')
      made = await run(f, WALL_MEMBER, draft.id, { command: 'sendBack', reason: 'To set one' });
    const line = contentOf(made).lines.find((l) => l.ref === WALLED);
    if (line === undefined) throw new Error('the package holds the walled position');
    const element = `realization:${WALLED}`;
    const at = `${BASE}/${draft.id}/overrides/${element}`;
    const set = await send(f, WALL_MEMBER, 'PUT', at, {
      value: line.realization?.value === 'full' ? 'partial' : 'full',
      reason: 'The sponsor signed the sale of the company',
    });
    expect(set.status).toBe(200);
    const sim = state.reportPackages.get(draft.id);
    if (sim === undefined) throw new Error('no package in the session');
    expect(sim.changeLog.flatMap((e) => ('elementId' in e ? [e.elementId] : []))).toEqual([
      element,
    ]);

    // A later generation that no longer holds the position: the content is the package as a
    // reader outside the wall reads the book, which names the walled position nowhere. The
    // preview has no route that records an exit, so the content is put in place here.
    const outside = contentFromDataset(OUTSIDER, {
      clientRef: clientC,
      periodEnd: period,
      label: 'preliminary',
      basis: 'gross',
    });
    expect(JSON.stringify(outside)).not.toContain(WALLED);
    sim.content = reportPackageContent.parse(outside);

    // The change log still names the position, so the package stays inside its wall.
    for (const who of [OUTSIDER, 'ops.one', 'audit.one']) {
      const refused = await send(f, who, 'GET', `${BASE}/${draft.id}`);
      expect(refused.status, who).toBe(404);
      expect(problemOf(refused).detail).toBe('Reporting package not found');
      expect(reportPackageList.parse((await send(f, who, 'GET', BASE)).json).items).toEqual([]);
    }
    expect((await command(f, OUTSIDER, draft.id, { command: 'regenerate' })).status).toBe(404);
    expect(
      (await send(f, OUTSIDER, 'DELETE', at, { reason: 'The buyer walked away' })).status,
    ).toBe(404);
    // A member of the wall reads it, with the override.
    const read = detailOf(await send(f, WALL_MEMBER, 'GET', `${BASE}/${draft.id}`));
    expect(read.overrides.map((o) => o.elementId)).toEqual([element]);
    expect((await send(f, 'head.one', 'GET', `${BASE}/${draft.id}`)).status).toBe(200);

    // A withdrawal does not open it: its entry names the position too.
    const withdrawn = await send(f, WALL_MEMBER, 'DELETE', at, { reason: 'The buyer walked away' });
    expect(withdrawn.status).toBe(200);
    expect((await send(f, OUTSIDER, 'GET', `${BASE}/${draft.id}`)).status).toBe(404);

    // It fails closed: an element that names no position on record hides the package from
    // everyone who is not the system, a member of the wall included.
    sim.changeLog = sim.changeLog.map((e) =>
      'elementId' in e ? { ...e, elementId: 'realization:INV-9999' } : e,
    );
    expect((await send(f, WALL_MEMBER, 'GET', `${BASE}/${draft.id}`)).status).toBe(404);
    // And with no override in the log, the lines alone decide: every reader of the client reads it.
    sim.changeLog = sim.changeLog.filter((e) => !('elementId' in e));
    for (const who of [OUTSIDER, 'ops.one', WALL_MEMBER])
      expect((await send(f, who, 'GET', `${BASE}/${draft.id}`)).status, who).toBe(200);
  });
});

/* ---- A package sent back (decision 0031, D18; docs/18 section 5) ---- */

const REASON = 'A position is missing its sponsor note';
const sendBack = (f: typeof fetch, who: string, id: string, reason = REASON): Promise<Answer> =>
  command(f, who, id, { command: 'sendBack', reason });
/** Generates a package and has an approver override a failed gate, so it rests at QA passed. */
async function atQaPassed(f: typeof fetch, id: string): Promise<ReportPackageDetail> {
  const d = await run(f, 'ir.one', id, { command: 'generate' });
  return d.state === 'QAFailed'
    ? run(f, 'head.one', id, { command: 'overrideQa', reason: 'Reviewed with operations' })
    : d;
}
const named = (externalId: string): { id: string; name: string } => {
  const user = userOf(externalId);
  return { id: user.id, name: user.displayName };
};
const sendBacksOf = (state: PreviewState, id: string): PreviewState['audit'] =>
  state.audit.filter((e) => e.action === 'report_package.send_back' && e.entityId === id);
/** The route of a kept file: the workbook of the package, or the document of one vehicle. */
const pathOf = (id: string, file: ReportPackageDetail['files'][number]): string =>
  file.vehicleRef === null ? filePath(id, file.code) : documentPath(id, file.vehicleRef);

describe('reporting packages in the preview: the distribution log (decision 0031 D27)', () => {
  const RECIPIENT = 'Avery Lindqvist';
  const record = (
    f: typeof fetch,
    who: string,
    id: string,
    body: Record<string, unknown>,
    extra: Record<string, string> = {},
  ): Promise<Answer> => send(f, who, 'POST', `${BASE}/${id}/distributions`, body, extra);
  const recordedOf = (answer: Answer): ReportPackageDistribution => {
    expect(answer.status, answer.text).toBe(201);
    expect(answer.headers.get('x-pb-simulated')).toBe('true');
    return reportPackageDistribution.parse(answer.json);
  };
  const read = async (f: typeof fetch, who: string, id: string): Promise<ReportPackageDetail> =>
    detailOf(await send(f, who, 'GET', `${BASE}/${id}`));

  it('records the served file of a Released package as the API does, lists it to whoever reads the package and audits ids alone', async () => {
    const { f, state } = session();
    const done = await released(f, TEAM, (await started(f, 'ir.one', clientA, prior)).id);
    expect(done.distributions).toEqual([]);
    const today = dayIn(done.releasedAt ?? '', UTC);
    const workbook = done.files.find((x) => x.vehicleRef === null)!;
    const first = recordedOf(
      await record(f, 'ir.one', done.id, {
        code: workbook.code,
        recipient: ` ${RECIPIENT}  `,
        sentOn: today,
      }),
    );
    expect(first).toEqual({
      id: first.id,
      code: workbook.code,
      vehicleRef: null,
      format: workbook.format,
      fileName: workbook.fileName,
      version: done.version,
      sha256: workbook.sha256,
      recipient: RECIPIENT,
      sentOn: today,
      note: null,
      recordedBy: named('ir.one'),
      recordedAt: first.recordedAt,
    });
    const document = done.files.find((x) => x.vehicleRef === '1')!;
    const second = recordedOf(
      await record(f, 'ops.one', done.id, {
        code: document.code,
        vehicle: '1',
        recipient: 'Rowan Castellanos',
        sentOn: today,
        note: 'Sent by courier.',
      }),
    );
    expect(second).toMatchObject({ sha256: document.sha256, recordedBy: named('ops.one') });
    for (const who of ['ir.one', 'ops.one', 'head.one', 'audit.one'])
      expect((await read(f, who, done.id)).distributions, who).toEqual([first, second]);
    // Which package, which file and which record: never the recipient (decision 5).
    const events = state.audit.filter((e) => e.action === 'distribution.record');
    expect(events.map((e) => [e.entityId, e.details])).toEqual([
      [first.id, { packageId: done.id, code: workbook.code }],
      [second.id, { packageId: done.id, code: document.code, vehicleRef: '1' }],
    ]);
    expect(JSON.stringify(state.audit)).not.toContain(RECIPIENT);
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it('refuses in the API words: 404 for a package the caller may not record for, 422 for a package not Released, a file not served and a day out of range', async () => {
    const { f } = session();
    const draft = await started(f, 'ir.one', clientA, period);
    const done = await released(f, TEAM, (await started(f, 'ir.one', clientA, prior)).id);
    const today = dayIn(done.releasedAt ?? '', UTC);
    const body = { code: done.files[0]!.code, recipient: RECIPIENT, sentOn: today };
    const refused = async (who: string, id: string, over: Record<string, unknown>) => {
      const answer = await record(f, who, id, { ...body, ...over });
      expect(answer.status, answer.text).toBe(422);
      return problemOf(answer).detail;
    };
    expect(await refused('ir.one', draft.id, {})).toBe(
      'A distribution is recorded only for a Released package, and this package is not released yet.',
    );
    for (const over of [{ code: 'no_such_template' }, { vehicle: '99' }])
      expect(await refused('ir.one', done.id, over), JSON.stringify(over)).toBe(
        'The package serves no such file: record one of the files the package lists.',
      );
    expect(await refused('ir.one', done.id, { sentOn: addDays(today, 1) })).toBe(
      `${dateWords(addDays(today, 1))} is after today, ${dateWords(today)}: record a distribution once the file has been sent.`,
    );
    expect(await refused('ops.one', done.id, { sentOn: addDays(today, -1) })).toBe(
      `${dateWords(addDays(today, -1))} is before the package was released on ${dateWords(today)}: a file is not sent before its package is released.`,
    );
    for (const id of [done.id, NO_SUCH_ID])
      expect(problemOf(await record(f, 'ir.two', id, body))).toEqual({
        code: 'not-found',
        detail: 'Reporting package not found',
      });
    for (const who of ['deal.one', 'head.one', 'audit.one'])
      expect((await record(f, who, done.id, body)).status, who).toBe(403);
    expect((await record(f, 'ir.one', done.id, { ...body, recipient: ' ' })).status).toBe(400);
    expect((await read(f, 'ir.one', done.id)).distributions).toEqual([]);
  });

  it('goes by the day of the visitor, the evening of the approval and the release as well', async () => {
    const back = computerIn('America/Chicago');
    vi.resetModules();
    try {
      const { createPreviewFetch: there } = await import('../shim.js');
      // Eight in the evening of June 30 in Chicago, and July 1 in UTC.
      const evening = { now: () => '2025-07-01T01:00:00.000Z' };
      const { f } = session(generated, book, false, evening, there);
      const done = await released(f, TEAM, (await started(f, 'ir.one', clientA, prior)).id);
      expect(done.releasedOn).toBe('2025-06-30');
      const kept = await fileOf(f, 'ir.one', filePath(done.id));
      const { sheets } = await readWorkbook(kept.bytes, { inflateRaw: browserInflateRaw });
      expect(sheets[0]!.rows).toContainEqual(['Approved on', 'Jun 30, 2025']);
      const sent = (sentOn: string): Promise<Answer> =>
        record(f, 'ir.one', done.id, { code: done.files[0]!.code, recipient: RECIPIENT, sentOn });
      expect(problemOf(await sent('2025-06-29')).detail).toBe(
        'Jun 29, 2025 is before the package was released on Jun 30, 2025: a file is not sent before its package is released.',
      );
      expect(problemOf(await sent('2025-07-01')).detail).toBe(
        'Jul 1, 2025 is after today, Jun 30, 2025: record a distribution once the file has been sent.',
      );
      expect(recordedOf(await sent('2025-06-30')).sentOn).toBe('2025-06-30');
    } finally {
      back();
      vi.resetModules();
    }
  });

  it('records once per key, as the API does', async () => {
    const { f } = session();
    const done = await released(f, TEAM, (await started(f, 'ir.one', clientA, prior)).id);
    const body = {
      code: done.files[0]!.code,
      recipient: RECIPIENT,
      sentOn: dayIn(done.releasedAt ?? '', UTC),
    };
    const key = { 'idempotency-key': 'distribution-0001' };
    const first = await record(f, 'ops.one', done.id, body, key);
    const again = await record(f, 'ops.one', done.id, body, key);
    expect(again.headers.get('idempotency-replayed')).toBe('true');
    expect(again.json).toEqual(recordedOf(first));
    expect((await read(f, 'ops.one', done.id)).distributions).toHaveLength(1);
  });
});

describe('reporting packages in the preview: a package sent back (decision 0031, D18)', () => {
  it('takes the journey: passed, found wrong, sent back, generated again, approved, with the reason on the page and in the audit trail', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    const passed = await atQaPassed(f, draft.id);
    expect(passed.state).toBe('QAPassed');
    // Investor relations of another client do not find it: nothing tells them it is there.
    const outside = await sendBack(f, 'ir.two', draft.id);
    expect(outside.status).toBe(404);
    expect(problemOf(outside)).toEqual({
      code: 'not-found',
      detail: 'Reporting package not found',
    });

    // The preparer finds it wrong and sends it back, as the API does.
    const back = detailOf(await sendBack(f, 'ir.one', draft.id));
    expect(back).toMatchObject({
      state: 'Draft',
      reviewer: null,
      approvedAt: null,
      contentHash: null,
      files: [],
      rowVersion: passed.rowVersion + 1,
    });
    expect(back.sendBacks).toEqual([
      { at: expect.any(String), by: named('ir.one'), from: 'QAPassed', reason: REASON },
    ]);
    // The content stays: Draft is where a person generates from.
    expect(back.content).toEqual(passed.content);
    expect(state.reportPackages.get(draft.id)?.submittedBy).toBeNull();
    expect(sendBacksOf(state, draft.id)).toMatchObject([
      { actorExternalId: 'ir.one', reason: REASON, from: 'QAPassed', to: 'Draft' },
    ]);
    // Every reader of the package reads the reason on its page.
    for (const who of ['head.one', 'ops.one'])
      expect(
        detailOf(await send(f, who, 'GET', `${BASE}/${draft.id}`)).sendBacks.map((s) => s.reason),
        who,
      ).toEqual([REASON]);

    // Generated again, reviewed and approved: the package keeps its send back.
    const again = await atQaPassed(f, draft.id);
    expect(again.changeLog.map((r) => r.by.id)).toEqual([named('ir.one').id, named('ir.one').id]);
    await run(f, 'ir.one', draft.id, { command: 'submit' });
    const approved = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(approved).toMatchObject({ state: 'Approved', reviewer: named('head.one') });
    expect(approved.sendBacks).toEqual(back.sendBacks);
    expect(approved.files.length).toBeGreaterThan(0);
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it('lists and serves no file of an approval sent back, and keeps files of its own at a new approval, also of the same content', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    await inReview(f, draft.id);
    const first = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(first.files.length).toBeGreaterThan(0);
    for (const file of first.files)
      expect((await fileOf(f, 'ir.one', pathOf(draft.id, file))).status).toBe(200);

    // An approver finds the approved package wrong and sends it back.
    const back = detailOf(
      await sendBack(f, 'head.one', draft.id, 'The fee line of one vehicle is wrong'),
    );
    expect(back).toMatchObject({
      state: 'Draft',
      files: [],
      contentHash: null,
      approvedAt: null,
      reviewer: null,
    });
    expect(back.sendBacks.map((s) => [s.from, s.by.id])).toEqual([
      ['Approved', named('head.one').id],
    ]);
    // Its files are listed and served to no one; the session keeps them as records only.
    for (const who of ['ir.one', 'head.one', 'ops.one'])
      for (const file of first.files) {
        const refused = await send(f, who, 'GET', pathOf(draft.id, file));
        expect(refused.status, `${who} ${file.code}`).toBe(404);
        expect(problemOf(refused)).toEqual({ code: 'not-found', detail: FILE_NOT_FOUND });
      }
    expect(state.reportPackages.get(draft.id)?.records.map((r) => r.sha256)).toEqual(
      first.files.map((file) => file.sha256),
    );

    // Generated again from the same book: the same content, a new approval, files of its own.
    await inReview(f, draft.id);
    const again = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(again.contentHash).toBe(first.contentHash);
    expect(again.approvedAt).not.toBe(first.approvedAt);
    expect(again.files.map((file) => [file.code, file.vehicleRef])).toEqual(
      first.files.map((file) => [file.code, file.vehicleRef]),
    );
    for (const file of again.files) {
      const served = await fileOf(f, 'ir.one', pathOf(draft.id, file));
      expect(served.status).toBe(200);
      expect(await sha256Hex(served.bytes)).toBe(file.sha256);
    }
    const sim = state.reportPackages.get(draft.id);
    if (sim === undefined) throw new Error('no package');
    expect(sim.records).toHaveLength(first.files.length);
    expect(sim.files).toHaveLength(first.files.length);
    expect(sim.files.some((file) => sim.records.includes(file))).toBe(false);
  });

  it('refuses a send back in the words of the API: 403 to a role the row does not name, 400 without a reason, 409 from Draft, QA failed or Released; nothing moves', async () => {
    const { f, state } = session();
    // At QA passed: investor relations entitled to the client, or an approver.
    const reviewed = await started(f, 'ir.one', clientB, period);
    expect((await atQaPassed(f, reviewed.id)).state).toBe('QAPassed');
    const atPassed = await sendBack(f, 'ops.one', reviewed.id);
    expect(atPassed.status).toBe(403);
    expect(problemOf(atPassed)).toEqual({
      code: 'forbidden',
      detail:
        'reporting_package: sendBack from QAPassed requires one of: investor_relations, approver',
    });
    // In review and Approved: an approver only.
    await run(f, 'ir.one', reviewed.id, { command: 'submit' });
    const approvedOne = await started(f, 'ir.one', clientB, prior);
    await inReview(f, approvedOne.id);
    await run(f, 'head.one', approvedOne.id, { command: 'approve' });
    for (const [id, from] of [
      [reviewed.id, 'InReview'],
      [approvedOne.id, 'Approved'],
    ] as const)
      for (const who of ['ir.one', 'ops.one']) {
        const refused = await sendBack(f, who, id);
        expect(refused.status, `${who} from ${from}`).toBe(403);
        expect(problemOf(refused)).toEqual({
          code: 'forbidden',
          detail: `reporting_package: sendBack from ${from} requires one of: approver`,
        });
      }

    // No reason, or a blank or short one: refused at the boundary, before the machine.
    const draft = await started(f, 'ir.one', clientA, prior, { basis: 'net' });
    for (const body of [
      { command: 'sendBack' },
      { command: 'sendBack', reason: '    ' },
      { command: 'sendBack', reason: ' ok ' },
    ]) {
      const refused = await command(f, 'head.one', draft.id, body);
      expect(refused.status).toBe(400);
      expect(problemOf(refused).code).toBe('validation');
    }
    // From Draft, QA failed (which has regenerate) and Released (a correction is a new version).
    const failed = await started(f, 'ir.one', clientA, period, { label: 'final' });
    expect((await run(f, 'ir.one', failed.id, { command: 'generate' })).state).toBe('QAFailed');
    const out = await started(f, WALL_MEMBER, clientC, prior);
    await released(
      f,
      { preparer: WALL_MEMBER, approver: 'head.one', releaser: WALL_MEMBER },
      out.id,
    );
    for (const [id, from] of [
      [draft.id, 'Draft'],
      [failed.id, 'QAFailed'],
      [out.id, 'Released'],
    ] as const) {
      const refused = await sendBack(f, 'head.one', id);
      expect(refused.status, from).toBe(409);
      expect(problemOf(refused)).toEqual({
        code: 'workflow-transition',
        detail: `reporting_package: sendBack is not allowed from ${from}`,
      });
    }
    // Nothing moved and nothing was written.
    expect(
      [reviewed.id, approvedOne.id, draft.id, failed.id, out.id].map((id) => {
        const sim = state.reportPackages.get(id);
        return [sim?.state, sim?.sendBacks.length, sim?.records.length];
      }),
    ).toEqual([
      ['InReview', 0, 0],
      ['Approved', 0, 0],
      ['Draft', 0, 0],
      ['QAFailed', 0, 0],
      ['Released', 0, 0],
    ]);
    expect(state.audit.filter((e) => e.action === 'report_package.send_back')).toEqual([]);
  });

  it('refuses the approval of whoever generated the package after it was sent back, though an approver (SEC-5.6)', async () => {
    const { f } = handSession();
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    expect((await run(f, IR.externalId, draft.id, { command: 'generate' })).state).toBe('QAFailed');
    await run(f, USERS.head.externalId, draft.id, { command: 'overrideQa', reason: 'Agreed' });
    await run(f, IR.externalId, draft.id, { command: 'submit' });
    // An approver who also works the client's reporting sends it back from review and generates it again.
    expect(detailOf(await sendBack(f, IR_HEAD.externalId, draft.id)).state).toBe('Draft');
    let d = await run(f, IR_HEAD.externalId, draft.id, { command: 'generate' });
    expect(d.changeLog.map((r) => r.by.id)).toEqual([IR.userId, IR_HEAD.userId]);
    if (d.state === 'QAFailed')
      await run(f, USERS.head.externalId, draft.id, { command: 'overrideQa', reason: 'Agreed' });
    await run(f, IR_TWO.externalId, draft.id, { command: 'submit' });
    const own = await command(f, IR_HEAD.externalId, draft.id, { command: 'approve' });
    expect(own.status).toBe(422);
    expect(problemOf(own)).toEqual({
      code: 'workflow-precondition',
      detail:
        'reporting_package: whoever ran a generation of the package cannot approve it (SEC-5.6)',
    });
    d = await run(f, USERS.head.externalId, draft.id, { command: 'approve' });
    expect(d).toMatchObject({ state: 'Approved', reviewer: { id: USERS.head.userId } });
  });

  it('refuses the approval of an approver who generated the package before its send back, after another person generated it again (SEC-5.6)', async () => {
    const { f } = handSession();
    const draft = await started(f, IR.externalId, IDS.client, Q2);
    const generate = async (who: string): Promise<void> => {
      const d = await run(f, who, draft.id, { command: 'generate' });
      if (d.state === 'QAFailed')
        await run(f, USERS.head.externalId, draft.id, { command: 'overrideQa', reason: 'Agreed' });
    };
    await generate(IR_HEAD.externalId);
    await run(f, IR.externalId, draft.id, { command: 'submit' });
    expect(detailOf(await sendBack(f, USERS.head.externalId, draft.id)).state).toBe('Draft');
    await generate(IR_TWO.externalId);
    await run(f, IR.externalId, draft.id, { command: 'submit' });
    const before = await command(f, IR_HEAD.externalId, draft.id, { command: 'approve' });
    expect(before.status).toBe(422);
    expect(problemOf(before)).toEqual({
      code: 'workflow-precondition',
      detail:
        'reporting_package: whoever ran a generation of the package cannot approve it (SEC-5.6)',
    });
  });

  it('tells no reason in Draft for having no file that the next generation settles, as the API; a net package still says why', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    await atQaPassed(f, draft.id);
    // Content as it was stored before names and notes (version 1).
    const sim = state.reportPackages.get(draft.id);
    if (sim === undefined || sim.content === null) throw new Error('no content');
    const {
      contentVersion: _v,
      names: _n,
      notes: _o,
      statistics: _s,
      template: _t,
      files: _files,
      ...old
    } = sim.content;
    sim.content = { ...old, lines: old.lines.map(({ realization: _r, ...line }) => line) };
    const read = async () => detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`));
    expect((await read()).fileRefusal).toBe('content_before_files');
    // Back in Draft the content is kept, but the next generation builds it anew.
    expect(detailOf(await sendBack(f, 'ir.one', draft.id))).toMatchObject({
      state: 'Draft',
      fileRefusal: null,
    });
    expect(await atQaPassed(f, draft.id)).toMatchObject({ state: 'QAPassed', fileRefusal: null });
    // The basis is the package's own, so a net package says why in Draft as in every state.
    const net = await started(f, 'ir.one', clientB, period, { basis: 'net' });
    expect((await atQaPassed(f, net.id)).fileRefusal).toBe('net_basis');
    expect(detailOf(await sendBack(f, 'ir.one', net.id))).toMatchObject({
      state: 'Draft',
      fileRefusal: 'net_basis',
    });
  });
});

/* ---- The package the demo opens on (decision 0031, D34; docs/14 section 14) ---- */

interface Opening {
  client: (typeof dataset.clients)[number];
  preparer: DatasetUser;
  content: PackageContent;
  findings: QaFinding[];
}
let openingFound: Opening | undefined;
/**
 * The opening package's case, found in the dataset by its properties and never typed: the first
 * client, in the dataset's order, that reports gross, has an investor relations user entitled
 * to it, is committed to no vehicle that holds a position behind a wall, and whose gross package
 * of the quarter before the book's latest passes every rule of the gate. The package is labelled
 * preliminary, the label the rules allow whatever the marks (a final one fails on a stale mark).
 */
function openingCase(): Opening {
  if (openingFound !== undefined) return openingFound;
  for (const client of dataset.clients) {
    if (!client.reportingBases.includes('gross')) continue;
    const preparer = dataset.users.find(
      (u) => u.roles.includes('investor_relations') && u.clientIds.includes(client.id),
    );
    if (preparer === undefined) continue;
    const vehicles = new Set(
      dataset.lpCommitments.filter((l) => l.clientId === client.id).map((l) => l.vehicleId),
    );
    if (dataset.investments.some((i) => vehicles.has(i.vehicleId) && walledIds.has(i.id))) continue;
    const content = contentFromDataset(preparer.externalId, {
      clientRef: client.id,
      periodEnd: prior,
      label: 'preliminary',
      basis: 'gross',
    });
    const findings = runReportQa(content, SETTINGS);
    if (content.lines.length === 0 || !findings.every((f) => f.passed)) continue;
    openingFound = { client, preparer, content, findings };
    return openingFound;
  }
  throw new Error('the book has no client whose package the demo can open on');
}

/** The steps of the gate on a package, in the order they were taken, each with who took it. */
const stepsOf = (state: PreviewState, id: string): string[] =>
  state.audit
    .filter((e) => e.entity === 'report_package' && e.entityId === id)
    .map((e) => `${e.action} ${e.actorExternalId}`);

/** A clock a day after the sessions' own, for an approval on another date. */
const nextDay = {
  now: (): string => new Date(Date.UTC(2025, 6, 2, 9, 0, 0) + ++ticks * 1000).toISOString(),
};

const OUTSIDE_REVIEW = 'A review copy is made only while the package is QA passed or In review.';
/** The route of a review copy: of the whole package's file, or of one vehicle's by its place. */
const reviewPath = (id: string, code = WORKBOOK, vehicle: string | null = null): string =>
  `${BASE}/${id}/files/${code}/review${vehicle === null ? '' : `?vehicle=${vehicle}`}`;
const reviewCopiesOf = (state: PreviewState, id: string): PreviewState['audit'] =>
  state.audit.filter((e) => e.action === 'report_package.review_copy' && e.entityId === id);

describe('reporting packages in the preview: the review copy (decision 0031, D19)', () => {
  it('answers each review copy at QA passed and In review with the bytes the API renders for the content and the review lock, keeps none, and records each', async () => {
    const { f, state } = session();
    const draft = await started(f, 'ir.one', clientB, prior);
    const qa = await atQaPassed(f, draft.id);
    const rendered = renderAsTheApi(
      contentOf(qa),
      previewReportTemplates(),
      reviewLockOf(qa.version),
    );
    if ('refused' in rendered) throw new Error(`no file: ${rendered.refused}`);
    const readAll = async (who: string) => {
      for (const copy of rendered) {
        const read = await fileOf(f, who, reviewPath(draft.id, copy.code, copy.vehicleRef));
        expect(read.status, copy.fileName).toBe(200);
        expect(read.headers.get('content-type')).toBe(copy.mediaType);
        expect(read.headers.get('content-disposition')).toBe(
          `attachment; filename="${copy.fileName}"`,
        );
        expect(copy.fileName).toMatch(/-review\.(xlsx|docx|pptx)$/);
        expect(read.headers.get('cache-control')).toBe('no-store');
        expect(read.headers.get('content-length')).toBe(String(copy.bytes.length));
        expect(read.headers.get('x-pb-simulated')).toBe('true');
        expect(read.bytes).toEqual(copy.bytes);
      }
    };
    await readAll('ops.one');
    await run(f, 'ir.one', draft.id, { command: 'submit' });
    await readAll('head.one');
    // Nothing is kept: the files are made at approval and not before.
    expect(state.reportPackages.get(draft.id)).toMatchObject({ files: [], records: [] });
    // Each copy is one event with the code, the format, the SHA-256 and the size: nothing of what it holds.
    const details = await Promise.all(
      rendered.map(async (copy) => ({
        code: copy.code,
        format: copy.format,
        sha256: await sha256Hex(copy.bytes),
        bytes: copy.bytes.length,
        ...(copy.vehicleRef === null ? {} : { vehicleRef: copy.vehicleRef }),
      })),
    );
    expect(reviewCopiesOf(state, draft.id).map((e) => e.details)).toEqual([...details, ...details]);
  });

  it('refuses a review copy outside QA passed and In review with the 422 of the API, and records nothing', async () => {
    const { f, state } = session();
    const refusedIn = async (who: string, id: string, at: string) => {
      expect(detailOf(await send(f, who, 'GET', `${BASE}/${id}`)).state).toBe(at);
      for (const path of [reviewPath(id), reviewPath(id, DECK), reviewPath(id, DOCUMENT, '1')]) {
        const refused = await send(f, who, 'GET', path);
        expect(refused.status, at).toBe(422);
        expect(problemOf(refused)).toEqual({
          code: 'workflow-precondition',
          detail: OUTSIDE_REVIEW,
        });
      }
    };
    const draft = await started(f, 'ir.one', clientB, prior);
    await refusedIn('ir.one', draft.id, 'Draft');
    // Labelled final over the stale position, so the gate fails.
    const failed = await started(f, 'ir.one', clientA, period, { label: 'final' });
    expect((await run(f, 'ir.one', failed.id, { command: 'generate' })).state).toBe('QAFailed');
    await refusedIn('ir.one', failed.id, 'QAFailed');
    // Generated is a state the system leaves within the generation's own step, so no person
    // finds a package in it; the session puts one there to prove the refusal.
    const generatedSim = state.reportPackages.get(failed.id);
    if (generatedSim === undefined) throw new Error('no package');
    generatedSim.state = 'Generated';
    await refusedIn('ir.one', failed.id, 'Generated');
    const out = await started(f, WALL_MEMBER, clientC, prior);
    await released(
      f,
      { preparer: WALL_MEMBER, approver: 'head.one', releaser: WALL_MEMBER },
      out.id,
    );
    await refusedIn(WALL_MEMBER, out.id, 'Released');
    const approvedOne = await started(f, 'ir.one', clientA, prior);
    await atQaPassed(f, approvedOne.id);
    await run(f, 'ir.one', approvedOne.id, { command: 'submit' });
    await run(f, 'head.one', approvedOne.id, { command: 'approve' });
    await refusedIn('ir.one', approvedOne.id, 'Approved');
    expect(state.audit.filter((e) => e.action === 'report_package.review_copy')).toEqual([]);
  });

  it('answers 404 to a reader outside the client or a wall, for a net package, and for a file the package will not have, as the file route does', async () => {
    const { f, state } = session();
    const absent = { code: 'not-found', detail: FILE_NOT_FOUND };
    const draft = await started(f, 'ir.one', clientA, prior);
    await atQaPassed(f, draft.id);
    // Investor relations of another client: the package and its review copies are not there.
    for (const path of [
      reviewPath(draft.id),
      reviewPath(draft.id, DECK),
      reviewPath(draft.id, DOCUMENT, '1'),
    ])
      expect(problemOf(await send(f, 'ir.two', 'GET', path))).toEqual(absent);
    // A file the package will not have: no such template, a document with no vehicle or one the
    // content does not hold, the workbook or the deck for one vehicle, a package nobody holds.
    for (const path of [
      reviewPath(draft.id, 'client_quarterly_summary'),
      reviewPath(draft.id, DOCUMENT),
      reviewPath(draft.id, DOCUMENT, '99'),
      reviewPath(draft.id, WORKBOOK, '1'),
      reviewPath(draft.id, DECK, '1'),
      reviewPath(NO_SUCH_ID),
    ]) {
      const refused = await send(f, 'head.one', 'GET', path);
      expect(refused.status, path).toBe(404);
      expect(problemOf(refused)).toEqual(absent);
    }
    // A net package can have no file, so it has no review copy either.
    const net = await started(f, 'ir.one', clientB, prior, { basis: 'net' });
    await atQaPassed(f, net.id);
    expect(problemOf(await send(f, 'ir.one', 'GET', reviewPath(net.id)))).toEqual(absent);

    // Generated by a wall member, the package holds the walled position (decision 0031 S11).
    const walled = await started(f, WALL_MEMBER, clientC, period);
    const made = await run(f, WALL_MEMBER, walled.id, { command: 'generate' });
    expect(contentOf(made).lines.map((l) => l.ref)).toContain(WALLED);
    if (made.state === 'QAFailed')
      await run(f, 'head.one', walled.id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations',
      });
    // Outside the wall every review copy is a file that is not there.
    for (const who of [OUTSIDER, 'ops.one', 'audit.one'])
      for (const path of [reviewPath(walled.id), reviewPath(walled.id, DECK)])
        expect(problemOf(await send(f, who, 'GET', path)), who).toEqual(absent);
    // A wall member who reads the client opens it.
    expect((await fileOf(f, 'head.one', reviewPath(walled.id))).status).toBe(200);
    expect(reviewCopiesOf(state, walled.id).map((e) => e.details)).toEqual([
      expect.objectContaining({ code: WORKBOOK }),
    ]);
    expect(reviewCopiesOf(state, draft.id)).toEqual([]);
    expect(reviewCopiesOf(state, net.id)).toEqual([]);
  });

  it('lists at QA passed and In review the files the package will have, as the API names them, and none in any other state', async () => {
    const { f } = session();
    const draft = await started(f, 'ir.one', clientA, prior);
    expect(draft.reviewCopies).toEqual([]);
    let d = await run(f, 'ir.one', draft.id, { command: 'generate' });
    if (d.state === 'QAFailed') {
      expect(d.reviewCopies).toEqual([]);
      d = await run(f, 'head.one', draft.id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations',
      });
    }
    expect(d.state).toBe('QAPassed');
    const planned = plannedPackageFiles(
      contentOf(d),
      previewReportTemplates(),
      reviewLockOf(d.version),
    );
    if ('refused' in planned) throw new Error(`no file: ${planned.refused}`);
    const made = contentOf(d);
    const vehicles = contentVehicles({ lines: made.lines, names: made.names! });
    expect(d.reviewCopies.map((c) => [c.code, c.vehicleRef])).toEqual([
      [WORKBOOK, null],
      [DECK, null],
      ...vehicles.map((v) => [DOCUMENT, v.ref]),
    ]);
    expect(d.reviewCopies).toEqual(planned);
    expect(d.files).toEqual([]);
    expect((await run(f, 'ir.one', draft.id, { command: 'submit' })).reviewCopies).toEqual(planned);
    // From Approved on the package lists the files it kept: those its review copies named.
    const approved = await run(f, 'head.one', draft.id, { command: 'approve' });
    expect(approved.reviewCopies).toEqual([]);
    expect(
      approved.files.map(({ bytes: _bytes, sha256: _sha, ...kept }) => ({
        ...kept,
        fileName: kept.fileName.replace(/\.(xlsx|docx|pptx)$/, '-review.$1'),
      })),
    ).toEqual(planned);
    expect((await run(f, 'ops.one', draft.id, { command: 'release' })).reviewCopies).toEqual([]);
    // A net package can have no file, so it has no review copy either, and says why.
    const net = await started(f, 'ir.one', clientB, prior, { basis: 'net' });
    let n = await run(f, 'ir.one', net.id, { command: 'generate' });
    if (n.state === 'QAFailed')
      n = await run(f, 'head.one', net.id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations',
      });
    expect(n).toMatchObject({ state: 'QAPassed', reviewCopies: [], fileRefusal: 'net_basis' });
  });
});

describe('reporting packages in the preview: the package the demo opens on', () => {
  it("the opening package's case passes the eleven rules on the seeded book", () => {
    const { client, content, findings } = openingCase();
    // Named, so a change to the seed that moves the choice fails here (docs/14 section 14).
    expect(client.name).toBe('Client Alpha Pension');
    expect(QA_RULES).toHaveLength(11);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.filter((f) => !f.passed)).toEqual([]);
    expect(findings.filter((f) => !QA_RULES.includes(f.rule))).toEqual([]);
    expect(content.lines.length).toBeGreaterThan(0);
    // No position of the package sits behind a wall, so whoever reads the client reads it.
    const walledNumbers = new Set(
      dataset.investments.filter((i) => walledIds.has(i.id)).map((i) => i.investmentNumber),
    );
    expect(content.lines.filter((l) => walledNumbers.has(l.ref))).toEqual([]);
  });

  it("the demo's preparer reads every position of the client the book holds, so the opening package is generated as before (decision 0031 S11)", () => {
    const { client, preparer } = openingCase();
    const commitments = dataset.lpCommitments
      .filter((l) => l.clientId === client.id)
      .map((l) => ({ vehicleRef: l.vehicleId }));
    const count = (investments: typeof dataset.investments): number =>
      packagePositionCount({
        periodEnd: prior,
        commitments,
        positions: investments.map(positionOf),
      });
    expect(count(dataset.investments)).toBeGreaterThan(0);
    expect(count(dataset.investments.filter((i) => opens(preparer, i.id)))).toBe(
      count(dataset.investments),
    );
  });

  it('opens the Packages list with one Released package that has a file, made by the people the gate requires', async () => {
    const { client, preparer, content } = openingCase();
    const { f, state } = session(generated, book, true);
    const items = reportPackageList.parse((await send(f, 'ops.one', 'GET', BASE)).json).items;
    expect(items).toHaveLength(1);
    const row = items[0];
    if (row === undefined) throw new Error('the list holds the opening package');
    expect(row).toMatchObject({
      client: { id: client.id, name: client.name },
      periodEnd: prior,
      asOf: dataset.asOf,
      basis: 'gross',
      label: 'preliminary',
      version: 1,
      state: 'Released',
      preparedBy: { id: preparer.id, name: preparer.displayName },
      qa: { runNo: 1, failed: 0, overridden: 0 },
    });

    const d = detailOf(await send(f, 'audit.one', 'GET', `${BASE}/${row.id}`));
    // The content the shared rule writes for the same book, and the hash of its canonical JSON.
    expect(d.content).toEqual(content);
    expect(d.contentHash).toBe(await sha256Hex(canonicalJson(d.content)));
    // Approved by an approver who did not prepare it; released by investor relations.
    const reviewer = dataset.users.find((u) => u.id === d.reviewer?.id);
    expect(reviewer?.roles).toContain('approver');
    expect(reviewer?.id).not.toBe(preparer.id);
    expect(stepsOf(state, row.id)).toEqual([
      `report_package.create ${preparer.externalId}`,
      `report_package.generate ${preparer.externalId}`,
      `report_package.submit ${preparer.externalId}`,
      `report_package.approve ${reviewer?.externalId ?? ''}`,
      `report_package.release ${preparer.externalId}`,
    ]);

    // The files of that approval and their bytes: the workbook, the summary deck and a Word
    // document for each vehicle of the content, there without a click.
    expect(d.fileRefusal).toBeNull();
    expect(d.files.map((file) => [file.code, file.format, file.vehicleRef])).toEqual([
      [WORKBOOK, 'xlsx', null],
      [DECK, 'pptx', null],
      ...contentVehicles(content).map((v) => [DOCUMENT, 'docx', v.ref]),
    ]);
    expect(d.files.length).toBeGreaterThan(1);
    const got = await fileOf(f, 'ops.one', filePath(row.id));
    expect(got.status).toBe(200);
    expect(await sha256Hex(got.bytes)).toBe(d.files[0]?.sha256);
    for (const file of d.files.slice(1)) {
      const path =
        file.vehicleRef === null
          ? filePath(row.id, file.code)
          : documentPath(row.id, file.vehicleRef);
      const read = await fileOf(f, 'ops.one', path);
      expect(read.status).toBe(200);
      expect(await sha256Hex(read.bytes)).toBe(file.sha256);
    }

    // Made once: the next reads find the same package and make no other.
    const again = reportPackageList.parse((await send(f, 'head.one', 'GET', BASE)).json).items;
    expect(again.map((p) => p.id)).toEqual([row.id]);
    expect(state.reportPackages.size).toBe(1);
    // Whoever reads the client reads it; investor relations of other clients do not.
    for (const user of dataset.users.filter((u) => u.roles.includes('investor_relations'))) {
      const seen = reportPackageList.parse((await send(f, user.externalId, 'GET', BASE)).json);
      const reads = seesAllClients(user.roles) || user.clientIds.includes(client.id);
      expect(seen.items.length, user.externalId).toBe(reads ? 1 : 0);
    }
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it('is there for the first request of the reporting area, whichever it is, under an id a link can keep', async () => {
    const first = session(generated, book, true);
    const [row] = reportPackageList.parse((await send(first.f, 'ops.one', 'GET', BASE)).json).items;
    if (row === undefined) throw new Error('the list holds the opening package');
    // Another page session (a reload): the detail and the file are read before any list.
    const reload = session(generated, book, true);
    expect(detailOf(await send(reload.f, 'ops.one', 'GET', `${BASE}/${row.id}`)).state).toBe(
      'Released',
    );
    const other = session(generated, book, true);
    expect((await fileOf(other.f, 'ops.one', filePath(row.id))).status).toBe(200);
    // Two requests at once make one package, not two.
    const both = session(generated, book, true);
    await Promise.all([
      send(both.f, 'ops.one', 'GET', BASE),
      send(both.f, 'head.one', 'GET', BASE),
    ]);
    expect(both.state.reportPackages.size).toBe(1);
    // A new version of it needs a reason, as after any release.
    const { client, preparer } = openingCase();
    const next = await create(both.f, preparer.externalId, {
      clientId: client.id,
      periodEnd: prior,
      basis: 'gross',
      label: 'preliminary',
    });
    expect(next.status).toBe(422);
  });

  it('is made again after a reset, with the same content hash, and the same file hash when the approval date is the same', async () => {
    const { f, state } = session(generated, book, true);
    const opened = async (g: typeof fetch): Promise<ReportPackageDetail> => {
      const [row] = reportPackageList.parse((await send(g, 'ops.one', 'GET', BASE)).json).items;
      if (row === undefined) throw new Error('the list holds the opening package');
      return detailOf(await send(g, 'ops.one', 'GET', `${BASE}/${row.id}`));
    };
    const before = await opened(f);
    // Something of the session beside it, which the reset forgets.
    const { preparer } = openingCase();
    await started(f, preparer.externalId, before.client.id, period);
    expect(state.reportPackages.size).toBe(2);

    expect((await send(f, 'ir.one', 'POST', '/api/v1/preview/reset')).status).toBe(200);
    expect(state.reportPackages.size).toBe(0);
    const after = await opened(f);
    expect(state.reportPackages.size).toBe(1);
    expect(after.state).toBe('Released');
    expect(after.id).toBe(before.id);
    expect(after.contentHash).toBe(before.contentHash);
    expect(after.approvedAt?.slice(0, 10)).toBe(before.approvedAt?.slice(0, 10));
    expect(after.files[0]?.sha256).toBe(before.files[0]?.sha256);

    // An approval on another date locks another file over the same content.
    const later = await opened(session(generated, book, true, nextDay).f);
    expect(later.contentHash).toBe(before.contentHash);
    expect(later.approvedAt?.slice(0, 10)).not.toBe(before.approvedAt?.slice(0, 10));
    expect(later.files[0]?.sha256).not.toBe(before.files[0]?.sha256);
  });

  it('makes nothing where the preview cannot: no book, or a browser with no SHA-256', async () => {
    const bare = session(generated, null, true);
    expect(
      reportPackageList.parse((await send(bare.f, 'ops.one', 'GET', BASE)).json).items,
    ).toEqual([]);
    const real = globalThis.crypto;
    // A page opened over plain http has no SubtleCrypto, so nothing could be approved.
    vi.stubGlobal('crypto', {
      getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a),
    });
    try {
      const plain = session(generated, book, true);
      expect(
        reportPackageList.parse((await send(plain.f, 'ops.one', 'GET', BASE)).json).items,
      ).toEqual([]);
      expect(plain.state.audit).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('reporting packages in the preview: overrides of a realization box (decision 0031, S24)', () => {
  const SET = 'The sponsor signed the sale of the company';
  const WITHDRAWN = 'The buyer walked away from the sale';
  const at = (id: string, element: string) => `${BASE}/${id}/overrides/${element}`;
  const refusal = (answer: Answer) => ({ status: answer.status, ...problemOf(answer) });

  it('refuses an element id the contract does not take as a 400 on its path, as the API does', async () => {
    const { f } = session();
    const d = await started(f, 'ir.one', clientA, period);
    await run(f, 'ir.one', d.id, { command: 'generate' });
    for (const bad of ['realization:%00', 'nonsense', `realization:${'X'.repeat(65)}`]) {
      for (const answer of [
        await send(f, 'ir.one', 'PUT', at(d.id, bad), { value: 'partial', reason: SET }),
        await send(f, 'ir.one', 'DELETE', at(d.id, bad), { reason: WITHDRAWN }),
      ]) {
        expect(answer.status, bad).toBe(400);
        expect(answer.json, bad).toMatchObject({
          detail: 'Invalid path',
          errors: [{ path: 'elementId' }],
        });
      }
    }
  });

  it('reads the outlook on record into each line at generation, as the API does', async () => {
    const { f } = session();
    const d = await started(f, 'ir.one', clientA, period);
    const lines = contentOf(await run(f, 'ir.one', d.id, { command: 'generate' })).lines;
    expect(lines.some((line) => line.realization !== null)).toBe(true);
    for (const line of lines) {
      const id = dataset.investments.find((i) => i.investmentNumber === line.ref)?.id ?? '';
      const outlook = outlookOnRecord(id);
      expect(line.realization, line.ref).toEqual(
        outlook === null ? null : { value: outlook, source: 'record' },
      );
    }
  });

  it('investor relations set one with a reason, the next generation shows it and QA-OVR-01 passes, and a withdrawal takes it out again', async () => {
    const { f, state } = session();
    const d = await started(f, 'ir.one', clientA, period);
    const generated = await run(f, 'ir.one', d.id, { command: 'generate' });
    const line = contentOf(generated).lines[0];
    if (line === undefined) throw new Error('the package holds a line');
    const element = `realization:${line.ref}`;
    const value = line.realization?.value === 'full' ? 'partial' : 'full';

    const set = detailOf(await send(f, 'ir.one', 'PUT', at(d.id, element), { value, reason: SET }));
    expect(set.overrides).toEqual([
      {
        elementId: element,
        value,
        reason: SET,
        setBy: { id: userOf('ir.one').id, name: userOf('ir.one').displayName },
        setAt: expect.any(String),
        withdrawn: null,
      },
    ]);
    expect(set.changeLog.filter((e) => !isPackageRun(e))).toEqual([
      { at: expect.any(String), by: expect.anything(), override: 'set', elementId: element, value },
    ]);
    // It takes effect at the next generation: the content is as it was, and the failed checks
    // wait for that generation, in the words of the API.
    expect(contentOf(set).lines[0]?.realization).toEqual(line.realization);
    // The box is named by its position as the package page names it: the number, then the company.
    const company = contentOf(set).names?.lines[line.ref]?.company;
    expect(company).toEqual(expect.any(String));
    expect(set.state).toBe('QAFailed');
    if (set.state === 'QAFailed')
      expect(
        refusal(await command(f, 'head.one', d.id, { command: 'overrideQa', reason: SET })),
      ).toEqual({
        status: 422,
        code: 'workflow-precondition',
        detail: `reporting_package: The override of the realization box of ${line.ref} ${company ?? ''} was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.`,
      });
    expect(state.audit.at(-1)).toMatchObject({
      action: 'report_package.override_set',
      reason: SET,
    });

    const regenerate = set.state === 'Draft' ? 'generate' : 'regenerate';
    const next = await run(f, 'ir.one', d.id, { command: regenerate });
    expect(contentOf(next).lines[0]?.realization).toEqual({ value, source: 'override' });
    expect(
      next.findings.filter((x) => x.rule === 'QA-OVR-01').map((x) => [x.entityRef, x.passed]),
    ).toEqual([[line.ref, true]]);
    // Never the reason in the content.
    expect(JSON.stringify(next.content)).not.toContain(SET);

    const withdrawn = detailOf(
      await send(f, 'ir.one', 'DELETE', at(d.id, element), { reason: WITHDRAWN }),
    );
    expect(withdrawn.overrides[0]?.withdrawn).toMatchObject({ reason: WITHDRAWN });
    const after = await run(f, 'ir.one', d.id, {
      command: withdrawn.state === 'Draft' ? 'generate' : 'regenerate',
    });
    expect(contentOf(after).lines[0]?.realization).toEqual(line.realization);
    expect(after.findings.filter((x) => x.rule === 'QA-OVR-01').map((x) => x.entityRef)).toEqual([
      'package',
    ]);
  });

  it('refuses in the order and the words of the API: 404 outside the entitlement, 403 to another role, 412 for a stale version, 422 for a value or a position the package does not take, 409 for a second live one', async () => {
    const { f } = session();
    const d = await run(f, 'ir.one', (await started(f, 'ir.one', clientA, period)).id, {
      command: 'generate',
    });
    const ref = contentOf(d).lines[0]?.ref ?? '';
    const element = `realization:${ref}`;
    const body = { value: 'partial', reason: SET };
    expect(refusal(await send(f, 'ir.two', 'PUT', at(d.id, element), body))).toMatchObject({
      status: 404,
    });
    expect(refusal(await send(f, 'head.one', 'PUT', at(d.id, element), body))).toMatchObject({
      status: 403,
    });
    expect(
      refusal(
        await send(f, 'ir.one', 'PUT', at(d.id, element), body, {
          'if-match': `"${d.rowVersion + 5}"`,
        }),
      ),
    ).toMatchObject({ status: 412 });
    expect(
      refusal(await send(f, 'ir.one', 'PUT', at(d.id, element), { value: 'sold', reason: SET })),
    ).toMatchObject({
      status: 422,
      detail: `report_override: sold is not a value of the realization of ${ref}, which takes none, partial or full`,
    });
    expect(
      refusal(await send(f, 'ir.one', 'PUT', at(d.id, 'realization:INV-9999'), body)),
    ).toMatchObject({
      status: 422,
      detail:
        "report_override: the realization of INV-9999 names a position the package's latest content does not hold",
    });
    expect(
      refusal(await send(f, 'ir.one', 'DELETE', at(d.id, element), { reason: SET })),
    ).toMatchObject({
      status: 409,
    });
    detailOf(await send(f, 'ir.one', 'PUT', at(d.id, element), body));
    expect(refusal(await send(f, 'ir.one', 'PUT', at(d.id, element), body))).toMatchObject({
      status: 409,
    });
  });
});

describe("reporting packages in the preview: the files of a client's spec (decision 0031 D24, S25)", () => {
  /** The files a package of the client config lists the workbook and the deck for will become. */
  const AHEAD = [
    {
      code: WORKBOOK,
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
  ];

  it("names before the approval the files a package will become by its client's spec, and the approval makes exactly those", async () => {
    const { f } = session();
    // config/client_reports.json gives this client the workbook and the deck, and no document.
    const gamma = await started(f, 'ir.two', clientC, prior);
    expect(gamma.plannedFiles).toEqual([]);
    let d = await run(f, 'ir.two', gamma.id, { command: 'generate' });
    expect(contentOf(d).files).toEqual([
      { code: WORKBOOK, version: 1 },
      { code: DECK, version: 2 },
    ]);
    expect(d.plannedFiles, d.state).toEqual(AHEAD);
    if (d.state === 'QAFailed')
      d = await run(f, 'head.one', gamma.id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations',
      });
    expect(d.plannedFiles).toEqual(AHEAD);
    expect((await run(f, 'ir.two', gamma.id, { command: 'submit' })).plannedFiles).toEqual(AHEAD);
    const approved = await run(f, 'head.one', gamma.id, { command: 'approve' });
    expect(
      approved.files.map((file) => [file.code, file.templateVersion, file.vehicleRef]),
    ).toEqual([
      [WORKBOOK, 1, null],
      [DECK, 2, null],
    ]);
    // From the approval on the files are the package's own: none is planned any more. Its
    // client's book holds the walled position (S11), so a member of the wall releases it.
    expect(approved.plannedFiles).toEqual([]);
    expect((await run(f, WALL_MEMBER, gamma.id, { command: 'release' })).plannedFiles).toEqual([]);

    // A client the spec does not name takes the default: a document for each vehicle as well.
    const alpha = await atQaPassed(f, (await started(f, 'ir.one', clientA, prior)).id);
    const made = contentOf(alpha);
    expect(alpha.plannedFiles.map((file) => [file.code, file.vehicleRef])).toEqual([
      [WORKBOOK, null],
      [DECK, null],
      ...contentVehicles({ lines: made.lines, names: made.names! }).map((v) => [DOCUMENT, v.ref]),
    ]);
    // A package sent back to Draft is about to be generated anew: it names none.
    expect(detailOf(await sendBack(f, 'ir.one', alpha.id)).plannedFiles).toEqual([]);
  });

  it('a net basis still gets no file, and names none', async () => {
    const { f } = session();
    const net = await atQaPassed(
      f,
      (await started(f, 'ir.one', clientB, prior, { basis: 'net' })).id,
    );
    expect(contentOf(net).files).toEqual([]);
    expect(net).toMatchObject({ plannedFiles: [], fileRefusal: 'net_basis' });
  });
});

describe('reporting packages in the preview: the approved statistics register (decision 0031 S29)', () => {
  type Held = (typeof REGISTER.statistics)[number];
  const held = (asOf: string): Held => {
    const found = REGISTER.statistics.find((s) => s.asOf === asOf);
    if (found === undefined) throw new Error(`the register holds no statistic as of ${asOf}`);
    return found;
  };
  const cited = ({ id, name, value, unit, asOf, expiresAt }: Held) => ({
    id,
    name,
    value,
    unit,
    asOf,
    expiresAt,
  });
  /**
   * One session read on two days: the recordings' own, and a later one, as the API's clock moves.
   * The register and the packages are the session's, whichever day reads them.
   */
  const twoDays = (later: string) => {
    const state = createPreviewState();
    const on = (fixtures: PreviewFixtures) =>
      createPreviewFetch(fixtures, never, { env, state, book, openingPackage: false });
    return { today: on(generated), later: on({ ...generated, asOf: later }), state };
  };

  it('generation cites the latest Approved statistic not after the period end, and refuses by name without one, as the API', async () => {
    const { f } = session();
    const now = await atQaPassed(f, (await started(f, 'ir.one', clientA, period)).id);
    expect(contentOf(now).statistics).toEqual([cited(held(prior))]);
    const then = await atQaPassed(f, (await started(f, 'ir.one', clientA, EARLIER)).id);
    expect(contentOf(then).statistics).toEqual([cited(held(EARLIER))]);
    // A net package becomes no file, so it cites no statistic.
    const net = await atQaPassed(
      f,
      (await started(f, 'ir.one', clientA, period, { basis: 'net' })).id,
    );
    expect(contentOf(net).statistics).toEqual([]);

    const before = containingQuarterEnd(addMonths(EARLIER, -3));
    const draft = await started(f, 'ir.one', clientA, before);
    const refused = await command(f, 'ir.one', draft.id, { command: 'generate' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `Co-investments completed: no Approved statistic is as of ${dateWords(before)} or an earlier day, so the package cannot cite it. Investor relations propose one and another person approves it first.`,
    });
    const after = detailOf(await send(f, 'ir.one', 'GET', `${BASE}/${draft.id}`));
    expect(after).toMatchObject({ state: 'Draft', content: null, findings: [] });
  });

  it('an expired statistic refuses generation, and refuses approval if it expired since, as the API', async () => {
    const statistic = held(EARLIER);
    const { today, later } = twoDays(addDays(statistic.expiresAt, 1));
    const waiting = await inReview(today, (await started(today, 'ir.one', clientB, EARLIER)).id);
    expect(waiting.content?.statistics).toEqual([cited(statistic)]);
    const refused = await command(later, 'head.one', waiting.id, { command: 'approve' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `Co-investments completed as of ${dateWords(EARLIER)} expired on ${dateWords(statistic.expiresAt)}, after the package cited it. Send the package back and generate it again to cite one that has not expired.`,
    });
    expect(detailOf(await send(later, 'head.one', 'GET', `${BASE}/${waiting.id}`))).toMatchObject({
      state: 'InReview',
      approvedAt: null,
      files: [],
    });
    const draft = await started(later, 'ir.one', clientA, EARLIER);
    const again = await command(later, 'ir.one', draft.id, { command: 'generate' });
    expect(problemOf(again).detail).toBe(
      `Co-investments completed as of ${dateWords(EARLIER)} expired on ${dateWords(statistic.expiresAt)}, so the package cannot cite it. Investor relations propose it again with a later expiry and another person approves it first.`,
    );
    // On the day the statistic expires it may still be cited, so the approval goes through.
    expect(
      detailOf(await command(today, 'head.one', waiting.id, { command: 'approve' })).state,
    ).toBe('Approved');
  });

  it('a statistic proposed and approved in the session is the one the next generation cites', async () => {
    const { f } = session();
    // Proposed as of the quarter before, a day that has ended (finding 6), once the statistic
    // the seed approved for it is withdrawn.
    const seeded = statisticRegister
      .parse((await send(f, 'head.one', 'GET', STATISTICS_PATH)).json)
      .statistics.find((s) => s.asOf === prior && s.state === 'Approved');
    expect(seeded).toBeDefined();
    const out = await send(f, 'head.one', 'POST', `${STATISTICS_PATH}/${seeded!.id}/commands`, {
      command: 'withdraw',
      reason: 'Proposed again in the session.',
    });
    expect(out.status, out.text).toBe(200);
    const proposal = await send(f, 'ir.one', 'POST', STATISTICS_PATH, {
      name: 'co_investments_completed',
      asOf: prior,
      expiresAt: '2030-06-30',
    });
    expect(proposal.status, proposal.text).toBe(201);
    const id = (proposal.json as { id: string }).id;
    const approved = await send(f, 'head.one', 'POST', `${STATISTICS_PATH}/${id}/commands`, {
      command: 'approve',
    });
    expect(approved.status, approved.text).toBe(200);
    const statistic = statisticRegister
      .parse((await send(f, 'head.one', 'GET', STATISTICS_PATH)).json)
      .statistics.find((s) => s.id === id);
    expect(statistic).toMatchObject({ state: 'Approved', asOf: prior });
    const d = await atQaPassed(f, (await started(f, 'ir.one', clientA, period)).id);
    expect(contentOf(d).statistics).toEqual([cited(statistic!)]);
  });

  it('a withdrawn statistic refuses approval by name, as the API', async () => {
    const { f } = session();
    const statistic = held(EARLIER);
    const waiting = await inReview(f, (await started(f, 'ir.one', clientB, EARLIER)).id);
    // Withdrawn after the package cited it, by an approver.
    const withdrawn = await send(
      f,
      'head.one',
      'POST',
      `${STATISTICS_PATH}/${statistic.id}/commands`,
      {
        command: 'withdraw',
        reason: 'Counted before a late closing was booked.',
      },
    );
    expect(withdrawn.status, withdrawn.text).toBe(200);
    const refused = await command(f, 'head.one', waiting.id, { command: 'approve' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `Co-investments completed as of ${dateWords(EARLIER)} is no longer Approved: it was withdrawn after the package cited it. Send the package back and generate it again to cite the statistic approved now.`,
    });
    expect(detailOf(await send(f, 'head.one', 'GET', `${BASE}/${waiting.id}`)).state).toBe(
      'InReview',
    );
  });

  it('release judges the cited statistics again: one withdrawn since the approval refuses it by name, as the API (finding 7)', async () => {
    const { f } = session();
    const statistic = held(EARLIER);
    const waiting = await inReview(f, (await started(f, 'ir.one', clientB, EARLIER)).id);
    const ready = await command(f, 'head.one', waiting.id, { command: 'approve' });
    expect(ready.status, ready.text).toBe(200);
    const withdrawn = await send(
      f,
      'head.one',
      'POST',
      `${STATISTICS_PATH}/${statistic.id}/commands`,
      { command: 'withdraw', reason: 'Counted before a late closing was booked.' },
    );
    expect(withdrawn.status, withdrawn.text).toBe(200);
    const refused = await command(f, 'ops.one', waiting.id, { command: 'release' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail: `Co-investments completed as of ${dateWords(EARLIER)} is no longer Approved: it was withdrawn after the package cited it. Send the package back and generate it again to cite the statistic approved now.`,
    });
    expect(detailOf(await send(f, 'ops.one', 'GET', `${BASE}/${waiting.id}`))).toMatchObject({
      state: 'Approved',
      releasedAt: null,
    });
  });
});
