import { isFundLike } from '@pb/validation';
import { compareText } from '../common/order.js';
import type { Asking } from './asked.js';
import type { DraftRow, Party, Text } from './model.js';
import type { Plan, RowInput } from './plan.js';
import { PositionLinks } from './positions.js';

/*
 * Investments that payments, values and other figures of a file name and that no list of holdings
 * has (decision 0041, D52): most often deals that were sold, which a list of what is held today
 * leaves out. A figure never opens an investment by itself. So it is asked once for the file,
 * with the name of each; a yes becomes a holding of its own for each of them, which is shown,
 * staged and approved like every other row, and the file is planned again with them.
 */

export interface Unlisted {
  /** The rows about it, in the order of the file. */
  rows: DraftRow[];
  number: Text;
  company: Party;
  vehicle: Party;
}

/** The note on the holding that an answer adds. */
export const OPENED_BY_ANSWER = 'opened_by_answer';

/** What they are, by the names their rows give; nothing where one number stands for two of them. */
export function unlistedIn(plan: Plan): Unlisted[] {
  const byNumber = new Map<string, Unlisted[]>();
  const byNames = new Map<string, Unlisted>();
  const inDoubt = askedAbout(plan);
  for (const row of plan.rows) {
    if (row.done || !row.findings.some(({ code }) => code === 'no_investment')) continue;
    const [company, vehicle] = [row.named.get('company'), row.named.get('vehicle')];
    if (company?.kind !== 'company' || vehicle?.kind !== 'vehicle') continue;
    if (inDoubt.has(company.name) || inDoubt.has(vehicle.name)) continue;
    // Held under another number, the row says which: the number is a slip.
    if (plan.positions.heldIn(company, vehicle).length > 0) continue;
    const number = row.values.investmentNumber ?? null;
    const isIt = (one: Unlisted): boolean => one.company === company && one.vehicle === vehicle;
    if (number === null) {
      const key = `${company.id}|${vehicle.id}`;
      const known = byNames.get(key);
      if (known === undefined) byNames.set(key, { rows: [row], number, company, vehicle });
      else known.rows.push(row);
      continue;
    }
    const key = PositionLinks.numberKey(number);
    const under = byNumber.get(key) ?? [];
    byNumber.set(key, under);
    const known = under.find(isIt);
    if (known === undefined) under.push({ rows: [row], number, company, vehicle });
    else known.rows.push(row);
  }
  const numbered = [...byNumber.values()].flatMap((under) => (under.length === 1 ? under : []));
  for (const one of byNames.values()) {
    const same = [...byNumber.values()]
      .flat()
      .filter((other) => other.company === one.company && other.vehicle === one.vehicle);
    // Without a number it is the only one there is; of two only a person can say which.
    const [only] = same;
    if (only === undefined) numbered.push(one);
    else if (same.length === 1) only.rows.push(...one.rows);
  }
  for (const { rows } of numbered) rows.sort((a, b) => a.no - b.no);
  return numbered.sort((a, b) => (a.rows[0]?.no ?? 0) - (b.rows[0]?.no ?? 0));
}

/** The names that may be one name written in two ways: whether they are is asked before anything is opened. */
const askedAbout = (plan: Plan): ReadonlySet<string> =>
  new Set(
    plan.rows.flatMap(({ findings, values }) =>
      findings.flatMap(({ code, field, otherName }) =>
        code === 'near_in_file' && field !== null
          ? [values[field] ?? null, otherName ?? null].filter((name) => name !== null)
          : [],
      ),
    ),
  );

/** Whether they are to be opened: said once, under whichever sheet it was asked; null while nobody has. */
export function mayOpen(asking: Asking, rows: readonly DraftRow[]): boolean | null {
  const said = new Set(
    [...new Set(rows.map(({ sheet }) => sheet))].map((sheet) => asking.answer(sheet, 'openHeld')),
  );
  return said.has('yes') ? true : said.has('no') ? false : null;
}

/** A holding for each of them but those somebody said no to. */
export function openedBy(
  unlisted: readonly Unlisted[],
  asking: Asking,
  /** The highest number a row of the file has. */
  last: number,
): RowInput[] {
  let no = last;
  return unlisted.flatMap(({ rows, number, company, vehicle }): RowInput[] => {
    const [first] = rows;
    const isApart = rows.some((row) => asking.isApart(row.sheet, 'openHeld', row.row));
    if (first === undefined || isApart) return [];
    const currency = inOneCurrency(rows);
    const { cells } = first;
    return [
      {
        no: (no += 1),
        sheet: first.sheet,
        row: first.row,
        kind: 'holding',
        values: {
          ...(number === null ? {} : { investmentNumber: number }),
          company: company.name,
          vehicle: vehicle.name,
          ...(currency === null ? {} : { currency }),
        },
        cells: Object.fromEntries(
          ['investmentNumber', 'company', 'vehicle'].flatMap((field) =>
            cells[field] === undefined ? [] : [[field, cells[field]]],
          ),
        ),
        findings: [
          {
            code: OPENED_BY_ANSWER,
            severity: 'note',
            message:
              'From the answer given for this file: opened because its payments, values or other figures name it and no list of holdings has it.',
            field: null,
            cell: null,
          },
        ],
      },
    ];
  });
}

/** The currency its rows name, when they name one and the same. */
function inOneCurrency(rows: readonly DraftRow[]): Text {
  const [one = null, ...others] = new Set(
    rows.flatMap(({ values, unsaid }) => (unsaid === null ? (values.currency ?? []) : [])),
  );
  return others.length === 0 ? one : null;
}

/** Each of them by name for the question, with the row that stands for it and what speaks against it. */
export const namedOnes = (
  unlisted: readonly Unlisted[],
): { name: string; sheet: string; row: number; count: number; doubt?: string }[] =>
  unlisted
    .flatMap(({ rows, number, company, vehicle }) => {
      const [first] = rows;
      if (first === undefined) return [];
      return [
        {
          name: `${company.name} in ${vehicle.name}${number === null ? '' : ` (${number})`}`,
          sheet: first.sheet,
          row: first.row,
          count: rows.length,
          ...(isFundLike(company.name)
            ? { doubt: 'Its name reads like a fund. A fund is opened as a fund commitment.' }
            : {}),
        },
      ];
    })
    .sort((a, b) => compareText(a.name, b.name));
