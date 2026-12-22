import type { BookSheet, BookTotalGiven } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { isMoney } from './columns.js';
import { ROW_COUNT, readTotal } from './control-totals.js';
import type { ControlTotals, SheetTotals } from './control-totals.js';
import { countedBy } from './counted-by.js';
import { currencyNamed, isDollar } from './currencies.js';
import { csvGrids } from './grids.js';
import { fieldsOfHeading, kindOfSheetName, onlyDay, readHeading } from './headings.js';
import { headingKey } from './heading-key.js';
import { bookField } from './kinds.js';
import { listed } from './say.js';
import { isGap, numberParts } from './values.js';

/*
 * A list of totals as a person pastes it: what the assistant that filled the workbook says each
 * sheet adds up to, beside the same from the source (decision 0041, D23). The instructions ask for
 * one table, and an assistant answers as it likes, so tables of other shapes are read too: one for
 * each sheet under its name, or one with a column for each amount. The source is what a sheet
 * should add up to; the assistant's own sum stands in where a line has none. Every line with a
 * figure is placed, or said with the reason.
 */

export interface TotalsList {
  given: BookTotalGiven[];
  /** Lines with a figure and no place, as they stand. */
  unplaced: { line: string; why: string }[];
}

type Side = 'source' | 'workbook';
/** What a column of the list holds. */
type Head =
  | { is: 'sheet' | 'measure' | 'currency' | 'date' | 'vehicle' | 'type' | 'nothing' }
  | { is: 'count' | 'figure'; side: Side }
  /** One amount of the sheets, in a list with a column for each. */
  | { is: 'amount'; side: Side; text: string };

const ROWS = /\b(?:rows?|records?|lines|entries|count)\b/i;
const OF_SOURCE = /\b(?:per |in |from )?(?:the |your |our )?(?:sources?|should be|expected)\b/gi;
const OF_WORKBOOK = /\b(?:in |from )?(?:the |this |your |our )?(?:workbook|filled in|as read)\b/gi;
const NOTHING =
  /\b(?:diff|differences?|variances?|explan\w*|notes?|comments?|remarks?|reasons?|status|checks?|match(?:es)?|agrees?|ties)\b/i;
const NAMES: readonly (readonly [RegExp, Exclude<Head['is'], 'count' | 'figure' | 'amount'>])[] = [
  [/^(?:entry )?(?:sheet|tab|worksheet)(?: name)?$/i, 'sheet'],
  [/^(?:amount )?(?:column|field|measure|item|figure|metric|heading|what)(?: name)?$/i, 'measure'],
  [/^(?:currency|ccy)$/i, 'currency'],
  [/^(?:date|as[ -]of(?: date)?|quarter(?: end)?|period(?: end)?|year)$/i, 'date'],
  [/^vehicle$/i, 'vehicle'],
  [/^(?:type|flow type|type of (?:flow|payment))$/i, 'type'],
];
/** A count said in words: "Holdings (54 rows)". */
const COUNTED = /\b(\d[\d,]{0,11}) (?:rows?|records?)\b/i;
const RULE = /^[\s|:=+-]+$/;

/** A line of a page without the marks that make it bold, code or a heading. */
const plain = (line: string): string =>
  line
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .trimEnd();

/** The cells of each line; a line of words is one cell. */
function linesOf(text: string): string[][] {
  const lines = text.split(/\r\n|\r|\n/).map(plain);
  const mark = ['|', '\t'].find((one) => lines.some((line) => line.includes(one)));
  if (mark === undefined)
    return csvGrids(text, '').flatMap(({ rows }) =>
      rows.map((row) => row.map((cell) => plain(cell.text).trim())),
    );
  return lines.flatMap((line) => {
    if (RULE.test(line)) return [];
    const cells = line.split(mark).map((cell) => cell.trim());
    if (mark === '|' && cells.length > 1) {
      if (cells[0] === '') cells.shift();
      if (cells.at(-1) === '') cells.pop();
    }
    return [cells];
  });
}

const isFigure = (text: string): boolean => readTotal(text) !== null;

/** "Paid in, USD" without its currency: the amount is "Paid in", and not one paid "in USD". */
function withoutCurrency(text: string): string {
  const words = text.trim().split(/[\s,()[\]]+/);
  const own = words.filter((word) => currencyNamed(word) === null);
  return own.length === words.length ? text : own.join(' ').trim();
}

function headOf(text: string): Head {
  const words = text.replace(/\s+/g, ' ').trim();
  if (words === '') return { is: 'nothing' };
  const isSource = words.search(OF_SOURCE) >= 0;
  const side: Side = isSource ? 'source' : 'workbook';
  const named = NAMES.find(([pattern]) => pattern.test(words));
  if (named !== undefined) return { is: named[1] };
  if (ROWS.test(words)) return { is: 'count', side };
  if (NOTHING.test(words)) return { is: 'nothing' };
  const rest = words
    .replace(OF_SOURCE, ' ')
    .replace(OF_WORKBOOK, ' ')
    .replace(/[^\p{L}\d]+/gu, ' ')
    .trim();
  if (rest === '' || /^(?:sum|total|sum of column|column total|value)$/i.test(rest))
    return { is: 'figure', side };
  return { is: 'amount', side, text: words.replace(OF_SOURCE, ' ').replace(OF_WORKBOOK, ' ') };
}

/** What the columns under a line of headings hold, or null when the line is none. */
function headsOf(cells: readonly string[]): Head[] | null {
  if (cells.filter((cell) => cell !== '').length < 2 || cells.some(isFigure)) return null;
  const heads = cells.map(headOf);
  if (!heads.some(({ is }) => is !== 'amount' && is !== 'nothing')) return null;
  // With a column that names the amounts, no other heading is one of them.
  return heads.some(({ is }) => is === 'measure')
    ? heads.map((head) => (head.is === 'amount' ? { is: 'figure', side: head.side } : head))
    : heads;
}

class ListReader {
  private readonly given = new Map<string, BookTotalGiven>();
  private readonly unplaced: TotalsList['unplaced'] = [];
  private readonly totals: ReadonlyMap<string, SheetTotals>;
  /** The sheet the lines are of that name none. */
  private sheet: BookSheet | null = null;
  private heads: readonly Head[] | null = null;

  constructor(private readonly of: ControlTotals) {
    this.totals = new Map(of.of().map((one) => [one.sheet, one]));
  }

  read(text: string): TotalsList {
    for (const cells of linesOf(text)) {
      const held = cells.filter((cell) => cell !== '');
      if (held.length === 0) continue;
      if (held.length === 1) {
        this.title(held[0] ?? '');
        if (cells.length === 1) this.heads = null;
        continue;
      }
      const heads = headsOf(cells);
      if (heads !== null) this.heads = heads;
      else if (this.heads !== null || held.some(isFigure)) this.line(cells);
    }
    return { given: [...this.given.values()], unplaced: this.unplaced };
  }

  /** The sheet whose name some words begin with. */
  private named(words: string): BookSheet | null {
    const name = normalizeName(words.replace(/^\s*\d{1,2}[.)]\s+/, ''));
    const { sheets } = this.of.file;
    const begins = sheets.filter(({ name: own }) => {
      const key = normalizeName(own);
      return key !== '' && (name === key || name.startsWith(`${key} `));
    });
    const [longest] = begins.sort((a, b) => b.name.length - a.name.length);
    if (longest !== undefined) return longest;
    const kind = kindOfSheetName(words);
    const [only, another] = sheets.filter((sheet) => kind !== null && sheet.kind === kind);
    return another === undefined ? (only ?? null) : null;
  }

  /** A line of words: the name of the sheet the next lines are of, often with the count of its rows. */
  private title(words: string): void {
    const sheet = this.named(words);
    if (sheet === null) return;
    this.sheet = sheet;
    const count = COUNTED.exec(words)?.[1];
    if (count !== undefined) this.put({ sheet: sheet.name, measure: ROW_COUNT, given: count });
  }

  private put(total: BookTotalGiven): void {
    const { given: _given, ...place } = total;
    this.given.set(JSON.stringify(Object.entries(place).sort()), total);
  }

  /** The heads of a line that stands under none: what each cell looks like. */
  private guessed(cells: readonly string[]): Head[] {
    let figures = 0;
    let hasSheet = false;
    return cells.map((cell): Head => {
      if (isFigure(cell)) {
        figures += 1;
        return figures > 2
          ? { is: 'nothing' }
          : { is: 'figure', side: figures === 2 ? 'source' : 'workbook' };
      }
      if (currencyNamed(cell) !== null) return { is: 'currency' };
      if (!hasSheet && this.named(cell) !== null) {
        hasSheet = true;
        return { is: 'sheet' };
      }
      return cell === '' ? { is: 'nothing' } : { is: 'measure' };
    });
  }

  private line(cells: readonly string[]): void {
    const heads = this.heads ?? this.guessed(cells);
    const cell = (is: Head['is']): string => cells[heads.findIndex((head) => head.is === is)] ?? '';
    const miss = (why: string): void => {
      this.unplaced.push({ line: cells.filter((one) => one !== '').join(', '), why });
    };
    const called = cell('sheet');
    if (called !== '') {
      const sheet = this.named(called);
      this.sheet = sheet;
      if (sheet === null) {
        miss(`No sheet of this file is called "${called}".`);
        return;
      }
    }
    const { sheet } = this;
    if (sheet === null) {
      miss('It does not say which sheet it is of.');
      return;
    }
    if (!this.totals.has(sheet.name)) {
      miss(`Nothing is read from the sheet "${sheet.name}".`);
      return;
    }
    const figure = (is: 'count' | 'figure' | 'amount', text?: string): string | null => {
      const own = heads.flatMap((head, i) =>
        head.is === is && (head.is !== 'amount' || head.text === text)
          ? [{ side: head.side, text: cells[i] ?? '' }]
          : [],
      );
      const inOrder = [
        ...own.filter(({ side }) => side === 'source'),
        ...own.filter(({ side }) => side === 'workbook'),
      ].map((one) => one.text);
      return inOrder.find(isFigure) ?? (inOrder.every(isGap) ? null : '');
    };
    const count = figure('count');
    if (count !== null && count !== '')
      this.put({ sheet: sheet.name, measure: ROW_COUNT, ...this.part(sheet, cell), given: count });
    const amounts = new Set(heads.flatMap((head) => (head.is === 'amount' ? [head.text] : [])));
    for (const text of amounts) {
      const given = figure('amount', text);
      if (given !== null && given !== '') this.amount(sheet, text, given, cell, miss);
    }
    const measure = cell('measure');
    if (measure === '') return;
    const given = figure('figure') ?? null;
    if (given === null) return;
    if (given === '') miss('It gives no figure.');
    else if (ROWS.test(measure))
      this.put({ sheet: sheet.name, measure: ROW_COUNT, ...this.part(sheet, cell), given });
    else this.amount(sheet, measure, given, cell, miss);
  }

  /** The day and the vehicle a line is of, when it says so. */
  private part(
    { kind }: BookSheet,
    cell: (is: Head['is']) => string,
  ): Pick<BookTotalGiven, 'date' | 'vehicle'> {
    const [date, vehicle] = [cell('date'), cell('vehicle')];
    const day = date === '' ? null : (onlyDay(date)?.day ?? null);
    const isByYear = kind !== null && countedBy(kind).day === undefined;
    return {
      ...(day === null ? {} : { date: isByYear ? day.slice(0, 4) : day }),
      ...(vehicle === '' ? {} : { vehicle }),
    };
  }

  private amount(
    sheet: BookSheet,
    text: string,
    given: string,
    cell: (is: Head['is']) => string,
    miss: (why: string) => void,
  ): void {
    const found = this.measureOf(sheet, text, cell('type'));
    if (found === null) {
      miss(`The sheet "${sheet.name}" has no amounts called "${text.trim()}".`);
      return;
    }
    const known = [
      ...new Set(
        (this.totals.get(sheet.name)?.whole ?? []).flatMap(({ place }) =>
          place.measure === found.measure ? (place.currency ?? []) : [],
        ),
      ),
    ];
    const currency = this.currencyOf([cell('currency'), text, given], known);
    if (currency === null) {
      const which = listed(known.map((code) => (code === '' ? 'no currency' : code)));
      miss(`"${text.trim()}" is in ${which} here, and the line does not say which.`);
      return;
    }
    this.put({ sheet: sheet.name, ...found, currency, ...this.part(sheet, cell), given });
  }

  /** The currency that a line names, or the only one the sheet has the amount in. */
  private currencyOf(texts: readonly string[], known: readonly string[]): string | null {
    for (const text of texts) {
      const said =
        currencyNamed(text) ?? readHeading(text).currency ?? numberParts(text)?.currency ?? null;
      if (said === null) continue;
      if (currencyNamed(said) !== '$' && said !== '$') return said;
      const [dollar] = known.filter(isDollar);
      if (dollar !== undefined) return dollar;
    }
    return known.length === 1 ? (known[0] ?? null) : null;
  }

  /** The amount of a sheet that some words name, with the type of the payments where they name that. */
  private measureOf(
    { name, kind, columns }: BookSheet,
    text: string,
    ofType: string,
  ): Pick<BookTotalGiven, 'measure' | 'type'> | null {
    if (kind === null) return null;
    const heading = readHeading(withoutCurrency(text));
    const isAmount = (key: string | null): key is string => {
      const field = key === null ? undefined : bookField(kind, key);
      return field !== undefined && isMoney(field);
    };
    const key = headingKey(heading.core);
    const column = columns.find(
      ({ field, heading: own }) =>
        isAmount(field) && headingKey(readHeading(own).core) === key && key !== '',
    );
    const lines = this.totals.get(name)?.whole ?? [];
    const hasLine = (measure: string): boolean =>
      lines.some(({ place }) => place.measure === measure);
    const measures = [
      column?.field ?? null,
      ...fieldsOfHeading(kind, heading).map(({ field }) => field),
    ].filter(isAmount);
    const measure = measures.find(hasLine);
    const typed = this.typeCalled(lines, [ofType, ...measures]);
    if (measure !== undefined) return typed === null ? { measure } : { measure, type: typed };
    const byName = typed ?? this.typeCalled(lines, [text]);
    return byName === null ? null : { measure: 'amount', type: byName };
  }

  /** The type among the ones of a sheet that a word or a field stands for: "contributions" is one. */
  private typeCalled(lines: SheetTotals['whole'], words: readonly string[]): string | null {
    const types = lines.flatMap(({ place }) => place.type ?? []);
    const keys = words.map(headingKey).filter((key) => key !== '');
    return types.find((type) => keys.includes(headingKey(type.split('.').at(-1) ?? ''))) ?? null;
  }
}

/** Reads a pasted list of totals against the totals of a file, line by line. */
export const readTotalsList = (text: string, totals: ControlTotals): TotalsList =>
  new ListReader(totals).read(text);
