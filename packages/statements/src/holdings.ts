import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { figureOf } from './answers.js';
import { meets } from './balances.js';
import { datesIn, withoutDates } from './dates.js';
import { note } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { gap } from './reading.js';
import type { PaperHolding, ReadFigure } from './reading.js';
import { shownFor } from './say.js';
import type { Sheet } from './sheet.js';
import type { Row } from './tables.js';
import { plainWords } from './words.js';

/*
 * The schedule of investments of a fund's report: its companies with what each cost and what each
 * is worth. A schedule is nested, runs over pages and has several rows for one company, so it is
 * answered only when its rows add up to the total it prints, for the cost and for the value both.
 * Otherwise it was seen and not read, and the paper is the place to look.
 */

/** One row: a company or one of its securities, or a total over some of them. */
interface Line {
  /** The words of the row, which say whether it is a total. */
  name: string;
  company: string;
  /** What is held of the company, where the row says so. */
  security: string | null;
  page: number;
  cost: Fact | null;
  value: Fact | null;
}

const TOTAL = /^(?:grand |sub-? ?)?totals?\b|\btotals?$/i;

export function readHoldings(sheet: Sheet, draft: Draft): void {
  const lines = linesOf(sheet);
  const [first] = lines;
  if (first === undefined || lines.length < 2) return;
  const read = upToTotal(lines);
  if (read === null) {
    note(
      draft,
      `The paper has a schedule of investments on page ${String(first.page)} that was seen and not read: ${lines.some(({ name }) => TOTAL.test(name)) ? 'its rows do not add up to its total' : 'it prints no total to hold its rows against'}.`,
    );
    return;
  }
  const { holdings, total } = read;
  draft.holdings = holdings.map(({ company, security, cost, value }): PaperHolding => ({
    company,
    security,
    cost: figure(cost),
    value: figure(value),
  }));
  const parts = (['cost', 'value'] as const).flatMap((key) => {
    const fact = total[key];
    const whole = fact === null ? null : wholeUnits(fact);
    return fact === null || whole === null ? [] : [{ key, fact, whole }];
  });
  const { show, unit } = shownFor(parts.map(({ fact }) => fact));
  draft.checks.push({
    name: 'Schedule of investments',
    agrees: true,
    says: `The ${String(holdings.length)} rows add up to the total${parts.length > 1 ? 's' : ''} it prints: ${parts.map(({ key, whole }) => `${show(whole)} of ${key}`).join(' and ')}${unit}.`,
  });
}

const figure = (fact: Fact | null): ReadFigure =>
  fact === null ? gap() : figureOf({ fact }, 'money');

/** Words a security is named with: "Class A units", "Senior note, 9.0%, due 2029". */
const SECURITY = new Set(
  (
    'class series unit share stock note loan warrant option bond debenture equity debt interest ' +
    'membership partnership limited llc lp senior junior subordinated secured unsecured term ' +
    'revolving revolver revolvers facility preferred common ordinary convertible first second lien ' +
    'mezzanine unitranche delayed draw pik cash rate fixed floating sofr plus maturing maturity par ' +
    'principal amount voting nonvoting redeemable participating exercisable expiring rollover ' +
    'tranche and or to with due a b c d e f number'
  ).split(' '),
);
/** Words that make a line of text a company's: the line over the securities held in it. */
const LEGAL =
  /\b(?:inc|llc|l\.l\.c|ltd|limited|l\.?p|corp|corporation|co|company|plc|gmbh|ag|s\.?a|s\.?a\.?s|b\.?v|n\.?v|ab|holdings?|group)\b\.?/i;

function isSecurity(text: string): boolean {
  const undated = withoutDates(text, datesIn(text, null));
  const words = plainWords(undated).filter((word) => /[a-z]/.test(word));
  return words.length > 0 && words.every((word) => SECURITY.has(word) || word === 'percent');
}

/**
 * Whom a row is about. A company with several securities is named once, on the first of their rows
 * or on a line over them, and the rows below carry the security alone.
 */
function companyOf(
  { label, who, section }: Row,
  before: string | null,
): Pick<Line, 'company' | 'security'> {
  const text = label.text.trim();
  if (who !== null && !isSecurity(who)) {
    const rest = text.startsWith(who) ? text.slice(who.length).trim() : '';
    return { company: who, security: rest !== '' && isSecurity(rest) ? rest : null };
  }
  const over = section.texts.findLast((words) => LEGAL.test(words)) ?? section.texts.at(-1);
  const company = who === null ? (before ?? over) : (over ?? before);
  return company === undefined || company === null
    ? { company: text, security: null }
    : { company, security: text };
}

/** The rows named after somebody under a column of cost or of value. */
function linesOf({ facts, tables: all }: Sheet): Line[] {
  const across = facts.filter(
    ({ across: named, name, kind, basis, prior }) =>
      named &&
      kind === 'plain' &&
      basis === null &&
      prior === null &&
      (name.concept === 'fund_cost' || name.concept === 'fund_fair_value'),
  );
  const tables = groupedBy(across, ({ table }) => table);
  return [...tables.values()].flatMap((table) => {
    let before: string | null = null;
    // A table of fair values alone may be of anything; the schedule sets them beside the cost.
    const concepts = new Set(table.map(({ name }) => name.concept));
    if (concepts.size < 2) return [];
    return [...groupedBy(table, ({ row }) => row).values()].flatMap((row): Line[] => {
      const [first] = row;
      const printed = first === undefined ? undefined : all[first.table]?.rows[first.row];
      if (first === undefined || printed === undefined) return [];
      const of = (concept: Fact['name']['concept']): Fact | null =>
        row.find(({ name }) => name.concept === concept) ?? null;
      const name = first.label.text.trim();
      const { page } = first.found;
      const whose = companyOf(printed, before);
      if (!TOTAL.test(name) && name !== '') before = whose.company;
      return [{ name, ...whose, page, cost: of('fund_cost'), value: of('fund_fair_value') }];
    });
  });
}

/** The rows down to the total they make, with the totals over some of them left out. */
function upToTotal(lines: readonly Line[]): { holdings: Line[]; total: Line } | null {
  const holdings: Line[] = [];
  let group: Line[] = [];
  let found: { holdings: Line[]; total: Line } | null = null;
  for (const line of lines) {
    // Some schedules print the sum of a group on a line without words.
    if (!TOTAL.test(line.name) && line.name !== '') {
      holdings.push(line);
      group.push(line);
      continue;
    }
    if (adds(holdings, line) && holdings.length > 1)
      found = { holdings: [...holdings], total: line };
    else if (group.length > 0 && !adds(group, line)) return null;
    group = [];
  }
  return found !== null && found.holdings.length === holdings.length ? found : null;
}

/** Whether some rows make a total, for the cost and for the value it prints. */
function adds(rows: readonly Line[], total: Line): boolean {
  const both = (['cost', 'value'] as const).map((key) => {
    const fact = total[key];
    const whole = fact === null ? null : wholeUnits(fact);
    if (fact === null || whole === null) return null;
    const own = rows.flatMap((row) => row[key] ?? []);
    const sum = own.reduce<DecimalValue>((made, one) => made.plus(wholeUnits(one) ?? ZERO), ZERO);
    return meets(sum, whole, [fact, ...own]);
  });
  return both.some((one) => one !== null) && both.every((one) => one !== false);
}
