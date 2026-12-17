import type { AccountInfo, AuthenticationResult } from '@azure/msal-browser';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { columnLetters } from '@pb/xlsx';
import tableConfig from '../../../../../config/team_holdings_table.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import {
  HOLDINGS_NOT_CHECKED_WORDS,
  HOLDINGS_REFUSAL_WORDS,
  HOLDINGS_RULES,
  teamHoldingsConfig,
} from '@pb/validation';
import type { HoldingsField, TeamHoldingsWorkbookSource } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMicrosoftSignIn } from '../../app/signin-microsoft.js';
import type { SignInClient, SignInLibrary } from '../../app/signin-microsoft.js';
import { MISSING } from '../../lib/format.js';
import type { HoldingsFetch } from '../../lib/holdings/request.js';
import { renderWithQuery } from '../../test/render.js';
import { TEMPLATE_UNIT_PROBLEM } from '../../lib/holdings/template.js';
import { HOLDINGS_PAGE_WORDS, HOLDINGS_UNIT_WORDS } from './holdings.js';
import type { TeamHoldingsEnvironment } from './holdings.js';
import { MADE_UP_SOURCE, standInSignIn, syntheticTeamHoldings } from './synthetic.js';
import { TeamHoldingsPage } from './TeamHoldings.js';
import { TeamHoldingsPortalPage } from './TeamHoldingsPortal.js';

/*
 * The Team holdings page (decision 0034, slice A5) on made-up rows: the portal's made-up workbook
 * behind its stand-in sign-in, and a made-up table behind Microsoft's sign-in with its library
 * replaced, as the sign-in's own tests replace it. Nothing here reaches a network.
 */

const TEMPLATE = (teamHoldingsConfig.parse(workbookConfig).source as TeamHoldingsWorkbookSource)
  .template!;
const workbookPage = (): TeamHoldingsEnvironment => ({
  ...syntheticTeamHoldings(),
  signIn: standInSignIn(),
  inflateRaw: nodeInflateRaw,
});

/** Every key and value in the tab's storage and its cookies, to compare before and after. */
const storage = (): string =>
  JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }, document.cookie]);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

const signIn = () =>
  userEvent.click(screen.getByRole('button', { name: 'Sign in with Microsoft' }));
async function readFor(date: string): Promise<HTMLElement> {
  fireEvent.change(screen.getByLabelText('As of'), { target: { value: date } });
  await userEvent.click(screen.getByRole('button', { name: 'Read' }));
  return screen.findByTestId('team-holdings-rows');
}
const cellsOf = (table: HTMLElement): string[][] =>
  [...table.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent ?? ''),
  );
/** What the rules list says of each rule, by the rule's id. */
function ruleResults(): Record<string, string | undefined> {
  const lines = [...screen.getByTestId('team-holdings-rules').querySelectorAll('tbody tr')];
  return Object.fromEntries(
    HOLDINGS_RULES.map((rule) => {
      const line = lines.find((tr) => tr.querySelector('th')?.textContent === rule.title);
      return [rule.id, line?.querySelector('.pb-check-value')?.textContent ?? undefined];
    }),
  );
}

describe('the Team holdings page', () => {
  it('reads the rows for a date and checks them: the placeholder and its reason, totals per currency, the rules', async () => {
    renderWithQuery(<TeamHoldingsPage environment={workbookPage()} />);
    expect(screen.getByText(HOLDINGS_PAGE_WORDS.nothingSaved)).toBeInTheDocument();
    expect(screen.getByText(HOLDINGS_PAGE_WORDS.checkedAgainst)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read' })).toBeDisabled();
    await signIn();
    expect(screen.getByTestId('team-holdings-sign-in')).toHaveTextContent('Synthetic Reader');

    const rows = await readFor('2025-12-31');
    expect(screen.getByTestId('team-holdings-status')).toHaveTextContent(
      '4 rows as of Dec 31, 2025, read',
    );
    expect(screen.getByTestId('team-holdings-status')).toHaveTextContent(HOLDINGS_UNIT_WORDS.units);
    const kelpwood = cellsOf(rows).find((cells) => cells.includes('Kelpwood Health'));
    expect(kelpwood?.slice(5, 7)).toEqual(['EUR 0.8M', MISSING]);
    expect(kelpwood?.[8]).toBe('The fair value is blank');
    expect(cellsOf(rows)[0]?.slice(5, 9)).toEqual(['$1.0M', '$1.3M', 'Dec 31, 2025', 'None']);

    // A tie leaves no difference, an exact zero; a total not compared has none to show.
    expect(cellsOf(screen.getByTestId('team-holdings-totals'))).toEqual([
      ['EUR', 'Cost', 'EUR 1,250,000.00', 'EUR 1,250,000.00', 'tied to the total', 'EUR 0.00'],
      [
        'EUR',
        'Fair value',
        'Not calculable',
        'EUR 1,390,000.00',
        'not compared with the total',
        MISSING,
      ],
      ['USD', 'Cost', '$3,500,000.00', '$3,500,000.00', 'tied to the total', '$0.00'],
      ['USD', 'Fair value', '$4,350,000.50', '$4,350,000.50', 'tied to the total', '$0.00'],
    ]);
    expect(
      screen.getByText(
        'The total of the fair value in EUR was not compared: not every row in EUR carries a plain number there',
      ),
    ).toBeInTheDocument();
    // Each rule with its result; the rows' tie to the totals passed for the three totals it
    // compared, and the fourth, not compared, is the other tie rule's finding.
    const results = ruleResults();
    const expected: Record<string, string> = {
      'TH-REQ-06': '1 finding',
      'TH-TIE-01': 'Passed for 3 of 4 totals',
      'TH-TIE-02': '1 finding',
    };
    for (const rule of HOLDINGS_RULES)
      expect(results[rule.id], rule.id).toBe(
        rule.needsBook ? HOLDINGS_NOT_CHECKED_WORDS : (expected[rule.id] ?? 'Passed'),
      );
    // The page reads and shows; it has no command that exports, stages, approves or asks an AI.
    const commands = screen.getAllByRole('button').map((button) => button.textContent ?? '');
    expect(
      commands.filter((name) => /export|stage|approve|download|\bai\b|ask/i.test(name)),
    ).toEqual([]);
  });

  it('shows the figures of a source written in thousands as full amounts, exactly, and says so', async () => {
    const page = workbookPage();
    const source = page.config.source as TeamHoldingsWorkbookSource;
    const layout = {
      ...source.layout,
      export: { ...source.layout.export, figuresIn: 'thousands' as const },
    };
    const config = { ...page.config, source: { ...source, layout } };
    renderWithQuery(<TeamHoldingsPage environment={{ ...page, config }} />);
    await signIn();
    const rows = await readFor('2025-12-31');
    expect(screen.getByTestId('team-holdings-status')).toHaveTextContent(
      HOLDINGS_UNIT_WORDS.thousands,
    );
    // The same cells as above, a thousand times over: 1000000.0000 in thousands is $1,000.0M.
    expect(cellsOf(rows)[0]?.slice(5, 7)).toEqual(['$1,000.0M', '$1,250.0M']);
    const kelpwood = cellsOf(rows).find((cells) => cells.includes('Kelpwood Health'));
    expect(kelpwood?.slice(5, 7)).toEqual(['EUR 750.0M', MISSING]);
    const totals = cellsOf(screen.getByTestId('team-holdings-totals'));
    expect(totals[0]?.slice(2, 5)).toEqual([
      'EUR 1,250,000,000.00',
      'EUR 1,250,000,000.00',
      'tied to the total',
    ]);
    expect(totals[3]?.slice(2, 4)).toEqual(['$4,350,000,500.00', '$4,350,000,500.00']);
  });

  it('says when the rows read are not as of the date read, rather than give them that date', async () => {
    renderWithQuery(<TeamHoldingsPage environment={workbookPage()} />);
    await signIn();
    // The made-up workbook's rows are as of Dec 31, 2025, whatever date is picked.
    const rows = await readFor('2025-09-30');
    const status = screen.getByTestId('team-holdings-status');
    expect(status).toHaveTextContent('4 rows for Sep 30, 2025, read');
    expect(status).toHaveTextContent('None of them is as of that date.');
    expect(status).not.toHaveTextContent('as of Sep 30, 2025');
    expect(cellsOf(rows)[0]?.[8]).toContain('not the date that was read');
  });

  it('says so when no row is read, and runs no rule of the rows on nothing', async () => {
    const config = teamHoldingsConfig.parse(tableConfig);
    const none: HoldingsFetch = () =>
      Promise.resolve(new Response('{"@odata.count":0,"value":[]}'));
    const page = { ...workbookPage(), config, fetch: none, sha256Hex: null };
    renderWithQuery(<TeamHoldingsPage environment={page} />);
    await signIn();
    fireEvent.change(screen.getByLabelText('As of'), { target: { value: '2025-09-30' } });
    await userEvent.click(screen.getByRole('button', { name: 'Read' }));
    expect(await screen.findByTestId('team-holdings-no-rows')).toHaveTextContent(
      'No row was read. The source holds no row as of Sep 30, 2025',
    );
    expect(screen.getByTestId('team-holdings-status')).toHaveTextContent(
      'No row as of Sep 30, 2025, read',
    );
    expect(screen.queryByTestId('team-holdings-rows')).toBeNull();
    expect(screen.queryByTestId('team-holdings-totals')).toBeNull();
    expect(screen.getByTestId('team-holdings-no-totals')).toHaveTextContent('No total');
    // Nothing was read for the rules of the rows to pass: they say they did not run.
    const results = ruleResults();
    for (const rule of HOLDINGS_RULES)
      if (!rule.needsBook && rule.category !== 'totals_tie')
        expect(results[rule.id], rule.id).toBe(HOLDINGS_PAGE_WORDS.noRowsRule);
    expect(Object.values(results)).not.toContain('Passed');
  });

  it('holds the rows in the page alone and clears them on another date, on pagehide, on signing out and on leaving', async () => {
    const before = storage();
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    const view = renderWithQuery(<TeamHoldingsPage environment={workbookPage()} />);
    await signIn();
    await readFor('2025-12-31');
    fireEvent.change(screen.getByLabelText('As of'), { target: { value: '2025-09-30' } });
    expect(screen.queryByTestId('team-holdings-rows')).toBeNull();

    await readFor('2025-12-31');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(screen.queryByTestId('team-holdings-rows')).toBeNull();

    await readFor('2025-12-31');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out of Microsoft' }));
    expect(screen.queryByTestId('team-holdings-rows')).toBeNull();
    expect(screen.getByRole('button', { name: 'Read' })).toBeDisabled();

    await signIn();
    await readFor('2025-12-31');
    view.unmount();
    expect(document.body.textContent).not.toContain('Meridian');
    expect(storage()).toBe(before);
    // Nothing read was written to the console either.
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it('drops the rows, the layout and the check before pagehide returns, as the browser may freeze the page then', async () => {
    renderWithQuery(<TeamHoldingsPage environment={workbookPage()} />);
    await signIn();
    await readFor('2025-12-31');
    await userEvent.click(screen.getByRole('button', { name: 'Check the connection' }));
    await screen.findByTestId('team-holdings-probe-reference');
    await userEvent.click(screen.getByRole('button', { name: "Read the workbook's layout" }));
    await screen.findByTestId('team-holdings-template-text');

    // As a browser runs it: the event is not wrapped in act(), and what the page shows when the
    // handler returns is what a page frozen into the back and forward cache would keep.
    const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined };
    const wasActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      window.dispatchEvent(new Event('pagehide'));
      expect(screen.queryByTestId('team-holdings-rows')).toBeNull();
      expect(screen.queryByTestId('team-holdings-template-text')).toBeNull();
      expect(screen.getByTestId('team-holdings-probe')).toBeEmptyDOMElement();
      expect(document.body.textContent).not.toContain('Meridian');
    } finally {
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = wasActEnvironment;
    }
  });

  it("says under the portal page's title that its source and its sign-in are made up", async () => {
    renderWithQuery(<TeamHoldingsPortalPage />);
    expect(await screen.findByTestId('team-holdings-made-up')).toHaveTextContent(MADE_UP_SOURCE);
    expect(screen.getByTestId('team-holdings-sign-in')).toHaveTextContent(
      'You are not signed in with Microsoft.',
    );
  });

  it('offers only the template view while no template is written, and writes one from the marks', async () => {
    const page = workbookPage();
    const source = { ...(page.config.source as TeamHoldingsWorkbookSource), template: null };
    renderWithQuery(
      <TeamHoldingsPage environment={{ ...page, config: { ...page.config, source } }} />,
    );
    expect(screen.getByText(HOLDINGS_REFUSAL_WORDS.no_template)).toBeInTheDocument();
    expect(screen.queryByLabelText('As of')).toBeNull();
    await signIn();
    await userEvent.click(screen.getByRole('button', { name: "Read the workbook's layout" }));
    expect(await screen.findByTestId('team-holdings-signature')).toHaveTextContent(
      TEMPLATE.headerHash,
    );
    expect(screen.getByText(/Its sheets: Holdings, Notes\./)).toBeInTheDocument();

    const fields: (HoldingsField | null)[] = ['investmentNumber', 'companyName', 'vehicle', null];
    fields.push('currency', 'cost', 'fairValue', 'periodEnd');
    for (const [i, field] of fields.entries())
      if (field !== null)
        await userEvent.selectOptions(
          screen.getByLabelText(`Field carried by column ${columnLetters(i)}`),
          field,
        );
    // Every column marked, the unit not yet chosen: the view does not guess it.
    expect(screen.queryByText(/^Complete: /)).toBeNull();
    expect(screen.getByText(TEMPLATE_UNIT_PROBLEM)).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByLabelText("The unit the workbook's figures are written in"),
      'thousands',
    );
    expect(screen.getByText(/^Complete: /)).toBeInTheDocument();
    const text = screen.getByTestId<HTMLTextAreaElement>('team-holdings-template-text').value;
    expect(JSON.parse(text)).toMatchObject({
      template: { header: TEMPLATE.header, headerHash: TEMPLATE.headerHash },
      layout: { export: { figuresIn: 'thousands' } },
    });
    // The view reads the layout, never a row.
    expect(document.body.textContent).not.toContain('Meridian');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out of Microsoft' }));
    expect(screen.queryByTestId('team-holdings-signature')).toBeNull();
  });
});

/** Microsoft's library replaced: it keeps the account's tokens under its own keys, in the storage its configuration names. */
const KEY = 'fake-library.';
const READER: AccountInfo = {
  homeAccountId: 'synthetic-reader.home',
  environment: 'login.microsoftonline.com',
  tenantId: tableConfig.signIn.tenantId,
  username: 'reader@synthetic-team.example',
  localAccountId: 'synthetic-reader',
  name: 'Synthetic Reader',
};
const fakeLibrary = (): Promise<SignInLibrary> =>
  Promise.resolve({
    needsInteraction: () => false,
    client: (configuration) => {
      const store =
        configuration.cache?.cacheLocation === 'sessionStorage'
          ? window.sessionStorage
          : window.localStorage;
      let accounts: AccountInfo[] = [];
      // Only the account and the token of a result are read; the rest of it is the library's.
      const result = (token: string): AuthenticationResult => {
        store.setItem(`${KEY}${token}`, token);
        return { account: READER, accessToken: token } as AuthenticationResult;
      };
      const client: SignInClient = {
        handleRedirectPromise: () => {
          accounts = [READER];
          return Promise.resolve(result('synthetic-first-token'));
        },
        getAllAccounts: () => accounts,
        getActiveAccount: () => accounts[0] ?? null,
        setActiveAccount: () => undefined,
        acquireTokenSilent: () => Promise.resolve(result('synthetic-token')),
        acquireTokenRedirect: () => Promise.resolve(),
        loginRedirect: () => Promise.resolve(),
        clearCache: () => {
          accounts = [];
          for (const key of Object.keys(store)) if (key.startsWith(KEY)) store.removeItem(key);
          return Promise.resolve();
        },
      };
      return Promise.resolve(client);
    },
  });

/** A made-up Web API answer: one page of one row. */
const tableAnswer: HoldingsFetch = () =>
  Promise.resolve(
    new Response(
      '{"@odata.count":1,"value":[{"synth_investmentnumber":"INV-0001",' +
        '"synth_companyname":"Meridian Data Partners","synth_vehicle":"Synthetic Co-Invest Fund I",' +
        '"synth_currency":"USD","synth_cost":1000000.0000,"synth_fairvalue":1250000.5000,' +
        '"synth_asof":"2025-12-31"}]}',
    ),
  );

describe("what the page keeps in the reader's browser", () => {
  it("is nothing but the sign-in library's own keys, for a table read through Microsoft's sign-in", async () => {
    const config = teamHoldingsConfig.parse(tableConfig);
    const signIn = await startMicrosoftSignIn(config, {
      address: 'https://synthetic-host.example/team-holdings/',
      library: fakeLibrary,
    });
    const page = { ...workbookPage(), config, signIn, fetch: tableAnswer, sha256Hex: null };
    renderWithQuery(<TeamHoldingsPage environment={page} />);
    expect(screen.getByTestId('team-holdings-sign-in')).toHaveTextContent('Synthetic Reader');
    expect(screen.queryByRole('button', { name: "Read the workbook's layout" })).toBeNull();
    await readFor('2025-12-31');
    expect(cellsOf(screen.getByTestId('team-holdings-totals'))[1]?.slice(2, 5)).toEqual([
      '$1,250,000.50',
      MISSING,
      'not tied to a total',
    ]);
    // A table holds no total of its own, so the tie-out's rules pass nothing: they say so.
    const results = ruleResults();
    expect([results['TH-TIE-01'], results['TH-TIE-02'], results['TH-REQ-01']]).toEqual([
      'not tied to a total',
      'not tied to a total',
      'Passed',
    ]);
    const keys = Object.keys(window.sessionStorage);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !key.startsWith(KEY))).toEqual([]);
    expect(window.localStorage).toHaveLength(0);
    expect(document.cookie).toBe('');

    await userEvent.click(screen.getByRole('button', { name: 'Sign out of Microsoft' }));
    expect(window.sessionStorage).toHaveLength(0);
    expect(screen.queryByTestId('team-holdings-rows')).toBeNull();
  });
});
