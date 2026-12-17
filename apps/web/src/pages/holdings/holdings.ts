import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { MicrosoftSignIn, MicrosoftSignInState } from '../../app/signin-microsoft.js';
import type { HoldingsProbeOutcome } from '@pb/contracts';
import { HOLDINGS_FIELD_WORDS, holdingsRefusal, probeAddress } from '@pb/validation';
import type {
  HoldingsField,
  HoldingsFigureUnit,
  HoldingsLimits,
  HoldingsReadOutcome,
  HoldingsRefusal,
  HoldingsRefusalReason,
  TeamHoldingsConfig,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import type { InflateRaw } from '@pb/xlsx';
import { hostAnswers, probeSource } from '../../lib/holdings/probe.js';
import type { HoldingsFetch } from '../../lib/holdings/request.js';
import { readTeamTable } from '../../lib/holdings/table.js';
import { readWorkbookShape } from '../../lib/holdings/template.js';
import type { WorkbookShapeOutcome } from '../../lib/holdings/template.js';
import { readTeamWorkbook } from '../../lib/holdings/workbook.js';

/*
 * The Team holdings page's environment and the hook that holds a read (decision 0034, Option A,
 * slice A5). The page is handed everything it reaches with: the configuration, the read limits,
 * the sign-in, the fetch, the clock and the platform's inflater and hash. The live build (A6)
 * hands it Microsoft's sign-in (app/signin-microsoft.ts, loaded with import()) and the browser's
 * fetch; the portal hands it a stand-in and a synthetic answer (synthetic.ts), so no build of the
 * portal reaches Microsoft. Only types come from the sign-in's file: importing a value from it
 * would bundle Microsoft's library with the page.
 */

/** The sign-in as the page uses it: where it stands, a read through it, and the two commands. */
export type HoldingsSignIn = Pick<
  MicrosoftSignIn,
  'state' | 'subscribe' | 'read' | 'signIn' | 'signOut'
>;

export interface TeamHoldingsEnvironment {
  config: TeamHoldingsConfig;
  limits: HoldingsLimits;
  signIn: HoldingsSignIn;
  fetch: HoldingsFetch;
  /** Waits the milliseconds given (a busy service's Retry-After). */
  wait: (ms: number) => Promise<void>;
  inflateRaw: InflateRaw;
  /** SHA-256 as lowercase hex, or null where the platform has none. */
  sha256Hex: ((text: string) => Promise<string>) | null;
  /** The clock, as an ISO 8601 instant. */
  now: () => string;
}

/** A field's name as a column heading: "Fair value", "As-of date". */
export const holdingsFieldLabel = (field: HoldingsField): string => {
  const words = HOLDINGS_FIELD_WORDS[field];
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The two lines the page always shows: nothing is kept, and what the figures are checked against. */
export const HOLDINGS_PAGE_WORDS = {
  nothingSaved:
    'Nothing read here is saved or sent anywhere. The rows stay on this page and are cleared when you leave it, sign out or pick another date.',
  checkedAgainst:
    'The figures are as the source holds them: checked for shape, type and any control total in the source, not against the fund accounting record or the Locked marks.',
  /** What a rule of the rows says when no row was read for it to check. */
  noRowsRule: 'Not run: no row was read',
} as const;

/** What the page says, under what was read, of the unit the source writes its figures in. */
export const HOLDINGS_UNIT_WORDS: Readonly<Record<HoldingsFigureUnit, string>> = {
  units: 'The source writes its figures as full amounts.',
  thousands: 'The source writes its figures in thousands; they are shown here as full amounts.',
  millions: 'The source writes its figures in millions; they are shown here as full amounts.',
};

/** The template view's name for each unit a workbook may write its figures in. */
export const HOLDINGS_UNIT_LABELS: Readonly<Record<HoldingsFigureUnit, string>> = {
  units: 'Full amounts',
  thousands: 'Thousands',
  millions: 'Millions',
};

/** Where the sign-in stands, in a sentence. */
export function signInSentence(state: MicrosoftSignInState): string {
  switch (state.status) {
    case 'signed_out':
      return 'You are not signed in with Microsoft. Sign in to read.';
    case 'signed_in':
      return `Signed in with Microsoft as ${state.name}.`;
    case 'sign_in_again':
    case 'refused':
      return state.sentence;
  }
}

/** Reads the rows for the date, through the sign-in: its token, and its one silent retry. */
export function readHoldings(
  environment: TeamHoldingsEnvironment,
  asOf: string,
  signal: AbortSignal,
): Promise<HoldingsReadOutcome> {
  const { config, limits, fetch, wait, now } = environment;
  const source = config.source;
  return environment.signIn.read((token) =>
    source.connection === 'team_tables'
      ? readTeamTable(source, asOf, limits, { fetch, wait, signal, now, dataverseToken: token })
      : readTeamWorkbook(source, asOf, limits, {
          fetch,
          wait,
          signal,
          now,
          graphToken: token,
          inflateRaw: environment.inflateRaw,
          sha256Hex: environment.sha256Hex,
        }),
  );
}

/** Reads the workbook's sheet names, header rows and signatures for the template view, through the sign-in. */
export function readHoldingsShape(
  environment: TeamHoldingsEnvironment,
  source: TeamHoldingsWorkbookSource,
  signal: AbortSignal,
): Promise<WorkbookShapeOutcome> {
  const { limits, fetch, wait } = environment;
  return environment.signIn.read((token) =>
    readWorkbookShape(source, limits, {
      fetch,
      wait,
      signal,
      graphToken: token,
      inflateRaw: environment.inflateRaw,
      sha256Hex: environment.sha256Hex,
    }),
  );
}

/**
 * What the sign-in's own state says of the connection, with nothing asked of the service: nobody
 * signed in, Microsoft wanting the reader, or the last trip to its sign-in page come back refused,
 * by why. Null when the reader is signed in, and the service is the one to ask.
 */
export function signInOutcome(state: MicrosoftSignInState): HoldingsProbeOutcome | null {
  switch (state.status) {
    case 'signed_in':
      return null;
    case 'signed_out':
      return 'signed_out';
    case 'sign_in_again':
      return 'sign_in_again';
    case 'refused':
      switch (state.reason) {
        case 'cancelled':
          return 'sign_in_cancelled';
        case 'consent':
          return 'consent';
        case 'blocked':
          return 'sign_in_cors';
        case 'failed':
          return 'sign_in_failed';
      }
  }
}

/** The read's reasons a check shows as they are; any other answer is one the page does not read. */
const SERVICE_OUTCOMES: Partial<Record<HoldingsRefusalReason, HoldingsProbeOutcome>> = {
  denied: 'denied',
  not_found: 'not_found',
  busy: 'busy',
  timeout: 'timeout',
};

/**
 * Checks the page's connection (slice A8), only when the reader asks: the sign-in first, and,
 * when the reader is signed in, the service once through the sign-in (its token, and its one
 * silent retry). A request the browser failed is followed by one that tells a host that answered
 * (a CORS failure) from one that did not. Nothing is kept but the outcome, a word of a closed list.
 */
export async function probeHoldings(
  environment: TeamHoldingsEnvironment,
  signal: AbortSignal,
): Promise<HoldingsProbeOutcome> {
  const signIn = environment.signIn;
  const before = signInOutcome(signIn.state());
  if (before !== null) return before;
  const { limits, fetch, wait } = environment;
  const source = environment.config.source;
  const attempt = await signIn.read((token) =>
    probeSource(source, limits, { fetch, wait, signal, token }),
  );
  if (attempt.ok) return 'connected';
  const reason = attempt.refusal.reason;
  // Without a token Microsoft wants the reader; with one, the service refused it twice.
  if (reason === 'sign_in')
    return attempt.tokenSent ? 'sign_in' : (signInOutcome(signIn.state()) ?? 'sign_in_again');
  if (reason === 'unreachable')
    return (await hostAnswers(probeAddress(source), limits, { fetch, signal }))
      ? 'cors'
      : 'unreachable';
  return SERVICE_OUTCOMES[reason] ?? 'unexpected';
}

/** A read that failed in the page itself, shown as the read's own refusal for an answer it cannot read. */
export const UNREADABLE: { ok: false; refusal: HoldingsRefusal } = {
  ok: false,
  refusal: holdingsRefusal('unreadable'),
};

/** Where the sign-in stands, kept current. */
export function useSignInState(signIn: HoldingsSignIn): MicrosoftSignInState {
  return useSyncExternalStore(signIn.subscribe, signIn.state);
}

/**
 * A read held in the component's state and nowhere else: dropped, and a read under way stopped,
 * on pagehide, on signing out and when the component goes (leaving the page), and on `clear`.
 * On pagehide the page is cleared before the handler returns (flushSync), since a browser may
 * freeze the page into its back and forward cache as soon as it does, before React's next render.
 */
export function useHeldRead<Outcome>(signIn: HoldingsSignIn): {
  held: Outcome | null;
  busy: boolean;
  run: (read: (signal: AbortSignal) => Promise<Outcome>, failed: Outcome) => void;
  clear: () => void;
} {
  const [held, setHeld] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  const clear = useCallback((): void => {
    current.current?.abort();
    current.current = null;
    setBusy(false);
    setHeld(null);
  }, []);
  useEffect(
    () =>
      signIn.subscribe(() => {
        if (signIn.state().status === 'signed_out') clear();
      }),
    [signIn, clear],
  );
  useEffect(() => {
    const onPagehide = (): void => {
      flushSync(clear);
    };
    window.addEventListener('pagehide', onPagehide);
    return () => {
      window.removeEventListener('pagehide', onPagehide);
      current.current?.abort();
    };
  }, [clear]);
  const run = useCallback(
    (read: (signal: AbortSignal) => Promise<Outcome>, failed: Outcome): void => {
      clear();
      const controller = new AbortController();
      current.current = controller;
      setBusy(true);
      const settle = (outcome: Outcome): void => {
        if (controller.signal.aborted) return;
        current.current = null;
        setBusy(false);
        setHeld(outcome);
      };
      read(controller.signal).then(settle, () => settle(failed));
    },
    [clear],
  );
  return { held, busy, run, clear };
}
