/*
 * "Opening balance 1 Jul" (decision 0041, D51). The end of a month without its year is a day of
 * figures, and the first of one is not: "Call 1 Jul" is a day for something else. After "Opening"
 * it only says again where the period began.
 */

const OPENING = /\b(?:opening|beginning|starting|start|brought forward|b\/f)\b/i;
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
const FIRST_DAY = new RegExp(
  `(?:\\(|\\b(?:at|on|as at|as of) )?\\b(?:0?1(?:st)?[ -]${MONTH}|${MONTH} 0?1(?:st)?|0?1\\/(?:0?[1-9]|1[0-2]))\\b\\)?`,
  'i',
);

/** The heading of an opening balance without the first day of its period; null for any other. */
export function withoutFirstDay(text: string): string | null {
  if (!OPENING.test(text) || !FIRST_DAY.test(text)) return null;
  const left = text
    .replace(FIRST_DAY, ' ')
    .replace(/[\s,:]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return left === '' ? null : left;
}
