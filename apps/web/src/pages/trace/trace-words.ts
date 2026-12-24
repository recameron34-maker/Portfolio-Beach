import type {
  FigureTrace,
  InvestmentSummary,
  PooledPositions,
  TraceLine,
  TracedFigure,
} from '@pb/contracts';
import { FIGURE_GROUPS } from '../../lib/figures.js';
import {
  formatDate,
  formatMoic,
  formatUsdExact,
  formatWholeDollars,
  irrDisplay,
  labelOf,
  plural,
} from '../../lib/format.js';
import { irrFlagHint } from '../../lib/labels.js';
import { SOURCE_NAMES } from '../../lib/stated-words.js';
import { irrValue, tableFile } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { statusWord } from '../../lib/position-file.js';
import { openReasons, openTotals, saleBasis } from '../../lib/value-words.js';

/*
 * What a figure is made of, in words (decision 0041, D28). The lines and their amounts are the
 * API's; here is what each is called, why a figure is open, and the lines as a file.
 */

export type LineOf<K extends TraceLine['kind']> = Extract<TraceLine, { kind: K }>;
/** What a figure of a position is made of: what is on record of it, one by one. */
export type RecordLine = LineOf<'payment' | 'stated' | 'mark' | 'moved' | 'floor'>;
type PoolLine = LineOf<'position' | 'return'>;

/** The figures by the names that say what they are (lib/figures.ts). */
export const FIGURE_NAMES: Readonly<Record<TracedFigure, string>> = {
  invested: 'Invested',
  distributions: 'Distributions',
  nav: 'NAV',
  grossMoic: 'Gross MOIC',
  dpi: 'DPI',
  rvpi: 'RVPI',
  tvpi: 'TVPI',
  grossIrr: 'Gross IRR',
};

/** How a figure is worked out, in the words of the page that explains every one of them. */
export function howWorkedOut(figure: TracedFigure): string {
  const known = FIGURE_GROUPS.flatMap(({ figures }) => figures).find(
    ({ name }) => name === FIGURE_NAMES[figure],
  );
  return known === undefined ? '' : `${known.is}.`;
}

/** A multiple as a page would write the sum: what is over the line and what is under it. */
export const FORMULAS: Readonly<Partial<Record<TracedFigure, string>>> = {
  grossMoic: '(distributions + NAV) / invested',
  tvpi: '(distributions + NAV) / invested',
  dpi: 'distributions / invested',
  rvpi: 'NAV / invested',
};

const hasCents = (amount: string): boolean => /\.\d*[1-9]/.test(amount);

/** Dollars in full, all of a list alike: to the cent as soon as one of them has cents. */
export const inFull =
  (amounts: readonly (string | null)[]) =>
  (amount: string | null): string =>
    amounts.some((one) => one !== null && hasCents(one))
      ? formatUsdExact(amount)
      : formatWholeDollars(amount);

/** The amounts of a list, to be written alike. */
export const amountsOf = ({ lines, value, figure }: FigureTrace): (string | null)[] => [
  ...(isMoney(figure) ? [value] : []),
  ...lines.flatMap((line) =>
    line.kind === 'return' ? [line.paid, line.received, line.end?.amount ?? null] : [line.amount],
  ),
];

export const isMoney = (figure: TracedFigure): boolean =>
  figure === 'invested' || figure === 'distributions' || figure === 'nav';

/** The figure as the panel shows it: an amount in full, a multiple and a return as every page has them. */
export function figureShown(trace: FigureTrace): string {
  const { figure, value } = trace;
  if (isMoney(figure)) return inFull(amountsOf(trace))(value);
  if (figure !== 'grossIrr') return formatMoic(value);
  return irrDisplay({ grossIrr: value, irrFlag: figuresOf(trace).irrFlag });
}

const figuresOf = ({ of }: FigureTrace): Pick<InvestmentSummary, 'irrFlag'> =>
  of.kind === 'position' ? of.position : of.metrics;

/** Why the figure is open or means nothing, in the words its own page has for it. */
export function whyOpen(trace: FigureTrace): string | undefined {
  const { figure, of, value } = trace;
  if (figure === 'grossIrr') return irrFlagHint(figuresOf(trace).irrFlag);
  if (value !== null) return undefined;
  const why = of.kind === 'position' ? openReasons(of.position) : openTotals(of.metrics);
  if (figure === 'dpi') return why.distributions ?? why.invested;
  if (figure === 'rvpi') return why.nav ?? why.invested;
  return figure === 'tvpi' ? why.grossMoic : why[figure];
}

/** What is said of a sale beside its value: what is still owed, or what to add. */
export function ofTheSale({ of, figure }: FigureTrace): string | null {
  if (of.kind !== 'position' || of.position.isActive || figure !== 'nav') return null;
  return saleBasis(of.position);
}

/** What a line is, in a few words. */
export function lineName(line: RecordLine, figure: TracedFigure): string {
  switch (line.kind) {
    case 'payment':
      return labelOf(line.flowType);
    case 'stated': {
      const by = `as the ${SOURCE_NAMES[line.by]} states it`;
      if (line.atCost) return `Cost, ${by}`;
      return `${figure === 'invested' ? 'Paid in to date' : 'Received to date'}, ${by}`;
    }
    case 'mark':
      return 'Locked value';
    case 'moved':
      return `${line.side === 'paid_in' ? 'Paid in' : 'Received'} since, as the ${SOURCE_NAMES[line.by]} states it`;
    case 'floor':
      return 'Up to zero: more was received than the value held';
  }
}

/** What else there is to say of a line, beside where it came from. */
export function lineNote(line: RecordLine): string | null {
  if (line.kind === 'stated' && line.atCost) return 'It names no total for what was paid in';
  if (line.kind !== 'mark') return null;
  // At the end of a return a value may count on a later day than its own.
  return line.on === line.periodEnd ? null : `Of ${formatDate(line.periodEnd)}`;
}

/** Whether something says where a line came from: a file, a form, a paper or the notice it settled. */
export const saysWhere = (line: RecordLine): boolean =>
  line.kind === 'floor' ||
  line.source !== null ||
  (line.kind === 'payment' && line.notice !== null);

/** How many positions are in no line, because nothing of the figure is theirs. */
export function nothingIn({ withNothing, figure, lines }: FigureTrace): string | null {
  if (withNothing === 0) return null;
  const others = `${lines.length === 0 ? '' : 'other '}${withNothing === 1 ? 'position' : 'positions'}`;
  const what = {
    invested: 'nothing was paid into',
    distributions: 'nothing was received from',
    nav: 'nothing is left in',
    grossIrr: 'no payment and no value is on record of',
  }[figure as 'invested' | 'distributions' | 'nav' | 'grossIrr'];
  return `${withNothing} ${others}: ${what} ${withNothing === 1 ? 'it' : 'them'}.`;
}

/** What the lines of a figure are, over them: all of it, or what is on record while it is open. */
export function linesTitle({ figure, value, of }: FigureTrace): string {
  const name = FIGURE_NAMES[figure];
  if (value === null) return 'What is on record for it';
  return of.kind === 'position' || FORMULAS[figure] !== undefined
    ? `What ${name} is made of`
    : 'What each position has in it';
}

/* ---- The lines as a file ---- */

const RECORDS: readonly FileColumn<{ line: RecordLine; figure: TracedFigure }>[] = [
  ['What', 'text', ({ line, figure }) => lineName(line, figure)],
  ['Day', 'day', ({ line }) => line.on],
  ['Amount', 'money', ({ line }) => line.amount],
  ['Where from', 'text', ({ line }) => (line.kind === 'floor' ? null : line.source)],
];
const SUMS: readonly FileColumn<LineOf<'figure'>>[] = [
  ['Figure', 'text', ({ figure }) => FIGURE_NAMES[figure]],
  ['Amount', 'money', ({ amount }) => amount],
];
const named = <L extends PoolLine>(): FileColumn<L>[] => [
  ['Inv #', 'text', ({ position }) => position.investmentNumber],
  ['Company', 'text', ({ position }) => position.companyName],
  ['Vehicle', 'text', ({ position }) => position.vehicleName],
  ['Status', 'text', ({ position }) => statusWord(position.isActive)],
];
const PARTS: readonly FileColumn<LineOf<'position'>>[] = [
  ...named<LineOf<'position'>>(),
  ['Amount', 'money', ({ amount }) => amount],
];
const RETURNS: readonly FileColumn<LineOf<'return'>>[] = [
  ...named<LineOf<'return'>>(),
  ['Payments', 'count', ({ payments }) => payments],
  ['Paid in, fees included', 'money', ({ paid }) => paid],
  ['Received', 'money', ({ received }) => received],
  ['Value at the end', 'money', ({ end }) => end?.amount],
  ['Counted on', 'day', ({ end }) => end?.on],
  ['Gross IRR', 'percent', (line) => irrValue(line)],
];

export const linesOf = <K extends TraceLine['kind']>(
  { lines }: Pick<FigureTrace, 'lines'>,
  ...kinds: readonly K[]
): LineOf<K>[] =>
  lines.filter((line): line is LineOf<K> => (kinds as readonly string[]).includes(line.kind));

/** The lines of a position's own figure. */
export const recordLines = (trace: Pick<FigureTrace, 'lines'>): RecordLine[] =>
  linesOf(trace, 'payment', 'stated', 'mark', 'moved', 'floor');

const FILES = {
  position: 'deal.figure',
  vehicle: 'vehicle.figure',
  portfolio: 'portfolio.figure',
} as const;

/** The list under a figure as a file: every line, however many the panel shows. */
export function traceFile(trace: FigureTrace): TableFile {
  const { asOf, figure, of } = trace;
  const list = FILES[of.kind];
  const about = { title: `Parts of ${FIGURE_NAMES[figure]}`, asOf };
  const [positions, returns, sums] = [
    linesOf(trace, 'position'),
    linesOf(trace, 'return'),
    linesOf(trace, 'figure'),
  ];
  if (positions.length > 0) return tableFile(list, PARTS, positions, about);
  if (returns.length > 0) return tableFile(list, RETURNS, returns, about);
  if (sums.length > 0) return tableFile(list, SUMS, sums, about);
  return tableFile(
    list,
    RECORDS,
    recordLines(trace).map((line) => ({ line, figure })),
    about,
  );
}

/** "Sold on Jun 16, 2025", for a position a pool still has. */
export const soldOn = ({ exitDate }: { exitDate: string | null }): string =>
  exitDate === null ? 'Sold' : `Sold ${formatDate(exitDate)}`;

/** What the whole is called where no vehicle is asked for. */
export const wholeName = (positions: PooledPositions, count: number): string =>
  plural(count, positions === 'all' ? 'position' : `${positions} position`);
