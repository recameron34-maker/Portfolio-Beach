import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  LIVE_GATES,
  PORTAL_MARKERS,
  RESPONDER_MARKERS,
  SIMULATION_MARKERS,
  STAND_IN_MARKERS,
  checkLiveBundle,
  exampleMarkers,
  liveBuildRefusal,
} from '../../../scripts/lib/live-page.mjs';
import { SIGN_IN_LIBRARY_MARKERS } from '../../../scripts/lib/sign-in-library.mjs';

/*
 * The live Team holdings page's build (decision 0034, slice A6; rule 13): `build:live` refused
 * while the clearance file keeps the read's gates shut, which it does today for every name; the
 * checks of scripts/lib/live-page.mjs on bundles made up here; and the source, in which the
 * stand-in and its responder are reached only through import() behind the build's mode.
 * build-preview.mjs and the end-to-end walk run the same checks on what the bundler made.
 */

/** The web app's folder, whether the tests run from the repository root or from apps/web. */
const WEB = [resolve('apps/web'), resolve('.')].find((dir) =>
  existsSync(join(dir, 'scripts', 'build-live.mjs')),
);
if (WEB === undefined) throw new Error('the web app was not found from the working directory');
const CLEARANCE: unknown = JSON.parse(
  readFileSync(join(WEB, '..', '..', 'config', 'data_clearance.json'), 'utf8'),
);

/** A made-up clearance file naming one made-up installation, with the gates given open. */
function clearanceWith(open: string[], syntheticOnly = false): unknown {
  const keys: Record<string, string> = {
    G0: 'G0_transferAndToolingApproved',
    G1: 'G1_employerSchemaMetadata',
    G2: 'G2_internalReferenceData',
    G3: 'G3_realDocumentsAndFinancials',
    G4: 'G4_clientLpAndEmailData',
    G5: 'G5_productionGoLive',
  };
  const record: Record<string, unknown> = { syntheticOnly, approvals: [] };
  for (const [gate, key] of Object.entries(keys)) record[key] = open.includes(gate);
  record.approvals = open.map((gate) => ({
    gate,
    approvedBy: 'A made-up approver',
    approvedOn: '2026-12-17',
  }));
  return { ...(CLEARANCE as object), installations: { 'synthetic-lab': record } };
}

describe('build:live', () => {
  it('is refused for every installation with the clearance file as it is, and builds nothing', () => {
    expect(liveBuildRefusal(CLEARANCE, undefined, undefined)).toContain('PB_INSTALLATION');
    expect(liveBuildRefusal(CLEARANCE, 'Not A Name', undefined)).toContain('PB_INSTALLATION');
    expect(liveBuildRefusal(CLEARANCE, 'synthetic-lab', 'none')).toBe(
      'the clearance file names no installation synthetic-lab, so every gate is shut for it',
    );
    const run = spawnSync(process.execPath, ['scripts/build-live.mjs'], {
      cwd: WEB,
      env: {
        ...process.env,
        PB_INSTALLATION: 'synthetic-lab',
        PB_TEAM_HOLDINGS_CLIENT_DATA: 'none',
      },
      encoding: 'utf8',
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('build:live: refused, nothing built');
    expect(existsSync(join(WEB, 'dist-live'))).toBe(false);
  });

  it('asks for G0 to G3, and G4 unless the source carries no client or LP data', () => {
    expect(LIVE_GATES).toEqual(['G0', 'G1', 'G2', 'G3']);
    const all = ['G0', 'G1', 'G2', 'G3', 'G4'];
    expect(liveBuildRefusal(clearanceWith(all), 'synthetic-lab', undefined)).toBeNull();
    for (const gate of all) {
      const shut = clearanceWith(all.filter((g) => g !== gate));
      expect(liveBuildRefusal(shut, 'synthetic-lab', undefined)).toBe(
        `the clearance file keeps ${gate} shut for synthetic-lab`,
      );
    }
    const noG4 = clearanceWith(['G0', 'G1', 'G2', 'G3']);
    expect(liveBuildRefusal(noG4, 'synthetic-lab', 'none')).toBeNull();
    expect(liveBuildRefusal(noG4, 'synthetic-lab', 'yes')).toContain('G4 shut');
    expect(liveBuildRefusal(clearanceWith(all, true), 'synthetic-lab', 'none')).toContain(
      'synthetic data',
    );
    expect(liveBuildRefusal({ installations: {} }, 'synthetic-lab', 'none')).toContain(
      'not one it reads',
    );
  });
});

describe("the live page's bundle checks", () => {
  const made: string[] = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  /** A bundle made up of the files given, with the manifest: the entry, its static import, and a chunk loaded later. */
  function bundle(files: { entry?: string; shared?: string; later?: string }): string {
    const dir = mkdtempSync(join(tmpdir(), 'pb-live-bundle-'));
    made.push(dir);
    mkdirSync(join(dir, '.vite'), { recursive: true });
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'entry.js'), files.entry ?? 'const page = 1;');
    writeFileSync(join(dir, 'assets', 'shared.js'), files.shared ?? 'const shared = 1;');
    writeFileSync(join(dir, 'assets', 'later.js'), files.later ?? 'const later = 1;');
    const manifest = {
      'team-holdings.html': {
        file: 'assets/entry.js',
        isEntry: true,
        imports: ['_shared.js'],
        dynamicImports: ['later.ts'],
      },
      '_shared.js': { file: 'assets/shared.js' },
      'later.ts': { file: 'assets/later.js', isDynamicEntry: true },
    };
    writeFileSync(join(dir, '.vite', 'manifest.json'), JSON.stringify(manifest));
    return dir;
  }
  const library = `const names = ${JSON.stringify(SIGN_IN_LIBRARY_MARKERS)};`;
  const standIn = `const token = ${JSON.stringify(STAND_IN_MARKERS)};`;

  it('pass a live build with the library loaded later, and a stand-in build with the stand-in alone', () => {
    expect(checkLiveBundle(bundle({ later: library }), { standIn: false }).problems).toEqual([]);
    expect(checkLiveBundle(bundle({ later: standIn }), { standIn: true }).problems).toEqual([]);
  });

  it('fail a live build with the library in the first chunk, without it, or with the stand-in', () => {
    const problems = (files: Parameters<typeof bundle>[0]) =>
      checkLiveBundle(bundle(files), { standIn: false }).problems.join('; ');
    expect(problems({ shared: library })).toContain('first chunk');
    expect(problems({})).toContain('lacks');
    expect(problems({ later: `${library}${standIn}` })).toContain(
      'stand-in sign-in is in the live build',
    );
  });

  it('fail a stand-in build with the library, or without the stand-in', () => {
    const problems = (files: Parameters<typeof bundle>[0]) =>
      checkLiveBundle(bundle(files), { standIn: true }).problems.join('; ');
    expect(problems({ later: `${standIn}${library}` })).toContain('in the stand-in build');
    expect(problems({})).toContain('lacks the stand-in');
  });

  it('fail either build that holds the simulation, the portal, the responder or a made-up configuration', () => {
    const markers = [
      ...SIMULATION_MARKERS,
      ...PORTAL_MARKERS,
      ...RESPONDER_MARKERS,
      ...exampleMarkers(),
    ];
    expect(markers).toEqual(
      expect.arrayContaining([
        'https://synthetic-team.crm.dynamics.example',
        'synthetic-team.sharepoint.example',
        'b!synthetic-drive-0001',
      ]),
    );
    for (const marker of markers)
      for (const standInBuild of [false, true]) {
        const files = {
          later: `${standInBuild ? standIn : library}const x = ${JSON.stringify(marker)};`,
        };
        expect(
          checkLiveBundle(bundle(files), { standIn: standInBuild }).problems,
          marker,
        ).toHaveLength(1);
      }
  });
});

describe("the live page's source", () => {
  /** The app's files the bundler can reach: its TypeScript, without tests and test helpers. */
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$|^test-/.test(name) ? [path] : [];
    });
  }

  it('reaches the stand-in only with import(), from the portal page and the live entry, and the responder only from the stand-in', () => {
    const src = join(WEB, 'src');
    const reaching: string[] = [];
    for (const file of sourceFiles(src)) {
      const code = readFileSync(file, 'utf8');
      const name = relative(src, file).split('\\').join('/');
      for (const [, how, target] of code.matchAll(
        /(from|import\()\s*['"][^'"]*\/(synthetic|responder)(?:\.js|\.tsx?)?['"]/g,
      ))
        reaching.push(`${name} ${how === 'from' ? 'imports' : 'loads'} ${target}`);
    }
    expect(reaching.sort()).toEqual([
      'pages/holdings/TeamHoldingsPortal.tsx loads synthetic',
      'pages/holdings/synthetic.ts imports responder',
      'team-holdings.tsx loads synthetic',
    ]);
  });
});
