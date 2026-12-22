/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript run by node with no build; the shapes are written as JSDoc */
/**
 * What pip-audit found in the Python worker's lock file, against the exceptions below (decision
 * 0016): a known vulnerability is updated, or, while no fixed version exists, listed here with
 * its reason. An exception ends by itself on the day its advisory names a fixed version: from
 * then on the check fails until the package is updated.
 */

/**
 * @typedef {{ package: string, advisory: string, reason: string }} Exception
 * @typedef {{ packages: number, failing: string[], excepted: string[], unused: string[] }} Verdict
 */

/** @type {readonly Exception[]} */
export const EXCEPTIONS = [
  {
    // Listed 2026-12-22, when 13.0.0 was the newest release; the fix is announced for 13.1.0.
    package: 'pillow',
    advisory: 'GHSA-rr9w-vmjp-9cg9',
    reason:
      'an integer division in ImageMath can crash the program. Pillow is here only through python-pptx, which the tests use to read a made-up deck back; nothing calls ImageMath and no image from outside is opened.',
  },
];

/** @param {{ id: string, aliases?: string[] }} vulnerability */
const namesOf = (vulnerability) => [vulnerability.id, ...(vulnerability.aliases ?? [])];

/**
 * @param {unknown} report What `pip-audit --format json` wrote.
 * @param {readonly Exception[]} exceptions
 * @returns {Verdict}
 */
export function auditVerdict(report, exceptions) {
  const dependencies = report?.dependencies;
  if (!Array.isArray(dependencies) || dependencies.length === 0)
    throw new Error('pip-audit gave no list of packages');
  const failing = [];
  const excepted = [];
  const matched = new Set();
  for (const dependency of dependencies) {
    if (dependency.skip_reason !== undefined) {
      failing.push(`${dependency.name}: not checked, ${dependency.skip_reason}`);
      continue;
    }
    for (const vulnerability of dependency.vulns) {
      const names = namesOf(vulnerability);
      const exception = exceptions.find(
        (e) => e.package === dependency.name && names.includes(e.advisory),
      );
      if (exception !== undefined) matched.add(exception);
      const [id, ...aliases] = names;
      const also = aliases.length === 0 ? '' : ` (${aliases.join(', ')})`;
      const what = `${dependency.name} ${dependency.version}: ${id}${also}`;
      const fixes = vulnerability.fix_versions ?? [];
      if (fixes.length > 0)
        failing.push(
          `${what}, fixed in ${fixes.join(' or ')}${exception === undefined ? '' : ': update it and remove its exception'}`,
        );
      else if (exception === undefined) failing.push(`${what}, no fixed version yet`);
      else excepted.push(`${what}, no fixed version yet: ${exception.reason}`);
    }
  }
  return {
    packages: dependencies.length,
    failing,
    excepted,
    unused: exceptions.filter((e) => !matched.has(e)).map((e) => `${e.package}: ${e.advisory}`),
  };
}
