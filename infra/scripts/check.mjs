#!/usr/bin/env node
/**
 * `pnpm check:infra` (decision 0028, D14): everything that can be proven about the templates
 * without an Azure account.
 *
 * In order:
 *   1. the structural tests (`vitest run --project infra`), which need no binary;
 *   2. then, with the pinned Bicep binary: restore the Microsoft Graph extension, build both
 *      templates, lint every Bicep file, build both example parameter files, and compare each
 *      template with its golden snapshot. The tool makes the snapshot in a scratch copy of the
 *      templates and this script compares it (`compareWithGolden` says why), so a check only ever
 *      reads the golden files.
 *
 * Without the binary it fails with one plain line that names the script to run, and the same when
 * the file there is not the pinned one: its SHA-256 is compared with the pin before it is run, so a
 * binary put in place some other way is never started. It never passes by skipping. Every step with
 * the binary runs even when an earlier one failed, so one run names every failure.
 *
 * Arguments:
 *   --binary-steps    only part 2. The structural tests run this script themselves, against a
 *                     stand-in for the binary, and must not start themselves again.
 *   --show-snapshot   write what the snapshot would be now over the golden file in this working
 *                     tree and print it, so that a person can read the difference and commit it.
 *                     Nothing here commits it. CI runs this only after a failure, in a checkout it
 *                     throws away.
 *
 * Nothing in this file signs in to anything or deploys anything.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const INFRA = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(INFRA, '..');
const INSTALL_SCRIPT = 'scripts/install-bicep.sh';
/** Folders under infra/ that hold no template: packages and build output. */
const NOT_TEMPLATES = ['node_modules', 'dist'];
/** The pinned platforms, as infra/bicep.version.json and the install script name them. */
const SYSTEMS = new Map([
  ['linux', 'linux'],
  ['darwin', 'osx'],
]);
const PROCESSORS = ['x64', 'arm64'];

/** The two templates, each built on its own. */
const TEMPLATES = ['main.bicep', 'identity/main.bicep'];
/** The template that declares an extension, restored before anything is built. */
const EXTENSION_TEMPLATE = 'identity/main.bicep';
/**
 * The parameter files that have a golden snapshot beside them, each with what the snapshot is told
 * about where the template would be deployed. No subscription exists here, so for the main
 * template the subscription is the nil identifier (identity/known-ids.json) and the region is the
 * placeholder of the example values. Neither names anything real. The identity template reads
 * nothing about where it is deployed, so it is told nothing.
 */
const SNAPSHOTS = [
  {
    parameters: 'parameters/example.main.bicepparam',
    context: [
      '--subscription-id',
      '00000000-0000-0000-0000-000000000000',
      '--location',
      'example-region',
    ],
  },
  { parameters: 'parameters/example.identity.bicepparam', context: [] },
];

const args = process.argv.slice(2);
const KNOWN_ARGUMENTS = ['--binary-steps', '--show-snapshot'];
const unknown = args.find((argument) => !KNOWN_ARGUMENTS.includes(argument));
const binaryStepsOnly = args.includes('--binary-steps');
const showSnapshot = args.includes('--show-snapshot');

const pin = JSON.parse(readFileSync(join(INFRA, 'bicep.version.json'), 'utf8'));
const binary = process.env.PB_BICEP_BIN ?? join(ROOT, '.tools', 'bin', 'bicep');

const say = (line) => process.stdout.write(`${line}\n`);
const fail = (line) => process.stderr.write(`${line}\n`);
/** A path as the commands and the messages give it: from the repository root, forward slashes. */
const fromRoot = (path) => relative(ROOT, path).split('\\').join('/');
const inInfra = (path) => fromRoot(join(INFRA, path));

function bicep(commandArgs, cwd = ROOT) {
  return spawnSync(binary, commandArgs, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Every file under infra/ with the given ending, sorted, leaving out packages and build output. */
function filesEnding(ending, directory = INFRA) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!NOT_TEMPLATES.includes(entry.name))
        found.push(...filesEnding(ending, join(directory, entry.name)));
    } else if (entry.name.endsWith(ending)) {
      found.push(fromRoot(join(directory, entry.name)));
    }
  }
  return found.sort();
}

const snapshotFileOf = (parameterFile) => parameterFile.replace(/\.bicepparam$/, '.snapshot.json');

/**
 * True when the binary is there and is the pinned one; otherwise says why, in one line.
 *
 * The install script refuses a download whose SHA-256 is not the pinned one, and that proves
 * nothing about a file that reached this place some other way (PB_BICEP_BIN names any file). So the
 * file's own SHA-256 is compared with the pin for this platform here, before the file is run at
 * all. The version it reports is asked for afterwards, which catches a pin whose version and
 * checksums were not moved together.
 */
function binaryIsThePinnedOne() {
  if (!existsSync(binary)) {
    fail(
      `check:infra: there is no Bicep binary at ${binary}. Run ${INSTALL_SCRIPT} (the CI job and the environment's own setup do); until then the templates are not built, linted or compared here.`,
    );
    return false;
  }
  const system = SYSTEMS.get(process.platform);
  const platform =
    system !== undefined && PROCESSORS.includes(process.arch) ? `${system}-${process.arch}` : null;
  const pinned = platform === null ? undefined : pin.assets?.[platform]?.sha256;
  if (typeof pinned !== 'string') {
    fail(
      `check:infra: infra/bicep.version.json pins no Bicep binary for ${process.platform} ${process.arch}, so the one at ${binary} cannot be checked and is not run.`,
    );
    return false;
  }
  let sum;
  try {
    sum = createHash('sha256').update(readFileSync(binary)).digest('hex');
  } catch {
    fail(`check:infra: the Bicep binary at ${binary} could not be read. Run ${INSTALL_SCRIPT}.`);
    return false;
  }
  if (sum !== pinned) {
    fail(
      `check:infra: the file at ${binary} has the SHA-256 ${sum} and the pin in infra/bicep.version.json for ${platform} is ${pinned}, so it is not run. Run ${INSTALL_SCRIPT}, which installs the pinned binary.`,
    );
    return false;
  }
  const version = bicep(['--version']);
  const found = /Bicep CLI version (\d+\.\d+\.\d+)/.exec(version.stdout ?? '')?.[1];
  if (version.status !== 0 || found !== pin.version) {
    fail(
      `check:infra: the Bicep binary at ${binary} is version ${found ?? 'unknown'} and the pin in infra/bicep.version.json is ${pin.version}. Run ${INSTALL_SCRIPT}.`,
    );
    return false;
  }
  return true;
}

/** A value with the keys of every object in order, so that two files are compared by what they hold. */
function keysInOrder(value) {
  if (Array.isArray(value)) return value.map(keysInOrder);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, keysInOrder(value[key])]),
    );
  return value;
}
const laidOut = (text) => JSON.stringify(keysInOrder(JSON.parse(text)), null, 2);

/** Unchanged lines shown on each side of a changed one. */
const LINES_AROUND = 2;
/** Beyond this many differing lines on either side, the difference is counted and not listed. */
const MOST_LINES_COMPARED = 2000;

/**
 * The lines that differ between two texts, as a reader of a failed check wants them: a line only
 * in the first is marked "-", a line only in the second "+", and the unchanged lines beside a
 * change are kept so that a changed value can be placed.
 */
function difference(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const left = a.slice(start, endA);
  const right = b.slice(start, endB);
  if (left.length > MOST_LINES_COMPARED || right.length > MOST_LINES_COMPARED)
    return [
      `(From line ${start + 1}, ${left.length} lines of the golden file and ${right.length} of the snapshot differ: too many to list.)`,
    ];

  // The longest run of lines the two middles share, in order; what is outside it is the change.
  const shared = Array.from({ length: left.length + 1 }, () => new Array(right.length + 1).fill(0));
  for (let i = left.length - 1; i >= 0; i -= 1)
    for (let j = right.length - 1; j >= 0; j -= 1)
      shared[i][j] =
        left[i] === right[j]
          ? shared[i + 1][j + 1] + 1
          : Math.max(shared[i + 1][j], shared[i][j + 1]);
  const marked = a.slice(0, start).map((line) => ({ mark: ' ', line }));
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) {
      marked.push({ mark: ' ', line: left[i] });
      i += 1;
      j += 1;
    } else if (j === right.length || (i < left.length && shared[i + 1][j] >= shared[i][j + 1])) {
      marked.push({ mark: '-', line: left[i] });
      i += 1;
    } else {
      marked.push({ mark: '+', line: right[j] });
      j += 1;
    }
  }
  marked.push(...a.slice(endA).map((line) => ({ mark: ' ', line })));

  const shown = [];
  let lastShown = -1;
  marked.forEach(({ mark, line }, index) => {
    const nearAChange = marked
      .slice(Math.max(0, index - LINES_AROUND), index + LINES_AROUND + 1)
      .some((other) => other.mark !== ' ');
    if (!nearAChange) return;
    if (lastShown !== -1 && index > lastShown + 1) shown.push('  ...');
    shown.push(`${mark} ${line}`);
    lastShown = index;
  });
  return shown;
}

/**
 * Compares one template with its golden snapshot.
 *
 * The tool has a mode for this (`--mode validate`), and it is not used. On the pinned version that
 * mode stops with an unhandled exception when a snapshot holds an extension's resource, which is
 * what the identity template's application is, before it has compared anything (decision 0028,
 * "As built"). So the tool is asked only for what it does on both templates, which is to write the
 * snapshot, and the comparison is made here. The tool writes its snapshot beside the parameter
 * file, where the golden file is, and names no other place to write. So it is run in a scratch copy
 * of the templates (`snapshotInACopy`) and the golden file in this tree is only read: a check never
 * changes a baseline, not even one that is stopped half way. The two are equal when they hold the
 * same JSON, however each is laid out.
 */
function compareWithGolden(file, golden, context) {
  const committed = readFileSync(join(ROOT, golden));
  const { result, made } = snapshotInACopy(file, golden, context);
  if (made === null) {
    const said = `${result.stdout ?? ''}${result.stderr ?? ''}`.trimEnd();
    return { ok: false, output: said === '' ? `The tool made no snapshot of ${file}.` : said };
  }
  let before;
  let after;
  try {
    before = laidOut(committed.toString('utf8'));
  } catch {
    return { ok: false, output: `The golden file ${golden} is not JSON.` };
  }
  try {
    after = laidOut(made);
  } catch {
    return { ok: false, output: `What the tool wrote as the snapshot of ${file} is not JSON.` };
  }
  // Warnings are on standard error; on standard output the tool only says that it wrote the file.
  if (before === after) return { ok: true, output: (result.stderr ?? '').trimEnd() };
  return {
    ok: false,
    output: [
      `The snapshot of ${file} is no longer what ${golden} holds. A line marked - is in the golden file only and a line marked + is in the snapshot now (both laid out with their keys in order).`,
      ...difference(before, after),
      `If the change is meant: where the binary is, run "node infra/scripts/check.mjs --binary-steps --show-snapshot", read what it prints and commit it.`,
    ].join('\n'),
  };
}

/**
 * What the tool writes as the snapshot of one parameter file, made in a copy of infra/ under the
 * temporary folder and read back before the copy is thrown away. The copy sits at the same path
 * below its root as infra/ does below the repository's, and the tool is run from that root, so the
 * command is the one a person would type here. The copy of the golden file is removed first: what
 * is read back is what the tool wrote on this run, or nothing. The extension the identity template
 * uses was restored by the first step into the tool's own cache, which is outside any tree.
 */
function snapshotInACopy(file, golden, context) {
  const scratch = mkdtempSync(join(tmpdir(), 'pb-infra-check-'));
  try {
    cpSync(INFRA, join(scratch, fromRoot(INFRA)), {
      recursive: true,
      filter: (source) => !NOT_TEMPLATES.includes(basename(source)),
    });
    const written = join(scratch, golden);
    rmSync(written, { force: true });
    const result = bicep(['snapshot', file, '--mode', 'overwrite', ...context], scratch);
    const made = result.status === 0 && existsSync(written) ? readFileSync(written, 'utf8') : null;
    return { result, made };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function showSnapshots() {
  let ok = true;
  for (const { parameters, context } of SNAPSHOTS) {
    const file = inInfra(parameters);
    const result = bicep(['snapshot', file, '--mode', 'overwrite', ...context]);
    const golden = snapshotFileOf(file);
    if (result.status !== 0 || !existsSync(join(ROOT, golden))) {
      ok = false;
      fail(`check:infra: the snapshot of ${file} could not be made.`);
      fail(`${result.stdout ?? ''}${result.stderr ?? ''}`.trimEnd());
      continue;
    }
    say(`==== snapshot begins: ${golden} ====`);
    say(readFileSync(join(ROOT, golden), 'utf8').trimEnd());
    say(`==== snapshot ends: ${golden} ====`);
  }
  return ok;
}

function binarySteps() {
  /** @type {{ name: string, run: () => { ok: boolean, output: string } }[]} */
  const steps = [];
  const command = (name, commandArgs) =>
    steps.push({
      name,
      run: () => {
        const result = bicep(commandArgs);
        // A build prints the template itself on standard output; only what the tool says about it
        // (warnings and errors, on standard error) is worth showing. Lint says what it found on
        // standard output.
        const printsTheTemplate = commandArgs.includes('--stdout');
        const output = `${printsTheTemplate ? '' : (result.stdout ?? '')}${result.stderr ?? ''}`;
        return { ok: result.status === 0, output: output.trimEnd() };
      },
    });

  const extensionTemplate = inInfra(EXTENSION_TEMPLATE);
  command(`restore ${extensionTemplate}`, ['restore', extensionTemplate]);
  for (const template of TEMPLATES.map(inInfra))
    command(`build ${template}`, ['build', template, '--stdout']);
  for (const file of filesEnding('.bicep')) command(`lint ${file}`, ['lint', file]);
  for (const file of filesEnding('.bicepparam'))
    command(`build-params ${file}`, ['build-params', file, '--stdout']);
  for (const { parameters, context } of SNAPSHOTS) {
    const file = inInfra(parameters);
    const golden = snapshotFileOf(file);
    if (existsSync(join(ROOT, golden))) {
      steps.push({
        name: `snapshot ${file}`,
        run: () => compareWithGolden(file, golden, context),
      });
    } else {
      // Where there is no golden file the tool is not asked for a snapshot at all: a baseline is
      // read and committed by a person (--show-snapshot prints it), never written by a check.
      steps.push({
        name: `snapshot ${file}`,
        run: () => ({
          ok: false,
          output: `There is no golden file at ${golden}. Where the binary is, run "node infra/scripts/check.mjs --binary-steps --show-snapshot", read what it prints and commit it.`,
        }),
      });
    }
  }

  say(`check:infra: Bicep ${pin.version} at ${binary}`);
  const failed = [];
  for (const step of steps) {
    const { ok, output } = step.run();
    say(`  ${ok ? 'ok   ' : 'FAIL '} ${step.name}`);
    if (output !== '') for (const line of output.split('\n')) say(`        ${line}`);
    if (!ok) failed.push(step.name);
  }
  if (failed.length > 0) {
    fail(`check:infra: ${failed.length} of ${steps.length} steps failed: ${failed.join('; ')}`);
    return false;
  }
  say(`check:infra: ${steps.length} of ${steps.length} steps passed.`);
  return true;
}

function structuralTests() {
  const result = spawnSync('pnpm', ['exec', 'vitest', 'run', '--project', 'infra'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) fail('check:infra: the structural tests failed.');
  return result.status === 0;
}

function main() {
  if (unknown !== undefined) {
    fail(`check:infra: unknown argument ${unknown}. Known: ${KNOWN_ARGUMENTS.join(', ')}.`);
    return 2;
  }
  if (showSnapshot) return binaryIsThePinnedOne() && showSnapshots() ? 0 : 1;
  const structural = binaryStepsOnly || structuralTests();
  const built = binaryIsThePinnedOne() && binarySteps();
  return structural && built ? 0 : 1;
}

process.exitCode = main();
