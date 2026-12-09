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
