import type {
  BookFile,
  BookFinding,
  BookKind,
  BookReading,
  BookRow,
  BookSheet,
  BookTotalGiven,
  BookTotalKept,
  BookTotalsBody,
} from '@pb/contracts';
import { D } from '@pb/calc';
import {
  BOOK_KIND_SPECS,
  bookField,
  countedBy,
  normalizeName,
  placeOfTotal,
  readTotal,
  ROW_COUNT,
  TOTAL_PARTS,
  totalKey,
} from '@pb/validation';
import type {
  ComparedTotal,
  ControlTotals,
  CountedRow,
  TotalLine,
  TotalPart,
  TotalPlace,
  TotalReason,
  TotalsCut,
  TotalsList,
} from '@pb/validation';
import { formatDate, joinList, labelOf, upperFirst } from '../../lib/format.js';
import { dayOf } from '../intake/intake.js';
import {
  amountText,
  changesLocked,
  count,
  countOf,
  EFFECT_WORDS,
  isPaper,
  lockedSubject,
  lockedWords,
  lowerFirst,
  rowsNamed,
  rowsText,
} from './book.js';

/*
 * The control totals of a file in the words the page and the download show them in (decision 0041,
 * D23). What is added up, and what could explain a difference, is worked out in @pb/validation: the
 * API holds an approval against the same.
 */

/** What a line should be: typed on this page, or kept with the file. */
export type TotalGiven = BookTotalGiven & Partial<Pick<BookTotalKept, 'by' | 'at' | 'reason'>>;
/** Totals given, changed or, with null, taken away. */
export type TotalsSaid = BookTotalsBody['totals'];

/** How the rows of the sheets are parted: not at all, or by one of the cuts. */
export type Cut = 'whole' | TotalsCut;

type Counted = Pick<BookReading, 'fileName' | 'sheets' | 'rows' | 'findings'>;

/** Papers and forms have no totals: what they hold is a figure or a few, each shown by itself. */
export const hasTotals = (file: Counted & Partial<Pick<BookFile, 'source'>>): boolean =>
  !isPaper(file) &&
  file.source !== 'entry' &&
  file.sheets.some(({ name, use }) => use && file.rows.some(({ sheet }) => sheet === name));

/** Whether the reader is not shown every row, so no total of the file is theirs to give. */
export const isPartial = ({ findings }: Pick<Counted, 'findings'>): boolean =>
  findings.some(({ code }: BookFinding) => code === 'rows_not_shown');

/** The parts of a sum, in the words of the rows they are of. */
export const PART_WORDS: Readonly<Record<TotalPart, string>> = {
  ...EFFECT_WORDS,
  leftOut: 'Left out',
  again: 'Given again',
};

/* ---- A line and its figures ---- */

/** "Sep 30, 2026", "2024", or that the rows give none. */
export const dateWords = (date: string): string =>
  date === '' ? 'No date' : date.length === 4 ? date : formatDate(date);
export const vehicleWords = (vehicle: string): string => (vehicle === '' ? 'No vehicle' : vehicle);
const currencyWords = (currency: string): string => (currency === '' ? 'no currency' : currency);
const typeWords = (type: string): string => (type === '' ? 'no type' : lowerFirst(labelOf(type)));

/** The rows or the amounts of one part of a sheet: "amounts in USD as of Dec 31, 2025". */
const partWords = ({ measure, currency, type, date, vehicle }: TotalPlace): string =>
  [
    ...(measure === ROW_COUNT
      ? ['rows']
      : ['amounts', ...(currency === undefined ? [] : [`in ${currencyWords(currency)}`])]),
    ...(type === undefined ? [] : [`of the type ${typeWords(type)}`]),
    ...(date === undefined ? [] : [`${date.length === 4 ? 'in' : 'as of'} ${dateWords(date)}`]),
    ...(vehicle === undefined ? [] : [`of ${vehicleWords(vehicle)}`]),
  ].join(' ');

/** One figure of a line as a person reads it: a count, or an amount in its currency. */
export const figureText = ({ measure, currency }: TotalPlace, value: string): string =>
  measure === ROW_COUNT ? count(Number(value)) : amountText(value, orNone(currency));
const orNone = (currency: string | undefined): string | null =>
  currency === undefined || currency === '' ? null : currency;

export const measureWords = (kind: BookKind, measure: string): string =>
  measure === ROW_COUNT ? 'Rows' : (bookField(kind, measure)?.label ?? measure);

/**
 * What a line is called under the name of its sheet. Its amounts carry their currency, so that is
 * only said where the sheet has the same amount in two, or in one it does not name.
 */
function lineName(kind: BookKind, place: TotalPlace, among: readonly TotalPlace[]): string {
  const { measure, currency = '', type } = place;
  const others = new Set(
    among.flatMap((one) => (one.measure === measure ? [one.currency ?? ''] : [])),
  );
  const isRows = measure === ROW_COUNT;
  const isSaid = !isRows && (others.size > 1 || currency === '');
  return [
    type === undefined ? measureWords(kind, measure) : typeName(type),
    // "Contribution" alone is the amount of those payments.
    ...(isRows && type !== undefined ? ['rows'] : []),
    ...(isSaid ? [currencyWords(currency)] : []),
  ].join(', ');
}

/** A type of cash as the name of a line: "Contribution". */
export const typeName = (type: string): string => upperFirst(typeWords(type));

/** A line named away from its table: "Holdings, Paid in to date, USD, Sep 30, 2026". */
export function placeWords(
  sheets: readonly BookSheet[],
  { sheet, measure, currency, type, date, vehicle }: TotalPlace,
): string {
  const kind = sheets.find(({ name }) => name === sheet)?.kind ?? null;
  return [
    sheet,
    kind === null ? measure : measureWords(kind, measure),
    ...(currency === undefined ? [] : [currencyWords(currency)]),
    ...(type === undefined ? [] : [typeWords(type)]),
    ...(date === undefined ? [] : [dateWords(date)]),
    ...(vehicle === undefined ? [] : [vehicleWords(vehicle)]),
  ].join(', ');
}

/* ---- What a line is held against ---- */

export interface Held {
  given: TotalGiven;
  compared: ComparedTotal;
  /** Whether rows were added although it differs, for a reason that still holds. */
  answered: boolean;
}

/** Why rows were added although a total differs, while the total and the sum are what they were. */
const isAnswered = ({ reason }: TotalGiven, { inBook }: ComparedTotal): boolean =>
  reason?.inBook === inBook;

export function hold(control: ControlTotals, given: TotalGiven): Held {
  const compared = control.compare({ ...placeOfTotal(given), given: given.given });
  return { given, compared, answered: isAnswered(given, compared) };
}

/** The control totals of a file, and each total that was given held against its line. */
export interface TotalsNow {
  control: ControlTotals;
  held: readonly Held[];
}

/** By how much a total differs, seen from what goes into the book. */
export function apartWords({ given, compared: { apart } }: Held): string {
  const by = D(apart);
  const size = by.abs().toFixed();
  const what =
    given.measure === ROW_COUNT
      ? `${count(Number(size))} ${size === '1' ? 'row' : 'rows'}`
      : figureText(given, size);
  return `${what} ${by.isNegative() ? 'more' : 'less'} here`;
}

/** A currency as it was written beside a total: the sign of a dollar alone is that of any dollar. */
const writtenWords = (currency: string): string => (currency === '$' ? 'dollars' : currency);

/** "Agrees", how far it does when the two are not the same to the cent, or by how much it does not. */
export function heldWords(held: Held): string {
  const { given, compared } = held;
  if (compared.givenIn !== undefined) return `Given in ${writtenWords(compared.givenIn)}`;
  if (!compared.agrees) return apartWords(held);
  const by = D(D(compared.apart).abs().toFixed(2));
  if (by.isZero()) return 'Agrees';
  const step = readTotal(given.given)?.step ?? '0';
  return by.times('2').gt(step)
    ? `Agrees but for ${figureText(given, by.toFixed())}`
    : `Agrees to the nearest ${figureText(given, step)}`;
}

/** A total that differs is worth a look until somebody has said why it goes in as it is. */
export const heldTone = ({ compared, answered }: Held): 'good' | 'watch' | 'neutral' =>
  compared.agrees ? 'good' : answered ? 'neutral' : 'watch';

const byWhom = (by: string | null | undefined, at: string): string =>
  `${by === null || by === undefined ? '' : `by ${by} `}on ${dayOf(at)}`;

/** Who gave a total, and why rows were added although it differs, as they are kept with the file. */
export function givenWords({ given, answered }: Held): string[] {
  const { by, at, reason } = given;
  const kept = at === undefined ? [] : [`Given ${byWhom(by, at)}.`];
  if (reason === undefined || reason === null) return kept;
  const added = `dded all the same ${byWhom(reason.by, reason.at)}: ${reason.text}`;
  const then = figureText(given, reason.inBook);
  return [...kept, answered ? `A${added}` : `When it was ${then} here, it was a${added}`];
}

/* ---- What could explain a difference ---- */

/** Rows one by one before the rest are only counted. */
const MOST_ROWS = 3;

/** "Row 7, Trial Cedar Holdings" and what stands in it. */
const rowWords = ({ row, title }: CountedRow): string =>
  title === '' ? `Row ${count(row)}` : `Row ${count(row)}, ${title},`;

const numbersOf = (rows: readonly CountedRow[]): string =>
  upperFirst(rowsNamed([...new Set(rows.map(({ row }) => row))]));

/** What tells a row from the line it could belong to: the other currency, type, day or vehicle. */
function otherWords(place: TotalPlace, { kind, values, vehicles }: CountedRow): string {
  const { day, date, type } = countedBy(kind);
  const own = {
    currency: values.currency ?? '',
    type: values[type ?? ''] ?? '',
    date: day === undefined ? (values[date ?? ''] ?? '').slice(0, 4) : (values[day] ?? ''),
    vehicle: vehicles[0] ?? '',
  };
  const differs = (key: keyof typeof own): boolean =>
    place[key] !== undefined && place[key] !== own[key];
  return joinList([
    ...(differs('currency') ? [currencyWords(own.currency)] : []),
    ...(differs('type') ? [typeWords(own.type)] : []),
    ...(differs('date') ? [dateWords(own.date)] : []),
    ...(differs('vehicle') ? [vehicleWords(own.vehicle)] : []),
  ]);
}

const UNIT_WORDS = { '1000': 'thousands', '1000000': 'millions' } as const;
const TIMES_WORDS = { '1000': 'a thousand times', '1000000': 'a million times' } as const;

/** What some rows hold together. */
const amountsOf = (rows: readonly CountedRow[], measure: string): string =>
  rows.reduce((sum, { values }) => sum.plus(values[measure] ?? '0'), D('0')).toFixed(2);

/** Rows that do not go into the book, each kind in its own words. */
const NOT_ADDED = {
  problem: ['has a problem and is not added', 'have a problem and are not added'],
  'left out': ['is left out', 'are left out'],
} as const;

/** What a page can do about a difference: a file that is only read can still be read otherwise. */
type Where = 'reading' | 'file';

function reasonWords(
  { because, rows = [], amount, times, to, numbers = [], by, with: others = [] }: TotalReason,
  { given, value, inBook, givenIn = '' }: ComparedTotal,
  where: Where,
): string[] {
  const place = placeOfTotal(given);
  const text = (figure: string): string => figureText(place, figure);
  const one = (row: CountedRow, words: string): string => `${rowWords(row)} ${words}`;
  const amountOf = (row: CountedRow): string => text(row.values[place.measure] ?? '0');
  const shown = rows.slice(0, MOST_ROWS);
  const each = (words: (row: CountedRow) => string): string[] => [
    ...shown.map((row) => one(row, words(row))),
    ...(rows.length > shown.length
      ? [`${count(rows.length - shown.length)} more rows would explain it as well.`]
      : []),
  ];
  const unit = times ?? '1000';
  switch (because) {
    case 'other currency': {
      const [other, own] = [writtenWords(givenIn), currencyWords(place.currency ?? '')];
      return [
        `It is given in ${other} and this line is in ${own}, so the two are not compared. Give the total in ${own}, or beside the line in ${other}.`,
      ];
    }
    case 'problem':
    case 'left out': {
      const [single, several] = NOT_ADDED[because];
      const [first, another] = rows;
      if (first === undefined) return [];
      if (another === undefined)
        return [
          one(first, `${single}${place.measure === ROW_COUNT ? '' : `: ${amountOf(first)}`}.`),
        ];
      return [`${numbersOf(rows)} ${several}.`];
    }
    case 'given again': {
      const [first, another] = rows;
      if (first === undefined) return [];
      const isOne = another === undefined;
      const who = isOne ? rowWords(first) : numbersOf(rows);
      const all = place.measure === ROW_COUNT ? null : (amount ?? amountsOf(rows, place.measure));
      const said =
        all === null
          ? isOne
            ? 'says again what a row above it says of the same record: the two are kept as one.'
            : 'say again what rows above them say of the same records: each two are kept as one.'
          : `${isOne ? 'gives' : 'give'} ${text(all)} again: ${
              isOne
                ? 'a row above it gives it for the same record'
                : 'rows above them give it for the same records'
            }, and the book holds it once.`;
      return [`${who} ${said}${amount === undefined ? '' : ' That is not all of the difference.'}`];
    }
    case 'part of it':
      return [
        `${numbersOf(rows)} ${rows.length === 1 ? 'does' : 'do'} not go into the book${
          place.measure === ROW_COUNT
            ? ''
            : ` and ${rows.length === 1 ? 'holds' : 'hold'} ${text(amount ?? '0')}`
        }, which is not all of it.`,
      ];
    case 'not read': {
      const isOne = rows.length === 1;
      return [
        `The ${isOne ? 'amount' : 'amounts'} of ${rowsNamed(rows.map(({ row }) => row))} could not be read, so ${
          isOne
            ? 'it is in no sum here. Look whether it is'
            : 'they are in no sum here. Look whether they are'
        } the difference.`,
      ];
    }
    case 'added with': {
      const names = joinList(others.map(by === 'type' ? typeWords : currencyWords));
      const [together, both] = others.length > 1 ? [' together', 'all of them'] : ['', 'both'];
      return [
        `It is exactly what the sheet holds ${by === 'type' ? 'of the type' : 'in'} ${names}${together}, so the total you gave may have ${both} added together. Give one for each.`,
      ];
    }
    case 'too many':
      return each(
        () =>
          'holds exactly this amount. The source may not have it, or the file may have it twice.',
      );
    case 'too few':
      return each(
        () =>
          'holds exactly this amount. The source may count it twice, or the file may lack one like it.',
      );
    case 'elsewhere':
      return each((row) => {
        const other = otherWords(place, row);
        return `holds exactly this amount and is counted on another line${other === '' ? '' : `: ${other}`}.`;
      });
    case 'digits':
      return each(
        (row) =>
          `is ${amountOf(row)}. With two digits the other way round it is ${text(to ?? '0')}, which would explain the difference.`,
      );
    case 'sign':
      return each(
        (row) => `is ${amountOf(row)}. With the other sign it would explain the difference.`,
      );
    case 'double':
      return each(
        (row) =>
          `is ${amountOf(row)}, which is twice ${text(to ?? '0')}. Half of it is the difference.`,
      );
    case 'too small':
      return each(
        (row) =>
          `is ${amountOf(row)}. ${upperFirst(TIMES_WORDS[unit])} that is ${text(to ?? '0')}, which would explain the difference: its cell may be in ${UNIT_WORDS[unit]}.`,
      );
    case 'too large':
      return each(
        (row) =>
          `is ${amountOf(row)}, ${TIMES_WORDS[unit]} ${text(to ?? '0')}, which would explain the difference.`,
      );
    case 'given in': {
      const full = D(value ?? '0')
        .times(unit)
        .toFixed();
      return [
        `The total is given in ${UNIT_WORDS[unit]}: in full it is ${text(full)}, ${
          D(full).eq(inBook) ? 'as it is here' : `and here it is ${text(inBook)}`
        }.`,
      ];
    }
    case 'read in':
      return [
        `The amounts of the sheet may be in ${UNIT_WORDS[unit]}: then they are ${text(D(inBook).times(unit).toFixed())}. ${
          where === 'reading'
            ? 'Say so under How it was read.'
            : 'Add the file again and say so there under How it was read.'
        }`,
      ];
    case 'other sign':
      return ['Only the sign is another.'];
    case 'no record': {
      const isOne = numbers.length === 1;
      // For an amount, the row is one that holds the difference.
      const holds =
        amount === undefined ? '' : `${isOne ? 'holds' : 'each hold'} exactly this amount and `;
      return [
        `${upperFirst(rowsNamed(numbers))} of the sheet ${holds}${
          isOne
            ? 'is read as no record: a total, a note or a heading.'
            : 'are read as no records: totals, notes or headings.'
        }${
          amount === undefined ? '' : ' The source may have added it in with the rows.'
        } ${isOne ? 'It is' : 'They are'} listed under Left out.`,
      ];
    }
    case 'twice here':
      return [
        'What is here is exactly twice the total you gave. The rows may be in the file twice, or a total may be among them.',
      ];
    case 'twice there':
      return [
        'The total you gave is exactly twice what is here. The source may have the rows twice, or have a total added in with them.',
      ];
    case 'rounding':
      return [
        `The sheet is written in ${UNIT_WORDS[unit]}, and rounding its ${count(rows.length)} ${rows.length === 1 ? 'amount' : 'amounts'} can leave up to ${text(amount ?? '0')}. If no row is missing, that can be all it is.`,
      ];
    case 'nothing':
      return [
        `The sheet has no ${partWords(place)}. They are missing from the file, or the total belongs beside another line.`,
      ];
    case 'nines':
      return [
        'It divides by 9, as it does when two digits of an amount have changed places: 54 for 45.',
      ];
  }
}

/** What could explain that a total differs, in sentences. */
export function whyWords(
  control: ControlTotals,
  { compared }: Held,
  { where, cut }: { where: Where; cut: Cut },
): string[] {
  if (compared.agrees) return [];
  if (compared.value === null) return ['It is not a number. Write 412,000,000 or 412m.'];
  const reasons = control.whyApart(compared);
  const words = reasons.flatMap((reason) => reasonWords(reason, compared, where));
  const holdsAll = reasons.filter(
    ({ because, amount }) =>
      because === 'problem' ||
      because === 'left out' ||
      (because === 'given again' && amount === undefined),
  );
  if (holdsAll.length > 0)
    return [
      ...words,
      holdsAll.length > 1 || (holdsAll[0]?.rows ?? []).length > 1
        ? 'Together they are the difference.'
        : 'That is the difference.',
    ];
  if (words.length > 0) return words;
  const { sheet, measure, date, vehicle } = compared.given;
  const isParted = date !== undefined || vehicle !== undefined;
  const hasParts = (by: TotalsCut): boolean =>
    control.of(by).some((one) => one.sheet === sheet && one.groups.length > 1);
  const by = [
    ...(cut !== 'vehicle' && hasParts('vehicle') ? ['by vehicle'] : []),
    ...(cut !== 'date' && hasParts('date') ? ['by date'] : []),
  ];
  const next =
    isParted || by.length === 0
      ? 'Compare the rows one by one.'
      : `Give the total ${joinList(by).replace(' and ', ' or ')} to see where it is.`;
  return [`No ${measure === ROW_COUNT ? 'row' : 'amount'} of the sheet explains it. ${next}`];
}

/* ---- The lines of a file ---- */

export interface LineView {
  key: string;
  /** "Paid in to date", under its sheet. */
  name: string;
  /** What it is of besides, where it stands apart from its group: a day or a vehicle. */
  of: string | null;
  line: TotalLine;
  held: Held | null;
}

export interface GroupView {
  value: string;
  title: string;
  lines: LineView[];
}

export interface SheetView {
  sheet: string;
  kind: BookKind;
  /** "42 holdings". */
  about: string;
  /** The day all of it is of, the vehicle and the type of payment; null when it has several, or none. */
  day: string | null;
  vehicle: string | null;
  type: string | null;
  /** What all of it is of, said with it: "as of Sep 30, 2026". Its vehicle where the others are parted by theirs. */
  scope: string | null;
  lines: LineView[];
  groups: GroupView[];
}

/** How many dates or vehicles of a sheet stand open; the newest date says how the book stands. */
const FIRST_GROUPS: Readonly<Record<TotalsCut, number>> = { date: 1, vehicle: 8 };

/** The groups of a sheet that are shown before the rest is asked for: one with a total always is. */
export const groupsShown = ({ groups }: SheetView, cut: Cut): GroupView[] =>
  cut === 'whole'
    ? []
    : groups.filter(
        ({ lines }, at) => at < FIRST_GROUPS[cut] || lines.some(({ held }) => held !== null),
      );

/** "Show 3 more dates". */
export function moreWords(cut: Cut, groups: readonly GroupView[], shown: number): string {
  const n = groups.length - shown;
  const isYears = groups.some(({ value }) => value.length === 4);
  const what = cut === 'vehicle' ? 'vehicle' : isYears ? 'year' : 'date';
  return `Show ${count(n)} more ${what}${n === 1 ? '' : 's'}`;
}

/** Rows whose cell for an amount could not be read, or null: the sum is without them. */
export const unreadWords = ({ unread }: TotalLine): string | null =>
  unread.length === 0
    ? null
    : `Without ${rowsNamed(unread)}: ${
        unread.length === 1 ? 'its amount could not be read.' : 'their amounts could not be read.'
      }`;

/** The most sheets named that a list has and the file does not. */
const MOST_ELSEWHERE = 3;

/** The sheets a list speaks of that have no totals here, a few of them by name. */
function sheetsLeft(
  names: readonly string[],
  words: (sheets: string, named: string) => string,
): string[] {
  if (names.length === 0) return [];
  const named = names.slice(0, MOST_ELSEWHERE).map((name) => `"${name}"`);
  const more = names.length - named.length;
  const list = joinList([...named, ...(more > 0 ? [`${count(more)} more`] : [])]);
  const [sheets, them] = names.length === 1 ? ['sheet', 'it'] : ['sheets', 'them'];
  return [`${words(sheets, list)}, so what the list says of ${them} was left.`];
}

/** What was read of a pasted list, and what was not: a list is often of a whole workbook, and the file one sheet of it. */
export function listWords({ given, unplaced, elsewhere, unread }: TotalsList): string {
  const [read, left] = [given.length, unplaced.length];
  const isOfOthers = elsewhere.length > 0 || unread.length > 0;
  return [
    read > 0
      ? `${count(read)} ${read === 1 ? 'total was' : 'totals were'} read from the list.`
      : isOfOthers
        ? 'The list has no total for what was read of this file.'
        : 'No total was found in the list.',
    ...(left === 0
      ? []
      : [
          `${count(left)} ${left === 1 ? 'line has' : 'lines have'} no place here, for the reason beside ${left === 1 ? 'it' : 'each'}: type a total beside the line it is of.`,
        ]),
    ...sheetsLeft(unread, (sheets, names) => `Nothing is read from the ${sheets} ${names}`),
    ...sheetsLeft(elsewhere, (sheets, names) => `This file has no ${sheets} called ${names}`),
  ].join(' ');
}

/** The parts of the sums of a file that hold anything, in their order. */
export function partsHeld(views: readonly SheetView[]): TotalPart[] {
  return TOTAL_PARTS.filter((part) =>
    views.some(({ lines }) => lines.some(({ line }) => !D(line.parts[part]).isZero())),
  );
}

/** Whether anything of a file adds nothing to the book, so that its sheets add up to more. */
export const isShort = (parts: readonly TotalPart[]): boolean =>
  parts.includes('problem') || parts.includes('leftOut') || parts.includes('again');

/** Which cuts tell anything apart in a file. */
export const cutsOf = (control: ControlTotals): Cut[] => [
  'whole',
  ...(['date', 'vehicle'] as const).filter((cut) => control.parts(cut)),
];

/** "42 holdings"; of a sheet called Holdings only how many rows it has. */
const aboutOf = (sheet: string, kind: BookKind, rows: number): string =>
  normalizeName(sheet) === normalizeName(BOOK_KIND_SPECS[kind].plural)
    ? rowsText(rows)
    : countOf(kind, rows);

/**
 * The lines of a file as they are shown, each with what it is held against. Whatever was given is
 * always there: a line that no group on the page has stands with those of its whole sheet.
 */
export function sheetViews({ control, held: all }: TotalsNow, cut: Cut): SheetView[] {
  const held = new Map(all.map((one) => [totalKey(one.given), one]));
  return control
    .of(cut === 'whole' ? undefined : cut)
    .map(({ sheet, kind, day, vehicle: only, type, whole, groups }) => {
      const own = [...held].filter(([, { given }]) => given.sheet === sheet);
      const places = [...whole.map(({ place }) => place), ...own.map(([, { given }]) => given)];
      const viewOf = (line: TotalLine, isApart = false): LineView => {
        const key = totalKey(line.place);
        const { date, vehicle } = line.place;
        const of = [
          ...(date === undefined ? [] : [dateWords(date)]),
          ...(vehicle === undefined ? [] : [vehicleWords(vehicle)]),
        ].join(', ');
        return {
          key,
          name: lineName(kind, line.place, places),
          of: isApart && of !== '' ? of : null,
          line,
          held: held.get(key) ?? null,
        };
      };
      const lines = whole.map((line) => viewOf(line));
      const parts = groups.map(({ value, lines: own }): GroupView => ({
        value,
        title: cut === 'vehicle' ? vehicleWords(value) : dateWords(value),
        lines: own.map((line) => viewOf(line)),
      }));
      const shown = new Set(
        [...lines, ...parts.flatMap((group) => group.lines)].map(({ key }) => key),
      );
      const others = own
        .filter(([key]) => !shown.has(key))
        .map(([, { given }]) => viewOf(control.at(placeOfTotal(given)), true));
      const scope = [
        ...(type === null ? [] : [`of the type ${typeWords(type)}`]),
        ...(cut === 'vehicle' && only !== null ? [`of ${only}`] : []),
        ...(day === null ? [] : [`as of ${formatDate(day)}`]),
      ];
      return {
        sheet,
        kind,
        about: aboutOf(sheet, kind, Number(whole[0]?.all ?? '0')),
        day,
        vehicle: only,
        type,
        scope: scope.length === 0 ? null : scope.join(', '),
        lines: [...lines, ...others],
        groups: parts,
      };
    });
}

/* ---- All that was given ---- */

export interface HeldCount {
  agree: number;
  differ: Held[];
}

export const countHeld = (held: readonly Held[]): HeldCount => ({
  agree: held.filter(({ compared }) => compared.agrees).length,
  differ: held.filter(({ compared }) => !compared.agrees),
});

/** "11 of 12 totals agree.", said over the lines. */
export function heldCountWords({ agree, differ }: HeldCount): string {
  const all = agree + differ.length;
  if (differ.length === 0)
    return all === 1 ? 'The total you gave agrees.' : `All ${count(all)} totals agree.`;
  if (all === 1) return 'The total you gave differs.';
  return agree === 0
    ? `None of the ${count(all)} totals agrees.`
    : `${count(agree)} of ${count(all)} totals agree.`;
}

/** Changes what is given for some lines: null takes one away, and what is not named stays. */
export function withTotals(given: readonly TotalGiven[], said: TotalsSaid): TotalGiven[] {
  const now = new Map(given.map((total) => [totalKey(total), total]));
  for (const total of said) {
    const key = totalKey(total);
    if (total.given === null) now.delete(key);
    else if (now.get(key)?.given !== total.given)
      now.set(key, { ...placeOfTotal(total), given: total.given });
  }
  return [...now.values()];
}

/* ---- Before rows are added ---- */

/** The most totals a question names one by one; the page shows them all. */
const MOST_NAMED = 3;

/**
 * The totals that differ and that nobody has said why of. Rows are added with a reason while there
 * are any (the API asks for it as well).
 */
export const openTotals = (
  file: Pick<Counted, 'findings'>,
  { held }: Pick<TotalsNow, 'held'>,
): Held[] =>
  isPartial(file) ? [] : held.filter(({ compared, answered }) => !compared.agrees && !answered);

/** Said beside the button that adds rows, while it will ask for a reason; null when it will not. */
export const apartNote = (open: readonly Held[]): string | null =>
  open.length === 0
    ? null
    : `${count(open.length)} ${open.length === 1 ? 'total differs' : 'totals differ'}: you are asked why before anything is added.`;

/** Each total that differs, with what it should be and what it is. */
function apartOf(sheets: readonly BookSheet[], open: readonly Held[]): string {
  const named = open.slice(0, MOST_NAMED).map(({ given, compared }) => {
    const place = placeOfTotal(given);
    return `${placeWords(sheets, place)} should be ${given.given} and is ${figureText(place, compared.inBook)}.`;
  });
  const more = open.length - named.length;
  return [
    open.length === 1
      ? 'A total differs from what it should be.'
      : `${count(open.length)} totals differ from what they should be.`,
    ...named,
    ...(more > 0 ? [`And ${count(more)} more.`] : []),
  ].join(' ');
}

/** What rows are added with a reason for, said over it: values that are locked, and totals that differ. */
export function reasonSubject(
  rows: readonly BookRow[],
  sheets: readonly BookSheet[],
  open: readonly Held[],
): string {
  if (open.length === 0) return lockedSubject(rows);
  return [
    ...(rows.some(changesLocked) ? [lockedWords(rows)] : []),
    apartOf(sheets, open),
    'Your reason is kept with the total and with what you add.',
  ].join(' ');
}

/** Each as it is while the file waits, and as it was once nothing of it does. */
const EVERY_ROW: Readonly<Record<TotalPart, readonly [string, string]>> = {
  new: ['is new', 'was new'],
  changed: ['changes what is on record', 'changed what was on record'],
  unchanged: ['is on record already', 'was on record already'],
  problem: ['is left to settle', 'is left to settle'],
  leftOut: ['is left out', 'is left out'],
  again: ['is given again', 'was given again'],
};

/** "Every row is new.": said once where there is nothing to split the sums by. */
export function wholeWords(parts: readonly TotalPart[], done = false): string | null {
  const [only, another] = parts;
  return only === undefined || another !== undefined
    ? null
    : `Every row ${EVERY_ROW[only][done ? 1 : 0]}.`;
}

/** The line the totals of a large file stand behind: most people look at them once. */
export const FOLDED_TOTALS = {
  title: 'Control totals',
  about: 'What each sheet holds, beside what your own source says.',
  testId: 'folded-totals',
};
