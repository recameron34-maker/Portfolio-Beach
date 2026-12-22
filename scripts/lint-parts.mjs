/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript run by node with no build; the shapes are written as JSDoc */
/*
 * The parts `pnpm lint` reads the repository in (scripts/lint.mjs), each in a process of its own.
 *
 * The typed rules of ESLint keep the program of every project they have read until the process ends,
 * so one process over the whole repository needs more memory with every package that is added: it
 * went past the 4 GB it is given and the check on GitHub was killed (issue 92). The two large apps
 * and the packages are a part each, and the last part is everything that is in none of them, so
 * that a folder nobody named here is still read.
 */

/** What is large enough to be read on its own. */
const ALONE = ['apps/web', 'apps/api', 'packages'];

/** What ESLint is called with for each part. */
export const LINT_PARTS = [
  ...ALONE.map((folder) => ({ name: folder, args: [folder] })),
  {
    name: 'everything else',
    args: ['.', ...ALONE.flatMap((folder) => ['--ignore-pattern', `${folder}/**`])],
  },
];

/** The memory one process may use, in MB. */
export const PART_MEMORY_MB = 4096;

/**
 * How many parts are read at once: two where the machine has the memory for two and something
 * beside them, else one after the other. The runner of a private repository has 8 GB, that of a
 * public one 16.
 *
 * @param {number} memoryBytes what the machine has
 * @returns {number}
 */
export const partsAtOnce = (memoryBytes) =>
  memoryBytes >= 3 * PART_MEMORY_MB * 1024 * 1024 ? 2 : 1;
