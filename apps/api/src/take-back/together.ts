import { FIELDS, NEVER_EMPTY, RECORD_TABLE } from '../join/tables.js';
import { UNTOLD } from './events.js';
import type { GoesBack } from './stack.js';
import { FILLED } from './tables.js';
import type { OutTableName } from './tables.js';

/*
 * Values of one record that say something only together (decision 0041 D39): a share and the day it
 * was told of, a city and its country, the answer a deal was given with its day, its reason and what
 * was received. Each goes back by itself, so where somebody gave one of them another value since,
 * the rest would go back from under it and leave what nobody ever said: 74% of a day on which it was
 * 60%, or money received on a deal that was passed. Such a record stays as it is until what came
 * after is taken back too.
 */

interface Together {
  /** Any of them makes the others say something else. */
  key: readonly string[];
  /** What is said of those, each by itself: two of these may be put right on their own. */
  of: readonly string[];
}

/**
 * What a join takes over together (join/tables.ts), but for amounts, which hold on to the currency
 * they were given in (said.ts), and for two days in their order, which fits.ts asks for.
 */
const TAKEN_TOGETHER = (Object.keys(FIELDS) as (keyof typeof FIELDS)[]).flatMap((kind) =>
  FIELDS[kind].flatMap(({ fields, inOrder }): [string, Together][] => {
    const columns = Object.values(fields).flat();
    const isPair =
      Object.keys(fields).length > 1 &&
      inOrder === undefined &&
      !columns.some((column) => NEVER_EMPTY.has(column));
    return isPair
      ? [[RECORD_TABLE[kind], { key: columns.filter((one) => !FILLED.includes(one)), of: [] }]]
      : [];
  }),
);
const TOGETHER: readonly (readonly [table: string, Together])[] = [
  ...TAKEN_TOGETHER,
  [
    'deal.opportunity',
    {
      key: ['outcome', 'stage'],
      of: ['decided_on', 'pass_reason_code', 'pass_note', 'asked_amount', 'received_amount'],
    },
  ],
];

/** When something gave a column the value it has, or null when it is the first one again. */
export type Standing = (column: string) => number | null;

/**
 * Since when something that goes with a value the file gave says another one, so that the record
 * stays as it is; null when all of it may go back.
 */
export function boundSince(
  table: OutTableName,
  columns: ReadonlyMap<string, GoesBack>,
  standing: Standing,
): number | null {
  const isBack = (column: string): boolean => columns.get(column)?.what === 'back';
  /** When it was given since, by something else than the file. */
  const since = (column: string, after: number): number | null => {
    const goes = columns.get(column);
    if (goes?.what === 'back') return null;
    if (goes?.what === 'keeps') return goes.since;
    const at = standing(column);
    return at !== null && at > after ? at : null;
  };
  const times = TOGETHER.flatMap(([of, { key, of: said }]) => {
    if (of !== table) return [];
    const [keysBack, saidBack] = [key.filter(isBack), said.filter(isBack)];
    if (keysBack.length + saidBack.length === 0) return [];
    const first = Math.min(
      ...[...keysBack, ...saidBack].map((column) => standing(column) ?? UNTOLD),
    );
    const others = keysBack.length > 0 ? [...key, ...said] : key;
    return others.flatMap((column) => since(column, first) ?? []);
  });
  return times.length === 0 ? null : Math.max(...times);
}
