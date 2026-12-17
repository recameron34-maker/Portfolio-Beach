import { D, isCalendarDate, wide } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { normalizeName } from '../linking.js';
import { ACCOUNTING_RULES } from '../rules/accounting.js';
import { finding, runRules } from '../types.js';
import type { Finding, Rule } from '../types.js';
import { HOLDINGS_MONEY_FIELDS } from './config.js';
import type { HoldingsField, HoldingsFigureUnit, HoldingsMoneyField } from './config.js';
import type { HoldingsControlTotal, HoldingsRow } from './rows.js';

/*
 * The rules of the Team holdings read (decision 0034, Option A, slice A2), beside the REQ, TYPE,
 * RANGE and DUP rules of the intakes and in their form: a rule looks at one row as text and
 * reports findings in plain words. A finding is shown and nothing is corrected: a blank or
 * unreadable figure stays blank (the page shows the placeholder) and is never read as zero, and a
 * total that needs it is not calculable (CLAUDE.md rule 10).
 *
 * Every rule is marked by whether it needs the book, the investments on record and their Locked
 * marks. A live read has no book: it runs the rules that need none and lists the others as not
 * checked. No rule here reads a clock, a float or a threshold, and the sums are exact decimals.
 */

/** What a reader is told of a rule: what it holds a row or a read to, and whether it needs the book. */
export interface HoldingsRuleEntry extends Pick<
  Rule<unknown>,
  'id' | 'category' | 'severity' | 'title'
> {
  /**
   * Whether the rule reads the book. A live read has none, so a rule that needs it is listed as
   * not checked there and is never run.
   */
  needsBook: boolean;
}

export interface HoldingsRuleContext {
  row: HoldingsRow;
  /** The date the reader picked: every row of the read is as of it. */
  asOf: string;
  /** The fields that key a row, from the layout's key columns (rows.ts, holdingsKeyFields). */
  keyFields: readonly HoldingsField[];
  /** The number of the first row that carries each key, for the duplicate rule. */
  firstRowOfKey: ReadonlyMap<string, number>;
}

/** A rule a live read runs: one row as text, and nothing of the book. */
export interface HoldingsRowRule extends Rule<HoldingsRuleContext> {
  needsBook: false;
}

/** Each field in the words of a sentence ("the fair value is blank"), for the rules and the page. */
export const HOLDINGS_FIELD_WORDS: Record<HoldingsField, string> = {
  investmentNumber: 'investment number',
  companyName: 'company name',
  periodEnd: 'as-of date',
  fairValue: 'fair value',
  vehicle: 'vehicle',
  currency: 'currency',
  cost: 'cost',
};

const DECIMAL = /^-?\d+(\.\d+)?$/;
/**
 * The longest text read as a figure. No figure of a holding comes near it; the limit keeps the
 * sum of any number of rows, and its difference from a total, exact in the wide arithmetic of
 * `@pb/calc`.
 */
export const HOLDINGS_FIGURE_MAX_CHARS = 40;
/** A currency as a row names it: the three capital letters of its ISO 4217 code. */
const CURRENCY = /^[A-Z]{3}$/;

/**
 * A cell of money as an exact decimal when it is a plain number, else null. A blank, a word, a
 * number with a unit or a separator is never a figure, and never zero.
 */
export function holdingsFigure(value: string | null): Decimal | null {
  return value !== null && value.length <= HOLDINGS_FIGURE_MAX_CHARS && DECIMAL.test(value)
    ? D(value)
    : null;
}

/**
 * A cell of money as a page may show it: its own text when it is a plain number, else null, which
 * every page shows as the missing-value placeholder. A page formats this and never the cell
 * itself, so a cell the rules refused ("n/a", "1e5", a cell of spaces) is never read as a number
 * by a formatter more forgiving than the rules.
 */
export function holdingsFigureText(value: string | null): string | null {
  return holdingsFigure(value) === null ? null : value;
}

/** The power of ten each unit a layout may write its figures in stands for. */
const FIGURE_UNIT_EXPONENT: Readonly<Record<HoldingsFigureUnit, number>> = {
  units: 0,
  thousands: 3,
  millions: 6,
};

/**
 * A plain decimal of the source (a figure, a sum, a total of its own or a difference) as a full
 * amount of its currency, for the unit the layout says the source writes its figures in: exact,
 * the decimal point moved (1.25 in millions is 1250000). Anything that is not a plain decimal is
 * null, which a page shows as the placeholder; a figure in whole units comes back as it is.
 */
export function holdingsFullAmount(value: string | null, unit: HoldingsFigureUnit): string | null {
  if (value === null || !DECIMAL.test(value)) return null;
  const exponent = FIGURE_UNIT_EXPONENT[unit];
  if (exponent === 0) return value;
  const amount = wide(value).times(10 ** exponent);
  return amount.isZero() ? '0' : amount.toFixed();
}

/** The currency a row's money is in when its cell holds a currency code, else null. */
export function holdingsCurrency(row: Pick<HoldingsRow, 'currency'>): string | null {
  return row.currency !== null && CURRENCY.test(row.currency) ? row.currency : null;
}

/** "investment number and as-of date", for a sentence. */
const wordsOf = (fields: readonly HoldingsField[]): string =>
  fields.map((field) => HOLDINGS_FIELD_WORDS[field]).join(' and ');

/* ---- Required ---- */
const TH_REQ_01: HoldingsRowRule = {
  id: 'TH-REQ-01',
  category: 'required',
  severity: 'error',
  title:
    'An investment number or a company name identifies the row, and one that keys the row is present',
  needsBook: false,
  check: ({ row, keyFields }) => {
    if (row.investmentNumber === null && row.companyName === null)
      return finding(
        TH_REQ_01,
        'The row names no investment: both the number and the company name are blank',
        { field: 'investmentNumber' },
      );
    return (['investmentNumber', 'companyName'] as const)
      .filter((field) => keyFields.includes(field) && row[field] === null)
      .map((field) =>
        finding(TH_REQ_01, `The ${HOLDINGS_FIELD_WORDS[field]} keys the row and is blank`, {
          field,
        }),
      );
  },
};
const required = (id: string, field: HoldingsField): HoldingsRowRule => {
  const rule: HoldingsRowRule = {
    id,
    category: 'required',
    severity: 'error',
    title: `The ${HOLDINGS_FIELD_WORDS[field]} is present`,
    needsBook: false,
    check: ({ row }) =>
      row[field] === null
        ? finding(rule, `The ${HOLDINGS_FIELD_WORDS[field]} is blank`, { field })
        : null,
  };
  return rule;
};
const TH_REQ_02 = required('TH-REQ-02', 'periodEnd');
const TH_REQ_03 = required('TH-REQ-03', 'vehicle');
const TH_REQ_04 = required('TH-REQ-04', 'currency');
const TH_REQ_05 = required('TH-REQ-05', 'cost');
const TH_REQ_06 = required('TH-REQ-06', 'fairValue');

/* ---- Types and units ---- */
const TH_TYPE_01: HoldingsRowRule = {
  id: 'TH-TYPE-01',
  category: 'types_units',
  severity: 'error',
  title: 'The as-of date is a calendar date of the form YYYY-MM-DD',
  needsBook: false,
  check: ({ row }) =>
    row.periodEnd !== null && !isCalendarDate(row.periodEnd)
      ? finding(TH_TYPE_01, 'The as-of date is not a date of the form YYYY-MM-DD', {
          field: 'periodEnd',
          expected: 'YYYY-MM-DD',
          actual: row.periodEnd,
        })
      : null,
};
const TH_TYPE_02: HoldingsRowRule = {
  id: 'TH-TYPE-02',
  category: 'types_units',
  severity: 'error',
  title: 'The currency is a currency code: the three capital letters of ISO 4217',
  needsBook: false,
  check: ({ row }) =>
    row.currency !== null && holdingsCurrency(row) === null
      ? finding(
          TH_TYPE_02,
          'The currency is not a currency code: three capital letters, such as USD',
          { field: 'currency', expected: 'three capital letters', actual: row.currency },
        )
      : null,
};
const TH_TYPE_03: HoldingsRowRule = {
  id: 'TH-TYPE-03',
  category: 'types_units',
  severity: 'error',
  title: 'The cost and the fair value are plain decimal numbers',
  needsBook: false,
  check: ({ row }) =>
    HOLDINGS_MONEY_FIELDS.filter(
      (field) => row[field] !== null && holdingsFigure(row[field]) === null,
    ).map((field) =>
      finding(
        TH_TYPE_03,
        `The ${HOLDINGS_FIELD_WORDS[field]} is not a plain number (digits, a sign and a decimal point only, ${HOLDINGS_FIGURE_MAX_CHARS} characters at most)`,
        { field, expected: 'a decimal number', actual: row[field] ?? '' },
      ),
    ),
};

/* ---- Ranges ---- */
const notNegative = (id: string, field: HoldingsMoneyField): HoldingsRowRule => {
  const rule: HoldingsRowRule = {
    id,
    category: 'ranges',
    severity: 'error',
    title: `The ${HOLDINGS_FIELD_WORDS[field]} is not negative`,
    needsBook: false,
    check: ({ row }) => {
      const value = holdingsFigure(row[field]);
      return value?.lt(0) === true
        ? finding(rule, `The ${HOLDINGS_FIELD_WORDS[field]} is negative`, {
            field,
            expected: '0 or more',
            actual: row[field] ?? '',
          })
        : null;
    },
  };
  return rule;
};
const TH_RANGE_01 = notNegative('TH-RANGE-01', 'cost');
const TH_RANGE_02 = notNegative('TH-RANGE-02', 'fairValue');

/* ---- The date that was read ---- */
const TH_PERIOD_01: HoldingsRowRule = {
  id: 'TH-PERIOD-01',
  category: 'period_continuity',
  severity: 'error',
  title: 'The row is as of the date that was read',
  needsBook: false,
  // A cell that is no date is TH-TYPE-01's to report; this rule then says nothing of it.
  check: ({ row, asOf }) =>
    row.periodEnd !== null && isCalendarDate(row.periodEnd) && row.periodEnd !== asOf
      ? finding(
          TH_PERIOD_01,
          `The row is as of ${row.periodEnd}, not the date that was read (${asOf})`,
          { field: 'periodEnd', expected: asOf, actual: row.periodEnd },
        )
      : null,
};

/* ---- Duplicates ---- */
/** The fields a key compares as names: punctuation, case and spacing never tell two rows apart. */
const NAMED: readonly HoldingsField[] = ['investmentNumber', 'companyName', 'vehicle'];

/**
 * What keys a row: its key fields, a name by its letters and digits and any other cell as
 * written. Null while a key field is blank, which a required rule reports.
 */
export function holdingsKeyOf(
  row: HoldingsRow,
  keyFields: readonly HoldingsField[],
): string | null {
  const parts: string[] = [];
  for (const field of keyFields) {
    const value = row[field];
    const part = value === null ? '' : NAMED.includes(field) ? normalizeName(value) : value;
    if (part === '') return null;
    parts.push(part);
  }
  // Written as a list, so no cell's own text can make two different keys read alike.
  return parts.length === 0 ? null : JSON.stringify(parts);
}
const TH_DUP_01: HoldingsRowRule = {
  id: 'TH-DUP-01',
  category: 'duplicates',
  severity: 'error',
  title: 'The cells that key a row appear once in the read',
  needsBook: false,
  check: ({ row, keyFields, firstRowOfKey }) => {
    const key = holdingsKeyOf(row, keyFields);
    const first = key === null ? undefined : firstRowOfKey.get(key);
    return first !== undefined && first !== row.rowNo
      ? finding(TH_DUP_01, `Row ${first} already carries this ${wordsOf(keyFields)}`, {
          expected: `one row per ${wordsOf(keyFields)}`,
          actual: `rows ${first} and ${row.rowNo}`,
        })
      : null;
  },
};

/** Every rule a live read holds a row to, in the order findings are reported. */
export const HOLDINGS_ROW_RULES: readonly HoldingsRowRule[] = [
  TH_REQ_01,
  TH_REQ_02,
  TH_REQ_03,
  TH_REQ_04,
  TH_REQ_05,
  TH_REQ_06,
  TH_TYPE_01,
  TH_TYPE_02,
  TH_TYPE_03,
  TH_RANGE_01,
  TH_RANGE_02,
  TH_PERIOD_01,
  TH_DUP_01,
];

/* ---- Totals that tie ---- */
const TH_TIE_01: HoldingsRuleEntry = {
  id: 'TH-TIE-01',
  category: 'totals_tie',
  severity: 'error',
  title: "The rows of each currency add up to the source's own total",
  needsBook: false,
};
const TH_TIE_02: HoldingsRuleEntry = {
  id: 'TH-TIE-02',
  category: 'totals_tie',
  severity: 'error',
  title: 'Every total the template points to is there once, as a plain number, to compare with',
  needsBook: false,
};
/** The two rules of the tie-out to the source's own totals: they look at the read as a whole. */
export const HOLDINGS_TIE_RULES: readonly HoldingsRuleEntry[] = [TH_TIE_01, TH_TIE_02];

/**
 * How one money field of one currency stands against the source's own total: the rows add up to
 * it, they do not, the source names no total for it, or the two could not be compared.
 */
export type HoldingsTie = 'tied' | 'differs' | 'no_total' | 'not_compared';

/** How a page words each state. A source with no total of its own, as every table, reads the third. */
export const HOLDINGS_TIE_WORDS: Record<HoldingsTie, string> = {
  tied: 'tied to the total',
  differs: 'differs from the total',
  no_total: 'not tied to a total',
  not_compared: 'not compared with the total',
};

export interface HoldingsFieldTotal {
  /**
   * The rows of the currency added up exactly, as decimal text. Null when it is not calculable:
   * a row of the currency carries no plain number there, or a row of the read carries no
   * currency code and so belongs to no total.
   */
  sum: string | null;
  /** The source's own total as it holds it, when it holds exactly one and it is a plain number. */
  controlTotal: string | null;
  tie: HoldingsTie;
  /** The sum less the source's total when the two differ, else null. Shown, never applied. */
  difference: string | null;
}

export interface HoldingsCurrencyTotal {
  currency: string;
  /** How many rows are in the currency. */
  rows: number;
  cost: HoldingsFieldTotal;
  fairValue: HoldingsFieldTotal;
}

export interface HoldingsTotals {
  /** One entry per currency the rows are in or the source holds a total for, by currency code. */
  totals: HoldingsCurrencyTotal[];
  /** Rows whose currency cell is blank or no currency code: while there is one, no total is calculable. */
  rowsWithoutCurrency: number;
  /** What the tie-out found: a difference, or a total that could not be compared. */
  findings: Finding[];
}

/** An exact decimal as plain text: no exponent, and a zero with no sign. */
const textOf = (value: Decimal): string => (value.isZero() ? '0' : value.toFixed());

const rowsWord = (count: number): string => (count === 1 ? '1 row carries' : `${count} rows carry`);

/**
 * The totals of the rows, per currency and never across currencies, and their tie-out to the
 * source's own totals (`controlTotals`; null for a source that holds none, as every table). The
 * sums are exact. A difference is a finding and nothing is corrected; a blank or unreadable
 * figure is never counted as zero: the total it belongs to is not calculable.
 */
export function holdingsTotals(
  rows: readonly HoldingsRow[],
  controlTotals: readonly HoldingsControlTotal[] | null,
  asOf?: string,
): HoldingsTotals {
  const findings: Finding[] = [];
  const byCurrency = new Map<string, HoldingsRow[]>();
  let rowsWithoutCurrency = 0;
  // A row of another date, or of no readable date, never counts toward the date read
  // (CLAUDE.md rule 10): while there is one, no total is calculable.
  const rowsOffDate = asOf === undefined ? 0 : rows.filter((row) => row.periodEnd !== asOf).length;
  for (const row of rows) {
    const currency = holdingsCurrency(row);
    if (currency === null) {
      rowsWithoutCurrency += 1;
      continue;
    }
    const members = byCurrency.get(currency);
    if (members === undefined) byCurrency.set(currency, [row]);
    else members.push(row);
  }
  const named = controlTotals ?? [];
  if (rowsWithoutCurrency > 0 && named.length > 0)
    findings.push(
      finding(
        TH_TIE_02,
        `No total was compared: ${rowsWord(rowsWithoutCurrency)} no currency code, so no total can be added up`,
        { field: 'currency' },
      ),
    );
  if (rowsOffDate > 0 && named.length > 0)
    findings.push(
      finding(
        TH_TIE_02,
        `No total was compared: ${rowsWord(rowsOffDate)} a date other than the date read, or no readable date, so no total for the date can be added up`,
        { field: 'periodEnd' },
      ),
    );
  const blocked = rowsWithoutCurrency + rowsOffDate;

  const fieldTotal = (
    currency: string,
    field: HoldingsMoneyField,
    members: readonly HoldingsRow[],
  ): HoldingsFieldTotal => {
    let sum: Decimal | null = blocked > 0 ? null : wide('0');
    for (const row of members) {
      const value = holdingsFigure(row[field]);
      sum = sum === null || value === null ? null : sum.plus(value);
    }
    const what = `the ${HOLDINGS_FIELD_WORDS[field]} in ${currency}`;
    const base = { sum: sum === null ? null : textOf(sum), controlTotal: null, difference: null };
    const entry = named.find((total) => total.currency === currency && total.field === field);
    if (entry === undefined) return { ...base, tie: 'no_total' };
    const notCompared = (message: string, actual?: string): HoldingsFieldTotal => {
      findings.push(
        finding(TH_TIE_02, message, { field, ...(actual === undefined ? {} : { actual }) }),
      );
      return { ...base, tie: 'not_compared' };
    };
    const places = entry.found.map((place) => place.where).join(' and ');
    if (entry.amongHoldings !== undefined)
      return notCompared(
        `The total of ${what} was not compared: the cell it is read from sits on ${entry.amongHoldings}, which holds a holding`,
      );
    if (entry.found.length === 0)
      return notCompared(`The source holds no total of ${what}, which its template points to`);
    if (entry.found.length > 1)
      return notCompared(`The source holds more than one total of ${what} (${places})`);
    const held = entry.found[0]?.value ?? null;
    if (held === null) return notCompared(`The total of ${what} is blank (${places})`);
    const total = holdingsFigure(held);
    if (total === null)
      return notCompared(`The total of ${what} is not a plain number (${places})`, held);
    // One finding says why when a row has no currency code or is off the date; the rows' own findings say which.
    if (blocked > 0) return { ...base, controlTotal: held, tie: 'not_compared' };
    if (sum === null)
      return {
        ...notCompared(
          `The total of ${what} was not compared: not every row in ${currency} carries a plain number there`,
        ),
        controlTotal: held,
      };
    if (sum.eq(total)) return { ...base, controlTotal: held, tie: 'tied' };
    const difference = sum.minus(total);
    findings.push(
      finding(
        TH_TIE_01,
        `The rows in ${currency} add up to ${textOf(sum)} in ${HOLDINGS_FIELD_WORDS[field]}; the source's own total reads ${held} (${places}): a difference of ${textOf(difference.abs())}`,
        { field, expected: held, actual: textOf(sum) },
      ),
    );
    return { ...base, controlTotal: held, tie: 'differs', difference: textOf(difference) };
  };

  const currencies = new Set(byCurrency.keys());
  for (const total of named) if (total.found.length > 0) currencies.add(total.currency);
  const totals = [...currencies].sort().map((currency): HoldingsCurrencyTotal => {
    const members = byCurrency.get(currency) ?? [];
    return {
      currency,
      rows: members.length,
      cost: fieldTotal(currency, 'cost', members),
      fairValue: fieldTotal(currency, 'fairValue', members),
    };
  });
  return { totals, rowsWithoutCurrency, findings };
}

/* ---- The rules that need the book ---- */
/**
 * What a holdings row is held to once the read has the book: the link to an investment on record
 * and the tie to its Locked mark, which are rules of the accounting import (rules/accounting.ts)
 * and are named here by their ids, never written twice (CLAUDE.md rule 7).
 */
const BOOK_RULE_IDS = ['XREF-01', 'XREF-02', 'XREF-03', 'XREF-04', 'TIE-01', 'TIE-03'] as const;

/** The rules a live read cannot run, because it has no book. */
export const HOLDINGS_BOOK_RULES: readonly HoldingsRuleEntry[] = BOOK_RULE_IDS.map((id) => {
  const rule = ACCOUNTING_RULES.find((candidate) => candidate.id === id);
  if (rule === undefined) throw new Error(`The accounting import has no rule ${id}`);
  const { category, severity, title } = rule;
  return { id, category, severity, title, needsBook: true };
});

/** How a page words the state of a rule that needs the book, in a read that has none. */
export const HOLDINGS_NOT_CHECKED_WORDS = 'not checked in a live read';

/** Every rule of the Team holdings read, each marked by whether it needs the book. */
export const HOLDINGS_RULES: readonly HoldingsRuleEntry[] = [
  ...HOLDINGS_ROW_RULES.map(({ id, category, severity, title, needsBook }): HoldingsRuleEntry => ({
    id,
    category,
    severity,
    title,
    needsBook,
  })),
  ...HOLDINGS_TIE_RULES,
  ...HOLDINGS_BOOK_RULES,
];

/* ---- A read, checked ---- */
export interface HoldingsCheckInput {
  rows: readonly HoldingsRow[];
  /** The source's own totals (rows.ts), or null for a source that holds none, as every table. */
  controlTotals: readonly HoldingsControlTotal[] | null;
  /** The date the reader picked, as YYYY-MM-DD. */
  asOf: string;
  /** The fields that key a row (rows.ts, holdingsKeyFields). */
  keyFields: readonly HoldingsField[];
}

export interface HoldingsCheck extends Omit<HoldingsTotals, 'findings'> {
  /** Every row with what the rules found in it; a row with no finding passed them all. */
  rows: { row: HoldingsRow; findings: Finding[] }[];
  /** What was found in the read as a whole: the tie-out to the source's own totals. */
  fileFindings: Finding[];
  /** The rules the read was held to. */
  checked: readonly HoldingsRuleEntry[];
  /** The rules it could not be held to without the book: a page lists them as not checked. */
  notChecked: readonly HoldingsRuleEntry[];
}

/**
 * A live read, checked: every row against the rules that need no book, the totals per currency
 * and their tie-out, and the list of the rules that were not checked because they need the book.
 * It changes nothing it is given and keeps nothing.
 */
export function checkHoldings(input: HoldingsCheckInput): HoldingsCheck {
  const { rows, controlTotals, asOf, keyFields } = input;
  if (!isCalendarDate(asOf)) throw new Error('The date read is not a calendar date');
  const firstRowOfKey = new Map<string, number>();
  for (const row of rows) {
    const key = holdingsKeyOf(row, keyFields);
    if (key !== null && !firstRowOfKey.has(key)) firstRowOfKey.set(key, row.rowNo);
  }
  const { findings, ...totals } = holdingsTotals(rows, controlTotals, asOf);
  return {
    rows: rows.map((row) => ({
      row,
      findings: runRules(HOLDINGS_ROW_RULES, { row, asOf, keyFields, firstRowOfKey }),
    })),
    fileFindings: findings,
    ...totals,
    checked: HOLDINGS_RULES.filter((rule) => !rule.needsBook),
    notChecked: HOLDINGS_RULES.filter((rule) => rule.needsBook),
  };
}
