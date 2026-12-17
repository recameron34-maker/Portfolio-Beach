// The two keys of the definitions the read's limits come from, by name, so the live page bundles
// those alone and not the rest of the file.
import { intake, teamHoldings } from '../../../../../config/definitions.json';
import {
  holdingsLimitsFrom,
  teamHoldingsConfig,
  teamHoldingsIsSynthetic,
  teamHoldingsSwitch,
} from '@pb/validation';
import type { TeamHoldingsConfig } from '@pb/validation';
import type { HoldingsSignIn, TeamHoldingsEnvironment } from './holdings.js';

/*
 * The live Team holdings page's start (decision 0034, slice A6): the one page of `build:live`,
 * with no portal, no API, no preview shim, no recorded fixtures and no mock identity. Once a page
 * load it reads its configuration from the site that serves it (the file beside the page, which
 * the host serves after its own sign-in, slice A7), reads its switch before anything else of it
 * (slice A8: off, the page stops there, signs no one in and asks no service anything), checks
 * the rest, and only then starts the sign-in.
 * The live build starts Microsoft's (app/signin-microsoft.ts) and refuses a made-up
 * configuration; the stand-in build, which the end-to-end walk runs, starts the stand-in and
 * refuses any other (CLAUDE.md rule 13). The page's entry (src/team-holdings.tsx) hands in what
 * differs between the two, so this file holds no import of either.
 */

/** Where the page reads its configuration: the file beside it, on the site that serves it. */
export const LIVE_CONFIGURATION = 'team-holdings.json';

/** Why the page stops before it signs anyone in, in a sentence. */
export const LIVE_PAGE_WORDS = {
  unread:
    "This page could not read its configuration from the site that serves it, so it reads nothing. Reload the page; if this stays, tell the site's administrator.",
  off: "The site's administrator has switched this page off, so it signs no one in and reads nothing.",
  invalid:
    "This page's configuration is not one it can read, so it reads nothing. Tell the site's administrator.",
  madeUp:
    "This page's configuration names a made-up source, which this page never reads. Tell the site's administrator.",
  real: 'This build of the page only stands in for the live one, so it reads a made-up source and no other.',
  signIn:
    "Microsoft's sign-in could not be started on this page, so it reads nothing. Reload the page.",
} as const;

/** The sign-in a build starts for a configuration, and the line it shows under the page's title. */
export interface StartedSignIn {
  signIn: HoldingsSignIn;
  notice?: string;
}

export interface LivePageStart {
  /** True in the stand-in build: a made-up source alone, and the stand-in's sign-in. */
  standIn: boolean;
  /** Asks the site for the configuration. */
  readConfiguration: () => Promise<Response>;
  /** Starts the build's sign-in for the configuration read. */
  startSignIn: (configuration: TeamHoldingsConfig) => Promise<StartedSignIn>;
  /** The browser's own fetch, wait, inflater, hash and clock. */
  platform: Pick<TeamHoldingsEnvironment, 'fetch' | 'wait' | 'inflateRaw' | 'sha256Hex' | 'now'>;
}

/** Where the page stands once started: ready to read, or stopped with the reason in a sentence. */
export type LivePage =
  | { status: 'ready'; environment: TeamHoldingsEnvironment; notice: string | undefined }
  | { status: 'stopped'; sentence: string };

const stopped = (reason: keyof typeof LIVE_PAGE_WORDS): LivePage => ({
  status: 'stopped',
  sentence: LIVE_PAGE_WORDS[reason],
});

/**
 * Starts the page: the configuration first, then the sign-in, which nothing starts on a
 * configuration that is missing, malformed, switched off or of the other kind. The switch is read
 * before the contract, so a page switched off stops whatever else its configuration holds, and
 * one whose switch is missing or misspelt stops as unreadable rather than run. Called once a page
 * load, before anything changes the page's address, so a redirect back from Microsoft is taken in.
 */
export async function startLivePage(start: LivePageStart): Promise<LivePage> {
  let parsed: unknown;
  try {
    const answer = await start.readConfiguration();
    if (!answer.ok) return stopped('unread');
    parsed = JSON.parse(await answer.text());
  } catch (error) {
    return stopped(error instanceof SyntaxError ? 'invalid' : 'unread');
  }
  const switched = teamHoldingsSwitch(parsed);
  if (switched === 'off') return stopped('off');
  if (switched === null) return stopped('invalid');
  const read = teamHoldingsConfig.safeParse(parsed);
  if (!read.success) return stopped('invalid');
  const configuration = read.data;
  if (teamHoldingsIsSynthetic(configuration) !== start.standIn)
    return stopped(start.standIn ? 'real' : 'madeUp');
  let started: StartedSignIn;
  try {
    started = await start.startSignIn(configuration);
  } catch {
    return stopped('signIn');
  }
  return {
    status: 'ready',
    environment: {
      config: configuration,
      limits: holdingsLimitsFrom({ teamHoldings, intake }),
      signIn: started.signIn,
      ...start.platform,
    },
    notice: started.notice,
  };
}
