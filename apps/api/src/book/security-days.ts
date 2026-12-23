import { D } from '@pb/calc';
import type { BookChange, BookFinding, BookValues } from '@pb/contracts';
import { NOTE_TYPES, SECURITY_TERM_FIELDS } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtDollars, fmtPerShare, fmtQuantity } from '../common/format.js';
import { entityName, labelOf, rowWords } from './model.js';
import type {
  CountOnRecord,
  DraftRow,
  Facts,
  SecurityClass,
  SecurityWrite,
  TermsOnRecord,
  Text,
} from './model.js';
import { typeOfClass } from './security-classes.js';
import type { ClassHere, PositionClasses } from './security-classes.js';
import {
  PAID_AS_DIVIDEND,
  PURCHASE,
  SALE,
  SPLIT,
  chainOf,
  heldOn,
  perShare,
} from './security-holdings.js';
import type { HeldFrom, Moved, Total } from './security-holdings.js';
import { PAID_IN_SHARES, isSome, laidOver, readTerms } from './security-terms.js';
import type { Told } from './security-terms.js';

/*
 * The rows of a file about one class, read day by day (decision 0041, D21): the terms of a day laid
 * over those before it, what is held from then on, and how many shares there are of the class. Rows
 * of one class and one day say one thing together. Nothing is kept here: each row is answered with
 * what it would write, what that changes and what it is told, so a row that cannot be read is taken
 * out and the others are read again without it.
 */

export interface Found {
  told: Told[];
  changes: BookChange[];
  writes: SecurityWrite[];
  /** New classes that its terms name. */
  needs: SecurityClass[];
  /** Figures that follow from the ones the row gives, to be shown with them. */
  worked: BookValues;
}

export interface ClassRead {
  found: ReadonlyMap<DraftRow, Found>;
  /** The terms in effect from each day on which some are stated, by day. */
  inEffect: readonly { from: string; terms: Facts }[];
}

/** A day on which terms of the class are stated: on record, by rows of the file, or by both. */
interface Day {
  date: string;
  /** The version on record that the rows go into; it had another day when its form moves it here. */
  own: TermsOnRecord | null;
  rows: DraftRow[];
}

/** A figure of a day with the first row to give it. Null when its form takes it out. */
interface Given {
  value: Text;
  row: DraftRow;
}

/** What is held from a day on, before it is known what that makes of the days around it. */
interface Holding {
  by: DraftRow;
  day: Day;
  stated: HeldFrom;
  /** What the record has for that day. */
  onRecord: Total | null;
}

const HOLDING = ['sharesHeld', 'cost', 'costPerShare'] as const;
/** How far a cost and a price may be apart: a cent a share. */
const A_CENT = '0.01';
const SHARE_PLACES = 8;

/** What the row itself says of a field: undefined when it says nothing, null when its form empties it. */
export function saidOf(row: DraftRow, field: string): Text | undefined {
  if (!row.given.has(field)) return undefined;
  return row.values[field] ?? (row.recordId === null ? undefined : null);
}

/** What a form shows of a figure, when it says something of the shares held: the others it shows stand. */
function shownOf(row: DraftRow, field: string): Text | undefined {
  return row.recordId === null ? saidOf(row, field) : (row.values[field] ?? saidOf(row, field));
}

/** A number of shares that is written as an amount of money: the reader says so beside it. */
const inMoney = (row: DraftRow, ...fields: string[]): BookFinding | undefined =>
  row.findings.find((f) => f.code === 'face_amount' && fields.includes(f.field ?? ''));

/** The rows about a class by the day they speak of; the rows come with their day known. */
function daysOf(here: ClassHere, rows: readonly DraftRow[]): Day[] {
  const days = new Map<string, Day>();
  const at = (date: string): Day => {
    const day = days.get(date) ?? { date, own: null, rows: [] };
    days.set(date, day);
    return day;
  };
  for (const version of here.on?.terms ?? []) {
    const form = rows.find((row) => row.recordId === version.id);
    at(form?.values.termsFrom ?? version.from).own = version;
  }
  for (const row of rows) at(row.values.termsFrom ?? '').rows.push(row);
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Reads the rows of a class together; `label` gives the words of a code of a list. */
export function readClass(
  classes: PositionClasses,
  here: ClassHere,
  rows: readonly DraftRow[],
  label: (code: string) => string,
): ClassRead {
  const reader = new Reader(classes, here, rows, label);
  const inEffect: { from: string; terms: Facts }[] = [];
  let before: Facts = {};
  const days = daysOf(here, rows);
  for (const day of days) {
    const terms = reader.terms(day, before);
    reader.besides(day, inEffect.at(-1)?.from ?? null);
    reader.holding(day, before, terms);
    reader.count(day);
    before = laidOver(before, terms);
    inEffect.push({ from: day.date, terms: before });
  }
  reader.movements();
  reader.keptUp(days, inEffect);
  return { found: reader.found, inEffect };
}

class Reader {
  readonly found: ReadonlyMap<DraftRow, Found>;
  private readonly cls: SecurityClass;
  private readonly holdings: Holding[] = [];

  constructor(
    private readonly classes: PositionClasses,
    private readonly here: ClassHere,
    rows: readonly DraftRow[],
    private readonly label: (code: string) => string,
  ) {
    this.cls = here.cls;
    this.found = new Map(
      rows.map((row) => [row, { told: [], changes: [], writes: [], needs: [], worked: {} }]),
    );
  }

  private of(row: DraftRow): Found {
    const found = this.found.get(row);
    if (found === undefined) throw new Error('a row that is not read here');
    return found;
  }

  private tell(
    row: DraftRow,
    severity: Told['severity'],
    code: string,
    field: string,
    message: string,
  ): void {
    this.of(row).told.push({ severity, code, field, message });
  }

  /**
   * Whether the rows of one day agree on a figure: the first to give it is held against every later
   * one. Two figures cannot both be right; of two notes the first is kept.
   */
  private agrees(
    said: Map<string, Given>,
    field: string,
    given: Given,
    date: string,
    hint = '',
  ): boolean {
    const first = said.get(field);
    if (first === undefined) {
      said.set(field, given);
      return true;
    }
    if (first.value === given.value) return true;
    const { row } = given;
    const what = CALLED[field] ?? labelOf(row, field).toLowerCase();
    const about = `${rowWords(first.row, row)} gives another ${what} for ${entityName(this.cls)} from ${fmtDate(date)}`;
    if (field === 'note')
      this.tell(row, 'note', 'rows_differ', field, `${about}: that one is kept.`);
    else
      this.tell(row, 'error', 'rows_disagree', field, `${about}. Correct one of the two.${hint}`);
    return false;
  }

  /** The figures of a day that several rows may give, each with the first row to do so. */
  private figures(
    day: Day,
    fields: readonly string[],
    { hint = '', of = saidOf }: { hint?: string; of?: typeof saidOf } = {},
  ): Map<string, Given> {
    const said = new Map<string, Given>();
    for (const row of day.rows)
      for (const field of fields) {
        const value = of(row, field);
        if (value !== undefined) this.agrees(said, field, { value, row }, day.date, hint);
      }
    return said;
  }

  /* ---- The terms of a day ---- */

  /** What the class says of itself on that day, with what its rows add; the rows are told what they lack. */
  terms(day: Day, before: Facts): Facts {
    const { own, date } = day;
    const said = new Map<string, Given>();
    let terms: Facts = own?.terms ?? {};
    for (const row of day.rows) {
      const found = this.of(row);
      const read = readTerms({
        stated: this.stated(row),
        held: terms,
        before,
        securityType: typeOfClass(this.cls),
        label: this.label,
        inMoney: inMoney(row, 'sharesHeld', 'sharesOutstanding') !== undefined,
      });
      found.told.push(...read.told);
      this.countedInMoney(row, laidOver(laidOver(before, terms), read.terms));
      const kept: Facts = {};
      for (const [field, value] of Object.entries(read.terms)) {
        const held = own?.terms[field] ?? null;
        if (!this.agrees(said, field, { value, row }, date) || held === value) continue;
        kept[field] = value;
        if (own !== null)
          found.changes.push({
            label: `${labelOf(row, field)} from ${fmtDate(date)}`,
            field,
            before: this.shown(field, held),
            after: this.shown(field, value),
          });
      }
      const moves = own !== null && row.recordId === own.id && own.from !== date;
      if (moves)
        found.changes.unshift({
          label: labelOf(row, 'termsFrom'),
          field: 'termsFrom',
          before: own.from,
          after: date,
        });
      if (own === null || moves || Object.keys(kept).length > 0)
        found.writes.push({
          what: 'terms',
          cls: this.cls,
          from: date,
          nameInDocuments: row.given.has('securityClass')
            ? (row.values.securityClass ?? null)
            : null,
          terms: kept,
          replaces: own,
        });
      const [first] = day.rows;
      if (first !== undefined && first !== row)
        this.tell(
          row,
          'note',
          'same_record',
          'securityClass',
          `${rowWords(first, row)} is about the same class from that day: the two are kept as one.`,
        );
      terms = { ...terms, ...read.terms };
    }
    return terms;
  }

  /** The terms a row states, with the class it converts into as the record points at it. */
  private stated(row: DraftRow): Facts {
    const stated: Facts = {};
    for (const field of SECURITY_TERM_FIELDS) {
      const value = saidOf(row, field);
      if (value === undefined) continue;
      const points = field === 'convertsInto' && value !== null;
      const held = points ? this.convertsInto(row, value) : value;
      if (!points || held !== null) stated[field] = held;
    }
    return stated;
  }

  private convertsInto(row: DraftRow, name: string): Text {
    const into = this.classes.named(name);
    if (into === this.here)
      this.tell(
        row,
        'error',
        'converts_into_itself',
        'convertsInto',
        `This is ${this.cls.name} itself. Name the class that one of these becomes, or leave it empty.`,
      );
    else if (into === null)
      this.tell(
        row,
        'error',
        'unknown_class',
        'convertsInto',
        this.classes.hasNone(name, this.here),
      );
    else {
      if (!into.cls.onRecord) this.of(row).needs.push(into.cls);
      return into.cls.id;
    }
    return null;
  }

  /** A term as a person reads it: a class by its name. */
  private shown(field: string, value: Text): Text {
    if (field !== 'convertsInto' || value === null) return value;
    return this.classes.byId(value)?.cls.name ?? value;
  }

  /** Only a note is counted in dollars, and only when one of them is one dollar of it. */
  private countedInMoney(row: DraftRow, terms: Facts): void {
    const votes = inMoney(row, 'votesPerShare');
    const shares = inMoney(row, 'sharesHeld', 'sharesOutstanding');
    const isNote = NOTE_TYPES.includes(typeOfClass(this.cls));
    for (const found of [votes, isNote ? undefined : shares])
      if (found !== undefined) {
        const field = found.field ?? 'sharesHeld';
        this.tell(
          row,
          'error',
          'not_an_amount',
          field,
          `${labelOf(row, field)} is written as an amount of money${field === 'votesPerShare' ? '' : ', and this class is not a note'}. Give the number.`,
        );
      }
    const price = terms.issuePrice ?? null;
    if (isNote && shares !== undefined && price !== null && !D(price).equals('1'))
      this.tell(
        row,
        'error',
        'face_or_count',
        shares.field ?? 'sharesHeld',
        `The amount is given in dollars, and one of these notes was issued at ${fmtPerShare(price)}. Give how many notes there are, or 1 as the issue price.`,
      );
  }

  /** What new terms stand beside: said once, because a day that is a slip makes a second set of them. */
  besides(day: Day, previous: string | null): void {
    const [row] = day.rows;
    if (row === undefined || day.own !== null) return;
    const next = this.here.on?.terms.find(({ from }) => from > day.date)?.from ?? null;
    const known = previous ?? next;
    if (known === null) return;
    const [on, from] = [fmtDate(day.date), fmtDate(known)];
    this.tell(
      row,
      'note',
      'other_terms',
      'termsFrom',
      previous === null
        ? `The record has terms from ${from} on. These are for the time before, from ${on}. If the day is a slip, correct it.`
        : `These hold from ${on} on, beside the ones from ${from}: what is left empty here stays as it was. If the day is a slip, correct it.`,
    );
  }

  /* ---- What is held ---- */

  /** What the rows say is held from that day on; a form that moves its record takes its shares along. */
  holding(day: Day, before: Facts, terms: Facts): void {
    const { rows, own, date } = day;
    const record = this.here.on?.movements ?? [];
    const at = own?.from ?? date;
    const figures = this.figures(day, HOLDING, {
      hint: ' Two purchases of one class go in one row, with all the shares and what they cost.',
      of: shownOf,
    });
    const gives = rows.find((row) => HOLDING.some((field) => saidOf(row, field) !== undefined));
    const moves = at !== date && record.some((movement) => movement.date === at);
    const by = gives ?? (moves ? rows.find((row) => row.recordId === own?.id) : undefined);
    if (by === undefined) return;
    const onRecord = heldOn(record, at);
    const total = gives === undefined ? { total: onRecord } : this.total(by, figures, onRecord);
    if (total === null) return;
    this.holdings.push({
      by,
      day,
      onRecord,
      stated: {
        date,
        was: at === date ? null : at,
        restated: isRestated(before, terms),
        paysInShares: PAID_IN_SHARES.has(terms.dividendForm ?? before.dividendForm ?? null),
        ...total,
      },
    });
  }

  /** The shares and what they cost from the figures given; null when these do not say it, which the row is told. */
  private total(
    row: DraftRow,
    figures: ReadonlyMap<string, Given>,
    onRecord: Total | null,
  ): Pick<HeldFrom, 'total' | 'costTakenOut'> | null {
    const said = figures.get('sharesHeld')?.value;
    const cost = figures.get('cost')?.value ?? null;
    const price = figures.get('costPerShare')?.value ?? null;
    if (said === null) {
      if (cost === null && price === null) return { total: null };
      return this.asksForShares(row, cost !== null);
    }
    const shares = said ?? this.sharesOf(row, cost, price, onRecord);
    if (shares === null) return null;
    if (D(shares).isZero()) {
      if (cost === null || D(cost).isZero()) return { total: { shares, cost: '0' } };
      this.tell(
        row,
        'error',
        'cost_without_shares',
        'cost',
        `No shares are held, and a cost of ${fmtDollars(cost)} is given. Correct one of the two. The cost is that of the shares still held.`,
      );
      return null;
    }
    if (cost !== null && price !== null) {
      const each = D(cost).div(shares);
      if (each.minus(price).abs().gt(A_CENT)) {
        this.tell(
          row,
          'error',
          'cost_disagrees',
          'costPerShare',
          `${fmtQuantity(shares)} shares that cost ${fmtDollars(cost)} cost ${fmtPerShare(each.toFixed())} each, and the cost per share says ${fmtPerShare(price)}. Correct one of the three.`,
        );
        return null;
      }
    }
    if (cost !== null || price === null)
      return {
        total: { shares, cost },
        costTakenOut: figures.get('cost')?.value === null && price === null,
      };
    const worked = D(shares).times(price).toFixed(2);
    this.of(row).worked.cost = worked;
    this.tell(
      row,
      'note',
      'cost_worked_out',
      'cost',
      `The cost follows from the others: ${fmtQuantity(shares)} shares at ${fmtPerShare(price)} cost ${fmtDollars(worked)}.`,
    );
    return { total: { shares, cost: worked } };
  }

  /** How many shares a cost is of, when the row does not say: what a price makes of it, else what is held. */
  private sharesOf(row: DraftRow, cost: Text, price: Text, onRecord: Total | null): Text {
    const held = onRecord === null || D(onRecord.shares).isZero() ? null : onRecord.shares;
    if (held !== null && (cost === null || price === null)) return held;
    if (cost === null || price === null || D(price).isZero() || D(cost).isZero()) {
      this.asksForShares(row, cost !== null);
      return null;
    }
    const exact = D(cost).div(price);
    const whole = exact.toDecimalPlaces(0);
    const fits = !whole.isZero() && D(cost).div(whole).minus(price).abs().lte(A_CENT);
    const shares = (fits ? whole : exact.toDecimalPlaces(SHARE_PLACES)).toFixed();
    this.of(row).worked.sharesHeld = shares;
    this.tell(
      row,
      'note',
      'shares_worked_out',
      'sharesHeld',
      `The number of shares follows from the others: ${fmtDollars(cost)} at ${fmtPerShare(price)} a share is ${fmtQuantity(shares)} shares.`,
    );
    return shares;
  }

  private asksForShares(row: DraftRow, isCost: boolean): null {
    this.tell(
      row,
      'error',
      'shares_missing',
      'sharesHeld',
      `${isCost ? 'A cost' : 'A cost per share'} is given, and not how many shares that is for. Give the shares held.`,
    );
    return null;
  }

  /** What the totals of every day make of each day: said and shown on the row that causes it. */
  movements(): void {
    const record = this.here.on?.movements ?? [];
    const chained = chainOf(
      record,
      this.holdings.map(({ stated }) => stated),
    );
    for (const [at, holding] of this.holdings.entries()) {
      const { by } = holding;
      const { moved, problem } = chained[at] ?? { moved: [], problem: null };
      if (problem !== null) {
        const field = COST_PROBLEMS.has(problem.code) ? 'cost' : 'sharesHeld';
        this.tell(by, 'error', problem.code, field, problem.message);
        continue;
      }
      const { writes, changes } = this.of(by);
      const isOwn = moved.some(({ follows }) => !follows);
      if (isOwn) this.changesHeld(holding);
      for (const { follows, before, since, ...write } of moved) {
        writes.push({ what: 'held', cls: this.cls, ...write });
        if (follows) changes.push(...followed(write));
        else this.readAs(holding, { ...write, follows, before, since });
      }
      if (!isOwn && holding.stated.total === null && holding.onRecord !== null)
        this.tell(
          by,
          'note',
          'held_before',
          'sharesHeld',
          'These shares came in before that day, so nothing of them is taken out here. Write 0 when none are held any more.',
        );
    }
  }

  /** The shares and the cost of a day as they were and as they are, where that day is on record. */
  private changesHeld({ by, day, stated, onRecord }: Holding): void {
    if (day.own === null) return;
    const { changes } = this.of(by);
    const { total, date, costTakenOut } = stated;
    const add = (field: string, before: Text, after: Text): void => {
      const same = before === null || after === null ? before === after : D(before).equals(after);
      if (!same)
        changes.push({
          label: `${labelOf(by, field)} from ${fmtDate(date)}`,
          field,
          before,
          after,
        });
    };
    add('sharesHeld', onRecord?.shares ?? null, total?.shares ?? null);
    const isLeftOut = total !== null && total.cost === null && costTakenOut !== true;
    if (!isLeftOut) add('cost', onRecord?.cost ?? null, total?.cost ?? null);
  }

  /** What a difference between two totals was read as: a sheet that means something else is put right first. */
  private readAs(
    { by, stated }: Holding,
    { moved, replaces, opening, before, since }: Moved,
  ): void {
    if (moved === null) return;
    const { kind, shares, cost } = moved;
    if (cost === null && kind === PURCHASE)
      this.tell(
        by,
        'warning',
        'cost_not_given',
        'cost',
        'What these shares cost is not given. Until it is, their cost per share and their multiple are not worked out.',
      );
    if (opening || replaces?.kind === kind || since === null) return;
    const on = fmtDate(stated.date);
    const than = `${fmtQuantity(before.shares)} held from ${fmtDate(since)}`;
    const many = fmtQuantity(D(shares).abs().toFixed());
    const now = stated.total ?? { shares: '0', cost: '0' };
    const say = (severity: Told['severity'], code: string, message: string): void => {
      this.tell(by, severity, code, 'sharesHeld', message);
    };
    if (kind === PURCHASE)
      say(
        'note',
        'read_as_bought',
        `${many} shares more than the ${than}${cost === null ? '' : `, for ${fmtDollars(cost)} more`}: read as bought on ${on}.`,
      );
    else if (kind === SALE && D(now.shares).isZero())
      say(
        'note',
        'read_as_sold',
        `No shares are held any more: read as the sale of the ${than}, on ${on}.`,
      );
    else if (kind === SALE)
      say(
        'warning',
        'read_as_sold',
        `${many} shares fewer than the ${than}: read as sold on ${on}. If these ${fmtQuantity(now.shares)} were bought beside those, give all of them: ${fmtQuantity(D(before.shares).plus(now.shares).toFixed())} shares${before.cost === null || now.cost === null ? '' : ` that cost ${fmtDollars(D(before.cost).plus(now.cost).toFixed(2))}`}.`,
      );
    else if (kind === SPLIT)
      say(
        'warning',
        'read_as_split',
        `${fmtQuantity(now.shares)} shares in the place of the ${than}, at the same cost: read as a split on ${on}. If any were bought, give what all of them cost.`,
      );
    else
      say(
        'note',
        'read_as_paid_in_shares',
        `${many} shares more than the ${than}, at the same cost: read as a dividend paid in shares on ${on}.`,
      );
  }

  /* ---- How many shares there are ---- */

  count(day: Day): void {
    const { own, date, rows } = day;
    const at = own?.from ?? date;
    const onRecord = this.here.on?.counts.filter(({ asOf }) => asOf === at).at(-1) ?? null;
    const given = this.figures(day, ['sharesOutstanding']).get('sharesOutstanding');
    this.fitsIn(day, given, onRecord);
    const by = given?.row ?? rows.find((row) => row.recordId === own?.id);
    if (by === undefined) return;
    const before = onRecord?.outstanding ?? null;
    const after = given === undefined ? before : given.value;
    if (after === before && (at === date || onRecord === null)) return;
    if (onRecord !== null && !onRecord.alone)
      return this.tell(
        by,
        'error',
        'counted_in_a_table',
        'sharesOutstanding',
        `The record counts this class on ${fmtDate(at)} together with the other classes of the company, and has ${fmtQuantity(onRecord.outstanding)} there. That count is not changed from here.`,
      );
    const { writes, changes } = this.of(by);
    writes.push({
      what: 'count',
      cls: this.cls,
      asOf: date,
      outstanding: after,
      replaces: onRecord,
    });
    if (own !== null && after !== before)
      changes.push({
        label: `${labelOf(by, 'sharesOutstanding')} from ${fmtDate(date)}`,
        field: 'sharesOutstanding',
        before,
        after,
      });
  }

  /** Ours are among the shares outstanding, so there are never more of them. */
  private fitsIn(day: Day, given: Given | undefined, onRecord: CountOnRecord | null): void {
    const said = this.holdings.find((holding) => holding.day === day);
    const at = day.own?.from ?? day.date;
    const held = said?.stated.total ?? heldOn(this.here.on?.movements ?? [], at);
    const outstanding = given === undefined ? (onRecord?.outstanding ?? null) : given.value;
    const row = given?.row ?? said?.by;
    if (row === undefined || held === null || outstanding === null) return;
    if (D(held.shares).gt(outstanding))
      this.tell(
        row,
        'error',
        'more_than_outstanding',
        given === undefined ? 'sharesHeld' : 'sharesOutstanding',
        `${fmtQuantity(held.shares)} shares are held, and the class has ${fmtQuantity(outstanding)} outstanding. Those are all shares of the class, ours among them: correct one of the two.`,
      );
  }

  /* ---- What is held beside how many there are ---- */

  /**
   * Our part of a class is what is held over how many there are, so the two should be of one day. A
   * row that gives one of them for a later day leaves the other as it was: where a class has grown
   * since, by a dividend paid in shares or by shares issued to us, the row is asked for the other.
   */
  keptUp(days: readonly Day[], inEffect: ClassRead['inEffect']): void {
    const { counts, moved } = this.afterwards();
    const earns = inEffect.find(({ terms }) => isSome(terms.dividendRate));
    const start = earns?.terms.accruesFrom ?? null;
    days.forEach((day, at) => {
      const { date, rows } = day;
      const terms = inEffect[at]?.terms ?? {};
      const inShares = isSome(terms.dividendRate) && PAID_IN_SHARES.has(terms.dividendForm ?? null);
      const [counted] = rows.flatMap((row): CountOfRow[] => {
        const outstanding = saidOf(row, 'sharesOutstanding') ?? null;
        return outstanding === null ? [] : [{ row, outstanding }];
      });
      if (counted !== undefined && inShares) {
        const isFirst = at === 0 || (start !== null && date <= start);
        if (!isFirst) this.oursKeptUp(day, counted, moved);
        else if (!counts.some(({ asOf }) => asOf > date)) this.isFirstCount(day, counted, terms);
      }
      const { by } = this.holdings.find((holding) => holding.day === day) ?? {};
      const came = moved.find((movement) => movement.date === date && movement.isNew);
      if (by !== undefined && came !== undefined) this.countKeptUp(by, date, came, counts);
    });
  }

  /** The counts and the movements of the class once these rows are in, by their day. */
  private afterwards(): { counts: Counted[]; moved: Came[] } {
    const writes = [...this.found.values()].flatMap((found) => found.writes);
    const replaced = new Set(writes.map(({ replaces }) => replaces?.id));
    const stands = ({ id }: { id: string }): boolean => !replaced.has(id);
    const { counts = [], movements = [] } = this.here.on ?? {};
    return {
      counts: [
        ...counts.filter(stands),
        ...writes.flatMap((write) =>
          write.what === 'count' && write.outstanding !== null
            ? [{ asOf: write.asOf, outstanding: write.outstanding }]
            : [],
        ),
      ].sort((a, b) => (a.asOf < b.asOf ? -1 : 1)),
      moved: [
        ...movements.filter(stands).map((movement) => ({ ...movement, isNew: false })),
        ...writes.flatMap((write) =>
          write.what === 'held' && write.moved !== null
            ? [{ ...write.moved, date: write.date, isNew: !write.opening }]
            : [],
        ),
      ].sort((a, b) => (a.date < b.date ? -1 : 1)),
    };
  }

  /**
   * A number of the first day that may be today's: the dividends since are then among the shares,
   * and are read as still owed on top of them. What ours cost each tells the two apart.
   */
  private isFirstCount(day: Day, { row, outstanding }: CountOfRow, terms: Facts): void {
    const said = this.holdings.find((holding) => holding.day === day)?.stated.total;
    const held = said ?? heldOn(this.here.on?.movements ?? [], day.own?.from ?? day.date);
    const each = held === null ? null : perShare(held);
    const price = terms.issuePrice ?? null;
    const isAtPrice = each !== null && price !== null && D(each).plus(A_CENT).gte(price);
    const read = `${fmtQuantity(outstanding)} outstanding is read as the number on ${fmtDate(day.date)}, and every dividend since then as still owed on top`;
    this.tell(
      row,
      isAtPrice ? 'note' : 'warning',
      'counted_at_first',
      'sharesOutstanding',
      isAtPrice
        ? `This class pays its dividend in shares: ${read}. A later number goes on a row of its own, from the day it was counted.`
        : `This class pays its dividend in shares: ${read}. If the number holds some of them already, give the shares again on a row of their own, from the day they were counted. Otherwise a sale pays this class for them twice.`,
    );
  }

  /** The class was counted again, with the dividends it paid in shares, and ours are from before. */
  private oursKeptUp(day: Day, { row, outstanding }: CountOfRow, moved: readonly Came[]): void {
    const until = moved.filter(({ date }) => date <= day.date);
    const since = until.at(-1)?.date ?? null;
    const held = until.reduce((sum, { shares }) => sum.plus(shares), D('0'));
    const isGiven = day.rows.some((one) => (saidOf(one, 'sharesHeld') ?? null) !== null);
    if (isGiven || since === null || since === day.date || !held.gt(0)) return;
    this.tell(
      row,
      'warning',
      'held_before_count',
      'sharesHeld',
      `${fmtQuantity(outstanding)} are outstanding from ${fmtDate(day.date)}, and the ${fmtQuantity(held.toFixed())} held are from ${fmtDate(since)}. This class pays its dividend in shares: if that added to ours too, give what is held from ${fmtDate(day.date)}. Until then what we receive in a sale comes out too low.`,
    );
  }

  /** Shares came to us after the class was last counted, so there may be more of it than that. */
  private countKeptUp(row: DraftRow, date: string, came: Came, counts: readonly Counted[]): void {
    const last = counts.at(-1);
    if (last === undefined || last.asOf >= date) return;
    const [on, from, many] = [fmtDate(last.asOf), fmtDate(date), fmtQuantity(came.shares)];
    const ask = (message: string): void =>
      this.tell(row, 'warning', 'counted_before', 'sharesOutstanding', message);
    if (came.kind === PAID_AS_DIVIDEND)
      ask(
        `${many} shares came in as a dividend, so there are more of this class since, and it was last counted on ${on}. Give how many are outstanding from ${from} too. Until then nobody can say what each class receives in a sale.`,
      );
    else if (came.kind === PURCHASE)
      ask(
        `This class was last counted on ${on}, at ${fmtQuantity(last.outstanding)} outstanding. If the company issued the ${many} shares bought on ${from}, there are more since: give the number outstanding from that day too.`,
      );
  }
}

/** The count a row gives. */
interface CountOfRow {
  row: DraftRow;
  outstanding: string;
}
/** A count of the class, and shares of it that came to us or left. */
type Counted = Pick<CountOnRecord, 'asOf' | 'outstanding'>;
interface Came {
  date: string;
  kind: string;
  shares: string;
  /** These rows bring it, and it is not the first of the class. */
  isNew: boolean;
}

/** What a figure is called where its heading does not read in a sentence. */
const CALLED: Readonly<Record<string, string>> = {
  sharesHeld: 'number of shares held',
  sharesOutstanding: 'number of shares outstanding',
};

/** What is asked beside the cost and not beside the shares. */
const COST_PROBLEMS: ReadonlySet<string> = new Set([
  'cost_missing',
  'earlier_cost_missing',
  'cost_against_shares',
]);

/** Every amount a share that was in effect is given anew, so that none of them is wrong after a split. */
function isRestated(before: Facts, terms: Facts): boolean {
  const states = (field: string): boolean => (terms[field] ?? null) !== null;
  const converts = ['conversionPrice', 'conversionRatio'];
  return (
    ['issuePrice', 'statedAmount', 'exercisePrice'].every(
      (field) => (before[field] ?? null) === null || states(field),
    ) &&
    (converts.every((field) => (before[field] ?? null) === null) || converts.some(states))
  );
}

/** The movement of a later day on record, as it follows from what a row says of a day before it. */
function followed({
  date,
  moved,
  replaces,
}: Pick<Moved, 'date' | 'moved' | 'replaces'>): BookChange[] {
  const line = (
    field: 'sharesHeld' | 'cost',
    what: string,
    before: Text,
    after: Text,
  ): BookChange[] =>
    before === after || (before !== null && after !== null && D(before).equals(after))
      ? []
      : [{ label: `${what} on ${fmtDate(date)}`, field, before, after, derived: true }];
  return [
    ...line('sharesHeld', 'Shares added', replaces?.shares ?? null, moved?.shares ?? null),
    ...line('cost', 'Cost added', replaces?.cost ?? null, moved?.cost ?? null),
  ];
}
