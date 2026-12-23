import { D } from '@pb/calc';
import { aboutSheet } from '@pb/report-engine';
import type { FileFacts } from '@pb/report-engine';
import { ROW_COUNT, readTotal, TOTAL_PARTS } from '@pb/validation';
import { decimalProblem, writeTableWorkbook } from '@pb/xlsx';
import type { StyledCell, StyledSheetInput } from '@pb/xlsx';
import type { TotalPlace } from '@pb/validation';
import {
  cutsOf,
  dateWords,
  figureText,
  givenWords,
  heldWords,
  measureWords,
  PART_WORDS,
  sheetViews,
  typeName,
  vehicleWords,
  whyWords,
} from './totals.js';
import type { Cut, Held, LineView, SheetView, TotalsNow } from './totals.js';

/*
 * The control totals of a file as a workbook (decision 0041, D23): the lines of the card on its
 * page, a sheet for each way they are added up, for the team's own records of what was loaded.
 */

/** A line of a sheet, with where it stands. */
interface Line extends LineView {
  view: SheetView;
}

const text = (v: string): StyledCell => (v === '' ? { t: 'empty' } : { t: 'text', v });
const said = (held: Held): string => `${heldWords(held)}.`;

/** A sum or a count as a number. One of more digits than a spreadsheet keeps is written out. */
const figure = (place: TotalPlace, value: string): StyledCell =>
  decimalProblem(value) === null
    ? { t: 'number', v: value, style: place.measure === ROW_COUNT ? 'integer' : 'money' }
    : { t: 'text', v: figureText(place, value) };

interface TotalColumn {
  label: string;
  /** In characters. */
  width: number;
  cell: (line: Line, now: TotalsNow) => StyledCell;
}

const NUMBER = 20;
const COLUMNS: readonly TotalColumn[] = [
  { label: 'Sheet', width: 24, cell: ({ view }) => text(view.sheet) },
  {
    label: 'Column',
    width: 24,
    cell: ({ view, line }) => text(measureWords(view.kind, line.place.measure)),
  },
  { label: 'Currency', width: 12, cell: ({ line }) => text(line.place.currency ?? '') },
  {
    label: 'Type',
    width: 22,
    // What all of a sheet is of, its day and its vehicle too, stands on every line of it.
    cell: ({ line, view }) => {
      const type = line.place.type ?? view.type;
      return text(type === null ? '' : typeName(type));
    },
  },
  {
    label: 'Date',
    width: 16,
    cell: ({ line, view }) => {
      const date = line.place.date ?? view.day;
      return text(date === null ? '' : dateWords(date));
    },
  },
  {
    label: 'Vehicle',
    width: 32,
    cell: ({ line, view }) => {
      const vehicle = line.place.vehicle ?? view.vehicle;
      return text(vehicle === null ? '' : vehicleWords(vehicle));
    },
  },
  { label: 'In the file', width: NUMBER, cell: ({ line }) => figure(line.place, line.all) },
  ...TOTAL_PARTS.map((part): TotalColumn => ({
    label: PART_WORDS[part],
    width: NUMBER,
    cell: ({ line }) => figure(line.place, line.parts[part]),
  })),
  { label: 'Into the book', width: NUMBER, cell: ({ line }) => figure(line.place, line.inBook) },
  {
    label: 'Should be',
    width: NUMBER,
    cell: ({ line, held }) => {
      if (held === null) return { t: 'empty' };
      const value = readTotal(held.given.given)?.value;
      // A figure in another currency than its line keeps the currency it was given in.
      return value === undefined || held.compared.givenIn !== undefined
        ? text(held.given.given)
        : figure(line.place, value);
    },
  },
  {
    label: 'Difference',
    width: NUMBER,
    cell: ({ line, held }) => {
      if (held === null) return { t: 'empty' };
      return held.compared.givenIn === undefined
        ? figure(line.place, held.compared.apart)
        : text(heldWords(held));
    },
  },
  {
    label: 'Agrees',
    width: 10,
    cell: ({ held }) => text(held === null ? '' : held.compared.agrees ? 'Yes' : 'No'),
  },
  {
    label: 'What could explain it',
    width: 70,
    cell: ({ held }, { control }) => {
      if (held === null) return { t: 'empty' };
      // One that agrees to its last digit only says so beside the difference.
      if (held.compared.agrees) return text(D(held.compared.apart).isZero() ? '' : said(held));
      return text(whyWords(control, held, { where: 'file', cut: 'whole' }).join(' '));
    },
  },
  {
    label: 'Who gave it, and why it was added all the same',
    width: 70,
    cell: ({ held }) => text(held === null ? '' : givenWords(held).join(' ')),
  },
];

const SHEET_NAMES: Readonly<Record<Cut, string>> = {
  whole: 'Whole sheets',
  date: 'By date',
  vehicle: 'By vehicle',
};

/** The lines of one way of adding up; the lines of the whole sheets stand on their own sheet only. */
const linesOf = (now: TotalsNow, cut: Cut): Line[] =>
  sheetViews(now, cut).flatMap((view) =>
    (cut === 'whole' ? view.lines : view.groups.flatMap(({ lines }) => lines)).map((line) => ({
      ...line,
      view,
    })),
  );

/** How many lines the file has, over all of its sheets. */
export const totalLines = (now: TotalsNow): number =>
  cutsOf(now.control).reduce((sum, cut) => sum + linesOf(now, cut).length, 0);

export function totalsSheets(fileName: string, now: TotalsNow): StyledSheetInput[] {
  const over: StyledCell[][] = [
    [{ t: 'text', v: `Control totals of ${fileName}`, style: 'title' }],
    COLUMNS.map(({ label }) => ({ t: 'text', v: label, style: 'header' })),
  ];
  return cutsOf(now.control).map((cut) => ({
    name: SHEET_NAMES[cut],
    columnWidths: COLUMNS.map(({ width }) => width),
    frozenRows: over.length,
    rows: [...over, ...linesOf(now, cut).map((line) => COLUMNS.map(({ cell }) => cell(line, now)))],
  }));
}

export const totalsWorkbook = (fileName: string, now: TotalsNow, facts: FileFacts): Uint8Array =>
  writeTableWorkbook({
    sheets: [aboutSheet({ ...facts, amounts: 'each in its own' }), ...totalsSheets(fileName, now)],
  });
