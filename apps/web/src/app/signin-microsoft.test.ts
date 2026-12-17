import {
  BrowserAuthError,
  CacheLookupPolicy,
  InteractionRequiredAuthError,
  OIDC_DEFAULT_SCOPES,
} from '@azure/msal-browser';
import type {
  AccountInfo,
  AuthenticationResult,
  Configuration,
  RedirectRequest,
  SilentRequest,
} from '@azure/msal-browser';
import registry from '../../../../config/connections.json';
import definitions from '../../../../config/definitions.json';
import tableConfig from '../../../../config/team_holdings_table.json';
import workbookConfig from '../../../../config/team_holdings_workbook.json';
import { holdingsLimitsFrom, teamHoldingsConfig } from '@pb/validation';
import type { TeamHoldingsTableSource, TeamHoldingsWorkbookSource } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HoldingsFetch } from '../lib/holdings/request.js';
import { readTeamTable } from '../lib/holdings/table.js';
import type { TableReadDeps } from '../lib/holdings/table.js';
import { readTeamWorkbook } from '../lib/holdings/workbook.js';
import type { WorkbookReadDeps } from '../lib/holdings/workbook.js';
import { REFERENCE } from '../test/copy-patterns.js';
import {
  MICROSOFT_SIGN_IN_WORDS,
  READ_PERMISSIONS,
  TOKEN_POLICY,
  loadSignInLibrary,
  pageAddress,
  readScope,
  signInConfiguration,
  startMicrosoftSignIn,
} from './signin-microsoft.js';
import type { MicrosoftSignIn, SignInClient, SignInLibrary } from './signin-microsoft.js';

/*
 * The reader's Microsoft sign-in (decision 0034, slice A4), with a fake of Microsoft's library:
 * the library is never pointed at any address here, and nothing reaches a network. The fake keeps
 * what it is given where the configuration tells the real library to keep it, so the storage
 * test sees what the configuration asks for. Every id, address, name and token is invented.
 */

const TABLE = teamHoldingsConfig.parse(tableConfig);
const WORKBOOK = teamHoldingsConfig.parse(workbookConfig);
const TABLE_SOURCE = TABLE.source as TeamHoldingsTableSource;
const WORKBOOK_SOURCE = WORKBOOK.source as TeamHoldingsWorkbookSource;
const LIMITS = holdingsLimitsFrom(definitions);
const ADDRESS = 'https://synthetic-host.example/team-holdings/';

const READER: AccountInfo = {
  homeAccountId: `synthetic-reader.${TABLE.signIn.tenantId}`,
  environment: 'login.microsoftonline.com',
  tenantId: TABLE.signIn.tenantId,
  username: 'reader@synthetic-team.example',
  localAccountId: 'synthetic-reader',
  name: 'Synthetic Reader',
};
const COLLEAGUE: AccountInfo = {
  ...READER,
  homeAccountId: `synthetic-colleague.${TABLE.signIn.tenantId}`,
  username: 'colleague@synthetic-team.example',
  localAccountId: 'synthetic-colleague',
  name: 'Synthetic Colleague',
};

const resultOf = (accessToken: string, account: AccountInfo = READER): AuthenticationResult => ({
  authority: `https://login.microsoftonline.com/${account.tenantId}/`,
  uniqueId: account.localAccountId,
  tenantId: account.tenantId,
  scopes: [],
  account,
  idToken: 'synthetic-id-token',
  idTokenClaims: {},
  accessToken,
  fromCache: false,
  expiresOn: null,
  tokenType: 'Bearer',
  correlationId: 'synthetic-correlation',
});

/** What Microsoft's own message can carry: an id and an address the page must never repeat. */
const MESSAGE = `AADSTS00000: the app ${TABLE.signIn.clientId} may not read ${TABLE_SOURCE.organization} yet.`;
const failure = (errorCode: string, subError = ''): Error =>
  Object.assign(new Error(MESSAGE), { errorCode, subError });
const interaction = (errorCode = 'interaction_required'): Error =>
  Object.assign(failure(errorCode), { interactionRequired: true });

/** The prefix of every key the fake library keeps, as the real one keeps its own. */
const KEY = 'fake-library.';

interface Script {
  /** What the load gets back from Microsoft: an answer, a refusal or nothing. */
  redirect?: AuthenticationResult | Error | null;
  accounts?: AccountInfo[];
  active?: AccountInfo | null;
  /**
   * The library's answers to silent requests, in order (a promise is an answer still on its way);
   * past the last, Microsoft wants the reader.
   */
  silent?: (string | Error | Promise<string>)[];
  /** What leaving for the sign-in page throws, if anything. */
  leave?: Error;
}

function fakeLibrary(script: Script = {}) {
  const calls = {
    loads: 0,
    configurations: [] as Configuration[],
    silent: [] as SilentRequest[],
    redirects: [] as RedirectRequest[],
    logins: [] as (RedirectRequest | undefined)[],
    cleared: [] as unknown[],
  };
  let accounts = [...(script.accounts ?? [])];
  let active = script.active ?? null;
  const answers = [...(script.silent ?? [])];
  let store: Storage | null = null;
  let kept = 0;
  const keep = (token: string): void => {
    kept += 1;
    store?.setItem(`${KEY}token.${kept}`, token);
  };
  const leave = (): Promise<void> =>
    script.leave === undefined ? Promise.resolve() : Promise.reject(script.leave);
  const client: SignInClient = {
    handleRedirectPromise: () => {
      const answer = script.redirect ?? null;
      if (answer instanceof Error) return Promise.reject(answer);
      if (answer !== null) {
        accounts = [answer.account];
        keep(answer.accessToken);
      }
      return Promise.resolve(answer);
    },
    getAllAccounts: () => [...accounts],
    getActiveAccount: () => active,
    setActiveAccount: (account) => {
      active = account;
    },
    acquireTokenSilent: (request) => {
      calls.silent.push(request);
      const answer = answers.shift() ?? interaction('no_tokens_found');
      if (answer instanceof Error) return Promise.reject(answer);
      return Promise.resolve(answer).then((token) => {
        keep(token);
        return resultOf(token, request.account ?? READER);
      });
    },
    acquireTokenRedirect: (request) => {
      calls.redirects.push(request);
      return leave();
    },
    loginRedirect: (request) => {
      calls.logins.push(request);
      return leave();
    },
    clearCache: (request) => {
      calls.cleared.push(request);
      accounts = [];
      active = null;
      for (let i = (store?.length ?? 0) - 1; i >= 0; i -= 1) {
        const key = store?.key(i) ?? '';
        if (key.startsWith(KEY)) store?.removeItem(key);
      }
      return Promise.resolve();
    },
  };
  const library = (): Promise<SignInLibrary> => {
    calls.loads += 1;
    return Promise.resolve({
      client: (configuration) => {
        calls.configurations.push(configuration);
        const location = configuration.cache?.cacheLocation;
        store =
          location === 'sessionStorage'
            ? window.sessionStorage
            : location === 'localStorage'
              ? window.localStorage
              : null;
        return Promise.resolve(client);
      },
      needsInteraction: (error) =>
        typeof error === 'object' && error !== null && 'interactionRequired' in error,
    });
  };
  return { library, calls };
}

async function start(script: Script = {}, config = TABLE) {
  const fake = fakeLibrary(script);
  const signIn = await startMicrosoftSignIn(config, { address: ADDRESS, library: fake.library });
  return { signIn, calls: fake.calls };
}

/** A made-up Web API that answers by the token it is shown: a page of one row, or 401 to any other. */
function webApi(good: string[], refuse = 401) {
  const shown: string[] = [];
  const fetch: HoldingsFetch = (_address, init) => {
    const bearer = (new Headers(init.headers).get('Authorization') ?? '').replace(/^Bearer /, '');
    shown.push(bearer);
    if (!good.includes(bearer)) return Promise.resolve(new Response('', { status: refuse }));
    return Promise.resolve(
      new Response(
        '{"@odata.count":1,"value":[{"synth_investmentnumber":"INV-0001",' +
          '"synth_companyname":"Synthetic Company 1","synth_vehicle":"Synthetic Co-Invest Fund I",' +
          '"synth_currency":"USD","synth_cost":1000000.0000,"synth_fairvalue":1250000.5000,' +
          '"synth_asof":"2025-12-31"}]}',
      ),
    );
  };
  return { fetch, shown };
}

const readTable = (signIn: MicrosoftSignIn, fetch: HoldingsFetch) =>
  signIn.read((token) =>
    readTeamTable(TABLE_SOURCE, '2025-12-31', LIMITS, {
      fetch,
      wait: () => Promise.resolve(),
      now: () => '2026-01-06T09:00:00Z',
      dataverseToken: token,
    }),
  );

const storageText = (storage: Storage): string => {
  const parts: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i) ?? '';
    parts.push(`${key}=${storage.getItem(key) ?? ''}`);
  }
  return parts.join('\n');
};

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('the scope a read asks for', () => {
  const permissionsOf = (key: string) =>
    registry.connections
      .filter((entry) => entry.key === key)
      .flatMap((entry) => entry.implementations.flatMap((impl) => impl.permissions));

  it("is the registry entry's one delegated permission, on the resource that holds the source", () => {
    const graph = permissionsOf('team_workbooks');
    expect(graph.map((p) => [p.api, p.name, p.type])).toEqual([
      ['Microsoft Graph', READ_PERMISSIONS.team_workbooks, 'delegated'],
    ]);
    expect(readScope(WORKBOOK_SOURCE)).toBe(`https://graph.microsoft.com/${graph[0]!.name}`);
    const dataverse = permissionsOf('team_tables');
    expect(dataverse.map((p) => [p.api, p.name, p.type])).toEqual([
      ['Dataverse', READ_PERMISSIONS.team_tables, 'delegated'],
    ]);
    expect(readScope(TABLE_SOURCE)).toBe(
      `https://synthetic-team.crm.dynamics.example/${dataverse[0]!.name}`,
    );
  });

  it('leaves the standard sign-in scopes to the library: openid, profile and offline_access, no others', () => {
    expect(OIDC_DEFAULT_SCOPES).toEqual(['openid', 'profile', 'offline_access']);
    // The configuration does not touch the library's default scopes.
    expect(signInConfiguration(TABLE.signIn, ADDRESS).auth).not.toHaveProperty('OIDCOptions');
  });

  it('is the only scope of every request, silent or interactive, for either source', async () => {
    for (const config of [TABLE, WORKBOOK]) {
      const scope = readScope(config.source);
      const out = await start({ silent: ['synthetic-token'] }, config);
      await out.signIn.signIn();
      expect(out.calls.logins).toEqual([{ scopes: [scope] }]);
      const back = await start({ redirect: resultOf('synthetic-token'), silent: ['t'] }, config);
      expect(back.signIn.scope).toBe(scope);
      await back.signIn.token();
      await back.signIn.signIn();
      expect(back.calls.silent.map((request) => request.scopes)).toEqual([[scope]]);
      expect(back.calls.redirects.map((request) => request.scopes)).toEqual([[scope]]);
    }
  });
});

describe("the library's configuration", () => {
  it("signs in at the firm's tenant as the page's own app, back to the page, keeping tokens in session storage", () => {
    expect(signInConfiguration(TABLE.signIn, ADDRESS)).toEqual({
      auth: {
        clientId: '22222222-2222-4222-8222-222222222222',
        authority: 'https://login.microsoftonline.com/11111111-1111-4111-8111-111111111111',
        redirectUri: ADDRESS,
        verifySSO: false,
      },
      cache: { cacheLocation: 'sessionStorage' },
      system: {
        allowPlatformBroker: false,
        serverTelemetryEnabled: false,
        loggerOptions: { loggerCallback: expect.any(Function), piiLoggingEnabled: false },
      },
    });
  });

  it('signs in at a host the registry lists for both sources', () => {
    const authority = new URL(signInConfiguration(TABLE.signIn, ADDRESS).auth.authority ?? '');
    for (const key of ['team_workbooks', 'team_tables'])
      for (const entry of registry.connections.filter((candidate) => candidate.key === key))
        expect(entry.implementations[0]!.hosts).toContain(authority.host);
  });

  it("comes back to the page's own address, with no query and no fragment", () => {
    expect(
      pageAddress({ origin: 'https://synthetic-host.example', pathname: '/team-holdings/' }),
    ).toBe(ADDRESS);
    expect(pageAddress()).toBe(`${window.location.origin}${window.location.pathname}`);
  });

  it('lets the library write nothing to the console', () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m),
    );
    const options = signInConfiguration(TABLE.signIn, ADDRESS).system?.loggerOptions;
    options?.loggerCallback?.(0, 'synthetic-token in a message', true);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it("asks for tokens by the library's own policies, neither of which opens a hidden frame", () => {
    expect(TOKEN_POLICY.everyRead).toBe(CacheLookupPolicy.AccessTokenAndRefreshToken);
    expect(TOKEN_POLICY.retry).toBe(CacheLookupPolicy.RefreshToken);
    const frame = [
      CacheLookupPolicy.Default,
      CacheLookupPolicy.RefreshTokenAndNetwork,
      CacheLookupPolicy.Skip,
    ];
    expect(frame).not.toContain(TOKEN_POLICY.everyRead);
    expect(frame).not.toContain(TOKEN_POLICY.retry);
  });
});

describe('starting the sign-in', () => {
  it('loads the library when started, once, and gives it the configuration', async () => {
    const fake = fakeLibrary();
    expect(fake.calls.loads).toBe(0);
    await startMicrosoftSignIn(TABLE, { address: ADDRESS, library: fake.library });
    expect(fake.calls.loads).toBe(1);
    expect(fake.calls.configurations).toEqual([signInConfiguration(TABLE.signIn, ADDRESS)]);
  });

  it("takes in the redirect's answer: its account is the one signed in", async () => {
    const { signIn } = await start({ redirect: resultOf('synthetic-token', COLLEAGUE) });
    expect(signIn.state()).toEqual({ status: 'signed_in', name: 'Synthetic Colleague' });
  });

  it("finds the tab's one account, the active one, or nobody", async () => {
    expect((await start({ accounts: [READER] })).signIn.state()).toEqual({
      status: 'signed_in',
      name: 'Synthetic Reader',
    });
    expect((await start({ accounts: [] })).signIn.state()).toEqual({ status: 'signed_out' });
    expect((await start({ accounts: [READER, COLLEAGUE] })).signIn.state()).toEqual({
      status: 'signed_out',
    });
    const chosen = await start({ accounts: [READER, COLLEAGUE], active: COLLEAGUE });
    expect(chosen.signIn.state()).toEqual({ status: 'signed_in', name: 'Synthetic Colleague' });
    const unnamed = await start({ accounts: [{ ...READER, name: ' ' }] });
    expect(unnamed.signIn.state()).toEqual({
      status: 'signed_in',
      name: 'reader@synthetic-team.example',
    });
  });

  it("tells a cancelled, a refused, a blocked and a failed sign-in apart by the error's code, repeating none of its message", async () => {
    const cases: [Error, string][] = [
      [failure('access_denied'), 'cancelled'],
      [failure('consent_required'), 'consent'],
      [failure('invalid_grant', 'consent_required'), 'consent'],
      // The library's own request to collect the sign-in, refused by the browser (slice A8).
      [failure('post_request_failed'), 'blocked'],
      [failure('get_request_failed'), 'failed'],
      [failure('no_network_connectivity'), 'failed'],
      [new Error(MESSAGE), 'failed'],
    ];
    for (const [error, reason] of cases) {
      const { signIn } = await start({ redirect: error });
      const state = signIn.state();
      expect(state).toEqual({
        status: 'refused',
        reason,
        sentence: MICROSOFT_SIGN_IN_WORDS[reason as keyof typeof MICROSOFT_SIGN_IN_WORDS],
      });
      const text = JSON.stringify(state);
      for (const leak of [TABLE.signIn.clientId, TABLE_SOURCE.organization, 'AADSTS'])
        expect(text).not.toContain(leak);
    }
  });

  it('words every state plainly, with no reference to how it was built and no dash', () => {
    for (const sentence of Object.values(MICROSOFT_SIGN_IN_WORDS)) {
      expect(sentence).not.toMatch(REFERENCE);
      expect(sentence).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe('the token function', () => {
  it('fits both readers', async () => {
    const { signIn } = await start();
    const graphToken: WorkbookReadDeps['graphToken'] = signIn.token;
    const dataverseToken: TableReadDeps['dataverseToken'] = signIn.token;
    expect(await graphToken()).toBeNull();
    expect(await dataverseToken()).toBeNull();
  });

  it('gives a token for the one scope from the cache or the refresh token, never by a hidden frame', async () => {
    const { signIn, calls } = await start({ accounts: [READER], silent: ['synthetic-token'] });
    expect(await signIn.token()).toBe('synthetic-token');
    expect(calls.silent).toEqual([
      { scopes: [signIn.scope], account: READER, cacheLookupPolicy: TOKEN_POLICY.everyRead },
    ]);
  });

  it('gives nothing and asks Microsoft nothing while nobody is signed in', async () => {
    const { signIn, calls } = await start();
    expect(await signIn.token()).toBeNull();
    expect(calls.silent).toEqual([]);
  });

  it('gives nothing and asks the reader to sign in again when Microsoft wants the reader', async () => {
    const { signIn } = await start({ accounts: [READER], silent: [interaction()] });
    const heard = vi.fn();
    const stop = signIn.subscribe(heard);
    expect(await signIn.token()).toBeNull();
    expect(signIn.state()).toEqual({
      status: 'sign_in_again',
      name: 'Synthetic Reader',
      sentence: MICROSOFT_SIGN_IN_WORDS.sign_in_again,
    });
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    await signIn.signOut();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('gives nothing and keeps the state when the library fails for another reason', async () => {
    const { signIn } = await start({
      accounts: [READER],
      silent: [failure('post_request_failed')],
    });
    const before = signIn.state();
    expect(await signIn.token()).toBeNull();
    expect(signIn.state()).toBe(before);
  });

  it('marks the reader signed in again once a token comes', async () => {
    const { signIn } = await start({
      redirect: failure('access_denied'),
      accounts: [READER],
      silent: ['synthetic-token'],
    });
    expect(signIn.state().status).toBe('refused');
    expect(await signIn.token()).toBe('synthetic-token');
    expect(signIn.state()).toEqual({ status: 'signed_in', name: 'Synthetic Reader' });
  });
});

describe('the one silent retry', () => {
  it('reads once more with a token renewed past the cache when Microsoft refused the first', async () => {
    const { signIn, calls } = await start({
      accounts: [READER],
      silent: ['synthetic-spent-token', 'synthetic-renewed-token'],
    });
    const api = webApi(['synthetic-renewed-token']);
    const outcome = await readTable(signIn, api.fetch);
    expect(outcome.ok).toBe(true);
    expect(api.shown).toEqual(['synthetic-spent-token', 'synthetic-renewed-token']);
    expect(calls.silent.map((request) => request.cacheLookupPolicy)).toEqual([
      TOKEN_POLICY.everyRead,
      TOKEN_POLICY.retry,
    ]);
    expect(signIn.state()).toEqual({ status: 'signed_in', name: 'Synthetic Reader' });
  });

  it('never reads a third time', async () => {
    const { signIn, calls } = await start({
      accounts: [READER],
      silent: ['synthetic-token-1', 'synthetic-token-2', 'synthetic-token-3'],
    });
    const api = webApi([]);
    expect(await readTable(signIn, api.fetch)).toMatchObject({
      ok: false,
      refusal: { reason: 'sign_in' },
    });
    expect(api.shown).toEqual(['synthetic-token-1', 'synthetic-token-2']);
    expect(calls.silent).toHaveLength(2);
    // Nothing silent helped, so the page offers the sign-in.
    expect(signIn.state()).toEqual({
      status: 'sign_in_again',
      name: 'Synthetic Reader',
      sentence: MICROSOFT_SIGN_IN_WORDS.sign_in_again,
    });
  });

  it('asks the reader to sign in again when Microsoft refuses the refresh token without saying so', async () => {
    // A refresh token refused as invalid_grant, with no word that the reader is wanted.
    const { signIn, calls } = await start({
      accounts: [READER],
      silent: [failure('invalid_grant'), failure('invalid_grant'), 'unused'],
    });
    const api = webApi(['unused']);
    expect(await readTable(signIn, api.fetch)).toMatchObject({
      ok: false,
      refusal: { reason: 'sign_in' },
    });
    expect(api.shown).toEqual([]);
    expect(calls.silent.map((request) => request.cacheLookupPolicy)).toEqual([
      TOKEN_POLICY.everyRead,
      TOKEN_POLICY.retry,
    ]);
    expect(signIn.state()).toMatchObject({ status: 'sign_in_again' });
    await signIn.signIn();
    expect(calls.redirects).toEqual([{ scopes: [signIn.scope], account: READER }]);
  });

  it('never a third time for a workbook either', async () => {
    const { signIn, calls } = await start(
      {
        accounts: [READER],
        silent: ['synthetic-token-1', 'synthetic-token-2', 'synthetic-token-3'],
      },
      WORKBOOK,
    );
    const api = webApi([]);
    const outcome = await signIn.read((token) =>
      readTeamWorkbook(WORKBOOK_SOURCE, '2025-12-31', LIMITS, {
        fetch: api.fetch,
        wait: () => Promise.resolve(),
        now: () => '2026-01-06T09:00:00Z',
        inflateRaw: nodeInflateRaw,
        sha256Hex: () => Promise.resolve('never asked'),
        graphToken: token,
      }),
    );
    expect(outcome).toMatchObject({ ok: false, refusal: { reason: 'sign_in' } });
    expect(api.shown).toEqual(['synthetic-token-1', 'synthetic-token-2']);
    expect(calls.silent).toHaveLength(2);
  });

  it('does not read again after a refusal for any other reason', async () => {
    const { signIn, calls } = await start({ accounts: [READER], silent: ['synthetic-token'] });
    const api = webApi([], 403);
    expect(await readTable(signIn, api.fetch)).toMatchObject({
      ok: false,
      refusal: { reason: 'denied' },
    });
    expect(api.shown).toHaveLength(1);
    expect(calls.silent).toHaveLength(1);
    expect(signIn.state()).toEqual({ status: 'signed_in', name: 'Synthetic Reader' });
  });

  it('does not read again when Microsoft wants the reader, or nobody is signed in', async () => {
    const wanted = await start({ accounts: [READER], silent: [interaction(), 'unused'] });
    const api = webApi(['unused']);
    expect(await readTable(wanted.signIn, api.fetch)).toMatchObject({
      ok: false,
      refusal: { reason: 'sign_in' },
    });
    expect(wanted.calls.silent).toHaveLength(1);
    const nobody = await start();
    expect(await readTable(nobody.signIn, api.fetch)).toMatchObject({
      ok: false,
      refusal: { reason: 'sign_in' },
    });
    expect(nobody.calls.silent).toHaveLength(0);
    expect(api.shown).toEqual([]);
  });

  it('reads once more when the library failed for another reason, renewing past the cache', async () => {
    const { signIn, calls } = await start({
      accounts: [READER],
      silent: [failure('post_request_failed'), 'synthetic-renewed-token'],
    });
    const api = webApi(['synthetic-renewed-token']);
    expect((await readTable(signIn, api.fetch)).ok).toBe(true);
    expect(api.shown).toEqual(['synthetic-renewed-token']);
    expect(calls.silent.map((request) => request.cacheLookupPolicy)).toEqual([
      TOKEN_POLICY.everyRead,
      TOKEN_POLICY.retry,
    ]);
  });
});

describe('the interactive fallback', () => {
  it('sends a reader Microsoft wants back to its sign-in page, for the one scope and as the same account, once however often it is asked', async () => {
    const { signIn, calls } = await start({ accounts: [READER], silent: [interaction()] });
    await signIn.token();
    await Promise.all([signIn.signIn(), signIn.signIn()]);
    await signIn.signIn();
    expect(calls.redirects).toEqual([{ scopes: [signIn.scope], account: READER }]);
    expect(calls.logins).toEqual([]);
  });

  it('sends a reader nobody is signed in for to the sign-in page for the one scope', async () => {
    const { signIn, calls } = await start();
    await signIn.signIn();
    expect(calls.logins).toEqual([{ scopes: [signIn.scope] }]);
    expect(calls.redirects).toEqual([]);
  });

  it('says so when the page could not leave, and lets the reader try again', async () => {
    const { signIn, calls } = await start({ leave: failure('interaction_in_progress') });
    await signIn.signIn();
    expect(signIn.state()).toEqual({
      status: 'refused',
      reason: 'failed',
      sentence: MICROSOFT_SIGN_IN_WORDS.failed,
    });
    await signIn.signIn();
    expect(calls.logins).toHaveLength(2);
  });

  it('lets a reader who came back with the Back button try again, and says the sign-in was cancelled', async () => {
    // The library rejects the departure as user_cancelled when the browser restores the page.
    const { signIn, calls } = await start({ accounts: [READER], leave: failure('user_cancelled') });
    await signIn.signIn();
    expect(signIn.state()).toEqual({
      status: 'refused',
      reason: 'cancelled',
      sentence: MICROSOFT_SIGN_IN_WORDS.cancelled,
    });
    await signIn.signIn();
    expect(calls.redirects).toHaveLength(2);
  });
});

describe('signing out', () => {
  it('has the library forget every account and token of the tab, and asks Microsoft nothing more', async () => {
    const { signIn, calls } = await start({ accounts: [READER], silent: ['unused'] });
    await signIn.signOut();
    expect(calls.cleared).toEqual([undefined]);
    expect(signIn.state()).toEqual({ status: 'signed_out' });
    expect(await signIn.token()).toBeNull();
    expect(calls.silent).toEqual([]);
  });

  it('hands out no token that comes back after the reader signed out', async () => {
    let arrive: (token: string) => void = () => undefined;
    const late = new Promise<string>((resolve) => {
      arrive = resolve;
    });
    const { signIn } = await start({ accounts: [READER], silent: [late] });
    const asked = signIn.token();
    await signIn.signOut();
    arrive('synthetic-late-token');
    expect(await asked).toBeNull();
    expect(signIn.state()).toEqual({ status: 'signed_out' });
  });
});

describe('where the token is kept', () => {
  it("is the tab's session storage alone, and nowhere at all once the reader signs out", async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m),
    );
    const { signIn } = await start({
      redirect: resultOf('synthetic-first-token'),
      silent: ['synthetic-second-token'],
    });
    const token = await signIn.token();
    expect(token).toBe('synthetic-second-token');
    const session = storageText(window.sessionStorage);
    expect(session).toContain('synthetic-first-token');
    expect(session).toContain('synthetic-second-token');
    // Every key is the library's: this file keeps nothing of its own.
    for (let i = 0; i < window.sessionStorage.length; i += 1)
      expect(window.sessionStorage.key(i)).toMatch(/^fake-library\./);
    expect(window.localStorage).toHaveLength(0);
    expect(document.cookie).toBe('');
    expect(window.location.href).not.toContain('synthetic');
    expect(JSON.stringify(signIn.state())).not.toContain('token');
    for (const log of logs) expect(log).not.toHaveBeenCalled();

    await signIn.signOut();
    expect(window.sessionStorage).toHaveLength(0);
    expect(window.localStorage).toHaveLength(0);
    expect(await signIn.token()).toBeNull();
  });
});

describe("Microsoft's library as loaded", () => {
  it('is told apart: its interaction-required error from its other errors', async () => {
    const library = await loadSignInLibrary();
    expect(
      library.needsInteraction(new InteractionRequiredAuthError('interaction_required', '')),
    ).toBe(true);
    expect(library.needsInteraction(new BrowserAuthError('post_request_failed', ''))).toBe(false);
    expect(library.needsInteraction(interaction())).toBe(false);
  });
});
