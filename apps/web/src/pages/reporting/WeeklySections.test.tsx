import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { issuedWeeklyReport, weeklyIssueDetail, weeklyReport } from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { weeklyIrrFootnotes } from '@pb/report-engine';
import { mockApi, ok } from '../../test/api-mock.js';
import { NO_RATE } from '../../test/fixtures-currency.js';
import { renderWithQuery } from '../../test/render.js';
import { uuid, weeklyReportFixture } from '../assistants/test-support.js';
import { WeeklyIssuePage, WeeklyReportPage } from './Reporting.js';

/*
 * The pipeline section and the schedule of investments of the weekly report (decision 0031, As
 * built: S38), on the live page and on an issue, which share one set of sections. Every figure
 * is the report's own: the page lays them out and adds nothing up.
 */

const ISSUE_ID = uuid(901);

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: ISSUE_ID }),
}));

const WEEKLY = '/api/v1/reports/weekly';
const ISSUE = `${WEEKLY}/issues/${ISSUE_ID}`;

type Pipeline = NonNullable<WeeklyReport['pipeline']>;
type Line = Pipeline['opportunities'][number];
type ScheduleLine = WeeklyReport['schedule'][number]['lines'][number];

const empty = (stage: Pipeline['stages'][number]['stage']): Pipeline['stages'][number] => ({
  stage,
  count: 0,
  totals: [],
  unrecorded: 0,
});

const deal = (n: number, name: string, over: Partial<Line> = {}): Line => ({
  opportunityId: uuid(n),
  name,
  companyName: `${name.replace('Project ', '')} Holdings`,
  sponsorName: 'Saltmarsh Capital',
  sponsorId: uuid(90),
  dealTypeLabel: 'Co-investment',
  stage: 'Screening',
  targetCommitment: '25000000.00',
  currency: 'USD',
  stageEnteredOn: '2025-06-02',
  daysInStage: 28,
  agingDays: 30,
  aging: false,
  ...over,
});

/** Three deals in Screening (one with no target, one in euros) and one aging in Diligence. */
const pipeline: Pipeline = {
  activityDays: 7,
  stages: [
    empty('Sourced'),
    {
      stage: 'Screening',
      count: 3,
      totals: [
        { currency: 'EUR', total: '10000000.00' },
        { currency: 'USD', total: '25000000.00' },
      ],
      unrecorded: 1,
    },
    empty('Prescreen'),
    {
      stage: 'Diligence',
      count: 1,
      totals: [{ currency: 'USD', total: '40000000.00' }],
      unrecorded: 0,
    },
    empty('IC'),
    empty('Approved'),
    empty('Closing'),
  ],
  opportunities: [
    deal(41, 'Project Kestrel', { targetCommitment: null }),
    deal(42, 'Project Osprey'),
    deal(43, 'Project Tern', { targetCommitment: '10000000.00', currency: 'EUR' }),
    deal(44, 'Project Heron', {
      stage: 'Diligence',
      dealTypeLabel: 'Continuation vehicle',
      sponsorName: 'Driftwood Equity',
      targetCommitment: '40000000.00',
      stageEnteredOn: '2025-03-27',
      daysInStage: 95,
      agingDays: 90,
      aging: true,
    }),
  ],
  moves: [
    {
      opportunityId: uuid(45),
      name: 'Project Plover',
      companyName: 'Plover Foods',
      sponsorName: 'Saltmarsh Capital',
      sponsorId: uuid(90),
      fromStage: 'Diligence',
      toStage: 'Passed',
      movedOn: '2025-06-27',
      passReason: 'Valuation too high',
    },
    {
      opportunityId: uuid(46),
      name: 'Project Shearwater',
      companyName: 'Shearwater Labs',
      sponsorName: 'Driftwood Equity',
      sponsorId: uuid(91),
      fromStage: 'Screening',
      toStage: 'Passed',
      movedOn: '2025-06-28',
      passReason: null,
    },
    {
      opportunityId: uuid(47),
      name: 'Project Gannet',
      companyName: 'Gannet Freight',
      sponsorName: 'Saltmarsh Capital',
      sponsorId: uuid(90),
      fromStage: 'Closing',
      toStage: 'Closed',
      movedOn: '2025-06-30',
      passReason: null,
    },
  ],
};

const line = (
  n: number,
  investmentNumber: string,
  companyName: string,
  over: Partial<ScheduleLine> = {},
): ScheduleLine => ({
  investmentId: uuid(n),
  investmentNumber,
  companyName,
  invested: '12000000.00',
  distributions: '5000000.00',
  nav: '18000000.00',
  grossMoic: '1.92',
  grossIrr: '0.181',
  irrFlag: null,
  ...over,
});

/**
 * The lines do not add up to their vehicle's row on purpose: the vehicle's row is byVehicle's
 * own, so a page that added the lines up would show other figures.
 */
const schedule: WeeklyReport['schedule'] = [
  {
    vehicleId: uuid(11),
    vehicleName: 'Beach Co-Invest Fund I',
    lines: [
      line(31, 'PB-0007', 'Harbor Analytics'),
      line(32, 'PB-0012', 'Dune Logistics', {
        invested: '8000000.00',
        distributions: '0.00',
        nav: null,
        grossMoic: null,
        grossIrr: null,
        irrFlag: 'no_valuation',
      }),
    ],
  },
  {
    vehicleId: uuid(12),
    vehicleName: 'Beach Credit Partners',
    lines: [
      line(33, 'PB-0015', 'Tidewater Foods', {
        invested: '10000000.00',
        distributions: '0.00',
        nav: '10000000.00',
        grossMoic: '1.00',
        grossIrr: '0.35',
        irrFlag: 'short_period',
      }),
    ],
  },
];

const report = (over: Partial<WeeklyReport> = {}): WeeklyReport =>
  weeklyReportFixture({ pipeline, schedule, ...over });

async function live(over: Partial<WeeklyReport> = {}): Promise<void> {
  mockApi({ [WEEKLY]: ok(report(over)) });
  renderWithQuery(<WeeklyReportPage />);
  await screen.findByTestId('weekly-tiles');
}

/** The text of each cell of a table's body rows, row by row. */
const bodyRows = (table: HTMLElement): string[][] =>
  [...table.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? ''),
  );

const headers = (table: HTMLElement): string[] =>
  within(table)
    .getAllByRole('columnheader')
    .map((th) => th.textContent ?? '');

/** The visible text of a cell: its placeholder or figure, less what only a screen reader reads. */
const shown = (cell: Element): string =>
  [...cell.childNodes]
    .filter(
      (node) => !(node instanceof HTMLElement && node.classList.contains('pb-visually-hidden')),
    )
    .map((node) => node.textContent ?? '')
    .join('');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the pipeline section of the weekly report', () => {
  it('parses its fixtures with the contracts', () => {
    expect(() => weeklyReport.parse(report())).not.toThrow();
  });

  it('counts each live stage and shows its recorded targets, one total a currency, and how many deals have none', async () => {
    await live();
    const table = screen.getByRole('table', { name: 'Pipeline by stage' });
    expect(headers(table)).toEqual(['Stage', 'Deals', 'Total target', 'Deals without a target']);
    const rows = bodyRows(table);
    expect(rows.map((r) => r[0])).toEqual([
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Approved',
      'Closing',
    ]);
    const screening = within(table).getByRole('row', { name: /^Screening/ });
    // Two currencies are two totals, each on its own line: never added together.
    expect(within(screening).getByText('EUR 10.0M')).toBeVisible();
    expect(within(screening).getByText('$25.0M')).toBeVisible();
    expect(rows[1]?.[1]).toBe('3');
    expect(rows[1]?.[3]).toBe('1');
    expect(rows[3]?.slice(1)).toEqual(['1', '$40.0M', '0']);
    // A stage with no deal has no total: the placeholder with its reason, never a zero.
    const sourcedTotal = table.querySelectorAll('tbody tr')[0]?.querySelectorAll('td')[1];
    expect(sourcedTotal).toHaveClass('is-missing');
    expect(sourcedTotal).toHaveAttribute('title', 'No deal in this stage');
    expect(shown(sourcedTotal!)).toBe('-');
    expect(table.querySelector('tfoot')).toBeNull();
  });

  it('lists every live deal on one line with its target, its stage and its days in stage, aging marked', async () => {
    await live();
    const table = screen.getByRole('table', { name: 'Live deals' });
    expect(headers(table)).toEqual([
      'Deal',
      'Company',
      'Sponsor',
      'Deal type',
      'Stage',
      'Target',
      'Days in stage',
    ]);
    const rows = bodyRows(table);
    expect(rows.map((r) => r[0])).toEqual([
      'Project Kestrel',
      'Project Osprey',
      'Project Tern',
      'Project Heron',
    ]);
    // A deal opens at its pipeline page.
    expect(within(table).getByRole('link', { name: 'Project Heron' })).toHaveAttribute(
      'href',
      `/pipeline/${uuid(44)}`,
    );
    expect(rows[3]?.slice(1, 5)).toEqual([
      'Heron Holdings',
      'Driftwood Equity',
      'Continuation vehicle',
      'Diligence',
    ]);
    // A target in its own currency; one not recorded is the placeholder with its reason.
    expect(rows[2]?.[5]).toBe('EUR 10.0M');
    const missing = table.querySelectorAll('tbody tr')[0]?.querySelectorAll('td')[4];
    expect(missing).toHaveAttribute('title', 'Target not recorded');
    expect(shown(missing!)).toBe('-');
    expect(missing).toHaveTextContent('- Target not recorded');
    // Past its stage's guide a deal's days carry the watch dot and the guide in their title.
    const heron = table.querySelectorAll('tbody tr')[3]?.querySelectorAll('td')[5];
    expect(heron).toHaveAttribute('title', 'Over the 90-day guide for Diligence');
    expect(within(heron as HTMLElement).getByText('95')).toHaveClass('pb-badge-watch');
    const kestrel = table.querySelectorAll('tbody tr')[0]?.querySelectorAll('td')[5];
    expect(kestrel).not.toHaveAttribute('title');
    expect(kestrel?.querySelector('.pb-badge')).toBeNull();
    expect(kestrel).toHaveTextContent('28');
  });

  it('lists the deals closed or passed in the window, with the move, its date and a pass reason', async () => {
    await live();
    expect(
      screen.getByRole('heading', { name: 'Closed or passed in the 7 days to the as-of date' }),
    ).toBeVisible();
    const table = screen.getByRole('table', { name: 'Closed or passed' });
    expect(headers(table)).toEqual(['Deal', 'Company', 'Sponsor', 'Moved', 'Date', 'Pass reason']);
    const rows = bodyRows(table);
    expect(rows[0]).toEqual([
      'Project Plover',
      'Plover Foods',
      'Saltmarsh Capital',
      'Diligence to Passed',
      'Jun 27, 2025',
      'Valuation too high',
    ]);
    // A close has no pass reason; a pass with none on record says so.
    expect(rows[2]).toEqual([
      'Project Gannet',
      'Gannet Freight',
      'Saltmarsh Capital',
      'Closing to Closed',
      'Jun 30, 2025',
      '',
    ]);
    const unknown = table.querySelectorAll('tbody tr')[1]?.querySelectorAll('td')[4];
    expect(unknown).toHaveAttribute('title', 'Pass reason not on record');
    expect(shown(unknown!)).toBe('-');
    expect(within(table).getByRole('link', { name: 'Project Gannet' })).toHaveAttribute(
      'href',
      `/pipeline/${uuid(47)}`,
    );
  });

  it('shows the placeholder with its reason for a stage whose deals have no target recorded', async () => {
    await live({ pipeline: weeklyReportFixture().pipeline });
    const table = screen.getByRole('table', { name: 'Pipeline by stage' });
    const screening = table.querySelectorAll('tbody tr')[1]?.querySelectorAll('td');
    expect(screening?.[0]).toHaveTextContent('1');
    expect(shown(screening![1]!)).toBe('-');
    expect(screening?.[1]).toHaveAttribute('title', 'No deal in this stage has a target recorded');
    expect(screening?.[2]).toHaveTextContent('1');
  });

  it('says in plain words when no deal is live, and when none closed or passed in the window', async () => {
    await live({
      pipeline: {
        activityDays: 14,
        stages: pipeline.stages.map((s) => empty(s.stage)),
        opportunities: [],
        moves: [],
      },
    });
    // The stage summary and the list of live deals are empty for one reason, said once.
    expect(screen.getByTestId('pipeline-live-empty')).toHaveTextContent(
      'No live deals. No deal was in a stage from Sourced to Closing on Jun 30, 2025.',
    );
    expect(screen.queryByRole('table', { name: 'Pipeline by stage' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Live deals' })).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Closed or passed in the 14 days to the as-of date' }),
    ).toBeVisible();
    expect(screen.getByTestId('pipeline-moves-empty')).toHaveTextContent(
      'Nothing closed or passed. No deal moved to Closed or Passed in the 14 days to Jun 30, 2025.',
    );
    expect(screen.queryByRole('table', { name: 'Closed or passed' })).toBeNull();
  });
});

describe('the pipeline section for a role that does not read the pipeline', () => {
  it('says so in one line, and the schedule is there as before (SEC-5.4)', async () => {
    await live({ pipeline: null });
    const section = screen.getByTestId('weekly-pipeline');
    expect(within(section).getByRole('heading', { name: 'Pipeline' })).toBeVisible();
    expect(screen.getByTestId('pipeline-not-visible')).toHaveTextContent(
      'The pipeline: not visible to your role',
    );
    expect(within(section).queryAllByRole('table')).toEqual([]);
    expect(screen.getByRole('table', { name: 'Schedule of investments' })).toBeVisible();
  });
});

describe('the schedule of investments of the weekly report', () => {
  it('is one table: each vehicle as a heading row with its own figures, then its positions by number', async () => {
    await live();
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    expect(headers(table)).toEqual([
      'Position',
      'Invested',
      'Distributions',
      'NAV',
      'Gross MOIC',
      'Gross IRR',
    ]);
    const rows = bodyRows(table);
    expect(rows.map((r) => r[0])).toEqual([
      'Beach Co-Invest Fund ICo invest fund',
      'PB-0007 Harbor Analytics',
      'PB-0012 Dune Logistics',
      'Beach Credit PartnersCredit fund',
      'PB-0015 Tidewater Foods',
    ]);
    // The vehicle's row is byVehicle's own: the lines are not added up in the page. The report
    // holds no IRR for a vehicle, so its cell is the placeholder and says why.
    expect(rows[0]?.slice(1)).toEqual([
      '$20.0M',
      '$5.0M',
      '$30.0M',
      '1.75x',
      '- Not worked out per vehicle',
    ]);
    const vehicleIrr = table.querySelector('tbody tr.pb-group-row td:last-child');
    expect(vehicleIrr).toHaveAttribute('title', 'Not worked out per vehicle');
    expect(vehicleIrr).toHaveClass('is-missing');
    const vehicle = within(table).getByRole('rowheader', { name: /^Beach Co-Invest Fund I/ });
    expect(vehicle).toHaveAttribute('scope', 'rowgroup');
    expect(rows[1]?.slice(1)).toEqual(['$12.0M', '$5.0M', '$18.0M', '1.92x', '18.1%']);
    // A position opens at its workspace.
    expect(within(table).getByRole('link', { name: 'PB-0012 Dune Logistics' })).toHaveAttribute(
      'href',
      `/portfolio/${uuid(32)}`,
    );
    // The total is the report's own, in the table's foot.
    const foot = table.querySelector('tfoot');
    expect(within(foot as HTMLElement).getByRole('rowheader', { name: 'Total' })).toBeVisible();
    expect([...(foot?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent)).toEqual([
      '$30.0M',
      '$5.0M',
      '$40.0M',
      '1.50x',
      '14.2%',
    ]);
  });

  it('shows a missing figure as the placeholder with its reason, never a zero, and the word for an IRR that is not meaningful', async () => {
    await live();
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    const cells = (index: number): HTMLElement[] => [
      ...(table.querySelectorAll('tbody tr')[index]?.querySelectorAll('td') ?? []),
    ];
    const [, , nav, moic, irr] = cells(2);
    expect(shown(nav!)).toBe('-');
    expect(nav).toHaveAttribute('title', 'No Locked valuation on or before the as-of date');
    expect(nav).toHaveTextContent('- No Locked valuation on or before the as-of date');
    expect(shown(moic!)).toBe('-');
    expect(moic).toHaveAttribute(
      'title',
      'Not calculable: no Locked valuation on or before the as-of date',
    );
    expect(shown(irr!)).toBe('-');
    expect(irr).toHaveAttribute('title', 'Not calculable: a position has no Locked valuation');
    // A figure that is there, zero included, is shown as it is.
    expect(cells(2)[1]).toHaveTextContent('$0.0M');
    const tidewater = cells(4);
    expect(shown(tidewater[4]!)).toBe('NM');
    expect(tidewater[4]).toHaveAttribute(
      'title',
      'Not meaningful: the cash flows cover less than the minimum period',
    );
  });

  it('says that payments are missing, not that nothing was paid in', async () => {
    const [vehicle] = schedule;
    const line = vehicle!.lines[0]!;
    await live({
      schedule: [
        {
          ...vehicle!,
          lines: [
            {
              ...line,
              invested: null,
              distributions: null,
              grossMoic: null,
              grossIrr: null,
              irrFlag: 'payments_missing',
            },
          ],
        },
      ],
    });
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    const row = [...table.querySelectorAll('tbody tr')].find((r) =>
      r.textContent?.includes(line.investmentNumber),
    );
    const [invested, distributions, , moic, irr] = row!.querySelectorAll('td');
    for (const cell of [invested, distributions])
      expect(cell).toHaveAttribute('title', 'Payments missing from the record');
    expect(moic).toHaveAttribute('title', 'Not calculable: payments missing from the record');
    expect(irr).toHaveAttribute('title', 'Not calculable: payments are missing from the record');
  });

  it('says that what was received is not on record, and why a vehicle and the total are open', async () => {
    const [first, second] = schedule;
    const [kept, line] = first!.lines;
    const report = weeklyReportFixture();
    const [row, ...rows] = report.byVehicle;
    await live({
      summary: { ...report.summary, distributions: null, grossMoic: null, dpi: null, tvpi: null },
      byVehicle: [{ ...row!, distributions: null, grossMoic: null }, ...rows],
      schedule: [
        {
          ...first!,
          lines: [
            kept!,
            {
              ...line!,
              invested: '4000000',
              distributions: null,
              nav: '5000000',
              grossMoic: null,
              grossIrr: null,
              irrFlag: 'undated_flows',
            },
          ],
        },
        second!,
      ],
    });
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    const cellsOf = (name: string): (string | null)[] => {
      const found = [...table.querySelectorAll('tr')].find((r) => r.textContent?.includes(name));
      return [...found!.querySelectorAll('td')].map((cell) => cell.textContent);
    };
    expect(cellsOf(line!.investmentNumber).slice(0, 4)).toEqual([
      '$4.0M',
      '- What was received is not on record',
      '$5.0M',
      '- Not calculable: what was received is not on record',
    ]);
    const vehicle = '- Not calculable: 1 of 2 positions has no figure for what was received';
    expect(cellsOf(first!.vehicleName).slice(0, 4)).toEqual(['$20.0M', vehicle, '$30.0M', vehicle]);
    const all = '1 of 3 positions has no figure for what was received';
    const total = `- Not calculable: ${all}`;
    expect(cellsOf('Total').slice(0, 4)).toEqual(['$30.0M', total, '$40.0M', total]);
    // The same under the tiles, once, with where the reader finds which ones.
    expect(screen.getByTestId('weekly-open')).toHaveTextContent(`${all}. The footnotes say which.`);
    const vehicles = screen.getByRole('table', { name: 'By vehicle' });
    const [byVehicle] = [...vehicles.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((cell) => cell.textContent),
    );
    expect(byVehicle?.slice(2)).toEqual(['$20.0M', vehicle, '$30.0M', vehicle]);
  });

  it('is in US dollars throughout, and says which position is kept in another currency', async () => {
    const [first, second] = schedule;
    const [kept, waiting] = first!.lines;
    const report = weeklyReportFixture();
    const [row, ...rows] = report.byVehicle;
    await live({
      summary: { ...report.summary, distributions: null, grossMoic: null, dpi: null, tvpi: null },
      byVehicle: [{ ...row!, distributions: null, grossMoic: null }, ...rows],
      schedule: [
        {
          ...first!,
          lines: [
            { ...kept!, converted: { from: 'GBP' } },
            {
              ...waiting!,
              invested: '4000000',
              distributions: null,
              nav: '5000000',
              grossMoic: null,
              grossIrr: null,
              irrFlag: 'rate_missing',
              converted: { from: 'EUR', open: ['received', 'irr'], ratesMissing: NO_RATE },
            },
          ],
        },
        second!,
      ],
    });
    expect(screen.getByText('In US dollars')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    const rowOf = (name: string): Element =>
      [...table.querySelectorAll('tr')].find((r) => r.textContent?.includes(name))!;
    const cellsOf = (name: string): (string | null)[] =>
      [...rowOf(name).querySelectorAll('td')].map((cell) => cell.textContent);
    expect(rowOf(kept!.investmentNumber).querySelector('.pb-cell-sub')).toHaveTextContent(
      'Kept in GBP',
    );
    // What waits is open and names its rate; it is not said to be off the record.
    const rate = 'No exchange rate for EUR on Jun 30, 2022';
    expect(cellsOf(waiting!.investmentNumber)).toEqual([
      '$4.0M',
      `- ${rate}`,
      '$5.0M',
      '- Not calculable: no exchange rate for EUR on Jun 30, 2022',
      `- ${rate}`,
    ]);
    const all = '1 of 3 positions has no exchange rate for EUR on Jun 30, 2022';
    expect(cellsOf(first!.vehicleName)[1]).toBe(
      '- Not calculable: 1 of 2 positions has no exchange rate for EUR on Jun 30, 2022',
    );
    expect(cellsOf('Total')[1]).toBe(`- Not calculable: ${all}`);
    expect(screen.getByTestId('weekly-open')).toHaveTextContent(`${all}. The footnotes say which.`);
    // A mover is one of these positions, and one in US dollars says nothing of it.
    const movers = screen.getByRole('table', { name: 'Movers' });
    const under = [...movers.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('.pb-cell-sub')].map((sub) => sub.textContent),
    );
    expect(under).toEqual([['Kept in GBP'], ['Kept in EUR']]);
  });

  it('has no word of a currency where every position is kept in US dollars', async () => {
    await live();
    expect(document.body.textContent).not.toMatch(/In US dollars|Kept in|exchange rate/);
    const movers = screen.getByRole('table', { name: 'Movers' });
    expect(movers.querySelectorAll('.pb-cell-sub')).toHaveLength(0);
  });

  it('gives the first figure a multiple lacks as its reason, and adds nothing where all are there', async () => {
    const [first, second] = schedule;
    const report = weeklyReportFixture();
    const [row, ...rows] = report.byVehicle;
    await live({
      summary: { ...report.summary, nav: null, grossMoic: null, dpi: null, tvpi: null },
      byVehicle: [{ ...row!, nav: null, grossMoic: null }, ...rows],
      schedule: [first!, second!],
    });
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    const head = table.querySelectorAll('tr.pb-group-row')[0]!.querySelectorAll('td');
    const why = 'Not calculable: 1 of 2 positions has no Locked valuation';
    expect(head[2]).toHaveAttribute('title', why);
    expect(head[3]).toHaveAttribute('title', why);
    expect(screen.getByTestId('weekly-open')).toHaveTextContent(
      '1 of 3 positions has no Locked valuation. The footnotes say which.',
    );
    cleanup();
    await live();
    expect(screen.queryByTestId('weekly-open')).toBeNull();
  });

  it('speaks of the one position of a report as one, and sends nobody to look for which', async () => {
    const [vehicle] = schedule;
    const report = weeklyReportFixture();
    const open = { distributions: null, nav: null, grossMoic: null };
    await live({
      summary: { ...report.summary, ...open, dpi: null, tvpi: null },
      byVehicle: [{ ...report.byVehicle[0]!, ...open }],
      schedule: [{ ...vehicle!, lines: [{ ...vehicle!.lines[0]!, ...open }] }],
    });
    const cells = screen
      .getByRole('table', { name: 'Schedule of investments' })
      .querySelectorAll('tr.pb-group-row td');
    expect([...cells].slice(1, 3).map((cell) => cell.getAttribute('title'))).toEqual([
      'Not calculable: the one position has no figure for what was received',
      'Not calculable: the one position has no Locked valuation',
    ]);
    expect(screen.getByTestId('weekly-open')).toHaveTextContent(
      /^The one position has no figure for what was received and no Locked valuation\.$/,
    );
  });

  it('says neither that nothing was paid in nor that a payment is missing where it may be either', async () => {
    const [vehicle] = schedule;
    // With no Locked valuation the flag names that first, so the line cannot say which it is.
    const line = {
      ...vehicle!.lines[0]!,
      invested: null,
      distributions: null,
      nav: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'no_valuation' as const,
    };
    await live({ schedule: [{ ...vehicle!, lines: [line] }] });
    const table = screen.getByRole('table', { name: 'Schedule of investments' });
    const row = [...table.querySelectorAll('tbody tr')].find((r) =>
      r.textContent?.includes(line.investmentNumber),
    );
    const [invested, distributions] = row!.querySelectorAll('td');
    expect(invested).toHaveAttribute('title', 'No figure for what was paid in');
    expect(distributions).toHaveAttribute(
      'title',
      'Not calculable: no figure for what was paid in',
    );
  });

  it('says so when no position is held', async () => {
    await live({ schedule: [] });
    expect(screen.queryByRole('table', { name: 'Schedule of investments' })).toBeNull();
    expect(screen.getByTestId('schedule-empty')).toHaveTextContent(
      'No positions held. No position was held on Jun 30, 2025.',
    );
  });
});

describe('a flagged gross IRR on the page: the footnote says what the cell shows', () => {
  const FLAGS = [
    'short_period',
    'multiple_irr',
    'no_root',
    'same_sign',
    'insufficient_flows',
    'no_convergence',
    'no_valuation',
  ] as const;
  for (const flag of FLAGS)
    it(`${flag}: NM and a footnote that says so, or the placeholder and one that says it is not calculable`, async () => {
      const [vehicle] = schedule;
      const line = vehicle!.lines[0]!;
      const ref = line.investmentNumber;
      await live({
        schedule: [{ ...vehicle!, lines: [{ ...line, grossIrr: null, irrFlag: flag }] }],
        footnotes: weeklyIrrFootnotes({
          positions: [{ ref, irrFlag: flag, reason: 'a test reason' }],
          portfolio: null,
          word: 'NM',
        }),
      });
      const table = screen.getByRole('table', { name: 'Schedule of investments' });
      const row = [...table.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(ref));
      const irr = [...(row?.querySelectorAll('td') ?? [])].at(-1)!;
      const notes = screen.getByTestId('footnotes').textContent ?? '';
      expect(shown(irr) === 'NM').toBe(flag === 'short_period' || flag === 'multiple_irr');
      if (shown(irr) === 'NM') {
        expect(notes).toContain(`Gross IRR is shown as NM for ${ref} (a test reason).`);
        expect(notes).not.toContain('not calculable');
      } else {
        expect(shown(irr)).toBe('-');
        expect(notes).toContain(
          `Gross IRR is not calculable this quarter for ${ref} (a test reason).`,
        );
        expect(notes).not.toContain('shown as NM');
      }
    });
});

describe('the two sections on an issued report', () => {
  const issue = (over: Partial<WeeklyIssueDetail> = {}): WeeklyIssueDetail => ({
    id: ISSUE_ID,
    asOf: '2025-06-30',
    periodEnd: '2025-06-30',
    contentHash: 'ab12'.repeat(16),
    positionsHeld: 3,
    positionsReadable: 3,
    issuedBy: 'Ops One',
    issuedAt: '2025-07-01T15:30:00.000Z',
    files: [],
    report: issuedWeeklyReport.parse(report({ preparedFor: 'Ops One' })),
    ...over,
  });

  it('shows the pipeline and the schedule from the stored content', async () => {
    mockApi({ [ISSUE]: ok(weeklyIssueDetail.parse(issue())) });
    renderWithQuery(<WeeklyIssuePage />);
    await screen.findByTestId('weekly-tiles');
    expect(screen.getByRole('table', { name: 'Pipeline by stage' })).toBeVisible();
    expect(bodyRows(screen.getByRole('table', { name: 'Live deals' }))).toHaveLength(4);
    expect(bodyRows(screen.getByRole('table', { name: 'Schedule of investments' }))).toHaveLength(
      5,
    );
    expect(screen.queryByTestId('issue-before-sections')).toBeNull();
  });

  it('an issue of content version 1 shows what it holds and says once that the two sections came after it', async () => {
    const {
      pipeline: _pipeline,
      schedule: _schedule,
      ...kept
    } = report({ preparedFor: 'Ops One' });
    const before = weeklyIssueDetail.parse(issue({ report: kept }));
    expect(before.report.pipeline).toBeUndefined();
    mockApi({ [ISSUE]: ok(before) });
    renderWithQuery(<WeeklyIssuePage />);
    await screen.findByTestId('weekly-tiles');
    expect(screen.getByTestId('issue-before-sections')).toHaveTextContent(
      'The pipeline and the schedule of investments were added to the weekly report after this issue, so it holds neither.',
    );
    expect(screen.queryByRole('heading', { name: /^Pipeline/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: /^Schedule of investments/ })).toBeNull();
    // What it holds is shown as before.
    expect(screen.getByRole('table', { name: 'By vehicle' })).toBeVisible();
    expect(screen.getByRole('table', { name: 'Movers' })).toBeVisible();
  });
});
