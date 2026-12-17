import type { AccountInfo, AuthenticationResult } from '@azure/msal-browser';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import definitions from '../../../../../config/definitions.json';
import tableConfig from '../../../../../config/team_holdings_table.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import { HOLDINGS_PROBE_OUTCOMES } from '@pb/contracts';
import type { HoldingsProbeOutcome } from '@pb/contracts';
import { HOLDINGS_PROBE_WORDS, holdingsLimitsFrom, teamHoldingsConfig } from '@pb/validation';
import type { TeamHoldingsConfig } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMicrosoftSignIn } from '../../app/signin-microsoft.js';
import type {
  MicrosoftSignInState,
  SignInClient,
  SignInLibrary,
} from '../../app/signin-microsoft.js';
import type { HoldingsFetch } from '../../lib/holdings/request.js';
import { REFERENCE } from '../../test/copy-patterns.js';
import { renderWithQuery } from '../../test/render.js';
import { probeHoldings, signInOutcome } from './holdings.js';
import type { HoldingsSignIn, TeamHoldingsEnvironment } from './holdings.js';
import { STAND_IN_TOKEN, holdingsResponder } from './responder.js';
import type { ResponderScenario } from './responder.js';
import { standInSignIn } from './synthetic.js';
import { TeamHoldingsPage } from './TeamHoldings.js';

/*
 * The Team holdings page's check of its connection (decision 0034, slice A8), against the
 * synthetic responder: the sign-in's own states, asked nothing of a service, and each way the
 * service answers, for the table and for the workbook. Microsoft's sign-in is started over a
 * replaced library, as its own tests replace it. Nothing here reaches a network.
 */

const TABLE = teamHoldingsConfig.parse(tableConfig);
const WORKBOOK = teamHoldingsConfig.parse(workbookConfig);
const LIMITS = holdingsLimitsFrom(definitions);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

interface Call {
  address: string;
  init: RequestInit;
}

/** The page's environment over the responder, with every request it makes. */
function checking(
  config: TeamHoldingsConfig,
  scenario: ResponderScenario,
  signIn: HoldingsSignIn = standInSignIn(),
  fetch?: HoldingsFetch,
): { environment: TeamHoldingsEnvironment; calls: Call[] } {
  const calls: Call[] = [];
  const respond = fetch ?? holdingsResponder(config, scenario);
  const environment: TeamHoldingsEnvironment = {
    config,
    limits: LIMITS,
    signIn,
    fetch: (address, init) => {
      calls.push({ address, init });
      return respond(address, init);
    },
    wait: () => Promise.resolve(),
    inflateRaw: nodeInflateRaw,
    sha256Hex: null,
    now: () => '2026-01-06T09:00:00Z',
  };
  return { environment, calls };
}

const probe = (environment: TeamHoldingsEnvironment): Promise<HoldingsProbeOutcome> =>
  probeHoldings(environment, new AbortController().signal);

/** A stand-in sign-in already signed in. */
async function signedIn(): Promise<HoldingsSignIn> {
  const signIn = standInSignIn();
  await signIn.signIn();
  return signIn;
}

describe("what the sign-in's own state says, with nothing asked", () => {
  it.each<[MicrosoftSignInState, HoldingsProbeOutcome | null]>([
    [{ status: 'signed_in', name: 'Synthetic Reader' }, null],
    [{ status: 'signed_out' }, 'signed_out'],
    [{ status: 'sign_in_again', name: 'Synthetic Reader', sentence: '' }, 'sign_in_again'],
    [{ status: 'refused', reason: 'cancelled', sentence: '' }, 'sign_in_cancelled'],
    [{ status: 'refused', reason: 'consent', sentence: '' }, 'consent'],
    [{ status: 'refused', reason: 'blocked', sentence: '' }, 'sign_in_cors'],
    [{ status: 'refused', reason: 'failed', sentence: '' }, 'sign_in_failed'],
  ])('%j comes to %s', (state, outcome) => {
    expect(signInOutcome(state)).toBe(outcome);
  });

  it('asks no service anything while nobody is signed in', async () => {
    for (const config of [TABLE, WORKBOOK]) {
      const { environment, calls } = checking(config, 'rows');
      expect(await probe(environment)).toBe('signed_out');
      expect(calls).toEqual([]);
    }
  });
});

describe('the check against the responder', () => {
  it.each<[ResponderScenario, HoldingsProbeOutcome]>([
    ['rows', 'connected'],
    ['paging', 'connected'],
    ['changed_schema', 'connected'],
    ['sign_in', 'sign_in'],
    ['denied', 'denied'],
    ['busy', 'busy'],
    ['not_found', 'not_found'],
    ['cors', 'cors'],
    ['unreachable', 'unreachable'],
  ])('comes to %s as %s, for the table and for the workbook', async (scenario, outcome) => {
    for (const config of [TABLE, WORKBOOK]) {
      const { environment } = checking(config, scenario, await signedIn());
      expect(await probe(environment), config.source.connection).toBe(outcome);
    }
  });

  it("asks WhoAmI of the table's organization, and the workbook's id alone, once, with the reader's token", async () => {
    const table = checking(TABLE, 'rows', await signedIn());
    await probe(table.environment);
    expect(table.calls.map((call) => call.address)).toEqual([
      'https://synthetic-team.crm.dynamics.example/api/data/v9.2/WhoAmI',
    ]);
    const workbook = checking(WORKBOOK, 'rows', await signedIn());
    await probe(workbook.environment);
    expect(workbook.calls.map((call) => call.address)).toEqual([
      'https://graph.microsoft.com/v1.0/drives/b!synthetic-drive-0001/items/01SYNTHETICWORKBOOK0001?$select=id',
    ]);
    for (const { init } of [...table.calls, ...workbook.calls]) {
      expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${STAND_IN_TOKEN}`);
      expect([init.method, init.body, init.credentials, init.referrerPolicy]).toEqual([
        'GET',
        undefined,
        'omit',
        'no-referrer',
      ]);
    }
  });

  it('asks a busy service again only as the limits allow', async () => {
    const { environment, calls } = checking(TABLE, 'busy', await signedIn());
    expect(await probe(environment)).toBe('busy');
    expect(calls).toHaveLength(LIMITS.maxRetries + 1);
  });

  it('tells a CORS failure from a host it cannot reach with one more request that carries nothing', async () => {
    for (const scenario of ['cors', 'unreachable'] as const) {
      const { environment, calls } = checking(TABLE, scenario, await signedIn());
      await probe(environment);
      expect(calls.map((call) => call.address)).toEqual([
        'https://synthetic-team.crm.dynamics.example/api/data/v9.2/WhoAmI',
        'https://synthetic-team.crm.dynamics.example/api/data/v9.2/WhoAmI',
      ]);
      const reach = calls[1]?.init ?? {};
      expect(reach.mode).toBe('no-cors');
      expect(reach.headers).toBeUndefined();
      expect([reach.method, reach.body, reach.credentials, reach.referrerPolicy]).toEqual([
        'GET',
        undefined,
        'omit',
        'no-referrer',
      ]);
    }
  });

  it('comes to timeout when the service never answers within the limit', async () => {
    const silent: HoldingsFetch = (_address, init) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
      );
    const { environment } = checking(TABLE, 'rows', await signedIn(), silent);
    environment.limits = { ...LIMITS, requestTimeoutMs: 5 };
    expect(await probe(environment)).toBe('timeout');
  });

  it.each([
    ['an answer that is not JSON', () => new Response('<html>', { status: 200 })],
    ['an answer of another shape', () => new Response('{"value":[]}', { status: 200 })],
    ['a server error', () => new Response('', { status: 500 })],
    ['a redirect', () => new Response(null, { status: 302 })],
  ])('comes to unexpected on %s', async (_case, answer) => {
    const { environment } = checking(TABLE, 'rows', await signedIn(), () =>
      Promise.resolve(answer()),
    );
    expect(await probe(environment)).toBe('unexpected');
  });
});

/** Microsoft's library replaced: a redirect that comes back as given, and silent tokens as given. */
class NeedsReader extends Error {}
const READER: AccountInfo = {
  homeAccountId: 'synthetic-reader.home',
  environment: 'login.microsoftonline.com',
  tenantId: tableConfig.signIn.tenantId,
  username: 'reader@synthetic-team.example',
  localAccountId: 'synthetic-reader',
  name: 'Synthetic Reader',
};
function library({
  redirect,
  silent,
}: {
  redirect?: Error;
  silent: () => Promise<string>;
}): () => Promise<SignInLibrary> {
  return () =>
    Promise.resolve({
      needsInteraction: (error) => error instanceof NeedsReader,
      client: () => {
        let accounts: AccountInfo[] = [];
        const client: SignInClient = {
          handleRedirectPromise: () => {
            if (redirect !== undefined) return Promise.reject(redirect);
            accounts = [READER];
            return Promise.resolve({ account: READER } as AuthenticationResult);
          },
          getAllAccounts: () => accounts,
          getActiveAccount: () => accounts[0] ?? null,
          setActiveAccount: () => undefined,
          acquireTokenSilent: async () =>
            ({ account: READER, accessToken: await silent() }) as AuthenticationResult,
          acquireTokenRedirect: () => Promise.resolve(),
          loginRedirect: () => Promise.resolve(),
          clearCache: () => {
            accounts = [];
            return Promise.resolve();
          },
        };
        return Promise.resolve(client);
      },
    });
}
const microsoft = (options: Parameters<typeof library>[0]) =>
  startMicrosoftSignIn(TABLE, {
    address: 'https://synthetic-host.example/team-holdings/',
    library: library(options),
  });
const refusedWith = (errorCode: string): Error =>
  Object.assign(new Error('Made up: the sign-in came back refused.'), { errorCode });

describe("the check through Microsoft's sign-in", () => {
  it.each<[string, HoldingsProbeOutcome]>([
    ['consent_required', 'consent'],
    ['access_denied', 'sign_in_cancelled'],
    ['post_request_failed', 'sign_in_cors'],
    ['invalid_request', 'sign_in_failed'],
  ])(
    'says what a refused trip to the sign-in page (%s) comes to, and asks the service nothing',
    async (code, outcome) => {
      const signIn = await microsoft({
        redirect: refusedWith(code),
        silent: () => Promise.resolve(STAND_IN_TOKEN),
      });
      const { environment, calls } = checking(TABLE, 'rows', signIn);
      expect(await probe(environment)).toBe(outcome);
      expect(calls).toEqual([]);
    },
  );

  it('connects with a token from the library', async () => {
    const signIn = await microsoft({ silent: () => Promise.resolve(STAND_IN_TOKEN) });
    const { environment, calls } = checking(TABLE, 'rows', signIn);
    expect(await probe(environment)).toBe('connected');
    expect(calls).toHaveLength(1);
  });

  it('says Microsoft wants the reader when no token comes, having asked the service nothing', async () => {
    const signIn = await microsoft({ silent: () => Promise.reject(new NeedsReader()) });
    const { environment, calls } = checking(TABLE, 'rows', signIn);
    expect(await probe(environment)).toBe('sign_in_again');
    expect(calls).toEqual([]);
    expect(signIn.state().status).toBe('sign_in_again');
  });

  it("says the service refused the reader's sign-in when it refuses a renewed token too", async () => {
    const signIn = await microsoft({ silent: () => Promise.resolve(STAND_IN_TOKEN) });
    const { environment, calls } = checking(TABLE, 'sign_in', signIn);
    expect(await probe(environment)).toBe('sign_in');
    // The one silent retry, as a read takes it, and no third request.
    expect(calls).toHaveLength(2);
  });
});

describe('the check on the page', () => {
  const workbookPage = (scenario: ResponderScenario) => checking(WORKBOOK, scenario).environment;

  it('runs only when asked, says what it found in a sentence, and gives IT the outcome as a reference', async () => {
    const environment = workbookPage('rows');
    const fetch = vi.spyOn(environment, 'fetch');
    renderWithQuery(<TeamHoldingsPage environment={environment} />);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('team-holdings-probe')).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole('button', { name: 'Check the connection' }));
    expect(await screen.findByText(HOLDINGS_PROBE_WORDS.signed_out)).toBeInTheDocument();
    expect(screen.getByTestId('team-holdings-probe-reference')).toHaveTextContent(
      'Reference for IT: team_workbooks signed_out.',
    );
    expect(fetch).not.toHaveBeenCalled();

    // Signing in makes that check stale, so it goes until the reader checks again.
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with Microsoft' }));
    expect(screen.getByTestId('team-holdings-probe')).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole('button', { name: 'Check the connection' }));
    expect(await screen.findByText(HOLDINGS_PROBE_WORDS.connected)).toBeInTheDocument();
    expect(screen.getByTestId('team-holdings-probe-reference')).toHaveTextContent(
      'Reference for IT: team_workbooks connected.',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    // Nothing of the answer or the configuration is shown, and nothing is kept.
    const text = document.body.textContent ?? '';
    for (const value of [
      WORKBOOK.signIn.tenantId,
      WORKBOOK.signIn.clientId,
      '01SYNTHETICWORKBOOK0001',
      'b!synthetic-drive-0001',
      'synthetic-team.sharepoint.example',
      STAND_IN_TOKEN,
    ])
      expect(text).not.toContain(value);
    expect(window.sessionStorage).toHaveLength(0);
    expect(window.localStorage).toHaveLength(0);

    // Signing out drops what the check found.
    await userEvent.click(screen.getByRole('button', { name: 'Sign out of Microsoft' }));
    expect(screen.getByTestId('team-holdings-probe')).toBeEmptyDOMElement();
  });

  it('says a CORS failure in plain words, and names it for IT', async () => {
    const environment = workbookPage('cors');
    await environment.signIn.signIn();
    renderWithQuery(<TeamHoldingsPage environment={environment} />);
    await userEvent.click(screen.getByRole('button', { name: 'Check the connection' }));
    expect(await screen.findByText(HOLDINGS_PROBE_WORDS.cors)).toBeInTheDocument();
    expect(screen.getByTestId('team-holdings-probe-reference')).toHaveTextContent(
      'Reference for IT: team_workbooks cors.',
    );
  });

  it('words every outcome plainly, with no reference to how it was built and no dash', () => {
    for (const outcome of HOLDINGS_PROBE_OUTCOMES) {
      expect(HOLDINGS_PROBE_WORDS[outcome]).not.toMatch(REFERENCE);
      expect(HOLDINGS_PROBE_WORDS[outcome]).not.toMatch(/[\u2013\u2014]/);
    }
  });
});
