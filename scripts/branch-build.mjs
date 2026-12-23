#!/usr/bin/env node
/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript run by node with no build; the shapes are written as JSDoc */
/*
 * Ends the host's build of a branch that is not published, before anything is installed
 * (decision 0015, amendment of 2026-12-23). The host builds every branch that is pushed, but only
 * main is published, and all builds count against one allowance of minutes a month. On 2026-12-23
 * the branches had used it up, and the host no longer built main either.
 *
 * pnpm asks here before it installs, and `pnpm build` asks again. On every other machine this
 * says nothing and stops nothing.
 */
import { pathToFileURL } from 'node:url';

const PUBLISHED = 'main';

/**
 * Why a build ends here, or undefined when it goes on. The two variables are the host's own
 * (Workers Builds, "Default variables", read 2026-12-23). Without a branch name the build goes on:
 * a build too many costs minutes, main not built costs the release.
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {string | undefined}
 */
export const whyNotBuilt = (env) => {
  if (env.WORKERS_CI !== '1') return undefined;
  const branch = (env.WORKERS_CI_BRANCH ?? '').trim().replace(/^refs\/heads\//, '');
  if (branch === '' || branch === PUBLISHED) return undefined;
  return `${branch} is not built here: only ${PUBLISHED} is published, and a build of any other branch uses up its minutes. GitHub runs the checks of a branch.`;
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const why = whyNotBuilt(process.env);
  if (why !== undefined) {
    process.stdout.write(`${why}\n`);
    process.exitCode = 1;
  }
}
