import { dealStageCode, dealStageMachine, isDealEntryStage } from '@pb/workflows';
import { privateMode } from '../app/env.js';

/**
 * What no list offers in the private portal: its team makes no direct loans (CLAUDE.md section 4,
 * 2026-12-09). The words stay on the lists, for a record or a file that has one.
 */
const NOT_OFFERED: ReadonlySet<string> = new Set([
  'deal_type.private_credit',
  'valuation_method.par_plus_accrued',
]);

/** The stages of a deal that a decision here leads to: no record is brought in at one (docs/18 section 4). */
const REACHED_HERE: ReadonlySet<string> = new Set(
  dealStageMachine.states.filter((stage) => !isDealEntryStage(stage)).map(dealStageCode),
);

/** The terms a person can say that a record, or a word of a file, is. */
export const sayable = <T extends { code: string }>(terms: readonly T[]): T[] =>
  terms.filter(({ code }) => !REACHED_HERE.has(code));

/** The terms to choose from. What is chosen already is always among them. */
export const offered = <T extends { code: string }>(terms: readonly T[], chosen = ''): T[] => {
  const open = new Set(sayable(terms));
  return terms.filter(
    (term) =>
      term.code === chosen || (open.has(term) && !(privateMode && NOT_OFFERED.has(term.code))),
  );
};
