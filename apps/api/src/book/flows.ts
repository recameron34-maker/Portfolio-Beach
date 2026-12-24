import { D, daysBetween, flowKindOf, toSignedFlows } from '@pb/calc';
import type { BookValues } from '@pb/contracts';
import { isHolder, statedBeginning } from './model.js';
import type { DraftRow, Holder, Text } from './model.js';

/*
 * What a row of a ledger says moved (decision 0041, D7). Some ledgers have a column for each type
 * of flow and some have one amount with its type beside it; some write money out as negative,
 * some write the money that comes back as negative, and most write everything as positive. The
 * type says which way the money went, and the record keeps the sign docs/08 section 1 gives it.
 */

const CONTRIBUTION = 'flow_type.contribution';
const DISTRIBUTION = 'flow_type.distribution';

/** The columns that hold one type of flow each. */
const COLUMNS: readonly (readonly [string, string])[] = [
  ['contribution', CONTRIBUTION],
  ['distribution', DISTRIBUTION],
  ['recallable', 'flow_type.recallable'],
  ['fee', 'flow_type.fee'],
  ['expense', 'flow_type.expense'],
];
export const FLOW_FIELDS = [...COLUMNS.map(([field]) => field), 'amount'] as const;

/** The column that holds one type of flow; null for a type that has none. */
export const columnOf = (type: string): string | null =>
  COLUMNS.find(([, held]) => held === type)?.[0] ?? null;

/** One amount of a row. */
export interface Part {
  field: string;
  /** Null while nothing says what the amount was. */
  type: Text;
  /** As the row writes it. */
  amount: string;
}

/** The amount as mon.cash_flow keeps it, whatever sign the file used: money out is negative. */
export function asKept(date: string, type: string, amount: string): string {
  const [flow] = toSignedFlows([{ date, kind: flowKindOf(type), amount }]);
  return D(flow?.amount ?? amount).toFixed(2);
}

const isGiven = (value: Text | undefined): value is string =>
  value !== null && value !== undefined && !D(value).isZero();

/** The amounts of a row that has a column for each type. */
const inColumns = (values: BookValues): Part[] =>
  COLUMNS.flatMap(([field, type]) => {
    const amount = values[field];
    return isGiven(amount) ? [{ field, type, amount }] : [];
  });

/** Every amount of a row that is a flow of its own. Zero is none, and an amount beside the columns is their total. */
export function partsOf(values: BookValues): Part[] {
  const columns = inColumns(values);
  const { amount, flowType = null } = values;
  return columns.length === 0 && isGiven(amount)
    ? [{ field: 'amount', type: flowType, amount }]
    : columns;
}

/** True for the total or the net of the other amounts; null when the row has no such pair. */
export function isTotal(values: BookValues): boolean | null {
  const columns = inColumns(values);
  const { amount } = values;
  if (columns.length === 0 || !isGiven(amount)) return null;
  const all = columns.map((part) => D(part.amount).abs());
  const net = columns.map((part) => D(asKept('', part.type ?? '', part.amount)));
  const stated = D(amount).abs();
  return [all, net].some((amounts) =>
    amounts
      .reduce((sum, one) => sum.plus(one), D('0'))
      .abs()
      .equals(stated),
  );
}

/* ---- What the signs of a sheet mean ---- */

/** What the money did. One sheet writes each of the three with one sign. */
export type Sort = 'paid' | 'received' | 'cost';
const goesOut = (type: string): boolean => D(asKept('', type, '1')).isNegative();
export const sortOf = (type: string): Sort =>
  !goesOut(type) ? 'received' : type === CONTRIBUTION ? 'paid' : 'cost';

interface Signs {
  above: number;
  below: number;
}
const count = (signs: Signs, amount: string): void => {
  if (D(amount).isNegative()) signs.below += 1;
  else signs.above += 1;
};

/** How the amounts of one sheet are written, over all of its rows. */
interface Sheet {
  signs: Record<Sort, Signs>;
  /** Of the amounts nothing gives a type for. */
  untyped: Signs;
  /** Those of the first day each investment or fund has one. */
  first: Map<Holder, { date: string; signs: Signs }>;
  /** Some rows of the sheet give the type of their amount. */
  typed: boolean;
}

/** What an amount is when only its sign can say: its type, and the investment that proves a sheet is written from the other side. */
export type BySign =
  { type: string; turnedBy: Holder | null } | 'beside_typed' | 'one_way' | 'unclear';

/**
 * The signs each sheet uses, once its rows are linked: what one amount means is read against the
 * others beside it, never against a rule that every ledger is supposed to follow.
 */
export class LedgerSigns {
  private readonly sheets = new Map<string, Sheet>();

  constructor(
    rows: readonly DraftRow[],
    /** How far from the day an investment was made its first flow may be. */
    private readonly nearDays: number,
  ) {
    for (const row of rows) {
      if (row.kind !== 'cash_flow') continue;
      const none = (): Signs => ({ above: 0, below: 0 });
      const sheet: Sheet = this.sheets.get(row.sheet) ?? {
        signs: { paid: none(), received: none(), cost: none() },
        untyped: none(),
        first: new Map(),
        typed: false,
      };
      this.sheets.set(row.sheet, sheet);
      for (const { field, type, amount } of partsOf(row.values)) {
        if (field === 'amount' && type !== null) sheet.typed = true;
        count(type === null ? sheet.untyped : sheet.signs[sortOf(type)], amount);
        const { date = null } = row.values;
        const holder = row.subject;
        if (type !== null || date === null || holder === null || !isHolder(holder)) continue;
        const known = sheet.first.get(holder);
        const first = known === undefined || date < known.date ? { date, signs: none() } : known;
        sheet.first.set(holder, first);
        if (first.date === date) count(first.signs, amount);
      }
    }
  }

  /** How many amounts of its sort have the other sign, when it is not the sign most of them have. */
  against(row: DraftRow, type: string, amount: string): number {
    const signs = this.sheets.get(row.sheet)?.signs[sortOf(type)];
    if (signs === undefined) return 0;
    const [mine, others] = D(amount).isNegative()
      ? [signs.below, signs.above]
      : [signs.above, signs.below];
    return mine <= others ? others : 0;
  }

  /** Whether as many amounts of its sort have the one sign as the other, so that neither is the odd one. */
  isEven(row: DraftRow, type: string): boolean {
    const signs = this.sheets.get(row.sheet)?.signs[sortOf(type)];
    return signs?.above === signs?.below;
  }

  /** Something received that is negative, where what was paid is negative too: by its sign it was paid. */
  readsAsPaid(row: DraftRow, type: string, amount: string): boolean {
    const paid = this.sheets.get(row.sheet)?.signs.paid;
    return (
      paid !== undefined &&
      paid.below > paid.above &&
      sortOf(type) === 'received' &&
      D(amount).isNegative()
    );
  }

  /** What an amount without a type is: read from its sign only where the sheet shows money going both ways. */
  bySign(row: DraftRow, amount: string): BySign {
    const sheet = this.sheets.get(row.sheet);
    if (sheet?.typed === true) return 'beside_typed';
    if (sheet === undefined || sheet.untyped.below === 0) return 'one_way';
    const { asPaid, asReceived } = this.proofs(sheet);
    if (asPaid !== null && asReceived !== null) return 'unclear';
    const out = D(amount).isNegative() !== (asReceived !== null);
    return { type: out ? CONTRIBUTION : DISTRIBUTION, turnedBy: asReceived };
  }

  /**
   * The day an investment was made, as somebody stated it, is the day money was paid in: an amount
   * of that day says which sign the sheet gives to that.
   */
  private proofs(sheet: Sheet): { asPaid: Holder | null; asReceived: Holder | null } {
    let asPaid: Holder | null = null;
    let asReceived: Holder | null = null;
    for (const [holder, { date, signs }] of sheet.first) {
      const began = statedBeginning(holder);
      if (began === null || Math.abs(daysBetween(began, date)) > this.nearDays) continue;
      if (signs.above === 0) asPaid ??= holder;
      if (signs.below === 0) asReceived ??= holder;
    }
    return { asPaid, asReceived };
  }
}
