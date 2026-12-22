import { z } from 'zod';
import { D } from '@pb/calc';
import { templateReason } from '@pb/validation';
import { writeStyledWorkbook } from '@pb/xlsx';
import type { StyledCell } from '@pb/xlsx';
import catalog from '../../../../ChatGPT/hosting/portal/catalog.json';
import { count } from '../pages/book/book.js';
import type { EarlierBook } from './server.js';

/*
 * The rows of the earlier portal as a file for this one (decision 0041, D25). That portal writes a
 * workbook of its own, which the reader of files knows sheet by sheet. The same workbook is made
 * here from what is saved there, so nothing is read in a second way: what the reader has no place
 * for stays there, and so do rows that no longer hold there or that would be read as what they are
 * not. Each of those is counted and said.
 */

/** A sheet of that workbook: its headings, then its rows. */
export interface EarlierSheet {
  name: string;
  rows: string[][];
}

export interface Handover {
  version: number;
  /** The sheets of the workbook. */
  sheets: EarlierSheet[];
  /** Every row saved there. */
  held: number;
  /** The rows on those sheets. */
  read: number;
  /** Those of them that say more about a position and are no record of their own. */
  details: number;
  /** What stays there although its sheet is read, a sentence for each reason. */
  heldBack: string[];
  /** The sheets nothing is read from, with their rows. */
  notRead: { sheet: string; rows: number }[];
}

/** The headings over the dated positions, as ChatGPT/hosting/portfolio/book.mjs writes them. */
const POSITION_HEADINGS = [
  'Investment ID',
  'Investment name',
  'Vehicle',
  'Cost',
  'Fair value',
  'Currency',
  'Reporting date',
  'Strategy',
  'Sponsor',
  'Sector',
  'Paid in',
  'Distributions',
  'Unfunded',
  'Review note',
];
const [ID, COST, VALUE, CURRENCY, DAY, STRATEGY] = [0, 3, 4, 5, 6, 7] as const;

/** Every other sheet of that portal by its key: its title, and for each column what it points at. */
const REGISTERS = z
  .record(
    z.string(),
    z.object({
      title: z.string(),
      fields: z.array(z.tuple([z.string(), z.string(), z.boolean(), z.string()]).rest(z.unknown())),
    }),
  )
  .parse(catalog);

/** "portfolio_company_id" as its sheet heads it: "Portfolio company ID". */
const heading = (column: string): string =>
  column
    .replaceAll('_', ' ')
    .replace(/\bid\b/g, 'ID')
    .replace(/^./, (first) => first.toUpperCase());
/** That portal takes two IDs for one when they differ in capitals alone. */
const same = (text: string): string => text.trim().toLowerCase();
/** A code of its lists, which may be written with the name of its list or without. */
const code = (text: string): string => same(text).replace(/^[a-z_]+\./, '');
/** Whether the reader of files takes the rows of a sheet. */
const isRead = (sheet: string): boolean => templateReason(sheet, 1) === null;

/** A row by the names of its columns. */
type Row = Readonly<Record<string, string>>;
type Kept = (row: Row) => boolean;
interface Rule {
  /** Which rows of the sheet go over. */
  keeps: (rows: readonly Row[], book: Registers) => Kept;
  /** What is said of the others. */
  stays: (rows: number) => string;
}

/** The rows of the registers, each by the names of its columns. */
class Registers {
  constructor(private readonly tables: EarlierBook['tables']) {}

  of(register: string): Row[] {
    const names = REGISTERS[register]?.fields.map(([name]) => name) ?? [];
    return (this.tables[register] ?? []).map((cells) =>
      Object.fromEntries(names.map((name, at) => [name, cells[at] ?? ''])),
    );
  }

  /** Companies that only stand for a fund: a position has to name a company there, even a fund's. */
  standIns(): ReadonlySet<string> {
    const [funds, companies] = [new Set<string>(), new Set<string>()];
    for (const { portfolio_company_id: id = '', deal_type: deal = '' } of this.of('investment'))
      (code(deal) === 'primary_fund' ? funds : companies).add(same(id));
    for (const [register, { title, fields }] of Object.entries(REGISTERS)) {
      if (register === 'investment' || !isRead(title)) continue;
      const names = fields.flatMap(([name, , , of]) => (of === 'portfolioCompany' ? [name] : []));
      for (const row of names.length === 0 ? [] : this.of(register))
        for (const name of names) companies.add(same(row[name] ?? ''));
    }
    return new Set([...funds].filter((id) => id !== '' && !companies.has(id)));
  }
}

/** A row whose status says it was approved, or that has none. */
const approved: Rule['keeps'] =
  () =>
  ({ status = '' }) =>
    ['', 'approved'].includes(code(status));

/**
 * One value for an investment, a day and a currency: the newest that is locked, or the newest
 * without a state where none is.
 */
const valuesThatCount: Rule['keeps'] = (rows) => {
  const best = new Map<string, Row>();
  const rank = ({ state, version = '' }: Row): readonly [number, number] => [
    state === 'Locked' ? 1 : 0,
    Number(version),
  ];
  for (const row of rows) {
    if (row.state !== 'Locked' && row.state !== '') continue;
    const key = JSON.stringify([same(row.investment_id ?? ''), row.period_end, row.currency]);
    const known = best.get(key);
    const [[locked, version], [knownLocked, knownVersion]] = [rank(row), rank(known ?? {})];
    if (
      known === undefined ||
      locked > knownLocked ||
      (locked === knownLocked && version > knownVersion)
    )
      best.set(key, row);
  }
  const kept = new Set(best.values());
  return (row) => kept.has(row);
};

const RULES: Readonly<Record<string, Rule>> = {
  portfolioCompany: {
    keeps: (_rows, book) => {
      const standIns = book.standIns();
      return ({ id = '' }) => !standIns.has(same(id));
    },
    stays: (n) =>
      n === 1
        ? '1 company that only stands for a fund. The fund itself is read.'
        : `${count(n)} companies that only stand for funds. The funds themselves are read.`,
  },
  quarterlyPerformance: {
    keeps: approved,
    stays: (n) => `${count(n)} ${n === 1 ? 'quarter' : 'quarters'} not approved there.`,
  },
  opportunity: {
    keeps:
      () =>
      ({ stage = '' }) =>
        !['Closed', 'Passed'].includes(stage),
    stays: (n) =>
      `${count(n)} ${n === 1 ? 'opportunity' : 'opportunities'} closed or passed there. A deal added here starts at the first stage.`,
  },
  valuation: {
    keeps: valuesThatCount,
    stays: (n) =>
      `${count(n)} ${n === 1 ? 'valuation' : 'valuations'} replaced by a later version, or not locked there.`,
  },
  cashFlow: {
    keeps: approved,
    stays: (n) => `${count(n)} ${n === 1 ? 'cash flow' : 'cash flows'} not approved there.`,
  },
  capitalNotice: {
    keeps:
      () =>
      ({ state = '' }) =>
        !['Funded', 'Reconciled'].includes(state),
    stays: (n) =>
      `${count(n)} capital ${n === 1 ? 'notice' : 'notices'} paid already. A notice added here starts as one still to pay.`,
  },
};

/**
 * What the positions of each day and currency add up to, for the reader to hold its own against:
 * each amount to the cent, as it is read here.
 */
function controlTotals(positions: readonly string[][]): EarlierSheet[] {
  const groups = new Map<string, string[][]>();
  for (const cells of positions) {
    const key = `${cells[DAY] ?? ''} ${cells[CURRENCY] ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), cells]);
  }
  const rows = [...groups.values()].flatMap((cells): string[][] => {
    const total = (column: number): string | null =>
      cells.every((row) => /^-?\d+(\.\d+)?$/.test(row[column] ?? ''))
        ? cells.reduce((sum, row) => sum.plus(D(row[column] ?? '0').toFixed(2)), D('0')).toFixed(2)
        : null;
    const [cost, value] = [total(COST), total(VALUE)];
    // An amount written in a way of its own is the reader's to judge, so nothing is claimed of it.
    if (cost === null || value === null) return [];
    return [[cells[0]?.[DAY] ?? '', cells[0]?.[CURRENCY] ?? '', String(cells.length), cost, value]];
  });
  if (rows.length === 0) return [];
  const headings = ['Reporting date', 'Currency', 'Positions', 'Cost', 'Fair value'];
  return [{ name: 'Control totals', rows: [headings, ...rows] }];
}

/** What of the earlier portal goes over as a file, and what stays there. */
export function handover(earlier: EarlierBook): Handover {
  const book = new Registers(earlier.tables);
  const heldBack: string[] = [];
  const notRead: Handover['notRead'] = [];
  const registers: EarlierSheet[] = [];
  let read = 0;

  const standIns = book.standIns();
  for (const [register, { title, fields }] of Object.entries(REGISTERS)) {
    const rows = book.of(register);
    if (rows.length === 0) continue;
    if (!isRead(title)) {
      notRead.push({ sheet: title, rows: rows.length });
      continue;
    }
    const rule = RULES[register];
    const keeps = rule?.keeps(rows, book) ?? (() => true);
    const going = rows.filter(keeps);
    if (rule !== undefined && going.length < rows.length)
      heldBack.push(rule.stays(rows.length - going.length));
    if (going.length === 0) continue;
    read += going.length;
    registers.push({
      name: title,
      rows: [
        fields.map(([name]) => heading(name)),
        ...going.map((row) =>
          fields.map(([name, , , of]) => {
            const cell = row[name] ?? '';
            // The one link that would point at a company left behind.
            const gone =
              register === 'investment' && of === 'portfolioCompany' && standIns.has(same(cell));
            return gone ? '' : cell;
          }),
        ),
      ],
    });
  }
  for (const [register, rows] of Object.entries(earlier.tables))
    if (REGISTERS[register] === undefined && rows.length > 0)
      notRead.push({ sheet: register, rows: rows.length });

  const typed = new Set(
    book
      .of('investment')
      .filter(({ deal_type: deal = '' }) => deal !== '')
      .map(({ investment_number: id = '' }) => same(id)),
  );
  let strategies = 0;
  const positions = earlier.rows.map((cells) =>
    POSITION_HEADINGS.map((_heading, at) => {
      const cell = cells[at] ?? '';
      if (at !== STRATEGY || cell === '' || !typed.has(same(cells[ID] ?? ''))) return cell;
      strategies += 1;
      return '';
    }),
  );
  read += positions.length;
  if (strategies > 0)
    heldBack.push(
      `The strategy of ${count(strategies)} ${strategies === 1 ? 'position' : 'positions'}. The deal type under Investment details is read in its place.`,
    );

  const from = `Version ${String(earlier.version)} of the earlier portal`;
  return {
    version: earlier.version,
    sheets: [
      ...(positions.length === 0
        ? []
        : [{ name: 'Holdings', rows: [POSITION_HEADINGS, ...positions] }]),
      // The two sheets the reader knows this workbook by. They explain the others to a person.
      { name: 'Field guide', rows: [[`${from}: its sheets, under the headings it gives them.`]] },
      { name: 'Input map', rows: [[`${from}: only the rows that are read here.`]] },
      ...controlTotals(positions),
      ...registers,
    ],
    held:
      earlier.rows.length +
      Object.values(earlier.tables).reduce((sum, rows) => sum + rows.length, 0),
    read,
    details: book.of('investment').length,
    heldBack,
    notRead,
  };
}

export const earlierFileName = ({ version }: Pick<EarlierBook, 'version'>): string =>
  `earlier-portal-version-${String(version)}.xlsx`;

export function earlierWorkbook({ sheets }: Handover): Uint8Array {
  return writeStyledWorkbook({
    sheets: sheets.map(({ name, rows }) => ({
      name,
      frozenRows: rows.length > 1 ? 1 : 0,
      rows: rows.map((cells, line) =>
        cells.map((v): StyledCell =>
          v === ''
            ? { t: 'empty' }
            : { t: 'text', v, style: line === 0 && rows.length > 1 ? 'header' : 'text' },
        ),
      ),
    })),
  });
}
