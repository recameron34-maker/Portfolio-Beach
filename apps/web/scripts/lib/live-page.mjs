/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript run by node with no build; the types are in live-page.d.mts */
/**
 * The live Team holdings page's build and its checks (decision 0034, slice A6; CLAUDE.md rule 13).
 * `build:live` (scripts/build-live.mjs) builds the page for one named installation once the
 * clearance file opens the read's gates for it; `build:preview` and the end-to-end walk build it
 * into folders of their own to check what the bundler made, and delete them. The checks read the
 * built files for text that only one thing carries: what the live build must never hold, and what
 * each build must hold. src/pages/holdings/live.bundle.test.ts proves the checks themselves.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearanceFor, dataClearance, gateOpen, installationName } from '@pb/contracts';
import { firstChunkFiles, holdsSignInLibrary } from './sign-in-library.mjs';

/** The live page's HTML, as the bundler's manifest names its entry. */
export const LIVE_PAGE = 'team-holdings.html';

/** Text only the preview's simulation holds (src/preview/shim.ts and what it loads). */
export const SIMULATION_MARKERS = [
  'x-pb-simulated',
  '__pbPreviewMisses',
  'outside the recorded preview',
];
/** Text only the stand-in sign-in holds: the made-up token it hands a read (src/pages/holdings/responder.ts). */
export const STAND_IN_MARKERS = ['synthetic-stand-in-token'];
/** Text only the synthetic responder holds: the made-up workbook's file name. */
export const RESPONDER_MARKERS = ['synthetic-team-holdings.xlsx'];
/**
 * Text only the portal holds: its mock identity's storage key, its recordings' address and the
 * route of its mock sign-in (the API's route table, which the live page bundles none of).
 */
export const PORTAL_MARKERS = ['pb.credential', 'preview/fixtures.json', 'auth/mock-users'];
/** Text only the router's links hold: a build that has it carries the router. */
const ROUTER_MARKER = 'hashScrollIntoView';

/*
 * Paths are made from this file's own path, not with new URL(path, import.meta.url): a test that
 * runs in a browser-like environment has that environment's URL, which reads a file address as a
 * web one.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG = resolve(HERE, '..', '..', '..', '..', 'config');
const WEB = resolve(HERE, '..', '..');
/**
 * The ids and addresses of the two made-up configurations: a page reads its configuration from
 * the site that serves it, so no build of it holds one.
 */
export function exampleMarkers() {
  const markers = [];
  for (const name of ['team_holdings_table.json', 'team_holdings_workbook.json']) {
    const { signIn, source } = JSON.parse(readFileSync(join(CONFIG, name), 'utf8'));
    markers.push(signIn.tenantId, signIn.clientId);
    for (const key of ['organization', 'fileHost', 'driveId', 'itemId'])
      if (typeof source[key] === 'string') markers.push(source[key]);
  }
  return markers;
}

/** The gates the read needs before the live page is built (change 9 of the record: G0 too). */
export const LIVE_GATES = ['G0', 'G1', 'G2', 'G3'];

/**
 * Why the live page may not be built for an installation, or null when it may: the installation
 * must be named, the clearance file must name it, its data must not be synthetic only, and the
 * read's gates must be open, G4 as well unless the build is told the source carries no client or
 * LP data (`clientData` 'none').
 */
export function liveBuildRefusal(file, installation, clientData) {
  if (installation === undefined || !installationName.safeParse(installation).success)
    return 'name the installation the page is built for in PB_INSTALLATION (a lower-case letter, then letters, digits or hyphens)';
  const parsed = dataClearance.safeParse(file);
  if (!parsed.success) return 'the clearance file (config/data_clearance.json) is not one it reads';
  const record = clearanceFor(parsed.data, installation);
  if (record.installation === null)
    return `the clearance file names no installation ${installation}, so every gate is shut for it`;
  if (record.syntheticOnly)
    return `the clearance file holds ${installation} to synthetic data, and the live page reads a real source`;
  const needed = clientData === 'none' ? LIVE_GATES : [...LIVE_GATES, 'G4'];
  const shut = needed.filter((gate) => !gateOpen(record, gate));
  return shut.length === 0
    ? null
    : `the clearance file keeps ${shut.join(', ')} shut for ${installation}`;
}

/**
 * Builds the page into a folder: the live build, or the stand-in build (a made-up source and the
 * stand-in sign-in). Always a production build, whatever NODE_ENV the caller runs under.
 */
export function buildLivePage(outDir, { standIn }) {
  const env = { ...process.env, NODE_ENV: 'production' };
  if (standIn) env.VITE_PB_PREVIEW = 'true';
  else delete env.VITE_PB_PREVIEW;
  const args = ['exec', 'vite', 'build', '--config', 'vite.live.config.ts'];
  const build = spawnSync(
    'pnpm',
    [...args, '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'],
    {
      cwd: WEB,
      env,
      encoding: 'utf8',
    },
  );
  if (build.status !== 0)
    throw new Error(`the live page's build failed: ${(build.stderr || build.stdout).slice(-2000)}`);
}

/** The files under a folder, by their path from it, with forward slashes. */
function filesUnder(root, dir = '') {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(root, path) : [path];
  });
}

/**
 * Checks a build of the page. Neither build may hold the preview's simulation, the portal, the
 * responder or a made-up configuration. The stand-in build must hold the stand-in and not a line
 * of Microsoft's library; the live build must hold no stand-in, and the library only in a chunk
 * loaded later, never in the first one. Returns the problems (none when the build passes) and
 * notes for the build's log.
 */
export function checkLiveBundle(outDir, { standIn }) {
  const manifest = JSON.parse(readFileSync(join(outDir, '.vite', 'manifest.json'), 'utf8'));
  const scripts = new Map(
    filesUnder(outDir)
      .filter((file) => file.endsWith('.js'))
      .map((file) => [file, readFileSync(join(outDir, file), 'utf8')]),
  );
  const holding = (test) => [...scripts].filter(([, code]) => test(code)).map(([file]) => file);
  const anyOf = (markers) => (code) => markers.some((marker) => code.includes(marker));
  const problems = [];
  if (manifest[LIVE_PAGE]?.isEntry !== true) problems.push(`the build has no entry ${LIVE_PAGE}`);
  for (const [what, markers] of [
    ["the preview's simulation", SIMULATION_MARKERS],
    ["the portal's mock identity or recordings", PORTAL_MARKERS],
    ['the synthetic responder', RESPONDER_MARKERS],
    ['a made-up configuration', exampleMarkers()],
  ]) {
    const files = holding(anyOf(markers));
    if (files.length > 0) problems.push(`${what} is in ${files.join(', ')}`);
  }
  const library = holding(holdsSignInLibrary);
  const standIns = holding(anyOf(STAND_IN_MARKERS));
  if (standIn) {
    if (library.length > 0)
      problems.push(`Microsoft's sign-in library is in the stand-in build (${library.join(', ')})`);
    if (standIns.length === 0) problems.push('the stand-in build lacks the stand-in sign-in');
  } else {
    if (standIns.length > 0)
      problems.push(`the stand-in sign-in is in the live build (${standIns.join(', ')})`);
    const first = firstChunkFiles(manifest);
    const early = library.filter((file) => first.includes(file));
    if (library.length === 0) problems.push("the live build lacks Microsoft's sign-in library");
    if (early.length > 0)
      problems.push(`Microsoft's sign-in library is in the first chunk (${early.join(', ')})`);
  }
  const router = holding((code) => code.includes(ROUTER_MARKER));
  const notes = [
    `${scripts.size} scripts; ${standIn ? 'the stand-in' : `Microsoft's library loads later, from ${library.join(', ') || 'no file'}`}`,
    router.length === 0
      ? 'it carries no router'
      : `it carries the router's links (in ${router.join(', ')}), which it never draws`,
  ];
  return { problems, notes };
}
