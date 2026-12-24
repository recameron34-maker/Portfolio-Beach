import type { BookFinding } from '@pb/contracts';
import { contentsOf, isCompanyLike, isOurs, isSponsorsFund, mostAre } from './contents.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { isNoName, isTotal } from './no-name.js';
import type { BookCell, BookGrid } from './reading.js';
import { recognize } from './recognize.js';
import type { SheetContext } from './recognize.js';
import { counted, say } from './say.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * One list with companies and with funds of sponsors (decision 0041, D51). The book of everything
 * has our co-investments and our commitments to funds under one heading, "Investment", with or
 * without a column "Type". Every row got the one kind the list was taken for, so the funds went on
 * record as companies we hold, or the reader said that nothing settled it, and no answer was right
 * for every row. Such a list is two: it is read once with its companies and once with its funds,
 * each as if it stood alone. The second entry has the name of the first with what it holds behind
 * it, so it is called the same each time the file is read, and a person can answer for it.
 *
 * A list of payments and one of values keep both, because each row there says whose it is.
 */

type Of = 'company' | 'fund';

/** What a column "Type" or a line over some rows calls a fund of a sponsor. */
const FUNDS =
  /^(?:(?:sponsors?'?|primary|buy-?out|growth|venture|pe|private equity|external|underlying|portfolio|third[- ]party|gp|our) )*funds?(?: (?:investments?|commitments?|interests?|positions?|holdings?))?$|^primar(?:y|ies)(?: (?:investments?|commitments?))?$|^(?:lp |fund )?secondar(?:y|ies)$|^lp (?:interests?|stakes?)$/i;
/** And what it calls a company, or the vehicle that holds just one. */
const COMPANIES =
  /^(?:(?:equity|direct|passive|minority|our) )*co-?\s?invest(?:ments?|ed)?(?: deals?)?(?: \([^()]*\))?$|^directs?(?: (?:investments?|equity|deals?|holdings?))?$|^(?:(?:single|multi)[- ]asset )?(?:continuation (?:vehicles?|funds?)|cvs?)$|^gp-?\s?led(?: (?:deals?|secondar(?:y|ies)))?$|^(?:portfolio |operating )?compan(?:y|ies)$/i;

const ofWord = (text: string): Of | null => {
  const word = text.trim().replace(/:$/, '').replace(/\s+/g, ' ');
  if (COMPANIES.test(word)) return 'company';
  return FUNDS.test(word) ? 'fund' : null;
};
/** Whose a name is by its form alone. */
const ofForm = (name: string): Of | null =>
  isSponsorsFund(name) ? 'fund' : isCompanyLike(name) ? 'company' : null;

const isStrong = (kind: 'holding' | 'commitment', heading: Heading, field: string): boolean =>
  fieldsOfHeading(kind, heading).some((one) => one.field === field && one.strength === 'strong');
const names = (kind: 'holding' | 'commitment', heading: Heading, field: string): boolean =>
  fieldsOfHeading(kind, heading).some((one) => one.field === field);

const isFilled = (cell: BookCell | undefined): cell is BookCell =>
  cell !== undefined && cell.kind !== 'empty';
const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };

/** What each row of a list is of; the rows of both, such as their total, are of neither alone. */
interface Sorted {
  of: Map<number, Of>;
  both: { row: number; isTotal: boolean }[];
  /** Lines that say no more than that the rows under them are companies, or funds. */
  over: { row: number; of: Of }[];
}

/** The column that says of each row whether it is a company or a fund, if there is one. */
function typeColumn(table: GridTable, own: TableColumn): TableColumn | null {
  const contents = contentsOf(table);
  return (
    table.columns.find((column) => {
      if (column === own) return false;
      const said = [...(contents.get(column.index)?.texts ?? [])].map(ofWord);
      return said.includes('fund') && said.includes('company');
    }) ?? null
  );
}

/** Tells the rows of a list apart by what stands under one of its headings, or gives null. */
function sorted(table: GridTable, own: TableColumn): Sorted | null {
  const { grid, header, end, repeats } = table;
  const type = typeColumn(table, own);
  const byHeading: Of = isStrong('commitment', own.heading, 'fund') ? 'fund' : 'company';
  const of = new Map<number, Of>();
  const both: Sorted['both'] = [];
  const over: Sorted['over'] = [];
  const found = { company: 0, fund: 0 };
  // Rows since the last total, and lines over the rows that are still to come.
  let since = new Set<Of>();
  let lines: number[] = [];
  let section: Of | null = null;
  const put = (row: number, kind: Of): void => {
    for (const one of [...lines, row]) of.set(one, kind);
    lines = [];
    since.add(kind);
  };
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const filled = cells.filter(isFilled);
    if (repeats.has(row) || filled.length === 0) continue;
    const name = cells[own.index]?.text.trim() ?? '';
    const [only] = filled;
    if (filled.length === 1 && only !== undefined) {
      const kind = ofWord(only.text);
      // "Co-investments" says more: the type of the deals under it.
      if (kind === 'fund' || (kind !== null && /\bcompan/i.test(only.text)))
        over.push({ row, of: kind });
      else if (kind === 'company') lines.push(row);
      // One of our vehicles can stand over some of them. A line nobody knows ends the group before it.
      if (kind !== null || !isOurs(only.text)) section = kind;
      continue;
    }
    if (name === '' || isTotal(name)) {
      const [one, other] = since;
      if (one !== undefined && other === undefined) of.set(row, one);
      else both.push({ row, isTotal: name !== '' });
      since = new Set();
      continue;
    }
    const said = type === null ? null : ofWord(cells[type.index]?.text ?? '');
    // Under "Fund" a name with "Holdings" in it is still a fund.
    const form = byHeading === 'fund' ? null : ofForm(name);
    const kind = said ?? section ?? form ?? byHeading;
    if (!isNoName(name)) found[kind] += 1;
    put(row, kind);
  }
  return found.company > 0 && found.fund > 0 ? { of, both, over } : null;
}

/** The column that names an investment on each row, companies and funds alike. */
function columnOfBoth(table: GridTable): { column: TableColumn; rows: Sorted } | null {
  const contents = contentsOf(table);
  for (const column of table.columns) {
    const { heading, index } = column;
    if (!names('holding', heading, 'company') && !names('commitment', heading, 'fund')) continue;
    const texts = contents.get(index)?.texts ?? new Set<string>();
    if (texts.size < 2 || mostAre(texts, isOurs)) continue;
    const rows = sorted(table, column);
    if (rows !== null) return { column, rows };
  }
  return null;
}

/** Whether a list taken as it is would give each row the kind of a holding or of a commitment. */
function isOfPositions(table: GridTable, context: SheetContext): boolean {
  const plain = { ...context };
  delete plain.kind;
  delete plain.given;
  delete plain.choice;
  const { kind, or, use, columns } = recognize(table, plain);
  if (!use && or === undefined) return false;
  if ([kind, or].some((one) => one === 'holding' || one === 'commitment')) return true;
  // A list of values keeps companies and funds side by side, but no cost.
  return (
    kind === 'mark' &&
    columns.some(({ field, column: { heading } }) => {
      const isPaid = ['cost', 'paidIn', 'committed'].some((key) =>
        isStrong('holding', heading, key),
      );
      return field === null && isPaid;
    })
  );
}

/** A list with the rows of one kind alone, each where it stands on the sheet. */
export interface PartOfList {
  table: GridTable;
  grid: BookGrid;
  /** The sheet as it is, with the rows of both. */
  whole: BookGrid;
  /** Rows of the sheet that are none of its own, zero-based. They are read with the other part. */
  elsewhere: ReadonlySet<number>;
  /** What is said of it, for a person who looks for the other rows. */
  note: BookFinding;
  /** Rows that are of both parts, and read with neither. */
  skipped: { row: number; reason: string }[];
}

const OVER = {
  company: 'It is the heading over the companies of the list.',
  fund: 'It is the heading over the funds of the list.',
};
const TOTAL_OF_BOTH = 'It is a total of companies and funds together.';
const OF_NEITHER = 'Nothing says whether it is of the companies or of the funds.';
/** What stands behind the name of the entry that holds the funds. */
const BEHIND = 'sponsor funds';

/** The two lists a list of companies and funds is, or null for every other table. */
export function companiesAndFunds(
  table: GridTable,
  context: SheetContext,
  isTaken: (name: string) => boolean,
): readonly [PartOfList, PartOfList] | null {
  if (table.origin !== undefined || table.titles !== undefined) return null;
  const found = columnOfBoth(table);
  if (found === null || !isOfPositions(table, context)) return null;
  const { column, rows } = found;
  let behind = `${table.name}: ${BEHIND}`;
  while (isTaken(behind)) behind = `${behind} (2)`;
  const count = (kind: Of): number =>
    [...rows.of].filter(([row, of]) => {
      const name = table.grid.rows[row]?.[column.index]?.text.trim() ?? '';
      const filled = (table.grid.rows[row] ?? []).filter(isFilled).length;
      return of === kind && filled > 1 && name !== '' && !isTotal(name);
    }).length;
  const companies = counted(count('company'), 'company', 'companies');
  const funds = counted(count('fund'), 'fund');
  const part = (kind: Of, name: string, note: string): PartOfList => {
    const elsewhere = new Set([...rows.over, ...rows.both].map(({ row }) => row));
    for (const [row, of] of rows.of) if (of !== kind) elsewhere.add(row);
    const grid = {
      ...table.grid,
      rows: table.grid.rows.map((row, at) => (elsewhere.has(at) ? row.map(() => EMPTY) : row)),
    };
    // Its heading is said as the file has it, and means the one kind that is left under it.
    const meaning = (one: TableColumn, word: string): TableColumn => ({
      ...one,
      heading: { ...readHeading(word), text: one.heading.text },
    });
    const contents = contentsOf(table);
    const columnOf = (one: TableColumn): TableColumn => {
      if (one === column) return meaning(one, kind === 'fund' ? 'Fund' : 'Company');
      // "Fund" over our own vehicles, beside the funds they are in.
      const isFund = kind === 'fund' && isStrong('commitment', one.heading, 'fund');
      return isFund && mostAre(contents.get(one.index)?.texts ?? [], isOurs)
        ? meaning(one, 'Vehicle')
        : one;
    };
    return {
      table: {
        ...table,
        name,
        grid,
        columns: table.columns.map(columnOf),
      },
      grid,
      whole: table.grid,
      elsewhere,
      note: say('of_two_kinds', 'note', note, null, column.cell),
      skipped: [
        ...rows.over.flatMap(({ row, of }) => (of === kind ? [{ row, reason: OVER[of] }] : [])),
        ...rows.both.flatMap((one) =>
          kind === 'fund'
            ? []
            : [{ row: one.row, reason: one.isTotal ? TOTAL_OF_BOTH : OF_NEITHER }],
        ),
      ],
    };
  };
  return [
    part(
      'company',
      table.name,
      `The list holds companies and funds of sponsors, and each is a record of its own kind. This entry has its ${companies}, and "${behind}" has its ${funds}.`,
    ),
    part(
      'fund',
      behind,
      `The list "${table.name}" holds companies and funds of sponsors. This entry has its ${funds}, and "${table.name}" has its ${companies}.`,
    ),
  ];
}
