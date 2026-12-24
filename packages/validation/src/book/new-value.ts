import { dateWords } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { namedAt } from './columns.js';
import { contentsOf } from './contents.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import type { ColumnUse } from './recognize.js';
import { factsAround, tabAndFile, titlesOf } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * The value a committee settled on (decision 0041, D51). Its list has the value of the quarter
 * before with its day, what was proposed, and the outcome under one word: "Approved", "Final",
 * "New". The new one is the value, and it is of the day the title gives. The first column with a
 * day was read before, so last quarter's value went on record in the place of the new one.
 */

const VALUE = 'value';
/** The outcome and what was put to the committee, as the core of a heading has them. */
const OUTCOME: ReadonlySet<string> = new Set(
  'approved|final|agreed|confirmed|adopted|ratified|new|revized|updated'.split('|'),
);
const PROPOSAL: ReadonlySet<string> = new Set(
  'proposed|recommended|suggested|submitted'.split('|'),
);
const THE_WORD =
  /\b(approved|final|agreed|confirmed|adopted|ratified|new|revised|updated|proposed|recommended|suggested|submitted)\b/i;
const SAYS_OUTCOME =
  /\b(?:approved|final|finali[sz]ed|agreed|confirmed|adopted|ratified|new|revised|updated)\b/i;
const NOT_SETTLED =
  /\b(?:proposed|recommended|suggested|submitted|draft|preliminary|estimated?)\b/i;
/** A title that says the figures are values, and no commitments. */
const OF_VALUES = /\b(?:marks?|valuations?|fair values?|carrying values?|values|navs?|fmvs?)\b/i;
/** What says only that a figure is a value, and not whose. */
const PLAIN: ReadonlySet<string> = new Set(
  'value|fair value|nav|fmv|fv|market value|mark|valuation|carrying value|carried'.split('|'),
);
/** The fields that stand right of what was approved for an investment: what of it was paid. */
const OF_AN_AMOUNT = ['paidIn', 'committed', 'unfunded', 'cost'];

const says = (heading: Heading, fields: readonly string[]): boolean =>
  fieldsOfHeading('holding', heading).some(
    ({ field, strength }) => field !== null && fields.includes(field) && strength === 'strong',
  );
const dayOfTitle = (table: GridTable, kind: BookKind, fileName: string): string | null =>
  factsAround(table, kind, fileName).days[0]?.value ?? null;

/** The table with "Approved" and "Proposed" called values, where what stands around them says so. */
export function withValuesSaid(table: GridTable, fileName: string): GridTable {
  const contents = contentsOf(table);
  const isOfAmounts = ({ index }: TableColumn): boolean => {
    const { numbers = 0, filled = 0 } = contents.get(index) ?? {};
    return numbers > 0 && numbers * 2 > filled;
  };
  const isBare = ({ heading: { core } }: TableColumn): boolean =>
    OUTCOME.has(core) || PROPOSAL.has(core);
  const bare = table.columns.filter((column) => isBare(column) && isOfAmounts(column));
  const outcome = bare.find(({ heading }) => OUTCOME.has(heading.core));
  if (outcome === undefined) return table;
  const others = table.columns.filter((column) => !bare.includes(column) && isOfAmounts(column));
  if (others.some(({ index, heading }) => index > outcome.index && says(heading, OF_AN_AMOUNT)))
    return table;
  const at = outcome.heading.period ?? dayOfTitle(table, 'mark', fileName);
  const isBefore = ({ index, heading: { period }, heading }: TableColumn): boolean =>
    index < outcome.index &&
    (heading.flags.has('earlier') ||
      (says(heading, [VALUE]) && period !== null && (at === null || period < at)));
  const lines = [...titlesOf(table), ...tabAndFile(table, fileName).map(({ text }) => text)];
  const isOnlyValue =
    !others.some(({ heading }) => says(heading, [VALUE])) &&
    lines.some((text) => OF_VALUES.test(text));
  if (!others.some(isBefore) && !isOnlyValue) return table;
  const asValue = (heading: Heading): Heading => ({
    ...readHeading(heading.text.replace(THE_WORD, '$1 value')),
    text: heading.text,
  });
  return {
    ...table,
    columns: table.columns.map((column) =>
      bare.includes(column) ? { ...column, heading: asValue(column.heading) } : column,
    ),
  };
}

/** Reads the new value where the one that is read has the day of an earlier quarter in its heading. */
export function takeNewValue(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
  fileName: string,
): void {
  if (bookField(kind, VALUE) === undefined) return;
  const old = uses.find(({ field }) => field === VALUE);
  const day = old?.column.heading.period ?? null;
  if (old === undefined || day === null || old.strength === 'given') return;
  // With a day on each row, that is the day of what stands on it.
  if (uses.some(({ field }) => field === 'asOf')) return;
  const at = dayOfTitle(table, kind, fileName);
  if (at !== null && at <= day) return;
  const others = uses.filter(
    ({ field, strength, second, column: { heading } }) =>
      field === null &&
      strength !== 'given' &&
      second?.field === VALUE &&
      heading.period === null &&
      heading.yearless === null &&
      !NOT_SETTLED.test(heading.text),
  );
  const isPlain = ({ column: { heading } }: ColumnUse): boolean =>
    PLAIN.has(heading.core) && PLAIN.has(old.column.heading.core);
  const taken =
    others.find(({ column }) => SAYS_OUTCOME.test(column.heading.text)) ??
    (at === null ? undefined : others.find(isPlain));
  if (taken === undefined) return;
  const strength = taken.second?.strength ?? 'strong';
  Object.assign(taken, { field: VALUE, strength, reason: null });
  delete taken.second;
  delete taken.unknown;
  delete taken.differs;
  delete old.second;
  delete old.differs;
  const reason = `it is of ${dateWords(day)}, and ${namedAt(taken.column)} gives the value after it`;
  Object.assign(old, { field: null, strength: null, reason });
}
