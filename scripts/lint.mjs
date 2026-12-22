#!/usr/bin/env node
/*
 * `pnpm lint`: ESLint over the whole repository in parts (scripts/lint-parts.mjs says why), then
 * Prettier. Every part is read even when one before it failed, so that one run names everything
 * there is to put right; what a part says is printed when it is done, under its name.
 */
import { spawn } from 'node:child_process';
import { totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LINT_PARTS, PART_MEMORY_MB, partsAtOnce } from './lint-parts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Runs a program of the repository and answers its exit code; what it says comes in one piece. */
const run = (name, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, ...(process.stdout.isTTY ? { FORCE_COLOR: '1' } : {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const said = [];
    child.stdout.on('data', (chunk) => said.push(chunk));
    child.stderr.on('data', (chunk) => said.push(chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      const ended = signal === null ? `exit ${code}` : `stopped by ${signal}`;
      process.stdout.write(`${name}: ${code === 0 ? 'nothing to put right' : ended}\n`);
      process.stdout.write(Buffer.concat(said));
      resolve(code ?? 1);
    });
  });

const waiting = [...LINT_PARTS];
const codes = [];
const work = async () => {
  for (let part = waiting.shift(); part !== undefined; part = waiting.shift())
    codes.push(
      await run(`ESLint, ${part.name}`, [
        `--max-old-space-size=${PART_MEMORY_MB}`,
        'node_modules/eslint/bin/eslint.js',
        ...part.args,
      ]),
    );
};
await Promise.all(Array.from({ length: partsAtOnce(totalmem()) }, work));
codes.push(await run('Prettier', ['node_modules/prettier/bin/prettier.cjs', '--check', '.']));
process.exitCode = codes.some((code) => code !== 0) ? 1 : 0;
