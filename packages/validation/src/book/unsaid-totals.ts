import { D } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { isMoney } from './columns.js';
import { countedBy } from './counted-by.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import type { BookReadRow } from './reading.js';
import { inSentence, listed, say, spans } from './say.js';
import { IDENTITY } from './sections.js';

/*
 * A total that does not say it is one (decision 0041, D7 and D23): "Whole portfolio" with its date
 * and its vehicle looks like a company, and the book would hold everything twice. What gives it
 * away is that every figure of it is exactly the sum over other rows. A company can match by
 * chance, so the row is read as it stands and whoever adds the file is told.
 */

type Amount = ReturnType<typeof D>;

/** The figures of a row, by field. */
type Figures = ReadonlyMap<string, Amount>;

/** Rows that can stand under one total, with what they add up to. */
interface Sum {
  rows: number[];
  amounts: Map<string, Amount>;
}

/** A total under a name of its own has other rows to say so: two, or three where it gives one amount. */
function isSumOf(figures: Figures, { rows, amounts }: Sum): boolean {
  if (rows.length < 2) return false;
  const differ = new Set([...figures.values()].map((figure) => figure.toFixed())).size;
  if (rows.length < 3 && differ < 2) return false;
  return [...figures].every(([field, figure]) => amounts.get(field)?.eq(figure) === true);
}

class Sums {
  private readonly by = new Map<string, Sum>();

  of(key: string): Sum {
    return this.by.get(key) ?? { rows: [], amounts: new Map() };
  }
  add(key: string, row: number, figures: Figures): void {
    const { rows, amounts } = this.of(key);
    rows.push(row);
    for (const [field, figure] of figures) amounts.set(field, figure.plus(amounts.get(field) ?? 0));
    this.by.set(key, { rows, amounts });
  }
  close(key: string): void {
    this.by.delete(key);
  }
}

/** The rows of a sheet, with a word on each that holds what other rows of it add up to. */
export function withUnsaidTotals(kind: BookKind, rows: readonly BookReadRow[]): BookReadRow[] {
  const money = BOOK_KIND_SPECS[kind].fields.filter(isMoney);
  // A plan has a sum for each year, as figures have one for each day.
  const { day = kind === 'commitment_plan' ? 'year' : '', type = '' } = countedBy(kind);
  const nameField = ({ values }: BookReadRow): string =>
    IDENTITY[kind].find((key) => (values[key] ?? null) !== null) ?? '';
  const read = rows.map((row) => {
    const figures = new Map(
      money.flatMap(({ key }): [string, Amount][] => {
        const amount = D(row.values[key] ?? '0');
        return amount.isZero() ? [] : [[key, amount]];
      }),
    );
    // One sum is of one currency, one sort of movement and one day.
    const parts = ['currency', type, day].map((field) => row.values[field] ?? '');
    const name = normalizeName(row.values[nameField(row)] ?? '');
    return { row, name, figures, key: JSON.stringify(parts) };
  });
  type Read = (typeof read)[number];
  const times = new Map<string, number>();
  for (const { key, name } of read) times.set(key + name, (times.get(key + name) ?? 0) + 1);
  /** A name that stands on other rows of the same sum is that of a company, and no total's. */
  const isAlone = ({ key, name }: Read): boolean => name !== '' && times.get(key + name) === 1;

  /** The rows since the last such total, those of one vehicle, and all of them. */
  const [since, own, all] = [new Sums(), new Sums(), new Sums()];
  const heads = new Map<string, Read>();
  const found = new Map<BookReadRow, readonly number[]>();
  for (const one of read) {
    const { row, figures, key } = one;
    if (figures.size === 0) continue;
    const ofVehicle = key + normalizeName(row.values.vehicle ?? '');
    const sum = isAlone(one)
      ? [since.of(key), own.of(ofVehicle), all.of(key)].find((under) => isSumOf(figures, under))
      : undefined;
    if (sum !== undefined) {
      found.set(row, sum.rows);
      since.close(key);
      continue;
    }
    if (!heads.has(key)) heads.set(key, one);
    since.add(key, row.row, figures);
    own.add(ofVehicle, row.row, figures);
    all.add(key, row.row, figures);
  }
  // One at the head of its rows holds what is left of the sum without it.
  for (const [key, head] of heads) {
    const { rows: under, amounts } = all.of(key);
    const rest = {
      rows: under.slice(1),
      amounts: new Map(
        [...amounts].map(([field, sum]) => [field, sum.minus(head.figures.get(field) ?? 0)]),
      ),
    };
    if (isAlone(head) && isSumOf(head.figures, rest)) found.set(head.row, rest.rows);
  }

  return read.map(({ row, figures }) => {
    const under = found.get(row);
    if (under === undefined) return row;
    const labels = money.flatMap(({ key, label }) => (figures.has(key) ? [inSentence(label)] : []));
    const message = `"${row.values[nameField(row)] ?? ''}" holds exactly what rows ${spans(under)} add up to, in ${listed(labels)}. If it is their total, leave it out, or everything in it counts twice.`;
    const cell = row.cells[nameField(row)] ?? null;
    const finding = say('maybe_total', 'warning', message, null, cell);
    return { ...row, findings: [...row.findings, finding] };
  });
}
