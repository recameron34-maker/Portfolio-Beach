import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { issuedWeeklyReport } from '@pb/contracts';
import type { BookFile, BookRow, DoubleRequest, TakeBackRequest } from '@pb/contracts';
import { ControlTotals } from '@pb/validation';
import { formatDate } from '../lib/format.js';
import { fileNameOf } from '../lib/take-away.js';
import { mockApi, ok } from '../test/api-mock.js';
import { mockBookApi } from '../test/book-api.js';
import { VID, version } from '../test/fixtures-disclosures.js';
import {
  overriddenDetailFixture,
  packageClientsFixture,
  packageFileFixture,
  packageListFixture,
  packageRowFixture,
  PKG_ID,
  PKG_PERSON,
} from '../test/fixtures-packages.js';
import {
  closingOpportunityFixture,
  confirmedClosingFixture,
  OPP_ID,
  PIPE_ID,
  PIPE_PATHS,
} from '../test/fixtures-pipeline.js';
import { SID, statistic } from '../test/fixtures-statistics.js';
import { dataHealthFixture, ID } from '../test/fixtures.js';
import {
  changeRequestPageFixture,
  changeRequestRowFixture,
  PERSON,
  rolePrincipal,
} from '../test/fixtures-valuations.js';
import { CONTACTS, noteFixture, pageOfNotes, theirNote } from '../test/notes-api.js';
import { renderWithQuery } from '../test/render.js';
import { computerIn } from '../test/zone.js';
import { becameWords, fileSentence } from './book/book.js';
import * as doubles from './book/doubles.js';
import { RecordListPage } from './book/RecordList.js';
import * as takeBack from './book/take-back.js';
import { givenWords, hold } from './book/totals.js';
import { dayOf as dayOfWire } from './capital/wires.js';
import { datePart } from './deal/data.js';
import { byLine } from './deal/underwriting.js';
import { DocumentField } from './documents/DocumentField.js';
import { dayOf as dayOfDocument } from './documents/documents.js';
import { DEAL, documentPageFixture, memoFixture } from './documents/fixtures.js';
import { dayOf as dayOfFile } from './intake/intake.js';
import { approvedOnText } from './monitoring/monitoring.js';
import { ClosingPage } from './pipeline/Closing.js';
import { versionApproval } from './reporting/disclosures.js';
import { PackageDetailPage } from './reporting/packages/PackageDetail.js';
import { PackagesPage } from './reporting/packages/Packages.js';
import { statisticFacts } from './reporting/statistics.js';
import { classHistory } from './securities/history.js';
import { historyFixture, securitiesFixture, versionOf } from './securities/securities.fixtures.js';
import { wholeWords } from './securities/words.js';
import { SponsorRelationships } from './sponsors/Relationships.js';
import { AuditPage } from './admin/AuditPage.js';
import { auditPageFixture, weeklyReportFixture } from './assistants/test-support.js';
import { WeeklyIssuePage, WeeklyReportPage } from './reporting/Reporting.js';
import { approvedOn } from './valuations/board.js';
import { ChangeRequestsPage } from './valuations/ChangeRequests.js';

/*
 * The pages on a computer in Chicago (decision 0041, D47). A moment is kept in UTC and shown on
 * the day it fell on where the person is; a date of the business has no hour and is the same
 * everywhere. Every other test of a page opens it in UTC, where the two cannot be told apart.
 */

const params = vi.hoisted(() => ({ id: '', kind: '' }));
const route = vi.hoisted((): { search: { correct?: string } } => ({ search: {} }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../test/router-mock.js')).routerMockWithSearch(),
  useParams: () => params,
  useSearch: () => route.search,
}));

computerIn('America/Chicago');

/** Eight in the evening of August 19 in Chicago, one in the morning of the 20th in UTC. */
const EVENING = '2025-08-20T01:00:00.000Z';
const ME = '/api/v1/auth/me';

/** A file of the book taken in that evening, with nothing in it that matters here. */
const taken: BookFile = {
  id: '00000000-0000-4000-8000-000000000971',
  source: 'book',
  fileName: 'trial-holdings.xlsx',
  receivedAt: EVENING,
  receivedBy: 'Sample Operations One',
  status: 'promoted',
  rows: [],
  sheets: [],
  counts: { new: 0, changed: 0, unchanged: 0, problem: 0 },
  findings: [],
  duplicate: false,
};
/** A total of that file, given that evening and answered as late. */
const total = {
  sheet: 'Holdings',
  measure: 'paidIn',
  currency: 'USD',
  given: '30000000',
  by: 'Sample Operations One',
  at: EVENING,
  reason: { text: 'One is sold.', by: 'Sample Approver One', at: EVENING, inBook: '1' },
};

const approvedWording = version({
  id: VID.classNow,
  code: 'classification',
  version: 2,
  text: 'Trial wording.',
  approvedBy: PERSON.approver,
  approvedAt: EVENING,
});
const withdrawnStatistic = statistic({
  id: SID.withdrawn,
  asOf: '2025-03-31',
  value: '4',
  state: 'Withdrawn',
  proposedAt: EVENING,
  approvedAt: EVENING,
  withdrawnBy: PERSON.approver,
  withdrawnAt: EVENING,
  withdrawReason: 'Counted twice',
});

/** Taking that file back, asked for and approved that evening. */
const takingBack: TakeBackRequest = {
  id: '00000000-0000-4000-8000-000000000972',
  state: 'Done',
  reason: 'A test file',
  restOnly: false,
  askedBy: 'Sample Operations One',
  isOwn: false,
  askedAt: EVENING,
  decidedBy: 'Sample Approver One',
  decidedAt: EVENING,
  decisionReason: null,
  result: { left: [{ called: 'funds', count: 3 }], wentBack: 0, stayed: [] },
};
/** Two records that were made one, asked for and approved that evening. */
const joining: DoubleRequest = {
  id: '00000000-0000-4000-8000-000000000973',
  what: 'join',
  state: 'Done',
  reason: 'One and the same',
  stays: '00000000-0000-4000-8000-000000000974',
  takes: [],
  apart: false,
  askedBy: 'Sample Operations One',
  isOwn: false,
  askedAt: EVENING,
  decidedBy: 'Sample Approver One',
  decidedAt: EVENING,
  decisionReason: null,
};
const twoOfThem = {
  kind: 'sponsor' as const,
  stays: { id: joining.stays, name: 'Trial Gull Partners', sponsor: null },
  leaves: {
    id: '00000000-0000-4000-8000-000000000975',
    name: 'Trial Gull Partners LLC',
    sponsor: null,
  },
};
/** A row of a file that somebody turned down. */
const turnedDown = {
  status: 'rejected',
  decided: { by: 'Sample Approver One', at: EVENING, reason: 'Sold before' },
} as BookRow;

/** What the pages say of a moment of that evening, each by the words it says it in. */
const SAID: readonly [string, () => (string | null)[]][] = [
  ['who approved a version of a wording', () => [versionApproval(approvedWording)]],
  [
    'who proposed, approved and withdrew a statistic',
    () => statisticFacts(withdrawnStatistic, '2025-08-19').slice(2),
  ],
  ['when a file of the book was taken in', () => [fileSentence(taken)]],
  [
    'who gave a total of it, and who added its rows all the same',
    () => givenWords(hold(new ControlTotals(taken), total)),
  ],
  ['who turned a row of it down', () => [becameWords(turnedDown)]],
  [
    'who asked for a file to be taken back, and what became of it',
    () => [
      takeBack.askedWords(takingBack),
      takeBack.decidedWords(takingBack),
      takeBack.takenBackWords(
        { at: EVENING, by: takingBack.askedBy, reason: takingBack.reason, isPart: false },
        'book',
      ),
      takeBack.setAsideWords({ at: EVENING, by: takingBack.askedBy, replacedBy: null }),
      takeBack.originWords({
        fileId: taken.id,
        source: 'entry',
        fileName: 'Sponsor form',
        at: EVENING,
        by: takingBack.askedBy,
        added: true,
        rows: 1,
      }),
    ],
  ],
  [
    'who asked for two records to be one, and since when they are',
    () => [
      doubles.askedWords(joining),
      doubles.decidedWords(joining),
      doubles.waitingWords({ ...twoOfThem, ...joining, stays: twoOfThem.stays }),
      doubles.joinedWords({ ...twoOfThem, at: EVENING, by: joining.decidedBy }),
    ],
  ],
  ['when a quarter was approved', () => [approvedOnText(EVENING)]],
  ['when a valuation was approved', () => [approvedOn(EVENING)]],
  ['when a valuation of the position was approved', () => [formatDate(datePart(EVENING))]],
  ['who entered a base case', () => [byLine({ name: 'Sample Analyst One' }, EVENING)]],
  [
    'who said that these are all the classes',
    () => {
      const { company, classes } = securitiesFixture();
      const { said } = company;
      if (said === null) throw new Error('somebody has said it');
      return [wholeWords({ ...company, said: { ...said, at: EVENING } }, classes)];
    },
  ],
  [
    'who approved the terms of a class',
    () =>
      classHistory(historyFixture({ versions: [versionOf({ approvedAt: EVENING })] }), []).map(
        ({ who }) => who,
      ),
  ],
  ['when wire instructions were proposed', () => [formatDate(dayOfWire(EVENING))]],
  ['when a file was received', () => [dayOfFile(EVENING)]],
  ['when a document was received', () => [dayOfDocument(EVENING)]],
];

describe('a page on a computer in Chicago', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    route.search = {};
  });

  it.each(SAID)('says %s by the day it was here', (_what, say) => {
    const said = say();
    expect(said).not.toHaveLength(0);
    for (const words of said) expect(words).toMatch(/Aug 19, 2025/);
    expect(said.join()).not.toContain('Aug 20');
  });

  it.each([
    ['a portal in the same zone', '2025-08-19', 'Aug 19, 2025'],
    // A server in UTC would refuse the day it was here: a file is not sent before its release.
    ['a server that was a day ahead', '2025-08-20', 'Aug 20, 2025'],
  ])(
    'offers the day %s says a package was released as the day its file was sent',
    async (_where, releasedOn, words) => {
      const detail = overriddenDetailFixture({
        id: PKG_ID.released,
        state: 'Released',
        reviewer: PKG_PERSON.approver,
        approvedAt: '2025-08-18T14:05:00.000Z',
        releasedBy: PKG_PERSON.operations,
        releasedAt: EVENING,
        releasedOn,
        contentHash: 'a1b2c3d4'.repeat(8),
        rowVersion: 7,
        files: [packageFileFixture()],
      });
      params.id = detail.id;
      mockApi({
        [`/api/v1/report-packages/${detail.id}`]: ok(detail),
        '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
      });
      renderWithQuery(<PackageDetailPage />);
      await userEvent.click(await screen.findByRole('button', { name: 'Record a distribution' }));
      const form = await screen.findByTestId('package-distribution-form');
      expect(within(form).getByLabelText(/^Sent on/)).toHaveValue(releasedOn);
      expect(form).toHaveTextContent(`Not before the release on ${words}, and not after today.`);
    },
  );

  it('what was said is on the day the answer gives, and put right on the day it was here', async () => {
    const sponsor = { id: ID.sponsor1, name: 'Trial Sponsor' };
    const message = theirNote(1, {
      type: 'email',
      note: null,
      aiSummary: 'They confirmed the date of the close.',
      occurredAt: EVENING,
      occurredOn: '2025-08-19',
    });
    mockApi({
      [`/api/v1/sponsors/${sponsor.id}/contacts`]: ok({
        items: [
          {
            ...CONTACTS[0],
            email: 'ines.halloran@example.com',
            interactions: 1,
            lastInteractionAt: EVENING,
            lastInteractionOn: '2025-08-19',
          },
        ],
      }),
      [`/api/v1/sponsors/${sponsor.id}/interactions`]: ok(
        pageOfNotes([
          message,
          noteFixture(2, { occurredAt: '2025-08-18T12:00:00.000Z', correctedAt: EVENING }),
        ]),
      ),
    });
    renderWithQuery(<SponsorRelationships sponsor={sponsor} />);
    expect(await screen.findByRole('row', { name: /^Ines Halloran/ })).toHaveTextContent(
      'Aug 19, 2025',
    );
    const [email, call] = within(
      await screen.findByRole('list', { name: 'Interactions' }),
    ).getAllByRole('listitem');
    expect(email).toHaveTextContent(/^Aug 19, 2025Email/);
    expect(call).toHaveTextContent(/^Aug 18, 2025Call.*Corrected Aug 19, 2025/);
  });

  it('a new version of a package says the day the last one was released here', async () => {
    route.search = { correct: PKG_ID.released };
    mockApi({
      [ME]: ok(rolePrincipal(['investor_relations'])),
      '/api/v1/clients': ok(packageClientsFixture()),
      '/api/v1/report-packages': ok(
        packageListFixture([
          packageRowFixture({ id: PKG_ID.released, state: 'Released', releasedAt: EVENING }),
        ]),
      ),
    });
    renderWithQuery(<PackagesPage />);
    const form = await screen.findByTestId('package-start-form');
    expect(within(form).getByText(/^Version 1 was released on Aug 19, 2025 /)).toBeVisible();
  });

  it('a record of the book was last changed on the day it was here, in the list and beside it', async () => {
    params.kind = 'vehicle';
    const [vehicle] = mockBookApi().records('vehicle');
    if (vehicle === undefined) throw new Error('there is a vehicle on record');
    vehicle.updatedAt = EVENING;
    renderWithQuery(<RecordListPage />);
    const name = await screen.findByRole('button', { name: vehicle.title });
    expect(name.closest('tr')).toHaveTextContent('Aug 19, 2025');
    await userEvent.click(name);
    const dialog = await screen.findByRole('dialog', { name: vehicle.title });
    expect(await within(dialog).findByText('Aug 19, 2025')).toBeVisible();
  });

  it('a closing was confirmed on the day it was here', async () => {
    params.id = OPP_ID.closing;
    mockApi({
      [ME]: ok(rolePrincipal(['viewer'])),
      [PIPE_PATHS.opportunity(OPP_ID.closing)]: ok(closingOpportunityFixture()),
      [PIPE_PATHS.closing(PIPE_ID.closing)]: ok({
        ...confirmedClosingFixture(),
        opsConfirmedAt: EVENING,
      }),
    });
    renderWithQuery(<ClosingPage />);
    const record = await screen.findByTestId('closing-record');
    expect(record).toHaveTextContent('Aug 19, 2025');
    expect(record).not.toHaveTextContent('Aug 20, 2025');
    // The time of day is the one of this computer, and says which zone that is.
    expect(within(record).getByTitle('Aug 19, 2025 20:00:00 CDT')).toBeVisible();
  });

  it('a change was asked for on the day it was here, and takes effect on its own', async () => {
    mockApi({
      [ME]: ok(rolePrincipal(['viewer'])),
      '/api/v1/change-requests?limit=200': ok(
        changeRequestPageFixture([
          changeRequestRowFixture({ createdAt: EVENING, effectiveDate: '2025-08-20' }),
        ]),
      ),
      '/api/v1/data-health': ok(dataHealthFixture()),
    });
    renderWithQuery(<ChangeRequestsPage />);
    const table = await screen.findByRole('table', { name: 'Change requests' });
    expect(within(table).getByText('Aug 19, 2025')).toBeVisible();
    expect(within(table).getByText('Effective Aug 20, 2025')).toBeVisible();
  });

  it('a document of no period is offered with the day it came in here', async () => {
    mockApi({
      [ME]: ok(rolePrincipal(['deal_team'])),
      '/api/v1/documents': ok(
        documentPageFixture([memoFixture({ receivedAt: EVENING, periodEnd: null })]),
      ),
    });
    renderWithQuery(
      <DocumentField
        label="Evidence"
        value={null}
        onChange={() => undefined}
        onAdding={() => undefined}
        opportunityId={DEAL.id}
      />,
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Evidence' }));
    expect(await screen.findByRole('option')).toHaveTextContent('Aug 19, 2025');
  });

  it('a list that is taken away is named by the day it is for the person', () => {
    expect(fileNameOf('Pipeline', { at: EVENING })).toBe('pipeline-2025-08-19.xlsx');
  });

  it('the audit trail tells its times in UTC, for several people read it against each other', async () => {
    const [event] = auditPageFixture().items;
    if (event === undefined) throw new Error('there is an event');
    mockApi({
      '/api/v1/audit/events': ok(auditPageFixture({ items: [{ ...event, at: EVENING }] })),
      '/api/v1/audit/choices': ok({ people: [], actions: [] }),
    });
    renderWithQuery(<AuditPage />);
    const table = await screen.findByRole('table', { name: 'Audit events' });
    expect(within(table).getByText('Aug 20, 2025 01:00:00 UTC')).toBeVisible();
  });

  it('an issued weekly report goes by its issue time in UTC, as its files do', async () => {
    const issue = {
      id: '00000000-0000-4000-8000-000000000972',
      asOf: '2025-08-19',
      periodEnd: '2025-06-30',
      contentHash: 'ab12'.repeat(16),
      positionsHeld: 3,
      positionsReadable: 5,
      issuedBy: 'Sample Operations One',
      issuedAt: EVENING,
      files: [],
    };
    const inUtc = 'Aug 20, 2025 01:00:00 UTC';
    const report = weeklyReportFixture({ preparedFor: 'Sample Operations One' });
    mockApi({
      [ME]: ok(rolePrincipal(['viewer'])),
      '/api/v1/reports/weekly': ok(report),
      '/api/v1/reports/weekly/issues': ok({ items: [issue] }),
      [`/api/v1/reports/weekly/issues/${issue.id}`]: ok({
        ...issue,
        report: issuedWeeklyReport.parse(report),
      }),
    });
    renderWithQuery(<WeeklyReportPage />);
    const table = await screen.findByRole('table', { name: 'Issued reports' });
    expect(
      within(table).getByRole('link', { name: `Aug 19, 2025, issued ${inUtc}` }),
    ).toBeVisible();
    expect(within(table).getByRole('cell', { name: inUtc })).toBeVisible();
    cleanup();
    params.id = issue.id;
    renderWithQuery(<WeeklyIssuePage />);
    expect(await screen.findByTestId('weekly-issue-record')).toHaveTextContent(`Issued ${inUtc}`);
    expect(screen.getByTestId('weekly-issue-header')).toHaveTextContent(`Issue time ${inUtc}`);
  });
});
