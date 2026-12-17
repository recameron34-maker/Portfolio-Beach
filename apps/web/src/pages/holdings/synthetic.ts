import definitions from '../../../../../config/definitions.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import type { MicrosoftSignInState } from '../../app/signin-microsoft.js';
import {
  holdingsLimitsFrom,
  teamHoldingsConfig,
  teamHoldingsIsSynthetic,
  workbookItemAddress,
} from '@pb/validation';
import type { TeamHoldingsWorkbookSource } from '@pb/validation';
import { writeWorkbook } from '@pb/xlsx';
import type { HoldingsFetch } from '../../lib/holdings/request.js';
import { browserInflateRaw } from '../../lib/inflate.js';
import { platformSha256Hex } from '../../lib/sha256.js';
import type { HoldingsSignIn, TeamHoldingsEnvironment } from './holdings.js';

/*
 * The Team holdings page as the portal runs it (decision 0034, slice A5): the made-up workbook
 * configuration, a stand-in for Microsoft's sign-in, and a synthetic answer in place of Graph and
 * the share drive, so the dev server, the preview and the end-to-end tests read made-up rows and
 * no build of the portal reaches Microsoft. The portal's route loads this file with import() in
 * those two builds alone; the live build (A6) never imports it, and A6 widens the answer (the
 * table, paging, 401, 403, 429 and a changed schema). Every id, host, name and figure is invented.
 */

/** The made-up reader the stand-in signs in, and the made-up token it hands the read. */
const STAND_IN = { name: 'Synthetic Reader', token: 'synthetic-stand-in-token' } as const;

/** What the portal's page says under its title, since its sign-in only stands in for Microsoft's. */
export const MADE_UP_SOURCE =
  "In this portal the page reads a made-up workbook through a stand-in for Microsoft's sign-in: nothing is asked of Microsoft, and every name and figure is invented.";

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
    Promise.resolve(state.status === 'signed_in' ? STAND_IN.token : null);
  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: (attempt) => attempt(token),
    signIn: () => set({ status: 'signed_in', name: STAND_IN.name }),
    signOut: () => set({ status: 'signed_out' }),
  };
}

/** The made-up workbook's rows: two currencies with their total rows, and one blank fair value. */
const ROWS = [
  'INV-0001|Meridian Data Partners|Synthetic Co-Invest Fund I|Software|USD|1000000.00|1250000.50|2025-12-31',
  'INV-0002|Saltmarsh Analytics|Synthetic Co-Invest Fund I|Software|USD|2500000.00|3100000.00|2025-12-31',
  'INV-0021|Harbor Logistics Group|Synthetic Continuation Fund A|Logistics|EUR|500000.00|640000.00|2025-12-31',
  'INV-0022|Kelpwood Health|Synthetic Continuation Fund A|Healthcare|EUR|750000.00||2025-12-31',
  '|Total USD||||3500000.00|4350000.50|',
  '|Total EUR||||1250000.00|1390000.00|',
].map((line) => line.split('|'));

function syntheticWorkbook(source: TeamHoldingsWorkbookSource): Uint8Array {
  return writeWorkbook([
    { name: 'Holdings', rows: [source.template?.header ?? [], ...ROWS] },
    { name: 'Notes', rows: [['Made up for the portal: every name and figure here is invented.']] },
  ]);
}

/** Graph and the share drive, answered in the page: the item with its download address, then the bytes. */
function syntheticAnswer(source: TeamHoldingsWorkbookSource): HoldingsFetch {
  const book = syntheticWorkbook(source);
  const download = `https://${source.fileHost}/download/synthetic-team-holdings.xlsx`;
  return (address, init) => {
    if (init.signal?.aborted === true)
      return Promise.reject(new DOMException('The read was stopped', 'AbortError'));
    if (address === workbookItemAddress(source)) {
      const bearer = new Headers(init.headers).get('Authorization');
      if (bearer !== `Bearer ${STAND_IN.token}`)
        return Promise.resolve(new Response('', { status: 401 }));
      const item = {
        '@microsoft.graph.downloadUrl': download,
        size: book.length,
        name: 'synthetic-team-holdings.xlsx',
        lastModifiedDateTime: '2026-01-05T10:00:00Z',
      };
      return Promise.resolve(new Response(JSON.stringify(item), { status: 200 }));
    }
    if (address === download)
      return Promise.resolve(new Response(new Uint8Array(book), { status: 200 }));
    return Promise.resolve(new Response('', { status: 404 }));
  };
}

let standIn: HoldingsSignIn | null = null;

/** The portal's environment for the page: one stand-in sign-in a page load, as Microsoft's would be. */
export function syntheticTeamHoldings(): TeamHoldingsEnvironment {
  const parsed = teamHoldingsConfig.parse(workbookConfig);
  const source = parsed.source;
  if (!teamHoldingsIsSynthetic(parsed) || source.connection !== 'team_workbooks')
    throw new Error('The portal reads the made-up workbook alone');
  standIn ??= standInSignIn();
  return {
    config: parsed,
    limits: holdingsLimitsFrom(definitions),
    signIn: standIn,
    fetch: syntheticAnswer(source),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    inflateRaw: browserInflateRaw,
    sha256Hex: platformSha256Hex(),
    now: () => new Date().toISOString(),
  };
}
