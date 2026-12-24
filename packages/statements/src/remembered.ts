import type { PaperKind } from './figures.js';
import { NOTHING_CALLED, labelKey } from './labels.js';
import type { Called } from './labels.js';
import type { Paper } from './paper.js';
import { plainWords } from './words.js';

/*
 * Labels that are remembered for a manager (decision 0041, D41). A person pointed at a figure the
 * reader had passed over or misread, and its label on the page says what it is by words that only
 * this manager has for it. What is remembered is a translation and nothing else: the label as it is
 * printed, and the words the lists have for the same line. Where the label stands on another paper
 * of the kind, it is read as if those words stood there, so its column, its unit, its sign and
 * every sum it is part of are weighed as they are on any paper.
 */

export interface RememberedLabel {
  /** The kind of paper it is printed on. */
  paperKind: PaperKind;
  /** As printed. Its days, its years, its amounts and its unit are no part of it. */
  label: string;
  /** The words the lists have for the same line. */
  readsAs: string;
}

/** What a manager calls the lines of one kind of paper. */
export function calledIn(remembered: readonly RememberedLabel[] = [], kind: PaperKind): Called {
  const own = remembered.filter(({ paperKind }) => paperKind === kind);
  if (own.length === 0) return NOTHING_CALLED;
  const called = own.map(({ label, readsAs }): [string, string] => [labelWords(label), readsAs]);
  return new Map(called.filter(([key]) => key !== ''));
}

/** What a label goes by; nothing for one that is no more than days and amounts. */
export const labelWords = (label: string): string => labelKey(label, null);

/**
 * Whether the words of a label stand on a paper, on one line or going on in the next. A paper
 * without them reads the same with the label and without it.
 */
export function standsOn({ lines }: Paper, { label }: Pick<RememberedLabel, 'label'>): boolean {
  const key = labelWords(label).split(' ');
  const words = lines.map(({ text }) => plainWords(text));
  return words.some((line, at) => inOrder(key, [...line, ...(words[at + 1] ?? [])]));
}
/** A label may have a day set into it, so its words need not stand side by side. */
function inOrder(key: readonly string[], words: readonly string[]): boolean {
  let at = 0;
  for (const word of words) if (word === key[at]) at += 1;
  return at === key.length;
}

/* ---- The words the lists have for each field ---- */

/** Whose paper a statement or a notice is. A client has an account in a fund as a vehicle has. */
const WHOSE = {
  fund: ['Fund name'],
  company: ['Company name'],
  vehicle: ['Investor name'],
  client: ['Investor name'],
};

/**
 * For each field a page can give, the words to read a label by: first those that leave it to the
 * column to say when, then those that say so themselves.
 */
const READS_AS: Readonly<Record<PaperKind, Readonly<Record<string, readonly string[]>>>> = {
  capital_account: {
    ...WHOSE,
    asOf: ['Period end'],
    periodStart: ['Period start'],
    committed: ['Total commitment'],
    paidIn: ['Contributions', 'Contributions to date'],
    distributions: ['Distributions', 'Distributions to date'],
    unfunded: ['Unfunded commitment'],
    opening: ['Capital balance', 'Beginning capital balance'],
    contributionsInPeriod: ['Contributions', 'Contributions in the period'],
    distributionsInPeriod: ['Distributions', 'Distributions in the period'],
    gainInPeriod: ['Net gain or loss', 'Net gain or loss in the period'],
    value: ['Capital balance', 'Ending capital balance'],
    feesInPeriod: ['Fees and expenses', 'Fees and expenses in the period'],
    recallable: ['Recallable distributions', 'Recallable distributions to date'],
    statedIrr: ['Net IRR'],
    statedMultiple: ['TVPI'],
  },
  capital_call: {
    ...WHOSE,
    amount: ['Amount called'],
    issueDate: ['Notice date'],
    dueDate: ['Due date'],
  },
  distribution: {
    ...WHOSE,
    amount: ['Distribution amount'],
    issueDate: ['Notice date'],
    dueDate: ['Payment date'],
  },
  company_report: {
    company: ['Company name'],
    periodEnd: ['Period end'],
    revenueLtm: ['Revenue', 'Revenue LTM'],
    ebitdaLtm: ['EBITDA', 'EBITDA LTM'],
    ev: ['Enterprise value'],
    netDebt: ['Net debt'],
    cash: ['Cash'],
    totalEquity: ['Total equity'],
  },
  fund_report: { fund: ['Fund name'], sponsor: ['General partner'], asOf: ['Period end'] },
};

/** The words a field's label may be read by; none for a field no label can be remembered for. */
export const wordsFor = (kind: PaperKind, field: string): readonly string[] =>
  READS_AS[kind][field] ?? [];
/** The fields of a kind of paper whose labels can be remembered. */
export const fieldsRemembered = (kind: PaperKind): string[] => Object.keys(READS_AS[kind]);
