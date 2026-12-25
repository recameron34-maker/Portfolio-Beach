import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { DealDossier, OpportunityDetail, OwnCommitment } from '@pb/contracts';
import type { ActionLog } from '../../lib/workflow.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { AmountsCurrency } from '../../lib/amounts.js';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { downloadOf, everyFile, exportRoute } from '../../test/downloads.js';
import {
  checkFixture,
  closingMonthFixture,
  comingBackFixture,
  DEAL_PATHS,
  decisionListFixture,
  decisionRowFixture,
  DOSSIER_ID,
  dossierFixture,
  earlierDealFixture,
  matchFixture,
  NO_COMMITTEE,
  offerLogFixture,
  passedDecisionFixture,
  PEOPLE,
  peopleFixture,
  splitVersionFixture,
  tallyFixture,
  voteFixture,
} from '../../test/fixtures-dossier.js';
import {
  OPP_ID,
  opportunityDetailFixture,
  PIPE_ID,
  PIPE_PATHS,
  taxonomyFixture,
} from '../../test/fixtures-pipeline.js';
import { rolePrincipal, vehicleListFixture } from '../../test/fixtures-valuations.js';
import { fundCommitmentFixture } from '../../test/fixtures-vehicles-sponsors.js';
import { euroRow } from '../../test/fixtures-currency.js';
import { ID, investmentFixture, pooledFixture } from '../../test/fixtures.js';
import { renderWithQuery } from '../../test/render.js';
import { OffersTab } from '../analytics/OffersTab.js';
import { SponsorComingBackCard, SponsorOffersCard } from '../sponsors/SponsorOffers.js';
import { ClosingMonthPage } from './ClosingMonth.js';
import { ComingBackPage } from './ComingBack.js';
import { OFFERS_BY_SPONSOR } from './deal-files.js';
import { BackgroundCard } from './DealBackground.js';
import { ConflictCard } from './DealConflict.js';
import { EarlierFundsCard, MemoryCard } from './DealMemory.js';
import { EndedCard } from './DealNext.js';
import { PapersCard } from './DealPapers.js';
import { SplitCard } from './DealSplit.js';
import { VotesCard } from './DealVotes.js';
import { DecisionsPage } from './Decisions.js';

vi.mock('../../app/env.js', () => ({ previewMode: true, privateMode: false }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/*
 * Every table of a deal, and of what all the deals say together, taken away (decision 0041, D31):
 * the file has the rows of the page in its order, each figure in full, and a gap where the page
 * has one.
 */

const log: ActionLog = { latest: null, entries: [], record: vi.fn(), list: vi.fn() };
/** A commitment of ours as the deals tell it: in the currency it was made in. */
const ownCommitment = (over: Partial<OwnCommitment> = {}): OwnCommitment => ({
  ...fundCommitmentFixture(),
  currency: 'USD',
  ...over,
});
const EXPORTS: MockRoutes = { '/api/v1/exports': exportRoute };

beforeEach(() => {
  registerTaxonomyLabels(taxonomyFixture().domains.flatMap((d) => d.terms));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearTaxonomyLabels();
});

describe('the tables beside a deal, taken away', () => {
  const show = (card: ReactElement): void => {
    mockApi({ [PIPE_PATHS.vehicles]: ok(vehicleListFixture()), ...EXPORTS });
    renderWithQuery(
      <TablesOf id={OPP_ID.diligence} name="Project Cove">
        {card}
      </TablesOf>,
    );
  };
  const detail = (overrides: Partial<OpportunityDetail> = {}): OpportunityDetail =>
    opportunityDetailFixture(overrides);
  const props = { roles: ['viewer'], userId: null, log };

  it('gives what is known from before: the deals, our positions and the funds', async () => {
    const dossier: DealDossier = dossierFixture({
      memory: {
        deals: [
          earlierDealFixture({
            sharedBy: ['sponsor', 'company_other_name'],
            followUp: {
              id: DOSSIER_ID.followUp,
              knownOn: '2025-04-01',
              what: 'Sold at a loss; the lender took it',
              source: 'Trade press',
              recordedBy: PEOPLE.LEAD,
            },
          }),
          earlierDealFixture({
            id: OPP_ID.closed,
            name: 'Project Reef',
            sharedBy: ['company'],
            stage: 'Closed',
            answer: 'taken',
            answeredOn: null,
            passReasonCode: null,
            passNote: null,
            conditions: ['A seat on the board', 'Legal review finished'],
          }),
          earlierDealFixture({ id: OPP_ID.ic, stage: 'IC', answer: 'open', answeredOn: null }),
        ],
        positions: [
          investmentFixture(),
          investmentFixture({
            id: ID.inv2,
            investmentNumber: 'INV-0002',
            companyName: 'Summit Care Group',
            nav: null,
            grossMoic: null,
            grossIrr: null,
          }),
        ],
        metrics: pooledFixture({ count: 2 }),
      },
      earlierFunds: {
        previousBy: 'stated',
        funds: [
          {
            id: DOSSIER_ID.fund,
            name: 'Example Growth Partners III',
            vintage: 2021,
            strategy: 'strategy.growth',
            size: '900000000.00',
            currency: 'USD',
            isPrevious: true,
            nextRaiseOn: '2025-10-01',
            investedShare: '0.725',
            investedAsOf: '2025-03-31',
            decidedBy: 'Harper Lindqvist',
            wantedToSee: 'A second exit',
            lastDecision: null,
            commitments: [ownCommitment({ amount: '25000000.55', tvpi: '1.42' })],
          },
          {
            id: PIPE_ID.sponsorFund,
            name: 'Kelpwood Fund I',
            vintage: null,
            strategy: null,
            size: null,
            currency: 'USD',
            isPrevious: false,
            nextRaiseOn: null,
            investedShare: null,
            investedAsOf: null,
            decidedBy: null,
            wantedToSee: null,
            lastDecision: null,
            commitments: [],
          },
        ],
      },
    });
    show(
      <>
        <MemoryCard detail={detail()} dossier={dossier} />
        <EarlierFundsCard detail={detail()} dossier={dossier} />
      </>,
    );
    expect(await everyFile()).toEqual({
      titles: ['Earlier deals', 'Our positions with the sponsor', 'Earlier funds'],
      wrong: [],
    });
    // The commitments stand under their fund on the page, and beside it in the file, to the cent.
    const { file } = await downloadOf('Earlier funds');
    expect(file.rows.map((row) => row[file.headings.indexOf('Our commitments')]?.text)).toEqual([
      'Beach Primary Program: committed USD 25000000.55, paid in USD 22775000, TVPI 1.42',
      '',
    ]);
  });

  it('says beside a deal in euros which currency each amount from before is in', async () => {
    const earlier = {
      id: DOSSIER_ID.fund,
      name: 'Example Growth Partners III',
      vintage: 2021,
      strategy: null,
      size: '900000000.00',
      currency: 'GBP',
      isPrevious: true,
      nextRaiseOn: null,
      investedShare: null,
      investedAsOf: null,
      decidedBy: null,
      wantedToSee: null,
      lastDecision: null,
      commitments: [
        ownCommitment({ amount: '25000000.00', called: '10000000.00', currency: 'EUR' }),
        ownCommitment({ id: ID.inv3, vehicleName: 'Beach Secondary Program', tvpi: null }),
      ],
    };
    const dossier = dossierFixture({
      memory: {
        deals: [],
        positions: [euroRow(), investmentFixture({ id: ID.inv2, nav: '20000000' })],
        metrics: pooledFixture({ count: 2 }),
      },
      earlierFunds: { previousBy: 'stated', funds: [earlier] },
    });
    const inEuros = detail({ currency: 'EUR' });
    show(
      <AmountsCurrency value="EUR">
        <MemoryCard detail={inEuros} dossier={dossier} />
        <EarlierFundsCard detail={inEuros} dossier={dossier} />
      </AmountsCurrency>,
    );
    // Everything we hold with the manager stands in the currency of the book, and says what is not
    // kept in it; a commitment stands in the one it was made in.
    const held = screen.getByRole('table', { name: 'Our positions with the sponsor' });
    expect(held).toHaveTextContent('Kept in EUR');
    expect(held).toHaveTextContent('$20.0M');
    expect(held).not.toHaveTextContent('EUR 20.0M');
    const funds = screen.getByRole('table', { name: 'Earlier funds' });
    expect(funds).toHaveTextContent('GBP 900.0M');
    expect(funds).toHaveTextContent('committed EUR 25.0M, paid in EUR 10.0M');
    expect(await everyFile()).toEqual({
      titles: ['Our positions with the sponsor', 'Earlier funds'],
      wrong: [],
    });
    const { file } = await downloadOf('Earlier funds');
    expect(file.rows[0]?.[file.headings.indexOf('Our commitments')]?.text).toMatch(
      /committed EUR 25000000\.00, paid in EUR 10000000\.00, .*Beach Secondary Program: committed USD /,
    );
  });

  it('gives what was said of a conflict, and says why the names compared have no file', async () => {
    const dossier = dossierFixture({
      conflicts: {
        isRequired: true,
        readsRestrictedNames: true,
        matches: [matchFixture()],
        checks: [
          checkFixture({
            result: 'cleared_with_conditions',
            conditions: 'Nobody of ours sits on both boards',
            note: 'We hold the older company of that name',
          }),
          checkFixture({ id: DOSSIER_ID.earlier, checkedAt: '2025-05-02T10:00:00Z' }),
        ],
      },
    });
    show(<ConflictCard detail={detail()} dossier={dossier} {...props} />);
    // How many names match is not for everybody who reads the trail: a restricted one is one of them.
    expect(screen.getByRole('table', { name: /^Names on record/ })).toBeInTheDocument();
    expect(await everyFile()).toEqual({ titles: ['Looks for a conflict'], wrong: [] });
  });

  it('gives the votes, the background checks and the papers that were sent', async () => {
    const dossier = dossierFixture({
      votes: {
        mayVote: false,
        votes: [
          voteFixture({ id: DOSSIER_ID.earlier, vote: 'against', comment: 'Changed my mind' }),
          voteFixture({ counts: false, paperVersion: null }),
        ],
        tally: tallyFixture(),
      },
      committee: { ...NO_COMMITTEE, members: [PEOPLE.HEAD], quorum: 1 },
      background: {
        isRequired: true,
        subjects: [],
        checks: [
          {
            id: DOSSIER_ID.background,
            subject: 'company',
            name: 'Cove Health Partners',
            state: 'Recorded',
            madeBy: 'Example Checks Ltd',
            madeOn: '2025-05-12',
            outcome: 'clear',
            requestedBy: PEOPLE.LEAD,
            reviewedBy: PEOPLE.HEAD,
          },
          {
            id: DOSSIER_ID.check,
            subject: 'sponsor',
            name: 'Kelpwood Capital Partners',
            state: 'Open',
            madeBy: null,
            madeOn: null,
            outcome: null,
            requestedBy: PEOPLE.LEAD,
            reviewedBy: null,
          },
        ],
      },
      papers: {
        parts: [],
        versions: [2, 1].map((version) => ({
          id: `${DOSSIER_ID.paper.slice(0, -1)}${version}`,
          kind: 'committee' as const,
          version,
          fileName: `Project Cove, committee paper ${version}.docx`,
          byteSize: 20_480,
          sha256: String(version).repeat(64),
          sentBy: PEOPLE.LEAD,
          sentAt: `2025-06-0${version}T09:30:00Z`,
          mayOpen: true,
        })),
      },
    });
    show(
      <>
        <VotesCard detail={detail()} dossier={dossier} userId={null} log={log} />
        <BackgroundCard detail={detail()} background={dossier.background!} {...props} />
        <PapersCard detail={detail()} dossier={dossier} roles={['viewer']} log={log} />
      </>,
    );
    expect(await everyFile()).toEqual({
      titles: ['Votes', 'Background checks', 'Papers sent'],
      wrong: [],
    });
    // A vote that no longer counts says so in a column of its own.
    const { file } = await downloadOf('Votes');
    expect(file.rows.map((row) => row[file.headings.indexOf('Counted')]?.text)).toEqual([
      'Yes',
      'No',
    ]);
  });

  it('gives each split under its number, to the cent and with its sum, and what became of a deal', async () => {
    const [first, second] = splitVersionFixture().lines;
    const dossier = dossierFixture({
      split: {
        ...dossierFixture().split,
        versions: [
          splitVersionFixture({
            version: 2,
            state: 'Approved',
            amount: '10000000.01',
            lines: [
              { ...first!, proposed: '7500000.00', amount: '7500000.01' },
              { ...second!, asked: '0.00', proposed: '2500000.01', amount: '2500000.00' },
            ],
          }),
          splitVersionFixture({ id: DOSSIER_ID.earlier, state: 'Returned' }),
        ],
      },
      followUps: [
        {
          id: DOSSIER_ID.followUp,
          knownOn: '2025-04-01',
          what: 'Another fund bought it',
          source: 'Trade press',
          recordedBy: PEOPLE.LEAD,
        },
      ],
    });
    show(
      <>
        <SplitCard detail={detail()} dossier={dossier} {...props} />
        <EndedCard
          detail={detail({ stage: 'Passed' })}
          dossier={dossier}
          roles={['viewer']}
          log={log}
        />
      </>,
    );
    const { titles, wrong } = await everyFile();
    expect(wrong).toEqual([]);
    expect(titles).toContain('What became of it');
    const { file } = await downloadOf('Split 2');
    expect(file.rows.map((row) => row.at(-1)?.text)).toEqual([
      '7500000.01',
      '2500000.00',
      '10000000.01',
    ]);
  });
});

describe('the lists over every deal, taken away', () => {
  const show = (page: ReactElement, answers: MockRoutes): void => {
    mockApi({
      [PIPE_PATHS.me]: ok(rolePrincipal(['viewer'])),
      [DEAL_PATHS.committee]: ok(NO_COMMITTEE),
      [DEAL_PATHS.people]: ok(peopleFixture()),
      ...EXPORTS,
      ...answers,
    });
    renderWithQuery(page);
  };

  it('gives the decisions, with one nobody gave a day for', async () => {
    const rows = [
      decisionRowFixture({ amount: '20000000.55', conditions: ['One', 'Two and three'] }),
      decisionRowFixture({
        id: DOSSIER_ID.nextDeal,
        decision: 'taken',
        decidedOn: null,
        recordedOn: '2025-06-02',
        by: null,
        conditions: [],
        votes: null,
      }),
      passedDecisionFixture(),
      passedDecisionFixture({ id: DOSSIER_ID.earlier, decidedOn: null, recordedOn: null }),
    ];
    show(<DecisionsPage />, { [DEAL_PATHS.decisions]: ok(decisionListFixture(rows)) });
    await screen.findByRole('table', { name: 'Decisions' });
    expect(await everyFile()).toEqual({ titles: ['Decisions'], wrong: [] });
  });

  it('gives the offers by sponsor and one by one, and the ones of a sponsor on its page', async () => {
    show(<OffersTab />, { [DEAL_PATHS.offers]: ok(offerLogFixture()) });
    await screen.findByRole('table', { name: 'Offers and answers' });
    expect(await everyFile()).toEqual({
      titles: ['Offers by sponsor', 'Offers and answers'],
      wrong: [],
    });
    cleanup();
    vi.restoreAllMocks();
    show(
      <TablesOf id={ID.sponsor1} name="Kelpwood Capital Partners">
        <SponsorOffersCard id={ID.sponsor1} name="Kelpwood Capital Partners" />
      </TablesOf>,
      { [DEAL_PATHS.offers]: ok(offerLogFixture()) },
    );
    await screen.findByRole('table', { name: 'Offers and answers' });
    expect(await everyFile()).toEqual({ titles: ['Offers and answers'], wrong: [] });
  });

  it('gives sums in several currencies each beside its own, and never as one figure', () => {
    const { sponsors } = offerLogFixture();
    const [first] = sponsors;
    const said = (heading: string, amounts: (typeof sponsors)[number]['summary']['amounts']) =>
      OFFERS_BY_SPONSOR.find(([name]) => name === heading)?.[2]({
        ...first!,
        summary: { ...first!.summary, amounts },
      });
    const usd = { currency: 'USD', asked: '20000000.00', received: '18000000.00' };
    const eur = { currency: 'EUR', asked: '5000000.00', received: null };
    expect(said('We asked for', [usd, eur])).toBe('USD 20000000.00; EUR 5000000.00');
    expect(said('We received', [usd, eur])).toBe('USD 18000000.00');
    expect(said('Currency', [usd, eur])).toBe('USD; EUR');
    expect(said('We asked for', [usd])).toBe('20000000.00');
    expect(said('We asked for', [])).toBeNull();
  });

  it('gives what we committed to a fund in two currencies each beside its own, on the page and away from it', async () => {
    const [known] = comingBackFixture().items;
    const ourCommitments = [
      { currency: 'EUR', amount: '5000000.00' },
      { currency: 'USD', amount: '20000000.00' },
    ];
    show(<ComingBackPage />, {
      [DEAL_PATHS.comingBack]: ok(comingBackFixture({ items: [{ ...known!, ourCommitments }] })),
    });
    const row = await screen.findByTestId(`coming-back-${DOSSIER_ID.fund}`);
    expect(row).toHaveTextContent('EUR 5.0M$20.0M');
    expect(await everyFile()).toEqual({ titles: ['Funds coming back'], wrong: [] });
    const { file } = await downloadOf('Funds coming back');
    const said = (heading: string) => file.rows[0]?.[file.headings.indexOf(heading)]?.text;
    expect(said('Our commitment')).toBe('EUR 5000000.00; USD 20000000.00');
    expect(said('Currency')).toBe('EUR; USD');
  });

  it('gives the funds whose managers come back, on their page and on the one of the sponsor', async () => {
    show(<ComingBackPage />, { [DEAL_PATHS.comingBack]: ok(comingBackFixture()) });
    await screen.findByTestId(`coming-back-${DOSSIER_ID.fund}`);
    expect(await everyFile()).toEqual({ titles: ['Funds coming back'], wrong: [] });
    cleanup();
    vi.restoreAllMocks();
    show(
      <TablesOf id={ID.sponsor1} name="Kelpwood Capital Partners">
        <SponsorComingBackCard id={ID.sponsor1} />
      </TablesOf>,
      { [DEAL_PATHS.comingBack]: ok(comingBackFixture()) },
    );
    await screen.findByTestId('sponsor-coming-back');
    expect(await everyFile()).toEqual({ titles: ['Coming back'], wrong: [] });
  });

  it('gives the closings of the month it shows, with what was looked at where that changed', async () => {
    const [closing] = closingMonthFixture().items;
    const looked = { by: PEOPLE.OPS, at: '2025-07-01T09:00:00Z' };
    const items = [
      closing!,
      {
        ...closing!,
        closingId: DOSSIER_ID.earlier,
        dealName: 'Project Reef',
        vehicles: ['Beach Co-Invest Fund I', 'Beach CV Opportunities I'],
        confirmed: {
          ...looked,
          closedOn: '2025-06-20',
          commitmentAmount: '20000000.00',
          isCurrent: true,
        },
      },
      {
        ...closing!,
        closingId: DOSSIER_ID.nextDeal,
        dealName: 'Project Tern',
        confirmed: {
          ...looked,
          closedOn: '2025-06-18',
          commitmentAmount: '19000000.00',
          isCurrent: false,
        },
      },
    ];
    show(<ClosingMonthPage />, { [DEAL_PATHS.closings]: ok(closingMonthFixture({ items })) });
    await screen.findByRole('heading', { name: /Closings in June 2025/ });
    expect(await everyFile()).toEqual({ titles: ['Closings of a month'], wrong: [] });
    const { file } = await downloadOf('Closings of a month');
    // The route picked the month, so the address says none and the file does.
    expect(file.about.get('Filter: Month')).toBe('June 2025');
  });
});
