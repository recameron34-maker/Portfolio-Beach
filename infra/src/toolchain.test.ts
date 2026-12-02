import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The toolchain of decision 0028, D14, proven as far as it can be with no Bicep binary and no
 * network: the pin, the settings, the script that installs the binary (given a local file, never a
 * download) and the order of `pnpm check:infra` (given a stand-in for the binary that only records
 * what it was asked). What the real binary says about the templates is the `infra` job's to prove.
 */
const INFRA = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(INFRA, '..');
const INSTALL = join(ROOT, 'scripts', 'install-bicep.sh');
const PLATFORMS = ['linux-x64', 'linux-arm64', 'osx-x64', 'osx-arm64'] as const;
const NIL = [8, 4, 4, 4, 12].map((length) => '0'.repeat(length)).join('-');

interface Pin {
  version: string;
  source: string;
  assets: Record<string, { name: string; sha256: string }>;
}
const pin = JSON.parse(readFileSync(join(INFRA, 'bicep.version.json'), 'utf8')) as Pin;

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pb-infra-tool-'));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const lines = (text: string): string[] => text.split('\n').filter((line) => line.length > 0);

describe('the pinned version', () => {
  it('is an exact release at or above the first with a generally available snapshot command', () => {
    expect(pin.version).toMatch(/^\d+\.\d+\.\d+$/);
    const [major = 0, minor = 0, patch = 0] = pin.version.split('.').map(Number);
    // `bicep snapshot` is generally available from 0.41.2 (the page read is in decision 0028).
    expect(major * 1_000_000 + minor * 1_000 + patch).toBeGreaterThanOrEqual(41_002);
  });

  it('names one binary and one SHA-256 for each platform the script serves', () => {
    expect(Object.keys(pin.assets).sort()).toEqual([...PLATFORMS].sort());
    for (const platform of PLATFORMS) {
      const asset = pin.assets[platform];
      expect(asset?.name, platform).toBe(`bicep-${platform}`);
      expect(asset?.sha256, platform).toMatch(/^[0-9a-f]{64}$/);
    }
    const sums = PLATFORMS.map((platform) => pin.assets[platform]?.sha256);
    expect(new Set(sums).size).toBe(PLATFORMS.length);
  });

  it('is fetched from the publisher over https, by its version', () => {
    expect(pin.source).toBe('https://github.com/Azure/bicep/releases/download');
  });
});

describe('the Bicep settings', () => {
  interface Settings {
    analyzers: { core: { enabled: boolean; rules: Record<string, { level: string }> } };
    extensions: Record<string, string>;
  }
  const settings = JSON.parse(readFileSync(join(INFRA, 'bicepconfig.json'), 'utf8')) as Settings;

  it('raise the secret rules and the hard-coded location rule to errors', () => {
    expect(settings.analyzers.core.enabled).toBe(true);
    for (const rule of [
      'adminusername-should-not-be-literal',
      'no-hardcoded-env-urls',
      'no-hardcoded-location',
      'outputs-should-not-contain-secrets',
      'protect-commandtoexecute-secrets',
      'secure-parameter-default',
      'secure-params-in-nested-deploy',
      'secure-params-in-parameters-file',
      'secure-secrets-in-params',
      'use-secure-value-for-secure-inputs',
    ])
      expect(settings.analyzers.core.rules[rule]?.level, rule).toBe('error');
  });

  it("name one extension, Microsoft's, at an exact version that is not a preview", () => {
    expect(Object.keys(settings.extensions)).toEqual(['microsoftGraphV1']);
    expect(settings.extensions.microsoftGraphV1).toMatch(
      /^br:mcr\.microsoft\.com\/bicep\/extensions\/microsoftgraph\/v1\.0:\d+\.\d+\.\d+$/,
    );
  });
});

describe('the two parameter files', () => {
  const read = (name: string): string => readFileSync(join(INFRA, 'parameters', name), 'utf8');

  it('take their values from the one values file, so the two templates cannot be told apart', () => {
    const fromValues = /^import \{ values \} from '\.\/example\.values\.bicep'$/m;
    expect(read('example.main.bicepparam')).toMatch(fromValues);
    expect(read('example.identity.bicepparam')).toMatch(fromValues);
    expect(read('example.main.bicepparam')).toMatch(/^using '\.\.\/main\.bicep'$/m);
    expect(read('example.identity.bicepparam')).toMatch(/^using '\.\.\/identity\/main\.bicep'$/m);
  });

  it('give every parameter from those values and never a literal of their own', () => {
    for (const name of ['example.main.bicepparam', 'example.identity.bicepparam']) {
      const params = lines(read(name)).filter((line) => line.startsWith('param '));
      expect(params.length, name).toBeGreaterThan(0);
      for (const line of params) expect(line, name).toMatch(/^param (\w+) = values\.\1$/);
    }
  });
});

describe('the golden snapshots', () => {
  /**
   * Whether a golden file still matches its template is the binary's to say, in the `infra` job.
   * What can be said with no binary: each is there, beside the parameter file it was made from, and
   * was made from a template the tool had nothing to say about.
   */
  interface Golden {
    predictedResources?: unknown[];
    diagnostics?: unknown[];
  }
  const NAMES = ['example.main', 'example.identity'];
  const inParameters = (name: string): string => join(INFRA, 'parameters', name);

  it('sit beside the parameter file each was made from', () => {
    for (const name of NAMES) {
      expect(existsSync(inParameters(`${name}.bicepparam`)), name).toBe(true);
      expect(existsSync(inParameters(`${name}.snapshot.json`)), name).toBe(true);
    }
  });

  it('predict at least one resource and carry no diagnostic', () => {
    for (const name of NAMES) {
      const golden = JSON.parse(
        readFileSync(inParameters(`${name}.snapshot.json`), 'utf8'),
      ) as Golden;
      expect(golden.predictedResources?.length ?? 0, name).toBeGreaterThan(0);
      expect(golden.diagnostics, name).toEqual([]);
    }
  });
});

describe('scripts/install-bicep.sh', () => {
  const BINARY = '#!/usr/bin/env bash\necho "a stand-in for the Bicep binary"\n';

  /** A pin whose every platform carries the given checksum, so the test runs on any of them. */
  function pinFile(dir: string, checksum: string): string {
    const assets = Object.fromEntries(
      PLATFORMS.map((platform) => [platform, { name: `bicep-${platform}`, sha256: checksum }]),
    );
    const path = join(dir, 'bicep.version.json');
    writeFileSync(path, JSON.stringify({ version: '9.9.9', source: pin.source, assets }));
    return path;
  }

  /**
   * Runs the script with a `curl` first on the path that only records that it was called. No test
   * here may download anything, and a test that would have is caught by that record.
   */
  function install(
    dir: string,
    checksum: string,
    args: string[],
  ): SpawnSyncReturns<string> & { tools: string; downloads: string } {
    const bin = join(dir, 'path');
    const downloads = join(dir, 'downloads.log');
    if (!existsSync(bin)) {
      mkdirSync(bin);
      writeFileSync(
        join(bin, 'curl'),
        `#!/usr/bin/env bash\necho "$*" >> "${downloads}"\nexit 9\n`,
      );
      chmodSync(join(bin, 'curl'), 0o755);
    }
    const tools = join(dir, 'tools');
    const result = spawnSync('bash', [INSTALL, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        PB_BICEP_VERSION_FILE: pinFile(dir, checksum),
        PB_TOOLS_DIR: tools,
      },
    });
    return Object.assign(result, { tools, downloads });
  }

  function localFile(dir: string, text = BINARY): string {
    const path = join(dir, 'downloaded-bicep');
    writeFileSync(path, text);
    return path;
  }

  it('installs a local file whose SHA-256 is the pinned one, and makes it runnable', () => {
    const dir = tempDir();
    const result = install(dir, sha256(BINARY), ['--from', localFile(dir)]);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const installed = join(result.tools, 'bin', 'bicep');
    expect(readFileSync(installed, 'utf8')).toBe(BINARY);
    expect(statSync(installed).mode & 0o111).not.toBe(0);
    expect(result.stdout).toContain('9.9.9');
    expect(existsSync(result.downloads)).toBe(false);
  });

  it('refuses a file with a wrong checksum, says both checksums and installs nothing', () => {
    const dir = tempDir();
    const wrong = sha256('some other file');
    const result = install(dir, wrong, ['--from', localFile(dir)]);
    expect(result.status).toBe(1);
    expect(lines(result.stderr)).toHaveLength(1);
    expect(result.stderr).toContain('REFUSED');
    expect(result.stderr).toContain(wrong);
    expect(result.stderr).toContain(sha256(BINARY));
    expect(result.stderr).toContain('Nothing was installed');
    expect(existsSync(join(result.tools, 'bin', 'bicep'))).toBe(false);
    expect(existsSync(result.downloads)).toBe(false);
  });

  it('leaves the installed binary as it was when a later file is refused', () => {
    const dir = tempDir();
    const first = install(dir, sha256(BINARY), ['--from', localFile(dir)]);
    expect(first.status).toBe(0);
    const tampered = localFile(dir, `${BINARY}echo "and one line more"\n`);
    const second = install(dir, sha256('the pin moved on'), ['--from', tampered]);
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('REFUSED');
    expect(readFileSync(join(second.tools, 'bin', 'bicep'), 'utf8')).toBe(BINARY);
  });

  it('does nothing, and downloads nothing, when the pinned binary is already installed', () => {
    const dir = tempDir();
    expect(install(dir, sha256(BINARY), ['--from', localFile(dir)]).status).toBe(0);
    const again = install(dir, sha256(BINARY), []);
    expect(again.status).toBe(0);
    expect(again.stdout).toContain('already installed');
    expect(existsSync(again.downloads)).toBe(false);
  });

  it('refuses an argument it does not know, and a local file that is not there', () => {
    const dir = tempDir();
    const unknown = install(dir, sha256(BINARY), ['--force']);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain('--force');
    const missing = install(dir, sha256(BINARY), ['--from', join(dir, 'no-such-file')]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('no-such-file');
    expect(existsSync(join(missing.tools, 'bin', 'bicep'))).toBe(false);
    expect(existsSync(missing.downloads)).toBe(false);
  });
});

describe('pnpm check:infra', () => {
  it('is the root script the session may run, and starts the one check script', () => {
    const scripts = (
      JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      }
    ).scripts;
    expect(scripts['check:infra']).toBe('node infra/scripts/check.mjs');
  });

  /** What each golden file of a copy holds, and what the stand-in writes unless a test says otherwise. */
  const COMMITTED = '{"predictedResources":["committed"]}';
  const REGENERATED = '{"predictedResources":["regenerated"]}';

  /**
   * A copy of the templates in a temporary folder, with a stand-in for the binary that records
   * each command it is given. The copy is what the check script reads (it finds the templates
   * from its own place), so no test writes into the repository. The copy's pin carries the
   * stand-in's own SHA-256, which is the only way the check accepts a binary; `pinned: false`
   * leaves the real pin, as for a binary put in place some other way. Asked for a snapshot, the
   * stand-in writes the text of `STAND_IN_SNAPSHOT` beside the parameter file it was given, as
   * the tool would (`check` gives it the committed text unless a test says otherwise); with an
   * empty text it writes nothing. It also notes the folder it was run in, in `places`.
   */
  function copyWithStandIn(
    options: { mainGolden?: boolean; committed?: string; pinned?: boolean } = {},
  ): {
    root: string;
    log: string;
    places: string;
    binary: string;
    golden: string;
    identityGolden: string;
    committed: string;
  } {
    const root = tempDir();
    cpSync(INFRA, join(root, 'infra'), {
      recursive: true,
      filter: (source) => !['node_modules', 'dist'].includes(basename(source)),
    });
    const log = join(root, 'commands.log');
    const places = join(root, 'places.log');
    const binary = join(root, 'stand-in-bicep');
    const standIn = [
      '#!/usr/bin/env bash',
      'printf \'%s\\n\' "$*" >> "$STAND_IN_LOG"',
      'if [[ "$1" == "--version" ]]; then',
      '  echo "Bicep CLI version ${STAND_IN_VERSION} (stand-in)"; exit 0',
      'fi',
      'if [[ "$1" == "snapshot" ]]; then printf \'%s\\n\' "$PWD" >> "$STAND_IN_PLACES"; fi',
      'if [[ "$1" == "${STAND_IN_FAILS:-}" ]]; then echo "the stand-in fails $1" >&2; exit 1; fi',
      'if [[ "$1" == "snapshot" && "$*" == *"--mode overwrite"* ]]; then',
      '  if [[ -n "${STAND_IN_SNAPSHOT:-}" ]]; then',
      '    printf \'%s\\n\' "$STAND_IN_SNAPSHOT" > "${2%.bicepparam}.snapshot.json"',
      '  fi',
      '  if [[ -n "${STAND_IN_FAILS_AFTER_WRITING:-}" ]]; then',
      '    echo "the stand-in fails after writing" >&2; exit 1',
      '  fi',
      'fi',
      'exit 0',
      '',
    ].join('\n');
    writeFileSync(binary, standIn);
    chmodSync(binary, 0o755);
    if (options.pinned !== false) {
      const assets = Object.fromEntries(
        PLATFORMS.map((platform) => [
          platform,
          { name: `bicep-${platform}`, sha256: sha256(standIn) },
        ]),
      );
      writeFileSync(
        join(root, 'infra', 'bicep.version.json'),
        JSON.stringify({ version: pin.version, source: pin.source, assets }),
      );
    }
    const parameters = join(root, 'infra', 'parameters');
    const golden = join(parameters, 'example.main.snapshot.json');
    const identityGolden = join(parameters, 'example.identity.snapshot.json');
    const committed = options.committed ?? COMMITTED;
    writeFileSync(identityGolden, `${committed}\n`);
    if (options.mainGolden === false) rmSync(golden, { force: true });
    else writeFileSync(golden, `${committed}\n`);
    return { root, log, places, binary, golden, identityGolden, committed };
  }

  function check(
    copy: { root: string; log: string; places: string; binary: string; committed: string },
    args: string[] = [],
    env: Record<string, string> = {},
  ): SpawnSyncReturns<string> {
    return spawnSync(
      'node',
      [join(copy.root, 'infra', 'scripts', 'check.mjs'), '--binary-steps', ...args],
      {
        encoding: 'utf8',
        cwd: copy.root,
        env: {
          ...process.env,
          PB_BICEP_BIN: copy.binary,
          STAND_IN_LOG: copy.log,
          STAND_IN_PLACES: copy.places,
          STAND_IN_VERSION: pin.version,
          STAND_IN_SNAPSHOT: copy.committed,
          ...env,
        },
      },
    );
  }

  const SNAPSHOT_CONTEXT = `--subscription-id ${NIL} --location example-region`;
  const EVERY_STEP = [
    '--version',
    'restore infra/identity/main.bicep',
    'build infra/main.bicep --stdout',
    'build infra/identity/main.bicep --stdout',
    'lint infra/identity/main.bicep',
    'lint infra/main.bicep',
    'lint infra/modules/monitoring.bicep',
    'lint infra/parameters/example.values.bicep',
    'build-params infra/parameters/example.identity.bicepparam --stdout',
    'build-params infra/parameters/example.main.bicepparam --stdout',
    `snapshot infra/parameters/example.main.bicepparam --mode overwrite ${SNAPSHOT_CONTEXT}`,
    'snapshot infra/parameters/example.identity.bicepparam --mode overwrite',
  ];

  it('without the binary, fails with one plain line that names the script to run', () => {
    const copy = copyWithStandIn();
    const result = check(copy, [], { PB_BICEP_BIN: join(copy.root, 'no-such-binary') });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(lines(result.stderr)).toHaveLength(1);
    expect(result.stderr).toContain('scripts/install-bicep.sh');
    expect(result.stderr).toContain('no-such-binary');
    expect(existsSync(copy.log)).toBe(false);
  });

  it('with the binary, restores, builds, lints, builds the parameters and compares, in order', () => {
    const copy = copyWithStandIn();
    const result = check(copy);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(lines(readFileSync(copy.log, 'utf8'))).toEqual(EVERY_STEP);
    expect(result.stdout).toContain(`${EVERY_STEP.length - 1} of ${EVERY_STEP.length - 1} steps`);
  });

  it('fails when one step fails, names it, shows what the tool said and still runs the rest', () => {
    const copy = copyWithStandIn();
    const result = check(copy, [], { STAND_IN_FAILS: 'lint' });
    expect(result.status).toBe(1);
    expect(lines(readFileSync(copy.log, 'utf8'))).toEqual(EVERY_STEP);
    expect(result.stdout).toContain('FAIL  lint infra/main.bicep');
    expect(result.stdout).toContain('the stand-in fails lint');
    expect(result.stdout).toContain('ok    build infra/main.bicep');
    expect(result.stderr).toContain('4 of 11 steps failed');
  });

  it('refuses a binary of another version before it is given any work', () => {
    const copy = copyWithStandIn();
    const result = check(copy, [], { STAND_IN_VERSION: '0.1.0' });
    expect(result.status).toBe(1);
    expect(lines(result.stderr)).toHaveLength(1);
    expect(result.stderr).toContain('0.1.0');
    expect(result.stderr).toContain(pin.version);
    expect(result.stderr).toContain('scripts/install-bicep.sh');
    expect(lines(readFileSync(copy.log, 'utf8'))).toEqual(['--version']);
  });

  it('refuses a binary whose SHA-256 is not the pinned one, and never runs it', () => {
    // A binary put in place some other way than by the install script: the version it would
    // report is the pinned one, and the check does not take its word for it.
    const copy = copyWithStandIn({ pinned: false });
    const result = check(copy);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(lines(result.stderr)).toHaveLength(1);
    expect(result.stderr).toContain('SHA-256');
    expect(result.stderr).toContain(sha256(readFileSync(copy.binary, 'utf8')));
    expect(result.stderr).toContain('scripts/install-bicep.sh');
    expect(existsSync(copy.log)).toBe(false);
    // The same for the request to show the snapshots, which would write over the golden files.
    const shown = check(copy, ['--show-snapshot']);
    expect(shown.status).toBe(1);
    expect(shown.stderr).toContain('SHA-256');
    expect(existsSync(copy.log)).toBe(false);
  });

  it('fails when the golden file is not there, and never asks the tool to make one', () => {
    const copy = copyWithStandIn({ mainGolden: false });
    const result = check(copy);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('FAIL  snapshot infra/parameters/example.main.bicepparam');
    expect(result.stdout).toContain('infra/parameters/example.main.snapshot.json');
    expect(result.stderr).toContain('1 of 11 steps failed');
    const asked = lines(readFileSync(copy.log, 'utf8'));
    expect(asked.filter((line) => line.startsWith('snapshot '))).toEqual([
      'snapshot infra/parameters/example.identity.bicepparam --mode overwrite',
    ]);
    expect(existsSync(copy.golden)).toBe(false);
  });

  /**
   * The comparison is the check's own. The tool's mode for it stops with an unhandled exception on
   * a snapshot that holds an extension's resource (decision 0028, "As built"), so the tool is asked
   * only to write the snapshot, in a scratch copy, and the golden file is only read.
   */
  it("never asks the tool to compare: the tool's own mode for it is not used", () => {
    const copy = copyWithStandIn();
    expect(check(copy).status).toBe(0);
    expect(readFileSync(copy.log, 'utf8')).not.toContain('validate');
    const script = readFileSync(join(INFRA, 'scripts', 'check.mjs'), 'utf8');
    expect(script).not.toMatch(/'--mode',\s*'validate'/);
  });

  it('passes when the snapshot holds what the golden file holds, however each is laid out', () => {
    const committed = '{\n  "predictedResources": ["committed"],\n  "outputs": {"b": 2, "a": 1}\n}';
    const copy = copyWithStandIn({ committed });
    const result = check(copy, [], {
      STAND_IN_SNAPSHOT: '{"outputs":{"a":1,"b":2},"predictedResources":["committed"]}',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(readFileSync(copy.golden, 'utf8')).toBe(`${committed}\n`);
    expect(readFileSync(copy.identityGolden, 'utf8')).toBe(`${committed}\n`);
  });

  it('fails when a snapshot is no longer what its golden file holds, and shows what changed', () => {
    const committed = JSON.stringify(
      {
        predictedResources: [
          { type: 'Example/first', name: 'one', properties: { days: 30 } },
          { type: 'Example/second', name: 'two' },
        ],
        diagnostics: [],
      },
      null,
      2,
    );
    const now = committed.replace('"days": 30', '"days": 31');
    const copy = copyWithStandIn({ committed });
    const result = check(copy, [], { STAND_IN_SNAPSHOT: now });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('FAIL  snapshot infra/parameters/example.main.bicepparam');
    expect(result.stdout).toContain('FAIL  snapshot infra/parameters/example.identity.bicepparam');
    expect(result.stderr).toContain('2 of 11 steps failed');
    const shown = lines(result.stdout).map((line) => line.trim().replace(/\s+/g, ' '));
    expect(shown).toContain('- "days": 30');
    expect(shown).toContain('+ "days": 31');
    // The lines beside the change are shown; the far ones are not.
    expect(shown).toContain('"name": "one",');
    expect(shown).not.toContain('"name": "two",');
    expect(result.stdout).toContain('--show-snapshot');
    expect(lines(readFileSync(copy.log, 'utf8'))).toEqual(EVERY_STEP);
  });

  it('leaves each golden file byte for byte as it was, whatever the tool wrote or did', () => {
    const committed = '{ "predictedResources": ["committed"] }';
    for (const env of [
      { STAND_IN_SNAPSHOT: REGENERATED },
      { STAND_IN_SNAPSHOT: 'this is not JSON' },
      { STAND_IN_SNAPSHOT: REGENERATED, STAND_IN_FAILS_AFTER_WRITING: 'yes' },
      { STAND_IN_FAILS: 'snapshot' },
    ]) {
      const copy = copyWithStandIn({ committed });
      const result = check(copy, [], env);
      expect(result.status, JSON.stringify(env)).toBe(1);
      expect(result.stderr, JSON.stringify(env)).toContain('2 of 11 steps failed');
      expect(readFileSync(copy.golden, 'utf8'), JSON.stringify(env)).toBe(`${committed}\n`);
      expect(readFileSync(copy.identityGolden, 'utf8'), JSON.stringify(env)).toBe(`${committed}\n`);
    }
  });

  it('makes each snapshot in a scratch copy of the templates, and never touches a golden file', () => {
    // The tool writes its snapshot beside the parameter file and names no other place. Were it
    // run in the tree, a check stopped half way would leave the tool's text where the golden file
    // was. So it is run in a copy, which is thrown away, and the tree is only ever read.
    const copy = copyWithStandIn();
    const before = [copy.golden, copy.identityGolden].map((path) => statSync(path).mtimeMs);
    const result = check(copy, [], { STAND_IN_SNAPSHOT: REGENERATED });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('2 of 11 steps failed');
    const where = lines(readFileSync(copy.places, 'utf8'));
    expect(where).toHaveLength(2);
    for (const place of where) {
      expect(place).not.toBe(copy.root);
      expect(existsSync(place), place).toBe(false);
    }
    expect([copy.golden, copy.identityGolden].map((path) => statSync(path).mtimeMs)).toEqual(
      before,
    );
    expect(readFileSync(copy.golden, 'utf8')).toBe(`${copy.committed}\n`);
  });

  it('fails when the tool exits well and has made no snapshot: the golden file is not read in its place', () => {
    const copy = copyWithStandIn();
    const result = check(copy, [], { STAND_IN_SNAPSHOT: '' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('2 of 11 steps failed');
    expect(result.stdout).toContain(
      'The tool made no snapshot of infra/parameters/example.main.bicepparam.',
    );
  });

  it('says what the tool said when the tool fails, and which file is not JSON when one is not', () => {
    const failing = check(copyWithStandIn(), [], {
      STAND_IN_SNAPSHOT: REGENERATED,
      STAND_IN_FAILS_AFTER_WRITING: 'yes',
    });
    expect(failing.stdout).toContain('the stand-in fails after writing');
    const garbled = check(copyWithStandIn(), [], { STAND_IN_SNAPSHOT: 'this is not JSON' });
    expect(garbled.stdout).toContain('is not JSON');
    expect(garbled.stdout).toContain('infra/parameters/example.identity.bicepparam');
    const badGolden = check(copyWithStandIn({ committed: 'not JSON either' }));
    expect(badGolden.status).toBe(1);
    expect(badGolden.stdout).toContain('infra/parameters/example.main.snapshot.json is not JSON');
  });

  it('on request, writes what each snapshot would be and prints it between two marked lines', () => {
    const copy = copyWithStandIn();
    const result = check(copy, ['--show-snapshot'], { STAND_IN_SNAPSHOT: REGENERATED });
    expect(result.status).toBe(0);
    expect(lines(readFileSync(copy.log, 'utf8'))).toEqual([
      '--version',
      `snapshot infra/parameters/example.main.bicepparam --mode overwrite ${SNAPSHOT_CONTEXT}`,
      'snapshot infra/parameters/example.identity.bicepparam --mode overwrite',
    ]);
    expect(lines(result.stdout)).toEqual([
      '==== snapshot begins: infra/parameters/example.main.snapshot.json ====',
      '{"predictedResources":["regenerated"]}',
      '==== snapshot ends: infra/parameters/example.main.snapshot.json ====',
      '==== snapshot begins: infra/parameters/example.identity.snapshot.json ====',
      '{"predictedResources":["regenerated"]}',
      '==== snapshot ends: infra/parameters/example.identity.snapshot.json ====',
    ]);
  });
});
