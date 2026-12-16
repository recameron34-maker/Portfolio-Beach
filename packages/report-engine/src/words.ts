/*
 * The words of a package that a page and a file both print (decision 0031, D6): one home, so
 * the cover of a workbook says a basis and a label as the package's page does (rule 7).
 */

/** A package's basis, as it is said. */
export const BASIS_WORDS: Readonly<Record<'gross' | 'net', string>> = {
  gross: 'Gross',
  net: 'Net',
};

/** A package's label: whether its figures are preliminary or final. */
export const LABEL_WORDS: Readonly<Record<'preliminary' | 'final', string>> = {
  preliminary: 'Preliminary',
  final: 'Final',
};

/** How a line's end NAV stands: on a mark of the quarter, on an earlier one rolled forward, or on none. */
export const MARK_WORDS: Readonly<Record<'current' | 'carried' | 'none', string>> = {
  current: 'Current mark',
  carried: 'Carried forward',
  none: 'No mark',
};
export type MarkState = keyof typeof MARK_WORDS;

/**
 * A position's realization outlook, as a page and a file say it (the labels of the
 * realization_outlook list, docs/03): what the box on a summary deck's position status shows,
 * whether the outlook is on record or an override set it (decision 0031, D23).
 */
export const REALIZATION_WORDS: Readonly<Record<'none' | 'partial' | 'full', string>> = {
  none: 'None expected',
  partial: 'Partial',
  full: 'Full',
};
export type Realization = keyof typeof REALIZATION_WORDS;

/** Whether a stored value is a realization outlook of the closed list. */
export function isRealization(value: string): value is Realization {
  return Object.hasOwn(REALIZATION_WORDS, value);
}

/**
 * What a review copy says in the fixed place where a kept file carries the content hash
 * (decision 0031, D19): the file is the package as it stands, and no approval stands behind it.
 */
export const REVIEW_COPY_WORDS = 'Review copy, not approved';

/** Whether a position a weekly issue names was held on the as-of date. */
export const HELD_WORDS = { held: 'Yes', notHeld: 'No' } as const;

/** Whether a live deal a weekly issue names had been in its stage longer than the stage's guide. */
export const AGING_WORDS = { aging: 'Yes', withinGuide: 'No' } as const;

/**
 * A stored code in words, where no list of words exists for it: "capital_call" is "Capital
 * call". Underscores become spaces and the first letter a capital; nothing else changes.
 */
export function codeWords(code: string): string {
  const words = code.split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * A code of a list in words, where no list of words exists for it: the list's name before the
 * point is not said, so "notice_type.principal_repayment" is "Principal repayment", as a bare
 * "principal_repayment" is.
 */
export function listCodeWords(code: string): string {
  return codeWords(code.slice(code.indexOf('.') + 1));
}
