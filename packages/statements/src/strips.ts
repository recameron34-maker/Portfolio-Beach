import { addDays, addMonths, formatIso, parseIso } from '@pb/calc';
import type { IsoDate } from '@pb/calc';
import { isStock } from './facts.js';
import type { Clock, Fact, Span } from './facts.js';
import { groupedBy } from './groups.js';
import { isPart, kindsOf } from './headings.js';
import { rollOf } from './roll.js';
import type { Roll } from './roll.js';
import type { Sheet } from './sheet.js';
import type { Concept } from './vocabulary.js';

/*
 * The figures that belong together: one column of a statement, or one row where the fields stand
 * across. Whose they are is said over the column, over the group of rows, or by a name; when a
 * paper sets one investor beside the whole fund, the one with a name of its own is the investor.
 */

/** Ours, not said, the whole vehicle's, or somebody else's (its general partner's). */
export type Owner = 'ours' | 'unknown' | 'whole' | 'other';

export interface Strip {
  table: number;
  owner: Owner;
  /** The investor or vehicle it is named after, when a paper lists several. */
  account: string | null;
  /** The total over the accounts above it. */
  total: boolean;
  /** Lines that do not say whose they are, in a column that has the whole fund's and ours. */
  mixed: boolean;
  facts: Fact[];
}

/** The part of a strip that is of one time: the account over the quarter, or over the year. */
export interface TimedStrip extends Strip {
  /** The time of its movements, as its heading or its labels have it. */
  span: Span | null;
  /** The first day of that time, where it is said or follows from "quarter" or "year to date". */
  start: IsoDate | null;
  roll: Roll;
}

/** Text over a column that names nobody. */
const NOBODY = new Set(
  (
    'amount amounts value values total totals balance balances figure figures actual actuals ' +
    'audited unaudited note notes percent purpose description item items details'
  ).split(' '),
);

/** The name over a column that says nothing else: "Sample Beach Co-Invest I". */
export function nameOver({ heading, across }: Pick<Fact, 'heading' | 'across'>): string | null {
  const text = heading.text.trim();
  if (across || kindsOf(heading).length > 0) return null;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0 || words.every((word) => NOBODY.has(word))) return null;
  return isPart(text) ? null : text;
}

export const OF_THE_WHOLE =
  'It is the whole fund\u2019s, and the paper does not give our part of it.';
export const MIXED =
  'The column also has the whole fund\u2019s figures, and nothing says whose this one is.';

/** The figures of the paper's own time, in the columns and rows they belong together in. */
export function stripsOf({ facts: all }: Sheet): Strip[] {
  const facts = all.filter(({ prior, basis }) => prior === null && basis === null);
  return [...groupedBy(facts, ({ table }) => table).values()].flatMap((table) => {
    const names = new Set(table.flatMap((fact) => nameOver(fact) ?? []));
    const scoped = new Set(table.flatMap(({ heading }) => heading.scope ?? []));
    const listed = names.size > 1 && scoped.size === 0;
    const accountOf = (fact: Fact): string | null =>
      fact.account ?? (listed ? nameOver(fact) : null);
    const groups = groupedBy(table, (fact) =>
      [
        fact.across ? `row ${String(fact.row)}` : `column ${String(fact.column)}`,
        accountOf(fact) ?? '',
        String(fact.section.total),
      ].join('|'),
    );
    return [...groups.values()].flatMap((group) =>
      byOwner(group, scoped).flatMap(({ owner, own, mixed }): Strip[] => {
        const [first] = own;
        if (first === undefined) return [];
        const total = first.section.total || (first.across && first.total);
        return [{ table: first.table, owner, account: accountOf(first), total, mixed, facts: own }];
      }),
    );
  });
}

/** The strips by time: the movements of each with the balances they stand between. */
export const timedStripsOf = (strips: readonly Strip[], { start, end }: Clock): TimedStrip[] =>
  strips.flatMap((strip) => {
    const startsOn = (span: Span | null): IsoDate | null => startOf(span, strip.facts, end);
    const times = timesOf(strip.facts);
    // "During the period" is the time the paper is for, whatever a line beside it calls that time.
    const same = start === null ? undefined : times.find((span) => startsOn(span) === start);
    const isOf = (own: Span | null, span: Span | null): boolean =>
      own === null || own === span || (own === 'period' && span === same);
    return times
      .filter((span) => span !== 'period' || same === undefined || same === span)
      .map((span) => {
        const facts = strip.facts.filter(
          ({ name, span: own }) => isStock(name.concept) || isOf(own, span),
        );
        const roll = rollOf(facts.filter(({ kind }) => kind === 'plain'));
        return { ...strip, span, start: startsOn(span), facts, roll };
      });
  });

/** A column is one owner's, whatever some of its labels leave open; where they name two, it is parted. */
function byOwner(
  group: readonly Fact[],
  scoped: ReadonlySet<Fact['scope']>,
): { owner: Owner; own: Fact[]; mixed: boolean }[] {
  const [first] = group;
  if (first === undefined) return [];
  const others = [...scoped].some((scope) => scope !== 'ours');
  const beside: Owner =
    (nameOver(first) ?? first.account) === null
      ? 'unknown'
      : scoped.has('ours')
        ? 'other'
        : others
          ? 'ours'
          : 'unknown';
  // "Total" beside "General Partner" and "Limited Partners" is all of the vehicle.
  const parted = [...scoped].some((scope) => scope === 'gp' || scope === 'partners');
  const ownerOf = ({ scope, across, label, heading }: Fact): Owner => {
    if (scope === null) return parted && (across ? label : heading).total ? 'whole' : beside;
    return scope === 'ours' ? 'ours' : scope === 'gp' ? 'other' : 'whole';
  };
  const owners = groupedBy(group, ownerOf);
  const known = [...owners.keys()].filter((owner) => owner !== 'unknown');
  const [only] = known;
  const [whole, open] = [owners.get('whole') ?? [], owners.get('unknown') ?? []];
  const told = isTold(whole, open);
  // "Fund net asset value" over a column's other lines says nothing of those.
  if (known.length < 2 && !told && (only !== 'whole' || open.length === 0))
    return [{ owner: only ?? 'unknown', own: [...group], mixed: false }];
  const mixed = whole.length > 0 && (known.length > 1 || !told);
  return [...owners].map(([owner, own]) => ({ owner, own, mixed: mixed && owner === 'unknown' }));
}

/** "Total fund commitments" beside "Commitment": what the paper gives of the fund by name, it does not give of it again. */
const isTold = (named: readonly Fact[], open: readonly Fact[]): boolean =>
  open.some((fact) =>
    named.some(
      (other) =>
        other.name.concept === fact.name.concept &&
        other.moment === fact.moment &&
        other.span === fact.span &&
        other.kind === fact.kind &&
        other.value !== fact.value,
    ),
  );

const MOVING: ReadonlySet<Concept> = new Set<Concept>([
  'contributions',
  'distributions',
  'gain',
  'net_change',
]);

/** The times the movements of a strip are of: one for a column of its own, several where the labels say. */
function timesOf(group: readonly Fact[]): (Span | null)[] {
  const moving = group.filter(({ name }) => !isStock(name.concept));
  const spans = [...new Set(moving.map(({ span }) => span))];
  const said = spans.filter((span) => span !== null);
  // "Contributions to date" beside "Contributions" is a line of its own, not the time of the strip.
  const own = said.filter((span) => span !== 'to_date' || said.length === spans.length);
  // Lines that name no time are of the paper's own, so beside "in the period" they are of it too.
  const open = moving.some(({ name, span }) => span === null && MOVING.has(name.concept));
  const short = own.some((span) => span === 'period' || span === 'quarter' || span === 'month');
  return [...(own.length === 0 || (open && !short) ? [null] : []), ...own];
}

/** The first day of a time that ends with the paper's own. */
function startOf(span: Span | null, facts: readonly Fact[], end: IsoDate | null): IsoDate | null {
  if (span === null || end === null) return null;
  const said = facts.find((fact) => fact.span === span && fact.heading.start !== null);
  if (said !== undefined) return said.heading.start;
  const { year, month } = parseIso(end);
  if (span === 'year') return formatIso({ year, month: 1, day: 1 });
  if (span === 'month') return formatIso({ year, month, day: 1 });
  return span === 'quarter' ? addMonths(addDays(end, 1), -3) : null;
}
