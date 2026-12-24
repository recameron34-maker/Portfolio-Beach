import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { normalizeName } from '../linking.js';
import { isCompanyLike, isFundLike, isNumbered, isOurs, mostAre } from './contents.js';
import { canMeanAll, meansAll } from './total-names.js';

/*
 * A total under a name of its own (decision 0041, D51): "All investments", "Overall", "Portfolio",
 * or the name of the vehicle under its companies. Read as a company it puts everything in the book
 * twice. It is told by its name where that can mean nothing else, and otherwise by its figures:
 * each is exactly the sum over the rows above it, and its name is none that a record there has. A
 * row that could be a company stays one, and is pointed out (unsaid-totals.ts).
 */

/** A line of a table as the search has it, in the order of the sheet. */
export interface NamedLine {
  /** Zero-based. */
  row: number;
  /** A heading or a total ends what the next total adds up. */
  is: 'record' | 'total' | 'heading';
  /** What stands in the column of the names. */
  name: string;
  /** What the row says besides its name and its figures, by column: words and days. */
  says: ReadonlyMap<number, string>;
}

export interface NamedTotalsInput {
  lines: readonly NamedLine[];
  /** The figures of a row, one for each column of amounts, null where it has none. */
  figuresOf: (row: number) => readonly (DecimalValue | null)[];
  /** How far a figure can be from the sum of some others by rounding, in a column of amounts. */
  roundingOf: (column: number, figures: readonly DecimalValue[]) => DecimalValue;
  /** The columns whose words part the sums: the currency, the type, the day, and whose they are. */
  parts: readonly number[];
  /** Those of them that name a party beside the record: its vehicle, its client. */
  parties: ReadonlySet<number>;
  /** The records are vehicles of ours themselves. */
  areOurs: boolean;
  /** Whether the file knows a name as one of our vehicles, or lists it as a record of this sort. */
  isVehicle: (name: string) => boolean;
  isListed: (name: string) => boolean;
}

/** What makes a row look like a total. */
type Look =
  /** Its name can mean nothing else. */
  | 'said'
  /** Its name can mean all the rows, or is that of the vehicle they are in. */
  | 'ours'
  /** Its name has a number, and the ones of the rows over it have none: "Fund II" under companies. */
  | 'numbered'
  /** It leaves blank what every row over it says. */
  | 'blank'
  /** The word for all stands where the vehicle of the others is: "All vehicles" beside a company. */
  | 'across';

const isSame = (one: string, other: string): boolean => normalizeName(one) === normalizeName(other);
/** A look that so many rows have tells nothing, and a list of thousands is read as fast as before. */
const MOST_LOOKED_AT = 50;

class Search {
  private readonly records: readonly NamedLine[];
  private readonly found = new Map<number, readonly number[]>();
  /** The records of each name so far, for a total over the vehicles of one company. */
  private readonly named = new Map<string, NamedLine[]>();
  /** Whether a text means all, for the vehicles that come again on thousands of rows. */
  private readonly means = new Map<string, boolean>();
  private readonly areOfOurs: boolean;
  private readonly areNumbered: boolean;

  constructor(private readonly input: NamedTotalsInput) {
    this.records = input.lines.filter(({ is }) => is === 'record');
    const names = this.records.map(({ name }) => name);
    this.areOfOurs = input.areOurs || mostAre(names, (name) => this.isOurVehicle(name));
    this.areNumbered = input.areOurs || mostAre(names, isNumbered);
  }

  private meansAll(text: string): boolean {
    const known = this.means.get(text) ?? meansAll(text);
    this.means.set(text, known);
    return known;
  }

  private isOurVehicle(name: string): boolean {
    return isOurs(name) || this.input.isVehicle(name);
  }

  private lookOf({ name, says }: NamedLine): Look | null {
    const { parties, isListed } = this.input;
    if (name === '') return null;
    if (this.meansAll(name)) return 'said';
    for (const column of parties) if (this.meansAll(says.get(column) ?? '')) return 'across';
    if (isListed(name)) return null;
    if (canMeanAll(name) || (!this.areOfOurs && this.isOurVehicle(name))) return 'ours';
    if (isCompanyLike(name)) return null;
    if (!this.areNumbered && isNumbered(name) && !isFundLike(name)) return 'numbered';
    return isFundLike(name) ? null : 'blank';
  }

  /** The rows of some that a line can add up: those of its currency, its day and its vehicle, where it says them. */
  private over(line: NamedLine, look: Look, above: readonly NamedLine[]): readonly NamedLine[] {
    const { parts, parties } = this.input;
    let rows = above;
    for (const part of parts) {
      const text = line.says.get(part);
      if (text === undefined || (look === 'across' && parties.has(part))) continue;
      const same = rows.filter(({ says }) => isSame(says.get(part) ?? '', text));
      if (same.length > 0) rows = same;
    }
    return rows;
  }

  /** Whether a line states what some others add up to, in every figure it gives. */
  private addsUp(line: NamedLine, look: Look, over: readonly NamedLine[]): boolean {
    const { figuresOf, roundingOf } = this.input;
    const own = figuresOf(line.row);
    const others = over.map(({ row }) => figuresOf(row));
    const differ = new Set<string>();
    for (const [column, stated] of own.entries()) {
      if (stated === null) continue;
      const figures = others.flatMap((figure) => figure[column] ?? []);
      const sum = figures.reduce((so, figure) => so.plus(figure), D('0'));
      const off = sum.minus(stated).abs();
      const isLoose = look === 'ours' && figures.length > 0;
      if (!off.isZero() && !(isLoose && off.lte(roundingOf(column, [stated, ...figures]))))
        return false;
      if (!stated.isZero()) differ.add(stated.toFixed());
    }
    // One figure that agrees with two others can be a chance; two figures, or three rows, are none.
    if (differ.size === 0) return false;
    if (look === 'said' || look === 'across') return true;
    if (look === 'ours') return differ.size > 1 || over.length > 2;
    return over.length > 1 && (differ.size > 1 || (look === 'numbered' && over.length > 2));
  }

  /** Whether a line leaves blank something that every row over it says. */
  private leavesBlank(line: NamedLine, over: readonly NamedLine[]): boolean {
    const [first] = over;
    return [...(first?.says.keys() ?? [])].some(
      (column) => !line.says.has(column) && over.every(({ says }) => says.has(column)),
    );
  }

  /** The rows a line is the total of: the ones since the last total or heading, of its vehicle, or all. */
  private coverOf(
    line: NamedLine,
    look: Look,
    since: number,
    at: number,
  ): readonly NamedLine[] | null {
    const all =
      look === 'across' ? (this.named.get(normalizeName(line.name)) ?? []) : this.kept(at);
    const near = all.filter(({ row }) => row > since);
    const own =
      look === 'ours'
        ? all.filter(({ says }) => [...says.values()].some((text) => isSame(text, line.name)))
        : [];
    for (const above of [near, own, all]) {
      const over = this.over(line, look, above);
      if (over.length === 0 || (look === 'blank' && !this.leavesBlank(line, over))) continue;
      if (this.addsUp(line, look, over)) return over;
    }
    return null;
  }

  /** The first records of the table, without those that were found to be totals. */
  private kept(count: number): NamedLine[] {
    return this.records.slice(0, count).filter(({ row }) => !this.found.has(row));
  }

  /** What each row that may be a total looks like. */
  private looks(): ReadonlyMap<NamedLine, Look> {
    const looks = new Map<NamedLine, Look>();
    const times = new Map<Look, number>();
    const first = this.records[0];
    for (const line of this.records) {
      const look = this.lookOf(line);
      if (look === null) continue;
      // What the first row says is what every row over a total does.
      if (look === 'blank' && !this.leavesBlank(line, first === undefined ? [] : [first])) continue;
      looks.set(line, look);
      times.set(look, (times.get(look) ?? 0) + 1);
    }
    for (const [line, look] of looks)
      if (look !== 'said' && look !== 'across' && (times.get(look) ?? 0) > MOST_LOOKED_AT)
        looks.delete(line);
    return looks;
  }

  run(): ReadonlyMap<number, readonly number[]> {
    const looks = this.looks();
    if (looks.size === 0) return this.found;
    let since = -1;
    let at = 0;
    for (const line of this.input.lines) {
      if (line.is !== 'record') {
        since = line.row;
        continue;
      }
      const look = looks.get(line);
      const cover = look === undefined ? null : this.coverOf(line, look, since, at);
      at += 1;
      if (cover !== null || look === 'said') {
        this.found.set(
          line.row,
          (cover ?? []).map(({ row }) => row),
        );
        since = line.row;
        continue;
      }
      const key = normalizeName(line.name);
      const same = this.named.get(key);
      if (same === undefined) this.named.set(key, [line]);
      else same.push(line);
    }
    return this.found;
  }
}

/**
 * The rows that are totals under a name of their own, each with the rows it adds up; none of them
 * where its name says that it is one and its figures do not agree.
 */
export const namedTotals = (input: NamedTotalsInput): ReadonlyMap<number, readonly number[]> =>
  new Search(input).run();
