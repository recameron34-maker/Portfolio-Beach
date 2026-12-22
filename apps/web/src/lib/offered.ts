import { privateMode } from '../app/env.js';

/**
 * What no list offers in the private portal: its team makes no direct loans (CLAUDE.md section 4,
 * 2026-12-09). The words stay on the lists, for a record or a file that has one.
 */
const NOT_OFFERED: ReadonlySet<string> = new Set([
  'deal_type.private_credit',
  'valuation_method.par_plus_accrued',
]);

/** The terms to choose from. What is chosen already is always among them. */
export const offered = <T extends { code: string }>(terms: readonly T[], chosen = ''): T[] =>
  terms.filter(({ code }) => !privateMode || code === chosen || !NOT_OFFERED.has(code));
