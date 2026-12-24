import { D } from '@pb/calc';
import type { BookFinding, BookKind, BookParty } from '@pb/contracts';
import { isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import { isCompanyLike, isFundLike, isOurs, isVehicleLike, mostAre } from './contents.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookFieldType } from './kinds.js';
import { listed, say, spans } from './say.js';
import { DAY_OF, GROUPED_BY, groupedBy, IDENTITY } from './sections.js';
import { isHowFar } from './title-words.js';
import type { TermLists } from './terms.js';
import { currencyAsName } from './total-names.js';
import { roundingOf } from './totals.js';

/*
 * Rows that stand for others, the way an outline or a pivot table writes them (decision 0041,
 * D7): the name of each group on a row of its own over its rows, and often the sum of the group
 * beside it. Such a row looks like a record in every way, and taken for one it puts the group in
 * the book twice. Its place, its name or its figures tell what it is; where they leave that open,
 * a person is told.
 */

type Amount = ReturnType<typeof D>;
const ZERO: Amount = D('0');

/** A line of a table that holds something, in the order of the sheet. */
export type OutlineLine =
  /** A row that could be a record, or cash and the like listed beside the investments. */
  | { row: number; is: 'row' | 'beside' }
  /** A total, with the name of what it adds up if it says one. */
  | { row: number; is: 'total'; rest: string }
  /** Any other line, with the column that a name alone stands in. */
  | { row: number; is: 'line'; at: number | null };

export interface OutlineInput {
  kind: BookKind;
  columns: readonly ReadColumn[];
  lines: readonly OutlineLine[];
  /** Whether a cell says anything. */
  says: (row: number, column: number) => boolean;
  textOf: (row: number, column: number) => string;
  /** An amount before it is rounded, or null when the cell holds none. */
  exactOf: (row: number, column: ReadColumn) => string | null;
  known: (party: BookParty, name: string) => boolean;
  /** Whether the sheet of the file that lists a party has the name. */
  isListed: (party: BookParty, name: string) => boolean;
  /** Whether what a total says it adds up is a group of some name. */
  isTotalOf: (rest: string, name: string) => boolean;
  context: TermLists;
  /** A column says which security of a company a row is, or names them among the companies. */
  hasSecurities: boolean;
  /** The number of a row and the name of a cell, as the spreadsheet has them. */
  numberOf: (row: number) => number;
  cellOf: (row: number, column: number) => string;
}

/** A row that heads others. */
export interface Lead {
  /** The rows under it that can be records. */
  under: readonly number[];
  /** Those its figures are compared with; null when it has none, or they add in cash and the like. */
  covers: readonly number[] | null;
}

export interface Outline {
  /** Rows with a name in a column that the rows under them leave blank, with the columns they give. */
  leads: ReadonlyMap<number, Lead & { gives: readonly ReadColumn[] }>;
  /** Rows with the sum of the rows under them in the column of the names. */
  heads: ReadonlyMap<number, Lead & { at: number }>;
  /** Rows that a row over them has added up already, by that row. */
  parts: ReadonlyMap<number, number>;
  /** Rows named after what others are added up by, with the reason they are no records. */
  sums: ReadonlyMap<number, string>;
  /** The column headed as the companies' that names the vehicles under each. */
  turned: ReadColumn | null;
  findings: readonly BookFinding[];
}

const NOTHING: Outline = {
  leads: new Map(),
  heads: new Map(),
  parts: new Map(),
  sums: new Map(),
  turned: null,
  findings: [],
};

/** The kinds whose rows can be added up by what they are of. */
const ADDED_UP: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'mark',
  'statement',
  'client_commitment',
  'fund_holding',
]);
/** What a row says that is true of the rows under it too. Its words, its number and its figures are its own. */
const SHARED: ReadonlySet<BookFieldType> = new Set([
  'name',
  'term',
  'date',
  'quarter_end',
  'year',
  'currency',
  'flag',
]);
/** What a name is told to be that is a value of a list, and no name of anybody. */
const ON_LISTS: ReadonlySet<string> = new Set(Object.values(GROUPED_BY));
/** What a record is read as, by the field of its name. */
const READ_AS: Readonly<Record<string, readonly [one: string, many: string]>> = {
  company: ['a company', 'companies'],
  fund: ['a fund', 'funds'],
  client: ['a client', 'clients'],
  vehicle: ['a vehicle', 'vehicles'],
};
const A_RECORD = ['a record', 'records'] as const;
/** How many figures must prove that rows are sums, where the names bear it out and where nothing does. */
const PROOFS = { named: 2, alone: 3 };
const NAMES_SAID = 3;

const spanOf = (rows: readonly number[]): string =>
  `${new Set(rows).size === 1 ? 'row' : 'rows'} ${spans([...new Set(rows)])}`;

/** A row over a group, with the rows of it and what is listed beside them. */
interface Group {
  row: number;
  under: number[];
  beside: number[];
}

class Outliner {
  private readonly money: readonly ReadColumn[];
  private readonly identity: readonly ReadColumn[];
  /** Columns that a record lacks something without: its name, or its day. */
  private readonly needed: readonly ReadColumn[];
  /** Columns that can name a group. */
  private readonly names: readonly ReadColumn[];
  private readonly terms: readonly ReadColumn[];
  /** The column with the names of the records. */
  private readonly own: ReadColumn | undefined;
  /** The column with the day of their figures. */
  private readonly day: ReadColumn | undefined;
  /** What each name is told to be, for names that come again. */
  private readonly told = new Map<string, string | null>();

  constructor(private readonly input: OutlineInput) {
    const { kind, columns } = input;
    this.money = columns.filter(({ field }) => isMoney(field));
    this.identity = columns.filter(({ field: { key } }) => IDENTITY[kind].includes(key));
    this.needed = columns.filter(
      (column) =>
        this.identity.includes(column) ||
        (column.field.required === true && !isMoney(column.field)),
    );
    this.names = columns.filter(
      (column) =>
        SHARED.has(column.field.type) &&
        (column.field.type === 'name' || this.needed.includes(column)),
    );
    this.terms = columns.filter(({ field }) => field.type === 'term');
    const named = columns.filter(({ field }) => field.type === 'name');
    this.own = named.find((column) => this.identity.includes(column)) ?? named[0];
    this.day = columns.find(({ field }) => field.key === DAY_OF[kind]);
  }

  run(): Outline {
    const { kind, hasSecurities } = this.input;
    const leads = this.leads();
    // The securities of a company are added up as the lines of its position.
    if (!ADDED_UP.has(kind) || hasSecurities || this.own === undefined)
      return { ...NOTHING, leads };
    const parts = this.purchases();
    const found = this.inColumn(this.own, new Set([...leads.keys(), ...parts.keys()]));
    return { ...found, leads, parts: new Map([...parts, ...found.parts]) };
  }

  /* ---- What rows say ---- */

  private hasFigures(row: number): boolean {
    return this.money.some(({ index }) => this.input.says(row, index));
  }
  private filledOf(row: number, columns: readonly ReadColumn[]): number[] {
    return columns.flatMap(({ index }) => (this.input.says(row, index) ? [index] : []));
  }
  private readonly amountOf = (row: number, column: ReadColumn): Amount | null => {
    const exact = this.input.exactOf(row, column);
    return exact === null ? null : D(exact);
  };

  /** Whether a row states what some others add up to, in every amount it has, but for rounding. */
  private isSumOf(row: number, others: readonly number[]): boolean {
    let isCompared = false;
    for (const column of this.money) {
      const stated = this.input.exactOf(row, column);
      if (stated === null) continue;
      const figures = others.flatMap((other) => this.input.exactOf(other, column) ?? []);
      const sum = figures.reduce((so, figure) => so.plus(figure), ZERO);
      const off = sum.minus(stated).abs();
      if (!off.isZero()) {
        if (figures.length === 0) return false;
        if (!off.lte(roundingOf([stated, ...figures], column.style.unit))) return false;
      }
      isCompared = true;
    }
    return isCompared;
  }

  /** What the figures of a row over a group are compared with. */
  private coversOf({ row, under, beside }: Group): Lead['covers'] {
    if (!this.hasFigures(row)) return null;
    const isOfAll = beside.length > 0 && !this.isSumOf(row, under);
    return isOfAll && this.isSumOf(row, [...under, ...beside]) ? null : under;
  }
  private agrees({ row, under, beside }: Group): boolean {
    return (
      this.isSumOf(row, under) || (beside.length > 0 && this.isSumOf(row, [...under, ...beside]))
    );
  }

  /* ---- A column of its own ---- */

  /**
   * The rows that hold a name in a column the rows under them leave blank, where those name what
   * this one does not: a vehicle over companies, a company over its vehicles, a fund over days.
   */
  private leads(): Outline['leads'] {
    const all = this.leading(() => true);
    const summed = all.filter(({ row }) => this.hasFigures(row));
    const agree = summed.filter((group) => this.agrees(group));
    // A row with figures of its own that only lacks its name is no heading.
    const areSums = agree.length > 0 && agree.length * 2 >= summed.length;
    const groups =
      summed.length === 0 || areSums ? all : this.leading((row) => !this.hasFigures(row));
    return new Map(
      groups.map((group) => {
        const { row, under } = group;
        const gives = this.input.columns.filter(
          ({ index, field }) => SHARED.has(field.type) && this.input.says(row, index),
        );
        return [row, { under, covers: this.coversOf(group), gives }];
      }),
    );
  }

  private leading(canLead: (row: number) => boolean): Group[] {
    const { lines, says, kind } = this.input;
    /** The columns each such row names its group in. */
    const own = new Map<number, readonly number[]>();
    // Where a name is a whole record, a row with another name under it is one too.
    const never = BOOK_KIND_SPECS[kind].figures ? [] : this.identity.map(({ index }) => index);
    /** The rows right under the one looked at: such rows in turn, and the first that is none. */
    let under: number[] = [];
    for (const { row, is } of [...lines].reverse()) {
      if (is === 'beside') continue;
      const first = is === 'row' && canLead(row) ? under.at(-1) : undefined;
      if (first !== undefined) {
        const filled = this.filledOf(row, this.names);
        const at = filled.length > 0 ? filled : this.filledOf(row, this.terms);
        const isOver =
          at.length > 0 &&
          !at.some((column) => never.includes(column) || under.some((one) => says(one, column))) &&
          this.needed.some(({ index }) => says(first, index) && !says(row, index));
        if (isOver) own.set(row, at);
      }
      under = is !== 'row' ? [] : own.has(row) ? [row, ...under] : [row];
    }
    return this.grouped(own);
  }

  /** The rows under each such row: up to the next one that fills a column of it, or a total of it. */
  private grouped(own: ReadonlyMap<number, readonly number[]>): Group[] {
    const { lines, says, textOf, isTotalOf } = this.input;
    const groups: Group[] = [];
    let open: Group[] = [];
    const columnsOf = ({ row }: Group): readonly number[] => own.get(row) ?? [];
    const closeAt = (ends: (group: Group) => boolean): void => {
      const at = open.findIndex(ends);
      if (at >= 0) open = open.slice(0, at);
    };
    for (const line of lines) {
      const { row } = line;
      if (line.is === 'total') {
        const { rest } = line;
        const isNamed = (group: Group): boolean =>
          columnsOf(group).some((column) => isTotalOf(rest, textOf(group.row, column)));
        if (open.some(isNamed)) closeAt(isNamed);
        else open = open.slice(0, -1);
      } else if (line.is === 'line') {
        const { at } = line;
        closeAt((group) => at !== null && columnsOf(group).includes(at));
      } else if (line.is === 'beside') for (const group of open) group.beside.push(row);
      else {
        closeAt((group) => columnsOf(group).some((column) => says(row, column)));
        if (own.has(row)) {
          const group: Group = { row, under: [], beside: [] };
          groups.push(group);
          open = [...open, group];
        } else for (const group of open) group.under.push(row);
      }
    }
    return groups;
  }

  /** Rows without any name right under one that has their sum: the purchases of that position. */
  private purchases(): Map<number, number> {
    const { lines, columns, says } = this.input;
    const naming = [...this.names, ...this.needed, ...this.terms];
    const others = columns.filter(({ field }) => !isMoney(field));
    const parts = new Map<number, number>();
    let lead: number | null = null;
    let under: number[] = [];
    const close = (): void => {
      // One line of figures alone can be a total of all the rows above it.
      const isTold = under.length > 1 || under.some((row) => this.filledOf(row, others).length > 0);
      if (lead !== null && isTold && this.isSumOf(lead, under))
        for (const row of under) parts.set(row, lead);
      under = [];
    };
    for (const { row, is } of lines) {
      const isOne = is === 'row' && this.hasFigures(row);
      if (isOne && !naming.some(({ index }) => says(row, index))) {
        under.push(row);
        continue;
      }
      close();
      lead = isOne ? row : null;
    }
    close();
    return parts;
  }

  /* ---- The column of the names ---- */

  private inColumn(own: ReadColumn, taken: ReadonlySet<number>): Omit<Outline, 'leads'> {
    /**
     * The rows with figures, apart where a total, a heading or another such line stands. What is
     * of one day is no part of a sum of another. A line without one has that of the rows under it.
     */
    const days = this.daysUnder();
    const stretches: number[][] = [];
    const beside = new Set<number>();
    let byDay = new Map<string, number[]>();
    for (const { row, is } of this.input.lines) {
      const isOne = (is === 'row' || is === 'beside') && !taken.has(row);
      if (!isOne) byDay = new Map<string, number[]>();
      else if (this.hasFigures(row)) {
        const day = days.get(row) ?? '';
        const rows = byDay.get(day);
        if (rows === undefined) stretches.push(byDay.set(day, [row]).get(day) ?? []);
        else rows.push(row);
        if (is === 'beside') beside.add(row);
      }
    }
    const heads = this.byName(own, stretches, beside);
    if (heads !== null) return { ...NOTHING, heads };
    const { sums, findings } = this.summaries(own, stretches, beside);
    const without = stretches.map((rows) => rows.filter((row) => !sums.has(row)));
    const byFigures = this.byFigures(own, without, beside);
    if (byFigures !== null)
      return { ...byFigures, sums, findings: [...findings, ...byFigures.findings] };
    return { ...NOTHING, sums, findings, turned: this.isTurned(own) ? own : null };
  }

  /** The day of each row, or of the next one under it that says one. */
  private daysUnder(): ReadonlyMap<number, string> {
    const { day } = this;
    const days = new Map<number, string>();
    if (day === undefined) return days;
    let under = '';
    for (const { row } of [...this.input.lines].reverse()) {
      if (this.input.says(row, day.index)) under = this.input.textOf(row, day.index);
      days.set(row, under);
    }
    return days;
  }

  private nameOf(row: number, { index }: ReadColumn): string {
    return this.input.textOf(row, index);
  }

  /** What a name is told to be that is none of the names of the records: a vehicle, a sector. */
  private toldAs(row: number, own: ReadColumn): string | null {
    const name = this.nameOf(row, own);
    let told = this.told.get(name);
    if (told === undefined) this.told.set(name, (told = this.lookUp(name, own.field.party)));
    return told;
  }
  private lookUp(name: string, own: BookParty | undefined): string | null {
    const { kind, known, isListed, context } = this.input;
    if (name === '' || own === undefined || isListed(own, name)) return null;
    if (currencyAsName(name) !== null) return 'currency';
    const isVehicle = this.isVehicle(name, own);
    if (own === 'vehicle')
      return !isVehicle && (known('company', name) || isCompanyLike(name)) ? 'company' : null;
    for (const party of ['client', 'sponsor'] as const)
      if (party !== own && bookField(kind, party) !== undefined && known(party, name)) return party;
    const what = groupedBy(name, context);
    if (what !== null) return what;
    if (isHowFar(name)) return 'how far';
    return isVehicle && bookField(kind, 'vehicle') !== undefined ? 'vehicle' : null;
  }

  /** Groups told by the names over them, where the figures of at least half of them are sums. */
  private byName(
    own: ReadColumn,
    stretches: readonly (readonly number[])[],
    beside: ReadonlySet<number>,
  ): Outline['heads'] | null {
    interface Told extends Group {
      as: string;
    }
    const groups: Told[] = [];
    for (const rows of stretches) {
      let open: Told[] = [];
      for (const row of rows) {
        const as = beside.has(row) ? null : this.toldAs(row, own);
        if (as === null) {
          for (const group of open) (beside.has(row) ? group.beside : group.under).push(row);
          continue;
        }
        const at = open.findIndex((group) => group.as === as);
        const group: Told = { row, as, under: [], beside: [] };
        open = [...(at < 0 ? open : open.slice(0, at)), group];
        groups.push(group);
      }
    }
    const over = groups.filter(({ under }) => under.length > 0);
    const agree = over.filter((group) => this.agrees(group));
    if (agree.length === 0 || agree.length * 2 < over.length) return null;
    // A group that has nothing yet has its row all the same.
    const heads = groups.filter(({ row, under }) => under.length > 0 || this.isSumOf(row, []));
    return this.headsOf(own, heads);
  }
  private headsOf({ index: at }: ReadColumn, groups: readonly Group[]): Outline['heads'] {
    return new Map(
      groups.map((group) => [group.row, { under: group.under, covers: this.coversOf(group), at }]),
    );
  }

  /**
   * Rows named after sectors, regions or strategies, two or more in turn, or one with the same
   * sum as all rows before it: a summary of the rows, without a heading of its own.
   */
  private summaries(
    own: ReadColumn,
    stretches: readonly (readonly number[])[],
    beside: ReadonlySet<number>,
  ): Pick<Outline, 'sums' | 'findings'> {
    const { numberOf, cellOf } = this.input;
    const listOf = (row: number): string | null => {
      const told = beside.has(row) ? null : this.toldAs(row, own);
      return told !== null && ON_LISTS.has(told) ? told : null;
    };
    const runs: { by: string; rows: number[] }[] = [];
    const others: number[] = [];
    for (const rows of stretches) {
      let last: { by: string; rows: number[] } | undefined;
      for (const row of rows) {
        const by = listOf(row);
        if (by === null) {
          last = undefined;
          if (!beside.has(row)) others.push(row);
        } else if (last?.by === by) last.rows.push(row);
        else runs.push((last = { by, rows: [row] }));
      }
    }
    const [one, many] = READ_AS[own.field.key] ?? A_RECORD;
    const sums = new Map<number, string>();
    const findings: BookFinding[] = [];
    for (const { by, rows } of runs) {
      const [first = 0] = rows;
      const what = `a ${by}`;
      const before = others.filter((row) => row < first);
      const isAgain = before.length > 1 && this.haveOneSum(rows, before);
      if (others.length > 0 && (rows.length > 1 || isAgain)) {
        const reason = `It is named after ${what} and not ${one}, so it adds up other rows.`;
        for (const row of rows) sums.set(row, reason);
        continue;
      }
      const names = listed(rows.slice(0, NAMES_SAID).map((row) => `"${this.nameOf(row, own)}"`));
      const which = spans(rows.map(numberOf));
      const message =
        rows.length === 1
          ? `Row ${which} (${names}) is named after ${what} and is read as ${one}. Leave it out if it adds up other rows.`
          : `Rows ${which} (${names}${rows.length > NAMES_SAID ? ' and more' : ''}) are named after ${what} and are read as ${many}. Leave them out if they add up other rows.`;
      findings.push(
        say('named_after', 'warning', message, own.field.key, cellOf(first, own.index)),
      );
    }
    return { sums, findings };
  }

  /** Whether two groups of rows have the same sums in every column of amounts. */
  private haveOneSum(some: readonly number[], others: readonly number[]): boolean {
    const sumOf = (rows: readonly number[], column: ReadColumn): Amount =>
      rows.reduce((sum, row) => sum.plus(this.amountOf(row, column) ?? ZERO), ZERO);
    return this.money.every((column) => sumOf(some, column).eq(sumOf(others, column)));
  }

  /** Whether the rows under each name alone are the vehicles that hold it. */
  private isTurned(own: ReadColumn): boolean {
    const { lines, columns, kind } = this.input;
    const { field, index, use } = own;
    if (field.party === 'vehicle' || use.strength === 'given') return false;
    if (bookField(kind, 'vehicle') === undefined) return false;
    if (columns.some((column) => column.field.key === 'vehicle')) return false;
    const over = lines.filter((line) => line.is === 'line' && line.at === index);
    const rows = lines.filter(({ is }) => is === 'row');
    const [first] = over;
    if (first === undefined || rows.some(({ row }) => row < first.row)) return false;
    const [names, holders] = [over, rows].map((lines) =>
      lines.map(({ row }) => this.nameOf(row, own)),
    );
    return this.areHeldBy(own, names ?? [], holders ?? []);
  }
  /** Whether a name is one of our vehicles, by the file or by its form. The form of a fund is not enough. */
  private isVehicle(name: string, own: BookParty | undefined): boolean {
    const isLike = own === 'fund' ? isOurs : isVehicleLike;
    return this.input.known('vehicle', name) || isLike(name);
  }
  /**
   * Whether some names over others are what those hold. A company set up for one deal has the name
   * of a vehicle too: ours are on record, come again under the next name, or have companies over them.
   */
  private areHeldBy(
    own: ReadColumn,
    names: readonly string[],
    holders: readonly string[],
  ): boolean {
    const { party } = own.field;
    const isVehicle = (name: string): boolean => this.isVehicle(name, party);
    if (!mostAre(holders, isVehicle) || mostAre(names, isVehicle)) return false;
    if (names.some((name) => this.lookUp(name, party) !== null)) return false;
    return (
      new Set(holders).size < holders.length ||
      mostAre(names, (name) => this.isRecord(name, party)) ||
      mostAre(holders, (name) => this.input.known('vehicle', name))
    );
  }
  /** Whether a name has the form of what the records are named by. */
  private isRecord(name: string, own: BookParty | undefined): boolean {
    return own === 'fund' ? isFundLike(name) : isCompanyLike(name);
  }

  /** Groups told by their figures, where the names do not tell them; null when there are none. */
  private byFigures(
    own: ReadColumn,
    stretches: readonly (readonly number[])[],
    beside: ReadonlySet<number>,
  ): Omit<Outline, 'leads'> | null {
    const first = stretches.flat().find((row) => !beside.has(row));
    const main = this.money.find(
      (column) => first !== undefined && this.input.exactOf(first, column) !== null,
    );
    if (main === undefined) return null;
    const lines = stretches.map((rows) =>
      rows.map((row): Line => {
        let amounts: readonly (Amount | null)[] | undefined;
        return {
          row,
          isBeside: beside.has(row),
          main: this.amountOf(row, main) ?? ZERO,
          amounts: () => (amounts ??= this.money.map((column) => this.amountOf(row, column))),
        };
      }),
    );
    const outline = outlineOf(lines);
    if (outline === null) return null;
    return (
      (outline.isWhole ? this.whole(own, outline) : null) ??
      this.sayTwice(
        own,
        outline.groups.filter(({ proofs }) => proofs >= PROOFS.named),
      )
    );
  }

  /** What the rows over groups are, where every row stands in as many groups as any other. */
  private whole(own: ReadColumn, { groups, proofs }: Summed): Omit<Outline, 'leads'> | null {
    const { party } = own.field;
    const lowest = groups.filter(({ isLowest }) => isLowest);
    const members = lowest.flatMap(({ under }) => under.map((row) => this.nameOf(row, own)));
    const isOfVehicles = party === 'vehicle';
    const heads = this.headsOf(own, groups);
    const names = lowest.map(({ row }) => this.nameOf(row, own));
    const isTold = !isOfVehicles && this.isToldByTotal(lowest);
    if (!isOfVehicles && (isTold || proofs >= PROOFS.named)) {
      if (this.areHeldBy(own, names, members))
        return { ...NOTHING, heads, turned: own.use.strength === 'given' ? null : own };
      const isOne = (name: string): boolean => this.isRecord(name, party);
      if (mostAre(names, isOne) && !members.some(isOne)) {
        const higher = groups.filter(({ isLowest }) => !isLowest);
        const parts = lowest.flatMap(({ row, under }) =>
          under.map((part): [number, number] => [part, row]),
        );
        return { ...NOTHING, heads: this.headsOf(own, higher), parts: new Map(parts) };
      }
    }
    // A fund over its parallel funds has their sum too, and is no vehicle that holds them.
    const isAsGood = isTold && !(party === 'fund' && names.some(isFundLike));
    const isProven = isAsGood || proofs >= (isOfVehicles ? PROOFS.named : PROOFS.alone);
    return isProven ? { ...NOTHING, heads } : null;
  }

  /**
   * Whether the total of the table is that of the rows in the groups alone. Of all rows it would
   * be more than twice as much, so the table says itself that the rows over them are sums
   * (decision 0041, D51).
   */
  private isToldByTotal(lowest: readonly Group[]): boolean {
    const total = this.input.lines.findLast(({ is }) => is === 'total');
    if (total === undefined) return false;
    const under = lowest.flatMap((group) => group.under);
    const beside = lowest.flatMap((group) => group.beside);
    const hasFigure = this.money.some((column) => {
      const amount = this.amountOf(total.row, column);
      return amount !== null && !amount.isZero();
    });
    return hasFigure && this.agrees({ row: total.row, under, beside });
  }

  /** Says which rows give exactly the sum of the rows under them, and are read all the same. */
  private sayTwice(own: ReadColumn, groups: readonly Group[]): Omit<Outline, 'leads'> | null {
    const { numberOf, cellOf } = this.input;
    if (groups.length === 0) return null;
    const findings = groups.map(({ row, under }) => {
      const [at, parts] = [numberOf(row), spanOf(under.map(numberOf))];
      const message = `Row ${at} ("${this.nameOf(row, own)}") gives exactly what ${parts} add up to. Leave out row ${at} if it is their sum, or ${parts} if they are its parts: the book would have them twice.`;
      return say('adds_up', 'warning', message, own.field.key, cellOf(row, own.index));
    });
    return { ...NOTHING, findings };
  }
}

/* ---- Rows that have the sum of the rows under them ---- */

/** One row as its figures have it. */
interface Line {
  row: number;
  /** Cash and the like, which a sum can have in it. */
  isBeside: boolean;
  /** The amount that sums are looked for by. */
  main: Amount;
  /** What stands in each column of amounts, or null. Few rows are ever compared by all of them. */
  amounts: () => readonly (Amount | null)[];
}

interface Summed {
  groups: (Group & {
    /** How many different figures are the sum of two rows or more. */
    proofs: number;
    /** No other group stands in it. */
    isLowest: boolean;
  })[];
  isWhole: boolean;
  proofs: number;
}

/**
 * The rows that have the sum of the rows under them. In a whole outline every row is in as many
 * groups as any other; where that is not so, only the groups of two rows and more are told.
 */
function outlineOf(stretches: readonly (readonly Line[])[]): Summed | null {
  const summed = (ends: readonly ReadonlyMap<number, number>[], isWhole: boolean): Summed => {
    const groups = stretches.flatMap((lines, i) => groupsOf(lines, ends[i] ?? new Map()));
    return { groups, isWhole, proofs: groups.reduce((sum, { proofs }) => sum + proofs, 0) };
  };
  let some: Summed | null = null;
  // A group of one row has its figures twice, which two rows that are alike have too.
  for (const least of [2, 1]) {
    const looks = stretches.map((lines) => leadsIn(lines, least));
    const ends = looks.map((look) => look.ends);
    const depths = new Set(stretches.flatMap((lines, i) => depthsOf(lines, ends[i] ?? new Map())));
    const [depth, another] = depths;
    const isWhole = depth !== undefined && depth > 0 && another === undefined;
    if (isWhole) return summed(ends, true);
    some ??= summed(ends, false);
    // Without a row over a group of one, a second look would find the same.
    if (!looks.some(({ hasOfOne }) => hasOfOne)) break;
  }
  return some === null || some.groups.length === 0 ? null : some;
}

/** How many places a sum is tried at, and how far all the tries of a sheet may go for each of its rows. */
const MOST_ENDS = 8;
const MOST_STEPS = 12;

interface Look {
  /** The place after the last row that each such row adds up, by its place. */
  ends: Map<number, number>;
  /** How far the tries may still go. */
  left: number;
  /** A row was over fewer rows than were looked for. */
  hasOfOne: boolean;
}

/** The rows that add up the ones under them, found from the last row up. */
function leadsIn(lines: readonly Line[], least: number): Look {
  const ends = new Map<number, number>();
  /** The places from which the rows to the end add up to an amount, without the ones that are sums. */
  const from = new Map<string, number[]>([['0', [lines.length]]]);
  const look: Look = { ends, left: lines.length * MOST_STEPS, hasOfOne: false };
  let rest = ZERO;
  for (let place = lines.length - 1; place >= 0; place -= 1) {
    const { main: own = ZERO, isBeside = false } = lines[place] ?? {};
    const could = own.isZero() || isBeside ? undefined : from.get(rest.minus(own).toFixed());
    const end = could === undefined ? null : endOf({ lines, place, least, look }, could);
    if (end === null) rest = rest.plus(own);
    else ends.set(place, end);
    const key = rest.toFixed();
    const places = from.get(key);
    if (places === undefined) from.set(key, [place]);
    else places.push(place);
  }
  return look;
}

/** The nearest of some places up to which the rows after a row add up to it in every amount. */
function endOf(
  {
    lines,
    place,
    least,
    look,
  }: { lines: readonly Line[]; place: number; least: number; look: Look },
  places: readonly number[],
): number | null {
  const stated = lines[place]?.amounts() ?? [];
  for (const end of places.slice(-MOST_ENDS).reverse()) {
    let sums = stated.map((): Amount => ZERO);
    let count = 0;
    let at = place + 1;
    while (at < end && look.left > 0) {
      const amounts = lines[at]?.amounts() ?? [];
      sums = sums.map((sum, i) => sum.plus(amounts[i] ?? ZERO));
      count += 1;
      look.left -= 1;
      at = look.ends.get(at) ?? at + 1;
    }
    if (at === end && count < least) look.hasOfOne = true;
    if (at !== end || count < least) continue;
    if (!stated.every((amount, i) => amount === null || amount.eq(sums[i] ?? ZERO))) continue;
    // Rows of nothing right after them are of the same group.
    while (at < lines.length && isNought(lines[at])) at += 1;
    return at;
  }
  return null;
}
const isNought = (line: Line | undefined): boolean =>
  line?.amounts().every((amount) => amount === null || amount.isZero()) ?? false;

/** In how many groups each row stands that is no sum. */
function depthsOf(lines: readonly Line[], ends: ReadonlyMap<number, number>): number[] {
  const depths: number[] = [];
  let open: number[] = [];
  lines.forEach(({ isBeside }, place) => {
    open = open.filter((end) => end > place);
    const end = ends.get(place);
    if (end !== undefined) open.push(end);
    else if (!isBeside) depths.push(open.length);
  });
  return depths;
}

function groupsOf(lines: readonly Line[], ends: ReadonlyMap<number, number>): Summed['groups'] {
  return [...ends].reverse().map(([place, end]) => {
    const group: Group = { row: lines[place]?.row ?? 0, under: [], beside: [] };
    let isLowest = true;
    lines.slice(place + 1, end).forEach(({ row, isBeside }, i) => {
      if (ends.has(place + 1 + i)) isLowest = false;
      else (isBeside ? group.beside : group.under).push(row);
    });
    let count = 0;
    for (let at = place + 1; at < end; at = ends.get(at) ?? at + 1) count += 1;
    const stated = (lines[place]?.amounts() ?? []).flatMap((amount) =>
      amount === null || amount.isZero() ? [] : [amount.toFixed()],
    );
    return { ...group, proofs: count > 1 ? new Set(stated).size : 0, isLowest };
  });
}

/** What the rows of a table are to each other, where one stands for others. */
export const outlineRows = (input: OutlineInput): Outline => new Outliner(input).run();
