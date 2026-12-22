import { ZERO } from '@pb/calc';
import { roomFor, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { isPart, wordsOver } from './headings.js';

/*
 * One account held in parts: "Class A | Class B | Total" over its columns or down its rows, or a
 * main fund with the vehicles beside it. The total is the account where every line of it is the
 * sum of its parts. They are set aside then, so that none of them is taken for the whole.
 */

/** How a table sets its parts out: what each is called, where their total is, and what they share. */
interface Way {
  name: (fact: Fact) => string | null;
  total: (fact: Fact) => boolean;
  line: (fact: Fact) => number;
}
const WAYS: readonly Way[] = [
  {
    name: ({ across, heading }) => (across ? null : wordsOver(heading)),
    total: ({ across, heading }) => !across && heading.total,
    line: ({ row }) => row,
  },
  {
    name: ({ across, label }) => (across ? label.text : null),
    total: ({ across, label }) => across && label.total,
    line: ({ column }) => column,
  },
];

/** The figures without the parts whose total stands beside them, and what those are called. */
export function withoutParts(facts: readonly Fact[]): { facts: Fact[]; parts: string[] } {
  const parts = [...groupedBy(facts, ({ table }) => table).values()].flatMap((table) =>
    WAYS.flatMap((way) => partsOf(table, way)),
  );
  const aside = new Set(parts.map(({ fact }) => fact));
  return {
    facts: facts.filter((fact) => !aside.has(fact)),
    parts: [...new Set(parts.map(({ name }) => name))],
  };
}

function partsOf(table: readonly Fact[], way: Way): { fact: Fact; name: string }[] {
  const parts = table.flatMap((fact) => {
    const name = way.name(fact);
    return name !== null && isPart(name) ? [{ fact, name }] : [];
  });
  const sums = table.filter(way.total).flatMap((total) => {
    const of = parts.map(({ fact }) => fact).filter((fact) => way.line(fact) === way.line(total));
    return total.kind === 'plain' && of.length > 1 ? [{ total, of }] : [];
  });
  return sums.length > 0 && sums.every(({ total, of }) => adds(of, total)) ? parts : [];
}

function adds(of: readonly Fact[], total: Fact): boolean {
  const sum = of.reduce((all, fact) => all.plus(wholeUnits(fact) ?? ZERO), ZERO);
  return sum
    .minus(wholeUnits(total) ?? ZERO)
    .abs()
    .lte(roomFor([total, ...of]));
}
