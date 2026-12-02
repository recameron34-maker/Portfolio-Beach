#!/usr/bin/env node
/**
 * `pnpm check:infra` (decision 0028, D14): everything that can be proven about the templates
 * without an Azure account.
 *
 * In order:
 *   1. the structural tests (`vitest run --project infra`), which need no binary;
 *   2. then, with the pinned Bicep binary: restore the Microsoft Graph extension, build both
 *      templates, lint every Bicep file, build both example parameter files, and compare each
 *      template with its golden snapshot.
 *
 * Without the binary it fails with one plain line that names the script to run. It never passes by
 * skipping. Every step with the binary runs even when an earlier one failed, so one run names every
 * failure.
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
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const INFRA = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(INFRA, '..');
const INSTALL_SCRIPT = 'scripts/install-bicep.sh';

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

function bicep(commandArgs) {
  return spawnSync(binary, commandArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Every file under infra/ with the given ending, sorted, leaving out packages and build output. */
function filesEnding(ending, directory = INFRA) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist')
        found.push(...filesEnding(ending, join(directory, entry.name)));
    } else if (entry.name.endsWith(ending)) {
      found.push(fromRoot(join(directory, entry.name)));
    }
  }
  return found.sort();
}

const snapshotFileOf = (parameterFile) => parameterFile.replace(/\.bicepparam$/, '.snapshot.json');

/** True when the binary is there and is the pinned version; otherwise says why, in one line. */
function binaryIsThePinnedOne() {
  if (!existsSync(binary)) {
    fail(
      `check:infra: there is no Bicep binary at ${binary}. Run ${INSTALL_SCRIPT} (the CI job and the environment's own setup do); until then the templates are not built, linted or compared here.`,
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
        // (warnings and errors, on standard error) is worth showing. Lint and snapshot say what
        // they found on standard output.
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
      command(`snapshot ${file}`, ['snapshot', file, '--mode', 'validate', ...context]);
    } else {
      // The tool is never asked to make a golden file here: a baseline is read and committed by a
      // person (--show-snapshot prints it), never written by a check.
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
