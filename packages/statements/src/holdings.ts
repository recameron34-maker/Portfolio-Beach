import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { figureOf } from './answers.js';
import { meets } from './balances.js';
import { note } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { gap } from './reading.js';
import type { PaperHolding, ReadFigure } from './reading.js';
import { shownFor } from './say.js';
import type { Sheet } from './sheet.js';

/*
 * The schedule of investments of a fund's report: its companies with what each cost and what each
 * is worth. A schedule is nested, runs over pages and has several rows for one company, so it is
 * answered only when its rows add up to the total it prints, for the cost and for the value both.
 * Otherwise it was seen and not read, and the paper is the place to look.
 */

/** One row: a company, or a total over some of them. */
interface Line {
  name: string;
  page: number;
  cost: Fact | null;
  value: Fact | null;
}

const TOTAL = /^(?:grand |sub-? ?)?totals?\b|\btotals?$/i;

export function readHoldings({ facts }: Sheet, draft: Draft): void {
  const lines = linesOf(facts);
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
  draft.holdings = holdings.map(({ name, cost, value }): PaperHolding => ({
    company: name,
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

/** The rows named after somebody under a column of cost or of value. */
function linesOf(facts: readonly Fact[]): Line[] {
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
    // A table of fair values alone may be of anything; the schedule sets them beside the cost.
    const concepts = new Set(table.map(({ name }) => name.concept));
    if (concepts.size < 2) return [];
    return [...groupedBy(table, ({ row }) => row).values()].flatMap((row): Line[] => {
      const [first] = row;
      if (first === undefined) return [];
      const of = (concept: Fact['name']['concept']): Fact | null =>
        row.find(({ name }) => name.concept === concept) ?? null;
      const name = first.label.text.trim();
      const { page } = first.found;
      return [{ name, page, cost: of('fund_cost'), value: of('fund_fair_value') }];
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
