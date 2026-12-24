import { dateWords, isQuarterEnd } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { addedByDate } from './added-by-date.js';
import { caseByYear, isCaseByYear } from './base-cases.js';
import { contentsOf } from './contents.js';
import type { Contents } from './contents.js';
import {
  DATED_KINDS,
  OVER_A_YEAR,
  datedColumns,
  figureAround,
  figureOf,
  isOfAYear,
  isOnlyDay,
  saysLtm,
  wordsAround,
} from './figures.js';
import type { Named, Words } from './figures.js';
import { ONE_QUARTER } from './heading-words.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { shortOfAYear } from './how-long.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { answerTo } from './questions.js';
import type { BookQuestion } from './questions.js';
import { namesAQuarter } from './part-of-a-year.js';
import { tellsApart } from './planned.js';
import { noRecordsReason, recognize } from './recognize.js';
import type { Asked, ColumnUse, Recognition, SheetContext } from './recognize.js';
import { say } from './say.js';
import { DAY_OF, dateOver } from './sections.js';
import { quartersAcross } from './single-quarters.js';
import { allAhead, isAhead, runsAhead, whyAhead } from './still-to-come.js';
import { whyMoved } from './moved-between.js';
import { takeOfEachPeriod } from './of-each-period.js';
import {
  alongRows,
  areAddedUp,
  areSumsOfPeriods,
  isSoFar,
  saysOtherwise,
} from './sums-by-period.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { noneNamed, nowhereByDate, rowsByDate, wordsUnderDates } from './under-dates.js';
import type { UnderDates } from './under-dates.js';
import { isUnplaced } from './values.js';
import { sayNotFinal, wordsBehindDays } from './word-behind-day.js';

/*
 * A sheet with a column for each date (decision 0041, D7): one figure, or a few, of many
 * investments. Each row is then a record for every date it has a figure at, and the date stands
 * in the heading. What the figure is, the headings say, or the words around the table; when
 * nothing does, the sheet is asked. Cash flows added up by quarter are recognized and left out,
 * because a flow is recorded on its day.
 */

/** The words each answer to the question about the figure stands for. */
const FIGURE_WORDS: Readonly<Record<string, string>> = {
  revenueLtm: 'LTM revenue',
  ebitdaLtm: 'LTM EBITDA',
  ev: 'Enterprise value',
  netDebt: 'Net debt',
  cash: 'Cash balance',
  totalEquity: 'Total equity value',
  value: 'NAV',
};

export const GIVEN_ONCE = 'it is given once, and the rest of the sheet is given for each date';
export const ENDS_NO_QUARTER =
  'it ends no quarter, and a company quarter is kept at the end of March, June, September or December';

/** Whether a heading names for certain a field that is as described. */
const namesField = (heading: Heading, is: (field: BookField) => boolean): boolean =>
  DATED_KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(({ field: key, strength }) => {
      const field = key === null ? undefined : bookField(kind, key);
      return strength === 'strong' && field !== undefined && is(field);
    }),
  );
/** "Cost", "Commitment". */
const isAmount = (heading: Heading): boolean =>
  namesField(heading, ({ type }) => type === 'amount' || type === 'signed');
/** "MOIC", "Net IRR": it changes with the value, so it is of one date like an amount. */
const isReturn = (heading: Heading): boolean =>
  namesField(heading, ({ key }) => key === 'statedMultiple' || key === 'statedIrr');

/** "Paid in capital", "Proceeds": a total to date, unless its figures are the sums of each period. */
const isToDate = (heading: Heading): boolean =>
  namesField(heading, ({ key }) => key === 'paidIn' || key === 'distributions');
const inOrder = (columns: readonly TableColumn[]): TableColumn[] =>
  [...columns].sort((a, b) => ((a.heading.period ?? '') < (b.heading.period ?? '') ? -1 : 1));

/** The value of now with the one before is a schedule with something to compare. More are a history. */
const DATES_COMPARED = 2;

/** A sheet that is known and holds nothing to record. */
export const notRead = (
  table: GridTable,
  kind: BookKind | null,
  finding: BookFinding,
): Recognition => ({
  kind,
  confidence: 'sure',
  use: false,
  columns: table.columns.map((column) => ({ column, field: null, strength: null, reason: null })),
  missing: [],
  loose: [],
  dated: null,
  finding,
});

/** What the name of a sheet or a title calls commitments that nobody has made yet. */
export const OF_A_PLAN =
  /\b(?:plan|plans|planned|planning|pacing|budget|forecast|projected|target|targets)\b/i;

/** The entry of a sheet whose figures are sums over a period of what happens on a day. */
export function movedByPeriod(table: GridTable, what: 'cash flows' | 'commitments'): Recognition {
  if (what === 'commitments' && wordsAround(table, '', false).some((w) => OF_A_PLAN.test(w.text)))
    return notRead(
      table,
      'commitment_plan',
      say(
        'plan_by_year',
        'warning',
        'It has a column for each year, and is not read: a commitment plan has a row for each vehicle and year. Give every year its own row, with the vehicle, the year and the planned commitments in three columns.',
      ),
    );
  const [kind, own] =
    what === 'cash flows'
      ? (['cash_flow', 'a cash flow is recorded on the day it was paid'] as const)
      : (['commitment', 'a commitment is recorded once, on the day it was made'] as const);
  return notRead(
    table,
    kind,
    say(
      'flows_by_period',
      'warning',
      `It adds ${what} up by period, and is not read: ${own}. Add the list with a date on each line.`,
    ),
  );
}

/**
 * The question about figures over a period that do not say how long it is. A heading that names a
 * quarter leaves two answers; a date alone can end a month or the year so far as well.
 */
export const askMonths = (
  what: string,
  about: NonNullable<Asked['about']>,
  isDate = false,
): Asked => ({
  question: 'months',
  label: 'Revenue and EBITDA cover',
  reason: isDate
    ? `${what}, and nothing says whether its revenue covers the twelve months to it or less, such as the month, the quarter or the year to date. The record keeps twelve months.`
    : `${what}, and nothing says whether its revenue is of that quarter alone or of the twelve months to its end. The record keeps twelve months.`,
  fields: [...OVER_A_YEAR],
  message: `It is not settled whether the figure covers twelve months or ${isDate ? 'less' : 'one quarter'}.`,
  about,
});

/** The person's answer to a question of the sheet. */
export const answered = ({ choice }: SheetContext, question: BookQuestion): string | null =>
  answerTo(choice, question);

/** Whether most cells of some columns are percentages or multiples: figures no date keeps. */
function areRatios(table: GridTable, columns: readonly TableColumn[]): boolean {
  let all = 0;
  let ratios = 0;
  for (let row = table.header + 1; row < table.end; row += 1)
    for (const { index } of columns) {
      const cell = table.grid.rows[row]?.[index];
      if (cell === undefined || cell.kind === 'empty') continue;
      all += 1;
      if (cell.percent || /\d\s*[%x]$/i.test(cell.text)) ratios += 1;
    }
  return ratios * 2 > all;
}

const labelOf = (named: Named | null): string | null =>
  named?.is === 'figure' ? named.label : null;

const NOT_SAID_ACTUAL =
  'the headings beside it say which figures are actual, this one does not, and they run past today';
/** "FY24A", "Q3 2026 Actual", "LTM Sep-26": figures that came true. */
const saysActual = ({ heading: { text } }: TableColumn): boolean =>
  /\bactuals?\b|\d\d ?A\b/i.test(text) || saysLtm(text);

class Wide {
  private readonly contents: ReadonlyMap<number, Contents>;
  private readonly around: readonly Words[];
  /** The columns with a date that are read, and the ones that are not with the reason. */
  private readonly kept: readonly TableColumn[];
  private readonly reasons: ReadonlyMap<TableColumn, string>;
  private readonly plain: readonly TableColumn[];
  /** The amounts among the plain ones, which are given once. */
  private readonly once: readonly TableColumn[];
  /** Why the ones between the balances of two dates are not read: they are of no date. */
  private readonly moved: ReadonlyMap<number, string>;

  constructor(
    private readonly table: GridTable,
    private readonly context: SheetContext,
    /** The columns that are left out for the day over them, with the reason of each. */
    late: ReadonlyMap<TableColumn, string> = new Map(),
  ) {
    this.contents = contentsOf(table);
    this.around = wordsAround(table, context.fileName, context.only);
    this.moved = whyMoved(table, ({ index }) => {
      const { filled = 0, numbers = 0 } = this.contents.get(index) ?? {};
      return numbers * 2 > filled;
    });
    const { kept, reasons } = datedColumns(table.columns);
    const unknown = wordsBehindDays(kept.filter((column) => !this.isGiven(column)));
    // "Called in Q3" between the balances of two quarter ends is no balance of the later one.
    this.kept = kept.filter(
      (column) =>
        !late.has(column) &&
        !unknown.has(column) &&
        (this.isGiven(column) || !this.moved.has(column.index)),
    );
    this.reasons = new Map([...reasons, ...unknown, ...late]);
    this.plain = table.columns.filter(({ heading }) => heading.period === null);
    this.once = this.plain.filter(({ heading }) => isAmount(heading));
  }

  private readonly days = (): string[] =>
    this.kept.flatMap(({ heading: { period } }) => period ?? []);

  /** Whether a person said what a column is. */
  private readonly isGiven = ({ letter }: TableColumn): boolean =>
    (this.context.given?.[letter] ?? null) !== null;

  /** The heading over the names that says what the figures are: "NAV ($mm)". */
  private corner(): { heading: Heading; from: Words } | null {
    const [first] = this.plain;
    if (first === undefined || first.heading.text === '') return null;
    const { filled = 0, numbers = 0 } = this.contents.get(first.index) ?? {};
    if (numbers * 2 > filled) return null;
    const from = `the heading in ${first.cell}`;
    return { heading: first.heading, from: { text: first.heading.text, from, loose: false } };
  }

  /** What the table is for telling that it holds no figure of an investment; null when a person said what it is. */
  private under(): UnderDates | null {
    const { table, context, kept, around, plain } = this;
    if (context.kind !== undefined || answered(context, 'figure') !== null) return null;
    // The name of the sheet says already that it holds no records: a pivot table.
    if (noRecordsReason(table.grid.name, context.alone) !== null) return null;
    if (plain.some((column) => this.isGiven(column))) return null;
    return { table, context, dated: kept, beside: plain, around };
  }

  /** What the figures are when their headings are only dates, and where that is said. */
  private figure(isSaid: boolean): { named: Named; from: Words | null } | null {
    const answer = answered(this.context, 'figure');
    const words = answer === null ? undefined : FIGURE_WORDS[answer];
    if (words !== undefined) {
      const named = figureOf(readHeading(words));
      return named === null ? null : { named, from: null };
    }
    if (!isSaid) return null;
    const corner = this.corner();
    const named = corner === null ? null : figureOf(corner.heading);
    if (corner !== null && named !== null) return { named, from: corner.from };
    // Beside a column "Cost" the figures of each date are another one, whatever the tab is called.
    const own = new Set(this.once.map(({ heading }) => labelOf(figureOf(heading))));
    const isOther = (words: Words): boolean => {
      const label = labelOf(figureAround([words])?.named ?? null);
      return label === null || !own.has(label);
    };
    return figureAround(this.around.filter(isOther));
  }

  read(): Recognition | null {
    const { table, kept } = this;
    if (kept.length === 0) return null;
    const added = this.plain.some(this.isGiven) ? null : addedByDate(this.plain);
    if (added !== null) return notRead(table, null, added);
    const cores = new Set(kept.map(({ heading }) => (isOnlyDay(heading) ? '' : heading.core)));
    const dates = new Set(kept.map(({ heading: { period } }) => period));
    const isOneFigure = cores.size === 1 && !cores.has('');
    // "Cost" with the value of this quarter and the last is a schedule, and its latest value is read.
    if (
      this.once.length > 0 &&
      isOneFigure &&
      dates.size <= DATES_COMPARED &&
      !kept.some((column) => this.isGiven(column))
    )
      return null;
    const under = this.under();
    const words = under === null ? null : wordsUnderDates(under);
    if (words !== null) return notRead(table, null, words);
    const all = kept.map(({ heading }) => figureOf(heading));
    const moved = all.find((named) => named?.is === 'moved');
    if (moved?.is === 'moved' && all.every((named) => named?.is === 'moved'))
      return movedByPeriod(table, moved.what);

    const bare = kept.filter((column) => isOnlyDay(column.heading) && !this.isGiven(column));
    const nowhere = under === null || bare.length < kept.length ? null : nowhereByDate(under);
    if (nowhere !== null && nowhere !== 'several') return notRead(table, null, nowhere);
    const figure = bare.length === 0 ? null : this.figure(nowhere !== 'several');
    if (figure?.named.is === 'moved') return movedByPeriod(table, figure.named.what);
    const over = figure?.named.is === 'figure' ? figure.named.heading : kept[0]?.heading;
    if ((bare.length > 0 || isOneFigure) && over !== undefined && this.areSums(over))
      return movedByPeriod(table, 'cash flows');
    if (figure?.named.is === 'left out')
      return notRead(table, null, this.leftOutByDate(figure.named.reason));
    if (figure === null && bare.length > 0 && areRatios(table, bare))
      return notRead(
        table,
        null,
        this.leftOutByDate('its figures are percentages or multiples, which are worked out'),
      );
    const rows = under === null ? null : rowsByDate(under);
    if (rows === 'cash flows') return movedByPeriod(table, rows);
    if (rows !== null) return notRead(table, null, rows);
    return this.readWith(figure?.named ?? null, figure?.from ?? null, bare.length > 0);
  }

  /**
   * The same without the columns of a day after today (decision 0041, D51). Where some of them hold
   * figures and no heading tells the ones that came true, nothing says where what happened ends.
   */
  upToToday(found: Recognition | null): Recognition | null {
    const { table, context, kept } = this;
    const late = kept.filter(({ heading: { period } }) => isAhead(period, context.today));
    if (found?.use !== true || found.kind === null || late.length === 0) return found;
    const { kind } = found;
    const daysOf = (columns: readonly TableColumn[]): string[] =>
      columns.flatMap(({ heading: { period } }) => period ?? []);
    const filled = late.filter(({ index }) => (this.contents.get(index)?.numbers ?? 0) > 0);
    const come = kept.filter((column) => !late.includes(column));
    if (come.length === 0)
      return notRead(table, kind, allAhead(daysOf(late).map((day) => ({ day }))));
    if (filled.length > 0 && context.kind === undefined && !tellsApart(table, true))
      return { ...notRead(table, kind, runsAhead(daysOf(filled))), confidence: 'unsure' };
    const reasons = new Map(
      late.map((column) => [column, whyAhead(kind, column.heading.period ?? '')] as const),
    );
    // Beside "FY24A" the year that is not marked is not said to be actual.
    if (filled.length > 0 && come.some(saysActual))
      for (const column of come) if (!saysActual(column)) reasons.set(column, NOT_SAID_ACTUAL);
    return new Wide(table, context, reasons).read();
  }

  /** Whether "Paid in" over dates is what was paid in each period, where nobody says otherwise. */
  private areSums(over: Heading): boolean {
    const { table, context, kept } = this;
    if (!isToDate(over) || saysOtherwise(context)) return false;
    const names = this.around.map(({ text }) => text);
    const parts = inOrder(kept);
    return (
      areSumsOfPeriods(alongRows(table, parts), names) ||
      areAddedUp(
        table,
        parts.filter(({ heading }) => !isSoFar(heading)),
      )
    );
  }

  private leftOutByDate(reason: string): BookFinding {
    return say(
      'ratios_by_date',
      'note',
      `It gives a figure for each date that is not recorded: ${reason}.`,
    );
  }

  private readWith(
    named: Extract<Named, { is: 'figure' }> | null,
    from: Words | null,
    asks: boolean,
  ): Recognition | null {
    const { table, context, kept } = this;
    const open = this.plain.filter(({ index }) => !this.moved.has(index));
    const once = open.filter((column) => this.once.includes(column) || isReturn(column.heading));
    const heading = named?.heading ?? readHeading(FIGURE_WORDS[this.placeholder()] ?? '');
    const days = [...new Set(kept.map(({ heading: { period } }) => period ?? ''))].sort();
    const plain = open
      .filter((column) => !once.includes(column))
      .map((column) => this.nameOnly(column));
    const on = (
      day: string,
      kind: BookKind | undefined,
      more: readonly TableColumn[] = [],
    ): Recognition =>
      recognize(
        {
          ...table,
          columns: [
            ...plain,
            ...kept
              .filter((column) => column.heading.period === day)
              .map((column) => withFigure(column, heading)),
            ...more,
          ],
        },
        { ...context, dates: true, kind },
      );
    const latest = days.at(-1) ?? '';
    const alone = on(latest, context.kind);
    const whole = once.length === 0 ? alone : on(latest, context.kind, once);
    // What was committed, given once, makes a list of commitments with how each stood at a date.
    const isList =
      whole.kind === 'statement' &&
      context.kind === undefined &&
      whole.columns.some(
        ({ column: { index }, field }) =>
          field === 'committed' && once.some((one) => one.index === index),
      );
    const list = isList ? on(latest, 'commitment', once) : null;
    // What clients committed, with what was called of them by date, is a list of theirs to us.
    const gives = new Set(list?.columns.map(({ field }) => field));
    if (gives.has('client') && !gives.has('fund'))
      return {
        ...recognize(table, { ...context, kind: 'client_commitment' }),
        confidence: whole.confidence,
      };
    const asList = list === null ? whole : { ...list, confidence: whole.confidence };
    const base = [asList, whole].find((one) => readsAllOf(alone, one)) ?? alone;
    const { kind } = base;
    if (kind === null || !base.use || dateOver(kind) === undefined) return base;
    const day = bookField(kind, dateOver(kind) ?? '');

    const uses = new Map<number, ColumnUse>();
    const said = new Map<string, BookFinding>();
    for (const use of base.columns)
      if (
        use.column.heading.period === null &&
        plain.some(({ index }) => index === use.column.index)
      )
        uses.set(use.column.index, use);
    for (const period of days) {
      const found = period === latest ? base : on(period, kind);
      for (const note of found.notes ?? []) said.set(note.message, note);
      for (const use of found.columns) {
        if (uses.has(use.column.index) || once.some(({ index }) => index === use.column.index))
          continue;
        const fitting = day?.type !== 'quarter_end' || isQuarterEnd(period);
        uses.set(
          use.column.index,
          fitting || use.field === null
            ? { ...use, of: period }
            : { ...unread(use.column, ENDS_NO_QUARTER), of: period },
        );
      }
    }
    const given = this.givenOnce(once, base, latest);
    for (const use of given) uses.set(use.column.index, use);
    for (const [column, reason] of this.reasons) uses.set(column.index, unread(column, reason));
    for (const column of table.columns) {
      const why = this.moved.get(column.index);
      if (why !== undefined && !this.isGiven(column)) uses.set(column.index, unread(column, why));
    }

    const columns = table.columns.map((column) => uses.get(column.index) ?? unread(column, ''));
    const ofEach = takeOfEachPeriod(table, kind, columns);
    const asked: Asked[] = [];
    const settled = this.settleMonths(columns, named, asked);
    if (settled !== null) return settled;
    if (asks && named === null) asked.unshift(this.askFigure(kind));
    const figures = new Set(
      columns.flatMap(({ of, field }) => (of === undefined ? [] : (field ?? []))),
    );
    return {
      ...base,
      columns,
      missing: base.missing.filter((key) => key !== day?.key),
      loose: [
        ...base.loose.filter((key) => !figures.has(key) || !OVER_A_YEAR.has(key)),
        // A tab named in a hurry is worth a look.
        ...(from?.loose === true && named !== null ? [...figures] : []),
      ],
      dated: null,
      notes: [
        this.sayByDate(named, from),
        ...said.values(),
        ...ofEach,
        ...given.flatMap((use) => sayLatest(use, latest)),
        ...sayNotFinal(columns),
      ],
      asked,
    };
  }

  /**
   * The amounts that stand beside the figures of each date and have none. What was committed is so
   * at every date. A cost is the one of now, so it goes with the latest date and with no other.
   */
  private givenOnce(
    once: readonly TableColumn[],
    { kind, columns }: Recognition,
    latest: string,
  ): ColumnUse[] {
    return once.map((column) => {
      const use = columns.find(({ column: { index } }) => index === column.index);
      if (kind === null || use === undefined || use.field === null)
        return { ...unread(column, GIVEN_ONCE), unknown: true };
      return use.field === 'committed' ? use : { ...use, of: latest, undated: true };
    });
  }

  /** A field of the kind a person gave, or a value, for a figure nothing names yet. */
  private placeholder(): string {
    return this.context.kind === 'quarter' ? 'ev' : 'value';
  }

  /** The corner says what the figures are, so it does not say what the names are. */
  private nameOnly(column: TableColumn): TableColumn {
    const corner = this.corner();
    if (corner?.heading !== column.heading || figureOf(column.heading) === null) return column;
    return { ...column, heading: readHeading('') };
  }

  /** "Revenue by quarter" says revenue, and nothing of the twelve months the record keeps. */
  private asSaid({ label, heading }: Extract<Named, { is: 'figure' }>): string {
    const isSaid = saysLtm(heading.text) || this.around.some(({ text }) => saysLtm(text));
    return isSaid ? label : label.replace(/, last twelve months$/, '');
  }

  private sayByDate(
    named: Extract<Named, { is: 'figure' }> | null,
    from: Words | null,
  ): BookFinding {
    const what =
      'It has a column for each date: each row is read once for every date it has a figure at.';
    const which =
      named === null || from === null
        ? ''
        : ` The figure is the ${this.asSaid(named)}, as ${from.from} says.`;
    return say('by_date', 'note', `${what}${which}`);
  }

  private askFigure(kind: BookKind): Asked {
    const field = kind === 'quarter' ? 'ev' : 'value';
    return {
      question: 'figure',
      label: 'The figures are',
      reason: noneNamed(this.around),
      fields: [field],
      message: 'It is not settled which figure this is.',
    };
  }

  /** Revenue and EBITDA are kept for twelve months: a quarter's own is asked about, or left out. */
  private settleMonths(
    columns: ColumnUse[],
    named: Extract<Named, { is: 'figure' }> | null,
    asked: Asked[],
  ): Recognition | null {
    const ltm =
      this.around.some(({ text }) => saysLtm(text)) ||
      saysLtm(named?.heading.text ?? '') ||
      saysLtm(this.corner()?.heading.text ?? '');
    const over = columns.filter(
      ({ field, of }) => of !== undefined && OVER_A_YEAR.has(field ?? ''),
    );
    const open = over.filter(({ column }) => !ltm && !isOfAYear(column.heading.text));
    for (const use of over) if (use.strength === 'weak') use.strength = 'strong';
    const [first] = open;
    if (first === undefined) return null;
    const answer = answered(this.context, 'months');
    if (answer === 'twelve') return null;
    const short =
      shortOfAYear(this.around, () => [this.days()]) ??
      quartersAcross(this.table, rowsUnder(this.table));
    if (short === null && answer === null) {
      const { letter, heading } = first.column;
      const days = new Set(open.flatMap(({ of }) => of ?? []));
      asked.push(
        askMonths(
          `Column ${letter}, "${heading.text}", names a ${namesAQuarter(heading.text) ? 'quarter' : 'date'}`,
          (_, { day }) => day !== null && days.has(day),
          !namesAQuarter(heading.text),
        ),
      );
      return null;
    }
    const fields = open.flatMap(({ field }) => field ?? []);
    for (const use of open) Object.assign(use, unread(use.column, short?.reason ?? ONE_QUARTER));
    if (columns.some(({ field, of }) => of !== undefined && field !== null)) return null;
    return notRead(this.table, 'quarter', short?.nothingLeft(fields) ?? singleQuarters());
  }
}

/** Whether a reading of some columns still reads every one that another reads, as the same figure. */
const readsAllOf = ({ columns }: Recognition, more: Recognition): boolean =>
  more.kind !== null &&
  more.use &&
  columns.every(
    ({ column: { index }, field }) =>
      field === null ||
      more.columns.some((use) => use.column.index === index && use.field === field),
  );

/** Says that an amount without a date is read as of the latest one. */
const sayLatest = ({ column, field, undated }: ColumnUse, latest: string): BookFinding[] => {
  if (undated !== true) return [];
  const day = isUnplaced(latest) ? '' : `, ${dateWords(latest)}`;
  const message = `Column ${column.letter}, "${column.heading.text}", names no date, and is read as of the latest one${day}.`;
  return [say('once_latest', 'note', message, field, column.cell)];
};

export const singleQuarters = (): BookFinding =>
  say(
    'single_quarters',
    'warning',
    'It gives each quarter by itself, and the record keeps the last twelve months, so nothing is read. Add the figures for the last twelve months.',
  );

export const unread = (column: TableColumn, reason: string): ColumnUse => ({
  column,
  field: null,
  strength: null,
  reason,
});

/** A dated column under the words for its figure: its own, or the ones the sheet has for them all. */
function withFigure(column: TableColumn, figure: Heading): TableColumn {
  const { heading } = column;
  if (!isOnlyDay(heading)) return { ...column, heading: { ...heading, period: null } };
  const { text, unit, currency } = heading;
  const read = saysLtm(text) ? readHeading(`LTM ${figure.text}`) : figure;
  return { ...column, heading: { ...read, text, unit, currency, period: null } };
}

/** Reads a table with a column for each date, or null when it is none. */
export function recognizeWide(table: GridTable, context: SheetContext): Recognition | null {
  const planned = caseByYear(table, context);
  if (planned !== null) {
    const read = readWide(planned.table, planned.context);
    if (read !== null && isCaseByYear(read)) return read;
  }
  return readWide(table, context);
}

function readWide(table: GridTable, context: SheetContext): Recognition | null {
  const { kind } = context;
  if (kind !== undefined && dateOver(kind) === undefined && kind !== 'cash_flow') return null;
  const days = new Set(table.columns.flatMap(({ heading }) => heading.period ?? []));
  if (days.size < 2) return null;
  const wide = new Wide(table, context);
  // What was planned for a year that is still to come is what a base case is for.
  return kind === 'base_case_year' ? wide.read() : wide.upToToday(wide.read());
}
