import definitions from '../../../../../config/definitions.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import type { MicrosoftSignInState } from '../../app/signin-microsoft.js';
import { holdingsLimitsFrom, teamHoldingsConfig, teamHoldingsIsSynthetic } from '@pb/validation';
import { browserInflateRaw } from '../../lib/inflate.js';
import { platformSha256Hex } from '../../lib/sha256.js';
import type { HoldingsSignIn, TeamHoldingsEnvironment } from './holdings.js';
import { holdingsResponder, STAND_IN_TOKEN } from './responder.js';

/*
 * The Team holdings page as the portal runs it (decision 0034, slice A5): the made-up workbook
 * configuration, a stand-in for Microsoft's sign-in, and the synthetic responder (responder.ts,
 * slice A6) in place of Graph and the share drive, so the dev server, the preview and the
 * end-to-end tests read made-up rows and no build of the portal reaches Microsoft. The portal's
 * route loads this file with import() in those two builds alone, and so does the stand-in build of
 * the live page (src/team-holdings.tsx), for its sign-in; the live build never imports it. Every
 * id, host, name and figure is invented.
 */

/** The made-up reader the stand-in signs in. */
const STAND_IN_NAME = 'Synthetic Reader';

/** What the portal's page says under its title, since its sign-in only stands in for Microsoft's. */
export const MADE_UP_SOURCE =
  "In this portal the page reads a made-up workbook through a stand-in for Microsoft's sign-in: nothing is asked of Microsoft, and every name and figure is invented.";

/** What the stand-in build of the live page says under its title, for the same reason. */
export const STAND_IN_PAGE =
  "This build of the page signs in through a stand-in for Microsoft's sign-in, which hands each read a made-up token, and it reads a made-up source alone: every name and figure is invented.";

/** The stand-in sign-in: signed out until asked, then signed in at once, with no page left and no storage written. */
export function standInSignIn(): HoldingsSignIn {
  let state: MicrosoftSignInState = { status: 'signed_out' };
  const listeners = new Set<() => void>();
  const set = (next: MicrosoftSignInState): Promise<void> => {
    state = next;
    for (const listener of [...listeners]) listener();
    return Promise.resolve();
  };
  const token = (): Promise<string | null> =>
    Promise.resolve(state.status === 'signed_in' ? STAND_IN_TOKEN : null);
  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: (attempt) => attempt(token),
    signIn: () => set({ status: 'signed_in', name: STAND_IN_NAME }),
    signOut: () => set({ status: 'signed_out' }),
  };
}

let standIn: HoldingsSignIn | null = null;

/** The portal's environment for the page: one stand-in sign-in a page load, as Microsoft's would be. */
export function syntheticTeamHoldings(): TeamHoldingsEnvironment {
  const parsed = teamHoldingsConfig.parse(workbookConfig);
  if (!teamHoldingsIsSynthetic(parsed) || parsed.source.connection !== 'team_workbooks')
    throw new Error('The portal reads the made-up workbook alone');
  standIn ??= standInSignIn();
  return {
    config: parsed,
    limits: holdingsLimitsFrom(definitions),
    signIn: standIn,
    fetch: holdingsResponder(parsed),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    inflateRaw: browserInflateRaw,
    sha256Hex: platformSha256Hex(),
    now: () => new Date().toISOString(),
  };
}
