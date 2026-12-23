import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CapitalStructure, PositionSecurities, Principal, Taxonomy } from '@pb/contracts';
import { SECURITY_TYPE } from '@pb/validation';
import { TablesOf } from '../../components/DownloadTable.js';
import { AmountsCurrency } from '../../lib/amounts.js';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { bookTaxonomy, mockBookApi } from '../../test/book-api.js';
import { downloadOf, exportRoute, shownTable, tablesTaken } from '../../test/downloads.js';
import {
  DEAL_ID,
  DEAL_PATHS,
  dealDetailFixture,
  fundDetailFixture,
} from '../../test/fixtures-deal.js';
import { rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import {
  boughtAt,
  classId,
  classOf,
  COMMON,
  historyFixture,
  rightId,
  rightOf,
  SALE_PATH,
  saleFixture,
  SEC_AS_OF,
  SEC_PATH,
  securitiesFixture,
  SERIES_B,
  versionId,
  versionOf,
} from '../securities/securities.fixtures.js';
import { SecuritiesTab } from './SecuritiesTab.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  const base = routerMock();
  const BaseLink = base.Link as (props: { to: string; children?: ReactNode }) => ReactNode;
  return {
    ...base,
    useParams: () => ({ id }),
    Link: (props: { to: string; href?: string; children?: ReactNode }) =>
      props.href === undefined ? BaseLink(props) : <a href={props.href}>{props.children}</a>,
  };
});

/** A form opens in a panel of its own; a loaded test runner needs room for it. */
const TIMEOUT = { timeout: 15_000 };
const HISTORY_PATH = `/api/v1/security-classes/${classId(1)}`;
const WORD_PATH = `${SEC_PATH}/class-list`;

/** The lists as the API serves them, one of their values with what it means. */
function taxonomy(): Taxonomy {
  const { domains } = bookTaxonomy();
  return {
    domains: domains.map((list) => ({
      ...list,
      terms: list.terms.map((term) =>
        term.code === 'participation.none'
          ? { ...term, plainWords: 'After its preference the class takes nothing more.' }
          : term,
      ),
    })),
  };
}

function show({
  roles = ['operations'],
  securities = {},
  sale = {},
  routes = {},
  currency = BOOK_CURRENCY,
}: {
  roles?: Principal['roles'];
  securities?: Partial<PositionSecurities>;
  sale?: Partial<CapitalStructure>;
  routes?: MockRoutes;
  /** What the page of the position says its investment is kept in. */
  currency?: string;
} = {}): void {
  mockApi({
    [DEAL_PATHS.me]: ok(rolePrincipal(roles)),
    [DEAL_PATHS.detail]: ok(dealDetailFixture()),
    '/api/v1/taxonomy': ok(taxonomy()),
    [SEC_PATH]: ok(securitiesFixture(securities)),
    [SALE_PATH]: ok(saleFixture(sale)),
    [HISTORY_PATH]: ok(historyFixture()),
    ...routes,
  });
  // The deal's page says whose tables they are, and in which currency.
  renderWithQuery(
    <AmountsCurrency value={currency}>
      <TablesOf id={DEAL_ID} name="IV-0042 Trial Cedar Holdings">
        <SecuritiesTab />
      </TablesOf>
    </AmountsCurrency>,
  );
}

const requested = (path: string): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.startsWith(path));

/** The row of a table that a class heads. */
const rowOf = (table: HTMLElement, name: RegExp): HTMLElement =>
  within(table).getByRole('row', { name });

describe('Securities tab', () => {
  // The shell registers the labels of the lists once they are read.
  beforeEach(() => registerTaxonomyLabels(taxonomy().domains.flatMap(({ terms }) => terms)));
  afterEach(() => {
    cleanup();
    clearTaxonomyLabels();
    vi.restoreAllMocks();
  });

  it('says what we hold in one look, then sets every class side by side', async () => {
    show();
    const held = await screen.findByTestId('securities-held');
    expect(DEAL_ID).toBe(securitiesFixture().investmentId);
    expect(
      within(held)
        .getAllByTestId('securities-lead')
        .map((p) => p.textContent),
    ).toEqual([
      'We hold 1,250,000 Series B Preferred, bought at $10.00 a share. In a sale they are paid first, 1.0x of the issue price, or convert into common at 2:1.',
    ]);
    const table = within(held).getByRole('table', { name: 'Classes of the company' });
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((th) => th.textContent);
    expect(heads).toEqual([
      'Class',
      'Shares held',
      'Cost',
      'Cost per share',
      'Preference',
      'Dividend or interest',
      'Conversion',
      'Our part of the class',
      'Our ownership as converted',
    ]);
    // The preferred first, as a sale pays them, whatever order they were recorded in.
    const [, preferred, common, total] = within(table).getAllByRole('row');
    expect(
      within(preferred!)
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual([
      '1,250,000',
      '$12,500,000',
      '$10.00',
      '1.0xof the issue price',
      'None',
      '2:1at $5.00 a share',
      '62.5%',
      '25.0%',
    ]);
    expect(common).toHaveTextContent('Common');
    expect(total).toHaveTextContent('All we hold25.0%');
  });

  it('is in the currency the investment is kept in: the classes, a sale and what each class is paid', async () => {
    show({ currency: 'EUR', routes: { '/api/v1/exports': exportRoute } });
    const held = await screen.findByTestId('securities-held');
    expect(within(held).getAllByTestId('securities-lead')[0]).toHaveTextContent(
      'We hold 1,250,000 Series B Preferred, bought at EUR 10.00 a share.',
    );
    const [, preferred] = within(
      within(held).getByRole('table', { name: 'Classes of the company' }),
    ).getAllByRole('row');
    expect(preferred).toHaveTextContent('1,250,000EUR 12,500,000EUR 10.00');
    const sale = await screen.findByTestId('securities-sale');
    const tiles = await within(sale).findByTestId('sale-tiles');
    expect(within(tiles).getByRole('group', { name: 'We receive' })).toHaveTextContent('EUR 15.0M');
    expect(sale).toHaveTextContent('In EUR, against the equity value of the company');
    expect(screen.getByTestId('securities-held').textContent).not.toContain('$');
    expect(sale.textContent).not.toContain('$');
    // Taken away, each table says the same, in its words too.
    const taken = await tablesTaken();
    expect(taken.map(({ title }) => title)).toEqual(
      expect.arrayContaining(['Classes of the company', 'A sale, class by class']),
    );
    for (const { title, file, wrong } of taken) {
      expect(wrong).toEqual([]);
      expect(file.about.get('Currency'), title).toMatch(/^EUR unless a column says otherwise/);
      const cells = [...file.aboutLines.flat(), ...file.rows.flat().map(({ text }) => text)];
      expect(cells.join(' '), title).not.toContain('$');
    }
  });

  it('says why a figure is not there, and leaves it a gap', async () => {
    const uncounted = classOf({
      n: 3,
      shortName: 'Series A Preferred',
      held: '1000',
      terms: { convertible: true },
      cost: { held: '1000', cost: null, averageCost: null, reason: 'cost_not_recorded' },
    });
    const { ownership, company } = securitiesFixture();
    show({
      securities: {
        classes: [SERIES_B, COMMON, uncounted],
        company: { ...company, complete: false, withoutCount: [classId(3)] },
        ownership: {
          ...ownership,
          asConverted: { total: null, ours: null, ownership: null, reason: 'stack_incomplete' },
        },
      },
    });
    const table = await screen.findByRole('table', { name: 'Classes of the company' });
    const cells = within(rowOf(table, /^Series A Preferred/)).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent(`${MISSING} What we paid is not on record.`);
    expect(cells[3]).toHaveTextContent(`${MISSING} The liquidation preference is not on record.`);
    expect(cells[7]).toHaveTextContent(
      `${MISSING} The number of shares outstanding is not on record.`,
    );
    expect(rowOf(table, /^All we hold/)).toHaveTextContent(
      'The number of shares outstanding is not on record for Series A Preferred.',
    );
  });

  it('gives its tables as files, with a note that is counted in dollars in dollars', async () => {
    const note = classOf({
      n: 3,
      shortName: 'Convertible Note 2023',
      securityType: SECURITY_TYPE.convertibleNote,
      held: '750000',
      terms: { originalIssuePrice: '1.0000000000', dividendRate: '0.08000000' },
      cost: boughtAt('750000', '735000', '0.98'),
    });
    show({
      securities: { classes: [COMMON, SERIES_B, note] },
      routes: { '/api/v1/exports': exportRoute },
    });
    await screen.findByTestId('sale-tiles');
    const { file: classes } = await downloadOf('Classes of the company');
    expect(differences(shownTable('Classes of the company'), classes)).toEqual([]);
    expect(classes.about.get('As of')).toBe(SEC_AS_OF);
    const ofNote = classes.rows.find(([name]) => name?.text === note.shortName);
    const under = (heading: string): unknown => ofNote?.[classes.headings.indexOf(heading)];
    // Of a class it is a number of shares; of a note it is an amount, to the cent.
    expect(under('Shares held')).toEqual({ text: '750000', format: '#,##0.00' });
    expect(under('Cost per share')).toEqual({
      text: '0.98',
      format: expect.stringMatching(/%$/) as string,
    });
    const { file: sale } = await downloadOf('A sale, class by class');
    expect(differences(shownTable(/class by class$/), sale)).toEqual([]);
    expect(sale.about.get('Filter: Equity value of the company')).toBe('$60,000,000');
    const { file: changes } = await downloadOf('Where the split changes');
    expect(differences(shownTable('Where the split changes'), changes)).toEqual([]);
  });

  it('lists every term by part with why it is known, and names what nobody gave', async () => {
    show();
    const [first] = await screen.findAllByTestId('securities-class');
    const sale = within(first!).getByRole('table', { name: 'Series B Preferred: In a sale' });
    expect(within(sale).getByRole('rowheader', { name: 'Participation' })).toBeInTheDocument();
    const converts = within(first!).getByRole('table', {
      name: 'Series B Preferred: Conversion or exercise',
    });
    expect(converts).toHaveTextContent('Conversion ratio2:1');
    expect(converts).toHaveTextContent(
      'Converts intoCommonIt is the only class of common on record.',
    );
    // What a value of a list means, for whoever does not know its name.
    expect(await within(sale).findByTitle(/takes nothing more/)).toHaveTextContent(
      'Non-participating',
    );
    // A common class of which only its votes are known says nothing of terms it cannot have.
    const [, common] = screen.getAllByTestId('securities-class');
    expect(within(common!).queryByText('Liquidation preference')).not.toBeInTheDocument();
  });

  it('gives each right in the words of its paper, with what it does to a sale and where it stands', async () => {
    const document = '00000000-0000-4000-8000-00000000d0c1';
    show({
      securities: {
        classes: [
          COMMON,
          {
            ...SERIES_B,
            rights: [
              rightOf({
                n: 2,
                rightType: 'right_type.redemption',
                summary: 'May be redeemed after year five.',
                affectsWaterfall: null,
                source: { ...rightOf().source, documentId: document, page: 12, note: null },
              }),
              rightOf({ n: 1, note: 'Side letter, section 2.' }),
              rightOf({ n: 3, rightType: 'right_type.redemption', affectsWaterfall: true }),
            ],
          },
        ],
      },
    });
    const list = await screen.findByRole('list', { name: 'Rights of Series B Preferred' });
    const right = (at: number): HTMLElement | undefined =>
      within(list).getAllByRole('listitem')[at];
    // In the order of the list of rights once it is read, whatever order they were recorded in.
    await waitFor(() =>
      expect(right(1)).toHaveTextContent('Redemption · Changes who is paid what'),
    );
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Redemption · Nobody has said whether it changes');
    expect(items[2]).toHaveTextContent('Board seat · Does not change who is paid what');
    expect(items[2]).toHaveTextContent('The holders appoint one of five directors.');
    expect(items[2]).toHaveTextContent('Note: Side letter, section 2.');
    expect(
      within(items[0]!).getByRole('link', { name: 'page 12 of its document' }),
    ).toHaveAttribute('href', `/documents/${document}`);
  });

  it('says how what we hold came to us and where that stands', async () => {
    show();
    const list = await screen.findByRole('list', {
      name: 'How we came to hold Series B Preferred',
    });
    expect(list).toHaveTextContent(
      'Mar 31, 2022: Bought 1,250,000 for $12,500,000, $10.00 a share.From: Opening balance. holdings.xlsx, row 5 of Securities',
    );
  });

  it('reads every version only when somebody opens it, since each read is kept', async () => {
    show({
      routes: {
        [HISTORY_PATH]: ok(
          historyFixture({
            versions: [
              versionOf({ state: 'Superseded', terms: { originalIssuePrice: '10' } }),
              versionOf({
                n: 2,
                version: 2,
                revisionReason: 'The agreement says $12.50.',
                approvedAt: '2026-02-01T09:00:00.000Z',
                terms: { originalIssuePrice: '12.5' },
              }),
            ],
          }),
        ),
      },
    });
    const [first] = await screen.findAllByTestId('securities-class');
    expect(requested(HISTORY_PATH)).toEqual([]);
    await userEvent.click(within(first!).getByText('Every version of its terms and rights'));
    const versions = await screen.findByRole('list', { name: 'Versions of Series B Preferred' });
    const [latest, earlier] = [...versions.children];
    expect(latest).toHaveTextContent('Version 2, current');
    expect(latest).toHaveTextContent('Reason: The agreement says $12.50.');
    expect(latest).toHaveTextContent('Issue price: $12.50, was $10.00');
    expect(earlier).toHaveTextContent('Version 1, replaced');
    expect(requested(HISTORY_PATH)).toEqual([HISTORY_PATH]);
  });

  it('keeps the word that these are all the classes, in the name of who said it', async () => {
    const { company } = securitiesFixture();
    const open = { ...company, complete: false, said: null };
    show({
      securities: { company: open },
      sale: { company: open, reason: 'stack_incomplete' },
      routes: { [WORD_PATH]: ok(company) },
    });
    const word = await screen.findByTestId('securities-whole');
    expect(word).toHaveTextContent('Nobody has said yet that these are all the classes');
    await userEvent.click(within(word).getByRole('button', { name: 'These are all the classes' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [WORD_PATH, { complete: true, classIds: [classId(2), classId(1)] }],
      ]),
    );
    expect(await screen.findByText(/^Kept in your name/)).toBeInTheDocument();
    // What rests on it is read again.
    await waitFor(() => expect(requested(SALE_PATH)).toHaveLength(2));
  });

  it('says who gave that word and when, and that a class added since ends it', async () => {
    const { company } = securitiesFixture();
    show({ roles: ['auditor'] });
    expect(await screen.findByTestId('securities-whole')).toHaveTextContent(
      'Emerson Marchetti said on Feb 10, 2025 that these are all the classes of this company.',
    );
    // An auditor reads it and changes nothing.
    expect(screen.queryByRole('button', { name: 'Take this back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add class' })).not.toBeInTheDocument();
    cleanup();
    show({ securities: { company: { ...company, complete: false, addedSince: [classId(2)] } } });
    expect(await screen.findByTestId('securities-whole')).toHaveTextContent(
      'Common was recorded since, so it has to be said again.',
    );
  });

  it('says what to load while no class is on record, with the form beside it', async () => {
    show({ securities: { classes: [] } });
    const empty = await screen.findByTestId('securities-empty');
    expect(empty).toHaveTextContent('No class of shares or notes of this company is on record');
    expect(within(empty).getByRole('button', { name: 'Add class' })).toBeInTheDocument();
    expect(within(empty).getByRole('link', { name: 'Add files' })).toHaveAttribute(
      'href',
      '/data/add',
    );
    expect(requested(SALE_PATH)).toEqual([]);
  });

  it('asks for nothing at the address of a fund position, or for a role that may not read it', async () => {
    show({ routes: { [DEAL_PATHS.detail]: ok(fundDetailFixture()) } });
    expect(
      await screen.findByText('No classes of shares belong to this position'),
    ).toBeInTheDocument();
    expect(requested(SEC_PATH)).toEqual([]);
    cleanup();
    show({ roles: ['viewer'] });
    expect(
      await screen.findByText('Your role does not see the classes of a company'),
    ).toBeInTheDocument();
    expect(requested(SEC_PATH)).toEqual([]);
  });

  it('shows a position that was sold as it stood that day, and works out no further sale', async () => {
    show({
      securities: { asOf: '2025-03-31' },
      routes: {
        [DEAL_PATHS.detail]: ok(dealDetailFixture({ isActive: false, exitDate: '2025-03-31' })),
      },
    });
    const held = await screen.findByTestId('securities-held');
    expect(requested(SEC_PATH)).toEqual([`${SEC_PATH}?asOf=2025-03-31`]);
    expect(within(held).getByRole('heading', { name: /^What we hold/ })).toHaveTextContent(
      'As of Mar 31, 2025',
    );
    expect(
      screen.getByText(
        'This position was realized on Mar 31, 2025. What is here is how it stood that day.',
      ),
    ).toBeVisible();
    expect(screen.queryByTestId('securities-sale')).not.toBeInTheDocument();
    expect(requested(SALE_PATH)).toEqual([]);
  });

  it('says so when the classes cannot be read', async () => {
    show({ routes: { [SEC_PATH]: failing(404, SEC_PATH) } });
    expect(
      await screen.findByText('The classes of this company could not load'),
    ).toBeInTheDocument();
  });

  describe('its forms', () => {
    const open = (over: Partial<PositionSecurities> = {}, currency = BOOK_CURRENCY) => {
      const book = mockBookApi({
        others: {
          [DEAL_PATHS.detail]: dealDetailFixture(),
          [SEC_PATH]: securitiesFixture(over),
          [SALE_PATH]: saleFixture(),
        },
      });
      renderWithQuery(
        <AmountsCurrency value={currency}>
          <SecuritiesTab />
        </AmountsCurrency>,
      );
      return book;
    };

    it('adds a class of this company without asking which company it is', async () => {
      open();
      await userEvent.click(await screen.findByRole('button', { name: 'Add class' }));
      const form = await screen.findByRole('form', { name: 'Add security' }, TIMEOUT);
      expect(within(form).getByRole('textbox', { name: /^Class/ })).toBeInTheDocument();
      expect(within(form).queryByRole('combobox', { name: /Company/ })).not.toBeInTheDocument();
    });

    it('begins with the currency of the position where that is not the dollar', async () => {
      const currencyOf = async (): Promise<HTMLElement> => {
        await userEvent.click(await screen.findByRole('button', { name: 'Add class' }));
        const form = await screen.findByRole('form', { name: 'Add security' }, TIMEOUT);
        return within(form).getByRole('combobox', { name: 'Currency', hidden: true });
      };
      open({}, 'EUR');
      expect(await currencyOf()).toHaveValue('EUR');
      cleanup();
      open({ classes: [] }, 'EUR');
      expect(await currencyOf()).toHaveValue('EUR');
      cleanup();
      open();
      expect(await currencyOf()).toHaveValue('');
    });

    it('still says what came of the first class once the tab is full of it', async () => {
      const others: Record<string, unknown> = {
        [DEAL_PATHS.detail]: dealDetailFixture(),
        [SEC_PATH]: securitiesFixture({ classes: [] }),
        [SALE_PATH]: saleFixture(),
      };
      mockBookApi({ others });
      renderWithQuery(<SecuritiesTab />);
      const empty = await screen.findByTestId('securities-empty');
      const says = screen.getByTestId('record-status');
      await userEvent.click(within(empty).getByRole('button', { name: 'Add class' }));
      const form = await screen.findByRole('form', { name: 'Add security' }, TIMEOUT);
      fireEvent.change(within(form).getByRole('textbox', { name: /^Class/ }), {
        target: { value: 'Series B Preferred' },
      });
      await userEvent.click(within(form).getByRole('combobox', { name: /^Type/ }));
      await userEvent.click(await screen.findByRole('option', { name: 'Preferred' }));
      others[SEC_PATH] = securitiesFixture();
      await userEvent.click(screen.getByRole('button', { name: 'Add security' }));
      expect(await screen.findByTestId('securities-held', undefined, TIMEOUT)).toBeVisible();
      expect(says).toBeVisible();
      expect(says).toHaveTextContent(/^Security added: /);
    });

    it('adds later terms of a class with its name and type settled, and opens what its type has', async () => {
      open();
      const [first] = await screen.findAllByTestId('securities-class');
      await userEvent.click(within(first!).getByRole('button', { name: 'Add new terms' }));
      const form = await screen.findByRole(
        'form',
        { name: 'Add new terms of Series B Preferred' },
        TIMEOUT,
      );
      expect(within(form).queryByRole('textbox', { name: /^Class/ })).not.toBeInTheDocument();
      // Without a date they would change the terms on record in place of following them.
      const from = within(form).getByLabelText(/^Terms from/);
      expect(from).toBeRequired();
      expect(from).toHaveAccessibleDescription(
        'The day they changed. Those shown here are from Mar 31, 2022.',
      );
      // The parts a preferred class has something in stand open.
      expect(within(form).getByText('In a sale').closest('details')).toHaveAttribute('open');
      expect(within(form).getByText('Conversion or exercise').closest('details')).toHaveAttribute(
        'open',
      );
    });
  });

  describe('what we would receive in a sale', () => {
    it('starts at the value the record gives and says who is paid what', async () => {
      show();
      const card = await screen.findByTestId('securities-sale');
      const tiles = await within(card).findByTestId('sale-tiles');
      expect(within(tiles).getByRole('group', { name: 'We receive' })).toHaveTextContent('$15.0M');
      expect(within(tiles).getByRole('group', { name: 'We paid' })).toHaveTextContent('$12.5M');
      expect(within(tiles).getByRole('group', { name: 'Multiple' })).toHaveTextContent('1.20x');
      expect(
        within(tiles).getByRole('group', { name: 'A share of common is paid' }),
      ).toHaveTextContent('Once the claims ahead of it are met');
      const table = within(card).getByRole('table', { name: /class by class$/ });
      // What a class and we receive stands first, so a phone shows it without a scroll.
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((th) => th.textContent),
      ).toEqual(['Class', 'In all', 'Ours', 'Paid first', 'Of the rest', 'Per share']);
      expect(rowOf(table, /^Series B Preferred/)).toHaveTextContent(
        'Series B PreferredConverts into common$24.0M$15.0M$0.0M$24.0M$12.00',
      );
      expect(rowOf(table, /^All classes/)).toHaveTextContent('$60.0M$15.0M');
      const bends = within(card).getByRole('table', { name: 'Where the split changes' });
      expect(bends).toHaveTextContent('$50.0MSeries B Preferred: worth more converted into common');
      expect(within(card).getByRole('figure', { name: /What we receive/ })).toBeInTheDocument();
      // No class of this company earns a dividend or interest, so nothing is said of one.
      expect(card).toHaveTextContent(/By the terms on record/);
      expect(card).not.toHaveTextContent(/Unpaid dividends/);
      expect(requested(SALE_PATH)).toEqual([SALE_PATH]);
    });

    it('says to which day unpaid dividends run, where a class earns one', async () => {
      show({
        securities: {
          classes: [COMMON, { ...SERIES_B, terms: { ...SERIES_B.terms!, dividendRate: '0.08' } }],
        },
      });
      expect(await screen.findByText(/By the terms on record/)).toHaveTextContent(
        'Unpaid dividends and interest run to Mar 31, 2025.',
      );
    });

    it('names a warrant that has expired, which is no row of what is paid', async () => {
      const warrant = classOf({
        n: 5,
        shortName: 'Common Warrants',
        securityType: SECURITY_TYPE.warrant,
        terms: { expiryDate: '2024-06-30' },
      });
      show({ securities: { classes: [SERIES_B, COMMON, warrant] } });
      expect(await screen.findByTestId('sale-tiles')).toBeVisible();
      expect(screen.getByTestId('securities-sale')).toHaveTextContent(
        'Common Warrants: nothing, since they could be exercised until Jun 30, 2024.',
      );
    });

    it('names a class whose terms start after the day of the sale, which it leaves out', async () => {
      const late = classOf({
        n: 5,
        shortName: 'Series C Preferred',
        securityType: SECURITY_TYPE.preferred,
        terms: {},
      });
      show({
        securities: { classes: [SERIES_B, COMMON, late] },
        sale: { asOf: '2024-06-30', notBegun: [classId(5)] },
      });
      expect(await screen.findByTestId('sale-tiles')).toBeVisible();
      const words =
        'Series C Preferred: left out, since its terms on record start after Jun 30, 2024. If it was there by then, the day in "Terms from" is too late.';
      expect(within(screen.getByTestId('securities-sale')).getByText(words)).toBeVisible();
    });

    it('says beside the classes and beside a sale that they cost less than the position', async () => {
      const costApart = { classes: '12500000', onRecord: '15000000', statedOn: '2025-03-31' };
      show({ securities: { costApart } });
      const words = /this position has \$15,000,000 at cost as of Mar 31, 2025/;
      expect(await screen.findByTestId('sale-tiles')).toBeVisible();
      expect(within(screen.getByTestId('securities-sale')).getByText(words)).toBeVisible();
      expect(within(screen.getByTestId('securities-held')).getByText(words)).toBeVisible();
    });

    it('says what they cost in the currency the investment is kept in', async () => {
      const costApart = { classes: '12500000', onRecord: '15000000', statedOn: '2025-03-31' };
      show({ securities: { costApart }, currency: 'EUR' });
      const words = /this position has EUR 15,000,000 at cost as of Mar 31, 2025/;
      expect(await screen.findByTestId('sale-tiles')).toBeVisible();
      expect(within(screen.getByTestId('securities-sale')).getByText(words)).toBeVisible();
      expect(within(screen.getByTestId('securities-held')).getByText(words)).toBeVisible();
    });

    it('says beside a sale that a dividend in cash counts as owed though it may be paid', async () => {
      show({ securities: { classes: [COMMON, { ...SERIES_B, unpaidSince: '2021-06-30' }] } });
      const words =
        /No payment of the dividend on Series B Preferred is on record, so a sale counts all of it since Jun 30, 2021 as still owed/;
      expect(await screen.findByTestId('sale-tiles')).toBeVisible();
      expect(within(screen.getByTestId('securities-sale')).getByText(words)).toBeVisible();
    });

    it('says beside what we receive that ours may have grown by a dividend in shares', async () => {
      const cls = {
        ...SERIES_B,
        terms: {
          ...SERIES_B.terms!,
          dividendRate: '0.08',
          dividendForm: 'dividend_form.pik_shares',
        },
        count: { outstanding: '2000000', countedOn: '2024-03-31' },
      };
      show({ securities: { classes: [COMMON, cls] } });
      const words = /our part of a sale comes out too low/;
      expect(await screen.findByTestId('sale-tiles')).toBeVisible();
      expect(within(screen.getByTestId('securities-sale')).getByText(words)).toBeVisible();
      expect(within(screen.getByTestId('securities-held')).getByText(words)).toBeVisible();
    });

    it('says of a company with common alone that nothing comes before it, at any value', async () => {
      const base = saleFixture();
      const [start, , , end] = base.curve.points;
      const [, common] = base.sale.waterfall!.classes;
      show({
        securities: { classes: [COMMON] },
        sale: {
          stack: base.stack.filter(({ role }) => role === 'residual'),
          sale: { ...base.sale, waterfall: { ...base.sale.waterfall!, classes: [common!] } },
          curve: { ...base.curve, points: [start!, end!] },
        },
      });
      const tiles = await screen.findByTestId('sale-tiles');
      expect(
        within(tiles).getByRole('group', { name: 'A share of common is paid' }),
      ).toHaveTextContent('No class is paid before it');
      expect(screen.getByText('The split is the same at every equity value.')).toBeVisible();
      expect(
        screen.queryByRole('table', { name: 'Where the split changes' }),
      ).not.toBeInTheDocument();
    });

    it('works out the value that is typed, once it is asked to', async () => {
      const asked = `${SALE_PATH}?value=40000000`;
      const answer = saleFixture();
      show({
        routes: {
          [asked]: ok({ ...answer, sale: { ...answer.sale, value: '40000000', from: 'asked' } }),
        },
      });
      const box = await screen.findByRole('textbox', { name: 'Equity value of the company' });
      expect(box).toHaveValue('60,000,000');
      await userEvent.clear(box);
      await userEvent.type(box, 'forty million');
      await userEvent.click(screen.getByRole('button', { name: 'Work it out' }));
      expect(await screen.findByText(/Type the whole amount in digits/)).toBeInTheDocument();
      expect(requested(SALE_PATH)).toEqual([SALE_PATH]);
      await userEvent.clear(box);
      await userEvent.type(box, '40,000,000{Enter}');
      await waitFor(() => expect(requested(SALE_PATH)).toEqual([SALE_PATH, asked]));
      expect(await screen.findByRole('table', { name: /^A sale at \$40.0M/ })).toBeInTheDocument();
    });

    it('names what is missing, class by class, with the form that takes it', async () => {
      const { company } = securitiesFixture();
      const { sale, curve } = saleFixture();
      show({
        securities: { classes: [SERIES_B, { ...COMMON, count: null }] },
        sale: {
          company: { ...company, complete: false, said: null, withoutCount: [classId(2)] },
          missing: [{ record: 'class', key: classId(1), terms: ['dividendRate'] }],
          reason: 'stack_incomplete',
          sale: { ...sale, waterfall: null },
          curve: { ...curve, points: [] },
        },
      });
      const missing = await screen.findByTestId('sale-missing');
      const items = within(missing).getAllByRole('listitem');
      expect(items.map((li) => li.textContent)).toEqual([
        'Series B Preferred: the dividend or interest rateAdd it',
        'Common: the number of shares outstandingAdd it',
        'Somebody to say that these are all the classes of this company.These are all the classes',
      ]);
      expect(screen.queryByRole('textbox', { name: /Equity value/ })).not.toBeInTheDocument();
    });

    it('leaves out a right it does not work with only when asked, and then says so', async () => {
      const cls = {
        ...SERIES_B,
        rights: [rightOf({ affectsWaterfall: null, summary: 'A ratchet of the managers.' })],
      };
      const { sale, curve } = saleFixture();
      const changing = [rightId(1)];
      const alone = `${SALE_PATH}?withoutRights=true`;
      show({
        securities: { classes: [COMMON, cls] },
        sale: {
          reason: 'right_not_modeled',
          rights: { leftOut: false, changing },
          sale: { ...sale, waterfall: null },
          curve: { ...curve, points: [] },
        },
        routes: {
          [alone]: ok(saleFixture({ rights: { leftOut: true, changing } })),
          '/api/v1/exports': exportRoute,
        },
      });
      const missing = await screen.findByTestId('sale-missing');
      expect(missing).toHaveTextContent('Series B Preferred: A ratchet of the managers.');
      expect(missing).toHaveTextContent('Nobody has said whether it changes who is paid what');
      await userEvent.click(
        within(missing).getByRole('button', { name: 'Work it out on the terms alone' }),
      );
      const said = await screen.findByTestId('sale-alone');
      expect(said).toHaveTextContent('Worked out on the terms alone.');
      expect(said).toHaveTextContent('A ratchet of the managers.');
      expect(screen.getByTestId('sale-tiles')).toBeInTheDocument();
      const { file } = await downloadOf('A sale, class by class');
      expect(file.about.get('Filter: Rights')).toMatch(/^Left out:/);
      await userEvent.click(within(said).getByRole('button', { name: 'Count them again' }));
      expect(await screen.findByTestId('sale-missing')).toBeInTheDocument();
    });

    it('asks for a value where the record has none to start from', async () => {
      const { sale } = saleFixture();
      show({
        sale: {
          sale: { ...sale, value: null, from: null, waterfall: null, multiple: null },
        },
      });
      expect(await screen.findByText(/an equity value to start from/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Work it out' }));
      expect(screen.queryByTestId('sale-tiles')).not.toBeInTheDocument();
    });
  });

  it('opens the only class there is, and folds them where there are several', async () => {
    show({
      securities: {
        classes: [{ ...COMMON, versionId: versionId(2) }],
      },
    });
    expect(await screen.findByTestId('securities-class')).toHaveAttribute('open');
    cleanup();
    show();
    const classes = await screen.findAllByTestId('securities-class');
    expect(classes.map((one) => one.hasAttribute('open'))).toEqual([false, false]);
    expect(SECURITY_TYPE.common).toBe(COMMON.securityType);
  });
});
