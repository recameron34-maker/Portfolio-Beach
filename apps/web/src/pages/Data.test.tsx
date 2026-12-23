import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { REASON_NEEDED } from '@pb/contracts';
import { failing, mockApi, ok } from '../test/api-mock.js';
import { downloadOf } from '../test/downloads.js';
import { dictionaryFixture, everythingFixture } from '../test/fixtures-everything.js';
import { dataHealthFixture, principalFixture } from '../test/fixtures.js';
import { sentPosts } from '../test/fixtures-valuations.js';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../lib/format.js';
import { renderWithQuery } from '../test/render.js';
import userEvent from '@testing-library/user-event';
import { DataDictionaryPage, DataHealthPage } from './Data.js';
import { dictionaryLines, nameWords, settingText } from './data-display.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const gaps = {
  ...dataHealthFixture(),
  vehiclesWithOwnershipGap: [{ vehicleName: 'Beach Co-Invest Fund III', ownershipTotal: '0.75' }],
};

const renderAs = (roles: string[], health = gaps) => {
  mockApi({
    '/api/v1/auth/me': ok({ ...principalFixture(), roles }),
    '/api/v1/data-health': ok(health),
  });
  renderWithQuery(<DataHealthPage />);
};

describe('Data Health: client ownership', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows a role that sees every client the vehicles whose ownership misses 100%, as a percentage', async () => {
    renderAs(['operations']);
    expect(
      await screen.findByText('Beach Co-Invest Fund III: ownership sums to 75.0%'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('ownership-not-checked')).not.toBeInTheDocument();
  });

  it('checks the ownership for the deal team too: the investment team sees every client (the decision of 2026-11-11)', async () => {
    for (const roles of [['deal_team'], ['approver'], ['deal_team', 'platform_admin']]) {
      renderAs(roles);
      expect(
        await screen.findByText('Beach Co-Invest Fund III: ownership sums to 75.0%'),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('ownership-not-checked')).not.toBeInTheDocument();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('never shows a partial sum as a data error to a role entitled to some clients or none', async () => {
    for (const roles of [['viewer'], ['investor_relations'], ['viewer', 'platform_admin']]) {
      renderAs(roles);
      expect(await screen.findByTestId('ownership-not-checked')).toHaveTextContent(
        'checked against 100% for operations, the investment team (the deal team and approvers) and auditors, who see every',
      );
      expect(screen.queryByText(/ownership sums to/)).not.toBeInTheDocument();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('lists the checks with their counts and links open exceptions to the queue', async () => {
    renderAs(['operations']);
    const table = await screen.findByRole('table', { name: 'Data checks' });
    expect(screen.getByTestId('data-health-checks')).toContainElement(table);
    const row = (name: string): HTMLElement => {
      const cell = within(table).getByRole('rowheader', { name });
      const tr = cell.closest('tr');
      if (tr === null) throw new Error(`no row for ${name}`);
      return tr;
    };
    expect(row('Open exceptions')).toHaveTextContent('Open exceptions');
    expect(
      within(row('Open exceptions')).getByRole('link', { name: 'Open the queue' }),
    ).toHaveAttribute('href', '/data/exceptions');
    expect(row('Positions without recent financials')).toHaveTextContent(
      'Quarter to Mar 31, 2025, due since Jun 14, 2025',
    );
    // A count names nobody: the watchlist does, the late ones and those that never gave a figure.
    expect(
      within(row('Positions without recent financials')).getByRole('link', { name: 'See which' }),
    ).toHaveAttribute('href', '/portfolio/watchlist');
    // The quarter is named, so the count can be held against the valuation board's.
    expect(row('Locked valuations, latest quarter')).toHaveTextContent(
      'Quarter to Jun 30, 2025, 16 active positions',
    );
    expect(
      row('Locked valuations, latest quarter').querySelector('.pb-check-result'),
    ).toHaveTextContent(/^14$/);
    expect(row('Client ownership')).toHaveTextContent(
      'Beach Co-Invest Fund III: ownership sums to 75.0%',
    );
    // The page has the Admin tab row, and its title is in sentence case.
    expect(screen.getByRole('heading', { level: 1, name: 'Data health' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Admin' })).toHaveTextContent('Data health');
  });

  it('draws a dot only for a fault: a zero, or a count that is not one, has none', async () => {
    renderAs(['operations'], {
      ...dataHealthFixture(),
      orphanInvestments: 0,
      openExceptions: 2,
      staleInvestments: 0,
      vehiclesWithOwnershipGap: [],
    });
    const table = await screen.findByRole('table', { name: 'Data checks' });
    const tone = (name: string): string | null =>
      within(table)
        .getByRole('rowheader', { name })
        .closest('tr')
        ?.querySelector('.pb-check-result')
        ?.getAttribute('data-tone') ?? null;
    expect(tone('Orphan investments')).toBeNull();
    expect(tone('Open exceptions')).toBe('watch');
    expect(tone('Positions without recent financials')).toBeNull();
    expect(screen.queryByRole('link', { name: 'See which' })).not.toBeInTheDocument();
    expect(tone('Locked valuations, latest quarter')).toBeNull();
    expect(tone('Client ownership')).toBe('good');
  });

  it('says no valuation is on record where the reader reads none, never a quarter', async () => {
    renderAs(['operations'], {
      ...dataHealthFixture(),
      latestValuationQuarter: null,
      lockedValuationsLatestQuarter: 0,
    });
    const table = await screen.findByRole('table', { name: 'Data checks' });
    expect(
      within(table)
        .getByRole('rowheader', { name: 'Locked valuations, latest quarter' })
        .closest('tr'),
    ).toHaveTextContent('No valuation on record, 16 active positions');
  });

  it('says every closed vehicle sums to 100% when a full-view role finds no gap', async () => {
    renderAs(['auditor'], dataHealthFixture());
    expect(
      await screen.findByText("Every closed vehicle's LP ownership sums to 100%."),
    ).toBeInTheDocument();
  });
});

describe('Data dictionary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearTaxonomyLabels();
  });

  /** A few terms in the shape config/definitions.json gives them, notes and references included. */
  const definitions = {
    irr: { method: 'XIRR', showGrossAndNet: true, _note: 'Kept for the build (docs/08).' },
    currencyStorage:
      'dollars as exact decimals; AI outputs declare units; convert in packages/calc/units.ts',
    platformStack: 'Option B: custom Azure app + PostgreSQL or Azure SQL (docs/13).',
    rollForwardToleranceUsd: 1,
    watchlist: { ebitdaYoYDeclinePct: 0.15, netDebtToEbitdaMax: 6 },
    capitalActivity: { alertDaysBeforeDue: [3, 1, 0] },
    dealFit: { tierScores: { 'sponsor_tier.core': 100 } },
    _units: 'All percentages in this file are decimals (0.10 = 10%).',
  };

  it('writes a configured name in words', () => {
    expect(nameWords('rollForwardToleranceUsd')).toBe('Roll forward tolerance (USD)');
    expect(nameWords('ebitdaYoYDeclinePct')).toBe('EBITDA year over year decline percent');
    expect(nameWords('irr')).toBe('IRR');
    expect(nameWords('sponsor_tier.core')).toBe('Sponsor tier core');
    expect(nameWords('maxWorkbookBase64Chars')).toBe('Max workbook base64 chars');
    expect(nameWords('USD_K')).toBe('USD K');
  });

  it('shows a setting without its references or a clause that names a file', () => {
    expect(settingText(definitions.currencyStorage)).toBe(
      'dollars as exact decimals; AI outputs declare units',
    );
    expect(settingText(definitions.platformStack)).toBe(
      'Option B: custom Azure app + PostgreSQL or Azure SQL.',
    );
  });

  it('lays a term out as lines, its settings under it, and skips notes at every level', () => {
    expect(dictionaryLines('dealFit', definitions.dealFit)).toEqual([
      { path: 'dealFit', depth: 0, name: 'Deal fit', value: '' },
      { path: 'dealFit.tierScores', depth: 1, name: 'Tier scores', value: '' },
      {
        path: 'dealFit.tierScores.sponsor_tier.core',
        depth: 2,
        name: 'Sponsor tier core',
        value: '100',
      },
    ]);
    expect(dictionaryLines('irr', definitions.irr).map((l) => [l.name, l.value])).toEqual([
      ['IRR', ''],
      ['Method', 'XIRR'],
      ['Show gross and net', 'Yes'],
    ]);
    expect(dictionaryLines('_units', definitions._units)).toEqual([]);
  });

  it('says a taxonomy code a setting holds by its label, never as the code', () => {
    const icConditionTask = {
      _note: 'Each condition is filed as a task in this workstream (a taxonomy code).',
      workstream: 'diligence_workstream.legal',
      titlePrefix: 'IC condition: ',
    };
    // The shell registers the taxonomy's own labels; before it has, the words come from the code.
    expect(dictionaryLines('icConditionTask', icConditionTask)[1]?.value).toBe('Legal');
    registerTaxonomyLabels([{ code: 'diligence_workstream.legal', label: 'Legal review' }]);
    expect(
      dictionaryLines('icConditionTask', icConditionTask).map((l) => [l.name, l.value]),
    ).toEqual([
      ['IC condition task', ''],
      ['Workstream', 'Legal review'],
      ['Title prefix', 'IC condition: '],
    ]);
  });

  it('says the order of the sources of a valuation suggestion in the words the valuations pages use', () => {
    const valuationSuggestions = {
      _note: 'sourceOrder is the order the sources are tried in.',
      sourceOrder: ['capital_account_balance', 'sponsor_equity_value', 'held_multiple'],
      contributionsTolerancePct: 0.02,
    };
    // One label holds a comma, so "then" joins them; a list of anything else keeps its commas.
    expect(
      dictionaryLines('valuationSuggestions', valuationSuggestions).map((l) => [l.name, l.value]),
    ).toEqual([
      ['Valuation suggestions', ''],
      [
        'Source order',
        'Capital account statement, then sponsor report, then sponsor report, multiple held',
      ],
      ['Contributions tolerance percent', '0.02'],
    ]);
    expect(dictionaryLines('order', ['capital_account_balance', 'other'])[0]?.value).toBe(
      'capital_account_balance, other',
    );
  });

  it('says each field of a template in words and leaves the rest of the sentence as written', () => {
    const reporting = {
      staleValuationFootnote:
        'Carried at the latest Locked valuation of {lockedPeriodEnd}; no Locked mark for {periodEnd}.',
      packageNotes: {
        stale_valuation: 'Carried at the mark of {markDate}, rolled forward for cash flows since.',
      },
    };
    expect(dictionaryLines('reporting', reporting).map((l) => [l.name, l.value])).toEqual([
      ['Reporting', ''],
      [
        'Stale valuation footnote',
        'Carried at the latest Locked valuation of the locked period end; no Locked mark for the period end.',
      ],
      ['Package notes', ''],
      [
        'Stale valuation',
        'Carried at the mark of the mark date, rolled forward for cash flows since.',
      ],
    ]);
  });

  /** The names of a list of the page, in order, each without its other names. */
  const namesIn = (list: string): (string | null | undefined)[] =>
    [...screen.getByTestId(list).querySelectorAll('dt')].map((dt) => dt.firstChild?.textContent);

  it('says first how each figure is worked out, then what it is judged by', async () => {
    mockApi({ '/api/v1/data-dictionary': ok(dictionaryFixture(definitions)) });
    renderWithQuery(<DataDictionaryPage />);
    await screen.findByRole('table', { name: 'Definitions' });
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((title) => title.firstElementChild?.textContent),
    ).toEqual([
      'Everything, for your own models',
      'How each figure is worked out',
      'What a figure is judged by',
      'What stands in that file',
      'Settings',
    ]);
    expect(namesIn('figures-value')).toEqual([
      'NAV',
      'Fair value',
      'Prior fair value',
      'Change',
      'Suggested mark',
      'Current mark',
      'Net of flows',
      'Still owed',
      'Gain',
      'In US dollars',
    ]);
    const nav = screen.getByTestId('figures-value').querySelector('dl > div');
    expect(nav).toHaveTextContent('Also Current NAV');
    expect(nav).toHaveTextContent('its last approved value');
    expect(nav).toHaveTextContent('Left open: An investment has no approved value');
    // The limits are the configured ones, in words, and the one the returns themselves keep.
    expect(namesIn('limits')).toEqual([
      'IRR of a short holding',
      'Watchlist, leverage',
      'Watchlist, EBITDA',
      'A notice due soon',
    ]);
    expect(screen.getByTestId('limits')).toHaveTextContent('Down 15.0% or more');
  });

  it('keeps the figures on the page when the limits cannot be read', async () => {
    mockApi({ '/api/v1/data-dictionary': failing(404, '/api/v1/data-dictionary') });
    renderWithQuery(<DataDictionaryPage />);
    expect(await screen.findByText('Limits unavailable')).toBeInTheDocument();
    expect(namesIn('figures-returns')).toContain('Gross MOIC');
  });

  it('finds a figure by any of its names, and says how much was found', async () => {
    mockApi({ '/api/v1/data-dictionary': ok(dictionaryFixture(definitions)) });
    renderWithQuery(<DataDictionaryPage />);
    await screen.findByRole('table', { name: 'Definitions' });
    const find = screen.getByLabelText('Find a figure');
    fireEvent.change(find, { target: { value: 'paid in to date' } });
    await waitFor(() => expect(namesIn('figures-money-in-and-out')).toEqual(['Invested']));
    expect(screen.queryByTestId('figures-value')).toBeNull();
    expect(screen.queryByRole('table', { name: 'Definitions' })).toBeNull();
    expect(screen.getByTestId('dictionary-count')).toHaveTextContent('1 entry matches');
    fireEvent.change(find, { target: { value: 'no such words' } });
    expect(await screen.findByText('Nothing matches')).toBeInTheDocument();
  });

  it('reads as words: no configuration name, no file, no raw object', async () => {
    mockApi({
      '/api/v1/data-dictionary': ok(dictionaryFixture(definitions)),
    });
    renderWithQuery(<DataDictionaryPage />);
    const table = await screen.findByRole('table', { name: 'Definitions' });
    expect(screen.getByRole('heading', { level: 1, name: 'Data dictionary' })).toBeInTheDocument();
    // The units note is a "_" name like any other, so the page does not restate it.
    expect(screen.getByText('7 terms')).toBeInTheDocument();
    expect(screen.queryByText(/Percentages are written as decimals/)).toBeNull();
    const text = document.body.textContent ?? '';
    for (const key of ['currencyStorage', 'rollForwardToleranceUsd', 'ebitdaYoYDeclinePct'])
      expect(text).not.toContain(key);
    expect(text).not.toMatch(/config\/|packages\/|docs\/|\{"/);
    expect(text).not.toContain('Kept for the build');
    // Arrays read as a list; nested settings sit under their term.
    const alert = within(table).getByRole('rowheader', { name: 'Alert days before due' });
    expect(alert.closest('tr')).toHaveTextContent('3, 1, 0');
    expect(alert).toHaveAttribute('data-depth', '1');
    // The filter matches a term's words or anything shown under it.
    await userEvent.type(screen.getByLabelText('Find a figure'), 'azure');
    await waitFor(() =>
      expect(screen.getByTestId('dictionary-count')).toHaveTextContent('1 entry matches'),
    );
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((h) => h.textContent),
    ).toEqual(['Platform stack']);
  });

  it('says what each column of the data file holds, under the same search', async () => {
    mockApi({ '/api/v1/data-dictionary': ok(dictionaryFixture(definitions)) });
    renderWithQuery(<DataDictionaryPage />);
    const table = await screen.findByRole('table', { name: 'Columns of the data file' });
    const names = (): (string | null)[] =>
      within(table)
        .getAllByRole('rowheader')
        .map((heading) => heading.textContent);
    expect(names()).toEqual([
      'Positions',
      'Key',
      'Company',
      'Investment date',
      'NAV',
      'Gross IRR',
      'Contacts',
      'Key',
      'Email',
    ]);
    expect(within(table).getByRole('row', { name: /^NAV/ })).toHaveTextContent(
      'Our value on the day.',
    );
    await userEvent.type(screen.getByLabelText('Find a figure'), 'our value on the day');
    await waitFor(() => expect(names()).toEqual(['Positions', 'NAV']));
    expect(screen.getByText('1 column')).toBeInTheDocument();
  });

  it('hands over everything as one file whose name stays, with the figures of the day asked for', async () => {
    mockApi({
      '/api/v1/data-dictionary': ok(dictionaryFixture()),
      '/api/v1/exports/everything': { status: 201, body: everythingFixture() },
    });
    renderWithQuery(<DataDictionaryPage />);
    fireEvent.change(await screen.findByLabelText(/^Figures as of/), {
      target: { value: '2025-06-30' },
    });
    const { name, file } = await downloadOf('Everything, for your own models, workbook');
    expect(name).toBe('portfolio-beach-data.xlsx');
    expect(file.aboutLines[0]?.[0]).toBe('Everything, for your own models');
    expect(file.sheet).toBe('Positions');
    expect(file.rows).toHaveLength(3);
    expect(
      await screen.findByText('Download started: portfolio-beach-data.xlsx, 3 rows on 2 sheets.'),
    ).toBeInTheDocument();
    // The file for Power BI is handed over the same way; jsdom has nowhere to put it.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await userEvent.click(screen.getByRole('button', { name: /CSV files for Power BI$/ }));
    expect(
      await screen.findByText(/^Download started: portfolio-beach-data-csv\.zip/),
    ).toBeInTheDocument();
    expect(sentPosts()).toEqual([
      ['/api/v1/exports/everything', { format: 'workbook', asOf: '2025-06-30' }],
      ['/api/v1/exports/everything', { format: 'csv', asOf: '2025-06-30' }],
    ]);
  });

  it('asks what a large file is for, and sends the answer with the same question', async () => {
    let asked = 0;
    mockApi({
      '/api/v1/data-dictionary': ok(dictionaryFixture()),
      '/api/v1/exports/everything': () => {
        asked += 1;
        return asked === 1
          ? {
              status: 422,
              body: {
                type: `https://portfolio-beach.example/problems/${REASON_NEEDED}`,
                title: 'Reason needed',
                status: 422,
                request_id: 'test',
                detail: 'This file has at least 2,400 rows. Above 2,000, say what it is for.',
              },
            }
          : { status: 201, body: everythingFixture() };
      },
    });
    // What is made is handed over and not read here: jsdom has nowhere to put it.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:file', configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
    renderWithQuery(<DataDictionaryPage />);
    await userEvent.click(await screen.findByRole('button', { name: /models, workbook$/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('This file has at least 2,400 rows.');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Quarterly model');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Download' }));
    expect(await screen.findByText(/^Download started/)).toBeInTheDocument();
    expect(sentPosts().map(([, body]) => body)).toEqual([
      { format: 'workbook' },
      { format: 'workbook', reason: 'Quarterly model' },
    ]);
  });
});
