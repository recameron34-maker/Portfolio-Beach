import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { SponsorContactList, SponsorDetail, SponsorInteractionPage } from '@pb/contracts';
import { ID, openPooledFixture, reasonsIn } from '../../test/fixtures.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import { commitmentListFixture } from '../../test/fixtures-capital.js';
import { NO_RATE } from '../../test/fixtures-currency.js';
import {
  DEAL_ID,
  DEAL_PATHS,
  dealDetailFixture,
  sponsorDetailFixture,
} from '../../test/fixtures-deal.js';
import { pageOfNotes, theirNote } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { RELATIONSHIPS_LATER } from '../sponsors/Relationships.js';
import { SponsorTab } from './SponsorTab.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return { ...routerMock(), useParams: () => ({ id }) };
});

const EM_DASH = String.fromCharCode(0x2014);

/** One made-up contact of the sponsor and one captured message with that contact. */
const CONTACTS: SponsorContactList = {
  items: [
    {
      id: '7e1a0000-0000-4000-8000-000000000001',
      fullName: 'Ines Halloran',
      title: 'Managing Partner',
      email: 'ines.halloran@kelpwood.example',
      interactions: 1,
      lastInteractionAt: '2025-06-12T14:00:00.000Z',
      lastInteractionOn: '2025-06-12',
    },
  ],
};
const INTERACTIONS: SponsorInteractionPage = pageOfNotes([
  theirNote(1, {
    type: 'email',
    occurredAt: '2025-06-12T14:00:00.000Z',
    note: null,
    aiSummary: 'The sponsor confirmed the timing of the fund close.',
    contacts: [{ id: '7e1a0000-0000-4000-8000-000000000001', fullName: 'Ines Halloran' }],
    colleagues: ['Dana Whitlock'],
  }),
]);

describe('sponsor and contacts tab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the sponsor, our pooled figures, its funds and the other positions with it', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: ok(sponsorDetailFixture()),
      [`${DEAL_PATHS.sponsor}/contacts`]: ok(CONTACTS),
      [`${DEAL_PATHS.sponsor}/interactions`]: ok(INTERACTIONS),
    });
    renderWithQuery(<SponsorTab />);

    const card = await screen.findByTestId('deal-sponsor');
    expect(within(card).getByRole('link', { name: 'Kelpwood Capital Partners' })).toHaveAttribute(
      'href',
      `/sponsors/${ID.sponsor1}`,
    );
    expect(within(card).getByText('Active tier')).toHaveClass('pb-badge-plain');
    expect(card).toHaveTextContent('Headquarters North america');
    expect(card).toHaveTextContent('2 funds on record');
    expect(card).toHaveTextContent('Control buyouts and growth investments in the middle market.');

    const metrics = screen.getByTestId('deal-sponsor-metrics');
    expect(metrics).toHaveTextContent('Across our positions with this sponsor');
    expect(within(metrics).getByRole('group', { name: 'Positions' })).toHaveTextContent('3');
    expect(within(metrics).getByRole('group', { name: 'Invested' })).toHaveTextContent('$156.4M');
    expect(within(metrics).getByRole('group', { name: 'NAV' })).toHaveTextContent(
      '$189.7MLocked marks, with cash since',
    );
    expect(within(metrics).getByRole('group', { name: 'Gross MOIC' })).toHaveTextContent('1.25x');

    const funds = screen.getByRole('table', { name: 'Sponsor funds' });
    const rows = within(funds).getAllByRole('row').slice(1);
    // Only a target size exists for Fund IV, so it says so; Fund I shows its final size.
    expect(rows[0]).toHaveTextContent(
      'Kelpwood Fund IVThis position2018Buyout$500.0M target2$22.0M',
    );
    expect(within(rows[0]!).getByText('target')).toHaveClass('pb-meta');
    expect(rows[1]).toHaveTextContent('Kelpwood Fund I2015Growth$3,916.7M1-');
    expect(within(rows[1]!).queryByText('This position')).not.toBeInTheDocument();

    // A table under the funds: company, vehicle and deal type, the open position left out.
    const others = screen.getByRole('table', { name: 'Other positions with this sponsor' });
    expect(
      within(others)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Company', 'Vehicle', 'Deal type']);
    const items = within(others).getAllByRole('row').slice(1);
    expect(items).toHaveLength(2);
    expect(within(others).queryByText('Meridian Data Partners')).not.toBeInTheDocument();
    expect(
      within(items[0]!).getByRole('link', { name: 'Juniper Financial Group' }),
    ).toHaveAttribute('href', `/portfolio/${ID.inv2}`);
    expect(items[0]).toHaveTextContent(
      'Juniper Financial GroupClient Gamma Separate AccountCo invest equity',
    );
    expect(within(items[1]!).getByText('Realized')).toBeInTheDocument();
    expect(items[1]).toHaveTextContent('Beach CV Opportunities ICv single asset');
    expect(funds.compareDocumentPosition(others) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The sponsor's people and the latest interactions with them, in brief, before the funds.
    const relationship = screen.getByTestId('sponsor-relationship');
    const people = await within(relationship).findByRole('table', { name: 'Contacts' });
    expect(within(people).getAllByRole('row')[1]).toHaveTextContent(
      'Ines HalloranManaging PartnerJun 12, 2025',
    );
    const latest = await within(relationship).findByRole('list', { name: 'Latest interactions' });
    expect(within(latest).getByRole('listitem')).toHaveTextContent(
      'Ines Halloran, with Dana Whitlock',
    );
    expect(within(latest).getByText('AI draft')).toBeInTheDocument();
    expect(relationship).toHaveTextContent(RELATIONSHIPS_LATER);
    expect(
      relationship.compareDocumentPosition(funds) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain('not built yet');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('says which currency the size of a fund is in, on the page and in its file', async () => {
    const [first, ...others] = sponsorDetailFixture().funds;
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: ok(
        sponsorDetailFixture({ funds: [{ ...first!, currency: 'EUR' }, ...others] }),
      ),
      '/api/v1/exports': exportRoute,
    });
    renderWithQuery(
      <TablesOf id={DEAL_ID} name="INV-0001 Trial Cedar Holdings">
        <SponsorTab />
      </TablesOf>,
    );
    const funds = await screen.findByRole('table', { name: 'Sponsor funds' });
    expect(within(funds).getAllByRole('row')[1]).toHaveTextContent('EUR 500.0M target');
    const { file } = await downloadOf('Sponsor funds');
    const [currency, size] = ['Fund currency', 'Size'].map((name) => file.headings.indexOf(name));
    expect(file.rows.map((row) => [row[currency!]?.text, row[size!]?.text])).toEqual([
      ['EUR', '500000000.00'],
      ['USD', '3916747832.95'],
    ]);
    // What we committed to it is ours, and in dollars whatever the fund is in.
    expect(file.headings).toContain('Our commitment, in USD');
    expect(differences(shownTable('Sponsor funds'), file)).toEqual([]);
  });

  it('says which exchange rate our commitment to a fund waits for', async () => {
    const sponsor = sponsorDetailFixture();
    const [fund, ...others] = sponsor.funds;
    const waiting: SponsorDetail['commitments'][number] = {
      ...commitmentListFixture().items[0]!,
      sponsorFundId: fund!.id,
      amount: null,
      converted: { from: 'EUR', open: ['committed'], ratesMissing: NO_RATE },
    };
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: ok({
        ...sponsor,
        funds: [{ ...fund!, ourCommitment: null }, ...others],
        commitments: [waiting],
      }),
    });
    renderWithQuery(<SponsorTab />);
    const funds = await screen.findByRole('table', { name: 'Sponsor funds' });
    expect(reasonsIn(funds, fund!.name)).toEqual({
      'Our commitment':
        'Not calculable: the one commitment has no exchange rate for EUR on Jun 30, 2022',
    });
  });

  it('says beside the NAV how much of it is still owed on sales', async () => {
    const sponsor = sponsorDetailFixture();
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: ok({
        ...sponsor,
        positions: sponsor.positions.map((p) => (p.isActive ? p : { ...p, nav: '1400000.00' })),
      }),
    });
    renderWithQuery(<SponsorTab />);
    const metrics = await screen.findByTestId('deal-sponsor-metrics');
    expect(within(metrics).getByRole('group', { name: 'NAV' })).toHaveTextContent(
      'Includes $1.4M still owed on sales',
    );
  });

  it('says which positions leave the figures open, without the IRR the card does not show', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: ok(sponsorDetailFixture({ metrics: openPooledFixture() })),
    });
    renderWithQuery(<SponsorTab />);
    const metrics = await screen.findByTestId('deal-sponsor-metrics');
    expect(within(metrics).getByTestId('coverage-note')).toHaveTextContent(
      '1 of 2 positions has payments missing from the record. The other one: $10.0M invested, $2.0M distributed, NAV of $13.0M and gross MOIC of 1.50x.',
    );
  });

  it('says so when this is the only position with the sponsor', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: ok(
        sponsorDetailFixture({ positions: [sponsorDetailFixture().positions[0]!] }),
      ),
    });
    renderWithQuery(<SponsorTab />);
    expect(await screen.findByText('No other positions with this sponsor')).toBeInTheDocument();
  });

  it('degrades a 501 to the not-built wording, with no contacts section for a sponsor that did not load', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: failing(501, DEAL_PATHS.sponsor),
    });
    renderWithQuery(<SponsorTab />);
    expect(await screen.findByText('The sponsor: not available yet')).toBeInTheDocument();
    expect(screen.queryByTestId('sponsor-relationship')).not.toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });

  it('degrades a 403 to the role wording', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: failing(403, DEAL_PATHS.sponsor),
    });
    renderWithQuery(<SponsorTab />);
    expect(await screen.findByText('The sponsor: not visible to your role')).toBeInTheDocument();
  });

  it('shows a sponsor that is not found as an error', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.sponsor]: failing(404, DEAL_PATHS.sponsor),
    });
    renderWithQuery(<SponsorTab />);
    expect(await screen.findByTestId('error-state')).toHaveTextContent(
      'The sponsor could not load',
    );
  });
});
