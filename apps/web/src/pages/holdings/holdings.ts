import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { MicrosoftSignIn, MicrosoftSignInState } from '../../app/signin-microsoft.js';
import { HOLDINGS_FIELD_WORDS, holdingsRefusal } from '@pb/validation';
import type {
  HoldingsField,
  HoldingsLimits,
  HoldingsReadOutcome,
  HoldingsRefusal,
  TeamHoldingsConfig,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import type { InflateRaw } from '@pb/xlsx';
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
} as const;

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
    window.addEventListener('pagehide', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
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
