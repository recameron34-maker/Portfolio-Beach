import type {
  AccountInfo,
  CacheLookupPolicy,
  Configuration,
  IPublicClientApplication,
} from '@azure/msal-browser';
import type { HoldingsRefusalReason, TeamHoldingsConfig, TeamHoldingsSource } from '@pb/validation';

/*
 * The reader's Microsoft sign-in, in the reader's own browser (decision 0034, Option A, slice
 * A4). Slice S28 of decision 0028 extends this module for the product's own sign-in; nothing
 * else in the app signs anyone in with Microsoft (rule 7).
 *
 * Microsoft's library (MSAL.js, `@azure/msal-browser` at the exact version apps/web/package.json
 * pins) is loaded on first use with import(), never before: this file holds only its types until
 * a page starts the sign-in, and a page imports this file with import() from the live build
 * alone, since Option A has no server to say that sign-in is Microsoft's. The preview and the
 * end-to-end tests sign in with the stand-in (session.ts) and load neither; this file's tests
 * replace the library with a fake, and the bundle checks (scripts/lib/sign-in-library.mjs) keep
 * it out of the preview bundle and out of the first chunk.
 *
 * What it does, in Microsoft's terms (decision 0034, "Sources read", slice A4):
 * - The authorization code flow with PKCE by a full-page redirect, as MSAL runs it for a
 *   single-page app: no client secret, no popup and no hidden frame. The redirect comes back to
 *   the page's own address, which is the address IT registers.
 * - The library keeps the account and its tokens in the tab's session storage (SEC-4.5: never
 *   local storage), gone with the tab. This file writes nothing to any storage, keeps no token,
 *   logs nothing and sends nothing; the library logs nothing and sends no telemetry either.
 * - One thing the library does that no setting stops: it posts its sign-in, sign-out and
 *   active-account events on a BroadcastChannel to every page of the same origin, and a
 *   sign-in's event carries the account with its ID token (signin-broadcast.test.ts holds the
 *   pinned version to it). So the page is served from an origin of its own, where no other page
 *   can listen (decision 0034, A7).
 * - Every token is asked for the read's one scope: the registry's one delegated permission, on
 *   the resource that holds the source. The library adds the standard sign-in scopes (openid,
 *   profile and offline_access) by itself.
 * - A token comes from the tab's cache or is renewed with the refresh token, never in a hidden
 *   frame: renewal in a frame fails wherever third-party cookies are blocked, and a single-page
 *   app's refresh token lasts 24 hours. When Microsoft wants the reader back at its sign-in page
 *   (the refresh token is spent, or a policy asks), the page says so and the reader goes there
 *   with a click: that is the interactive fallback, never a surprise in the middle of a read.
 * - A read Microsoft refused for the sign-in is read once more with a token renewed past the
 *   cache, and never a third time: the one silent retry.
 */

/** Microsoft's sign-in for one tenant: the page's registration is single-tenant. */
const AUTHORITY = 'https://login.microsoftonline.com';
/** Microsoft Graph, the resource the workbook read asks for. */
const GRAPH = 'https://graph.microsoft.com';

/**
 * The delegated permission each source is read with: the one permission of the source's entry
 * in the registry of connections, which this file's test checks it against.
 */
export const READ_PERMISSIONS = {
  team_workbooks: 'Files.SelectedOperations.Selected',
  team_tables: 'user_impersonation',
} as const satisfies Record<TeamHoldingsSource['connection'], string>;

/** The one scope a read asks for: its permission, on the resource that holds the source. */
export function readScope(source: TeamHoldingsSource): string {
  switch (source.connection) {
    case 'team_workbooks':
      return `${GRAPH}/${READ_PERMISSIONS.team_workbooks}`;
    case 'team_tables':
      // The contract holds the organization's address to its scheme and host, nothing after.
      return `${source.organization}/${READ_PERMISSIONS.team_tables}`;
  }
}

/**
 * How a token is asked for without the reader, by the library's own CacheLookupPolicy (this
 * file's test checks the values against the library): for every read, the cached token or one
 * renewed with the refresh token (AccessTokenAndRefreshToken); for the one retry, a token renewed
 * with the refresh token past the cached one (RefreshToken). Neither opens a hidden frame: only
 * Default, RefreshTokenAndNetwork and Skip do.
 */
export const TOKEN_POLICY = {
  everyRead: 2,
  retry: 3,
} as const satisfies Record<string, CacheLookupPolicy>;

/** The page's own address, where the redirect comes back: its origin and path, no query and no fragment. */
export function pageAddress(
  location: Pick<Location, 'origin' | 'pathname'> = window.location,
): string {
  return `${location.origin}${location.pathname}`;
}

/** The library's logger: it writes nothing, so no account or token can reach the console. */
const QUIET_LOGGER = (): undefined => undefined;

/** The library's configuration: the firm's tenant, the page's own registration and the page's address. */
export function signInConfiguration(
  signIn: TeamHoldingsConfig['signIn'],
  address: string,
): Configuration {
  return {
    auth: {
      clientId: signIn.clientId,
      authority: `${AUTHORITY}/${signIn.tenantId}`,
      redirectUri: address,
      // No check in a hidden frame in the background, which would also write to local storage.
      verifySSO: false,
    },
    cache: { cacheLocation: 'sessionStorage' },
    system: {
      // No sign-in broker of the device, no telemetry headers, and nothing written to the console.
      allowPlatformBroker: false,
      serverTelemetryEnabled: false,
      loggerOptions: { loggerCallback: QUIET_LOGGER, piiLoggingEnabled: false },
    },
  };
}

/** The part of the library's client this file uses. */
export type SignInClient = Pick<
  IPublicClientApplication,
  | 'handleRedirectPromise'
  | 'getAllAccounts'
  | 'getActiveAccount'
  | 'setActiveAccount'
  | 'acquireTokenSilent'
  | 'acquireTokenRedirect'
  | 'loginRedirect'
  | 'clearCache'
>;

/** The library as this file uses it: the real one (loadSignInLibrary) or a test's fake. */
export interface SignInLibrary {
  /** A client for the configuration, once the library's own initialize() has finished. */
  client: (configuration: Configuration) => Promise<SignInClient>;
  /** Whether an error means Microsoft wants the reader at its sign-in page again. */
  needsInteraction: (error: unknown) => boolean;
}

/** Microsoft's library itself, loaded on first use and not before. */
export async function loadSignInLibrary(): Promise<SignInLibrary> {
  const msal = await import('@azure/msal-browser');
  return {
    client: async (configuration) => {
      const client = new msal.PublicClientApplication(configuration);
      await client.initialize();
      return client;
    },
    needsInteraction: (error) => error instanceof msal.InteractionRequiredAuthError,
  };
}

/**
 * Why the last trip to Microsoft's sign-in page came back without a sign-in: stopped or refused by
 * the person (cancelled), refused for want of the organization's agreement (consent), not let
 * finish by the browser (blocked: the page could not collect the sign-in from Microsoft, which is
 * what a redirect address registered for another kind of app looks like), or anything else.
 */
export type MicrosoftSignInRefusal = 'cancelled' | 'consent' | 'blocked' | 'failed';

/** What the page tells the reader, by where the sign-in stands. None repeats what Microsoft said. */
export const MICROSOFT_SIGN_IN_WORDS = {
  sign_in_again: 'Microsoft asks you to sign in again before this page can read for you.',
  cancelled: 'The Microsoft sign-in was cancelled or refused, so this page cannot read for you.',
  consent:
    'Your organization has not yet agreed that this page may read for you. Ask your IT team to agree to it, then sign in again.',
  blocked:
    'Your browser was not allowed to finish the Microsoft sign-in for this page. Tell your IT team; signing in again will not help until they fix it.',
  failed: 'The Microsoft sign-in did not finish. Sign in again.',
} as const satisfies Record<'sign_in_again' | MicrosoftSignInRefusal, string>;

/** Where the sign-in stands. A name is the one Microsoft gives the signed-in reader; nothing else of the account is kept here. */
export type MicrosoftSignInState =
  | { status: 'signed_out' }
  | { status: 'signed_in'; name: string }
  | { status: 'sign_in_again'; name: string; sentence: string }
  | { status: 'refused'; reason: MicrosoftSignInRefusal; sentence: string };

/** A token function as the readers take it (graphToken of the workbook reader, dataverseToken of the table reader). */
export type TokenFunction = () => Promise<string | null>;

/**
 * What a read through the sign-in comes to, as far as the sign-in looks at it: whole, or refused
 * with one of the read's reasons. A read of the rows (HoldingsReadOutcome) and the template view's
 * read of a workbook's layout are both of this shape, and both take the one silent retry.
 */
export type SignedReadOutcome =
  { ok: true } | { ok: false; refusal: { reason: HoldingsRefusalReason } };

/** Whether a read was refused for the sign-in: the one refusal a silent renewal can help. */
const refusedForSignIn = (outcome: SignedReadOutcome): boolean =>
  !outcome.ok && outcome.refusal.reason === 'sign_in';

export interface MicrosoftSignIn {
  /** The one scope every token is asked for. */
  readonly scope: string;
  /** Where the sign-in stands: the same object until it changes, as useSyncExternalStore wants. */
  state: () => MicrosoftSignInState;
  /** Calls the listener whenever the state changes, until the function it returns is called. */
  subscribe: (listener: () => void) => () => void;
  /**
   * The token function: a token for the one scope, from the tab's cache or renewed with the
   * refresh token, or null when there is none to give (nobody signed in, or Microsoft wants the
   * reader at its sign-in page). It never throws and keeps nothing.
   */
  token: TokenFunction;
  /**
   * Reads with the token function, and once more with a token renewed past the cache when the
   * read was refused for the sign-in and a silent renewal can help; never a third time. When the
   * second read is refused for the sign-in too, the state asks the reader to sign in again.
   */
  read: <Outcome extends SignedReadOutcome>(
    attempt: (token: TokenFunction) => Promise<Outcome>,
  ) => Promise<Outcome>;
  /** The interactive fallback: the page leaves for Microsoft's sign-in page and comes back to itself. */
  signIn: () => Promise<void>;
  /**
   * Signs out of the page: the library forgets the account and every token this tab holds. When
   * the library cannot, the promise is rejected and the state stays as it was.
   */
  signOut: () => Promise<void>;
}

export interface MicrosoftSignInOptions {
  /** Where the redirect comes back; the page's own address when left out. */
  address?: string;
  /** The library; Microsoft's own, loaded on first use, when left out. */
  library?: () => Promise<SignInLibrary>;
}

/** The text of a field of an error, or null. */
function field(error: unknown, name: 'errorCode' | 'subError'): string | null {
  if (typeof error !== 'object' || error === null || !(name in error)) return null;
  const value: unknown = (error as Record<typeof name, unknown>)[name];
  return typeof value === 'string' ? value : null;
}

/**
 * The reason a trip to the sign-in page failed, by the error's code alone: its message is never
 * read, and neither is any number Microsoft gives, which its guidance says a client must not act
 * on. Back from the sign-in page the library collects the sign-in with one request of its own to
 * Microsoft; when the browser refuses to let that request through, the library says
 * post_request_failed, which is how a redirect address registered for another kind of app (one
 * Microsoft does not let collect a sign-in from a browser) shows on a page.
 */
function refusalOf(error: unknown): MicrosoftSignInRefusal {
  const code = field(error, 'errorCode');
  if (code === 'consent_required' || field(error, 'subError') === 'consent_required')
    return 'consent';
  if (code === 'access_denied' || code === 'user_cancelled') return 'cancelled';
  if (code === 'post_request_failed') return 'blocked';
  return 'failed';
}

/** The name the page shows for an account: its display name, or the name it signs in with. */
function nameOf(account: AccountInfo): string {
  const name = account.name?.trim() ?? '';
  return name === '' ? account.username : name;
}

/**
 * Starts the sign-in once per page load: loads the library, takes in the answer when this load is
 * the redirect back from Microsoft (the library then clears it from the address), and finds the
 * account this tab is signed in with, if any. It never leaves the page by itself.
 */
export async function startMicrosoftSignIn(
  config: TeamHoldingsConfig,
  options: MicrosoftSignInOptions = {},
): Promise<MicrosoftSignIn> {
  const scope = readScope(config.source);
  const library = await (options.library ?? loadSignInLibrary)();
  const client = await library.client(
    signInConfiguration(config.signIn, options.address ?? pageAddress()),
  );

  let account: AccountInfo | null = null;
  let refused: MicrosoftSignInRefusal | null = null;
  try {
    account = (await client.handleRedirectPromise())?.account ?? null;
  } catch (error) {
    refused = refusalOf(error);
  }
  if (account === null) {
    const accounts = client.getAllAccounts();
    account = client.getActiveAccount() ?? (accounts.length === 1 ? (accounts[0] ?? null) : null);
  }
  if (account !== null) client.setActiveAccount(account);

  const refusedState = (reason: MicrosoftSignInRefusal): MicrosoftSignInState => ({
    status: 'refused',
    reason,
    sentence: MICROSOFT_SIGN_IN_WORDS[reason],
  });
  let state: MicrosoftSignInState =
    refused !== null
      ? refusedState(refused)
      : account !== null
        ? { status: 'signed_in', name: nameOf(account) }
        : { status: 'signed_out' };
  const listeners = new Set<() => void>();
  const set = (next: MicrosoftSignInState): void => {
    state = next;
    for (const listener of [...listeners]) listener();
  };

  /** Microsoft wants the reader at its sign-in page again: the page says so and offers it. */
  const askAgain = (asked: AccountInfo): void => {
    if (state.status !== 'sign_in_again')
      set({
        status: 'sign_in_again',
        name: nameOf(asked),
        sentence: MICROSOFT_SIGN_IN_WORDS.sign_in_again,
      });
  };

  /** A token without the reader, by the policy given, or null. */
  async function silent(policy: CacheLookupPolicy): Promise<string | null> {
    const asked = account;
    if (asked === null) return null;
    try {
      const result = await client.acquireTokenSilent({
        scopes: [scope],
        account: asked,
        cacheLookupPolicy: policy,
      });
      // A token that comes back after the reader signed out is not handed out.
      if (account !== asked || result.accessToken === '') return null;
      if (state.status !== 'signed_in') set({ status: 'signed_in', name: nameOf(asked) });
      return result.accessToken;
    } catch (error) {
      // An account signed out while the library was asked keeps its new state.
      if (account === asked && library.needsInteraction(error)) askAgain(asked);
      return null;
    }
  }
  const token: TokenFunction = () => silent(TOKEN_POLICY.everyRead);

  let leaving = false;
  return {
    scope,
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    token,
    read: async <Outcome extends SignedReadOutcome>(
      attempt: (token: TokenFunction) => Promise<Outcome>,
    ): Promise<Outcome> => {
      const first = await attempt(token);
      // A renewal without the reader helps only when an account is at hand and Microsoft has not
      // asked for the reader: otherwise the page offers the sign-in instead.
      if (!refusedForSignIn(first)) return first;
      if (account === null || state.status === 'sign_in_again') return first;
      const second = await attempt(() => silent(TOKEN_POLICY.retry));
      // Refused for the sign-in again, with a renewed token or with none: nothing silent can
      // help, so the reader is asked to sign in again, which is the interactive fallback.
      const asked = account;
      if (refusedForSignIn(second) && asked !== null) askAgain(asked);
      return second;
    },
    signIn: async () => {
      if (leaving) return;
      leaving = true;
      try {
        if (account !== null) await client.acquireTokenRedirect({ scopes: [scope], account });
        else await client.loginRedirect({ scopes: [scope] });
      } catch (error) {
        leaving = false;
        set(refusedState(refusalOf(error)));
      }
    },
    signOut: async () => {
      await client.clearCache();
      account = null;
      set({ status: 'signed_out' });
    },
  };
}
