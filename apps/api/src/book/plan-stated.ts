import { D, linesThatDiffer, navRollForward, statementTieTolerance } from '@pb/calc';
import type { StatementLine } from '@pb/calc';
import { FIELD_OF_LINE } from '@pb/contracts';
import type { BookKind, BookValues } from '@pb/contracts';
import { checkLines, unitOf } from '../against-record/lines.js';
import { lineInFull } from '../against-record/words.js';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, joinList } from '../common/format.js';
import { accountsIn, linesIn } from './held-account.js';
import { linkFigure } from './holders.js';
import { NAMING, factNow, finding, hasError, holderName, isHolder } from './model.js';
import type { DraftRow, Holder } from './model.js';
import { afterItEnded, beforeItBegan } from './plan-positions.js';
import type { KindPlanner, Plan } from './plan.js';
import { compareStated } from './stated.js';

/*
 * The rows that say what a position is worth at a date, alone or in a capital account statement
 * (decision 0041, D8 and D9). Both belong to one position and one date: a form of one of them
 * changes it there, and another date is another record.
 */

export const STATED_PLANNERS = {
  mark: { link: linkStated, compare: compareMark },
  statement: { link: linkStated, compare: compareStatement, settle: settleStatements },
} satisfies Partial<Record<BookKind, KindPlanner>>;

function linkStated(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'asOf');
  linkFigure(plan, row, row.values.asOf ?? null);
}

function compareMark(plan: Plan, row: DraftRow): void {
  const at = ownPlace(plan, row, 'value');
  if (at !== null) compareStated(plan, row, { ...at, kind: null, own: true });
}

/** What the row's figure hangs on, once it is linked; for a form only while it is still about its own record. */
function ownPlace(
  plan: Plan,
  row: DraftRow,
  what: 'value' | 'statement',
): { holder: Holder; asOf: string } | null {
  const asOf = row.values.asOf ?? null;
  const holder = row.subject;
  if (holder === null || !isHolder(holder) || asOf === null) return null;
  const { values, statements } = plan.figures;
  const held = [...(what === 'value' ? values : statements).values()]
    .flat()
    .find((figure) => figure.id === row.recordId);
  if (!sameRecord(plan, row, { what, date: asOf, field: 'asOf', held: held?.asOf })) return null;
  beforeItBegan(row, holder, asOf, 'asOf');
  afterItEnded(row, holder, { date: asOf, field: 'asOf', what: 'value' });
  return { holder, asOf };
}

/** A figure of a position at a date stays with both: the form that names another is told to add one. */
export function sameRecord(
  plan: Plan,
  row: DraftRow,
  {
    what,
    date,
    field,
    held,
  }: { what: string; date: string; field: string; held: string | undefined },
): boolean {
  const from = plan.heldFigure(row);
  if (row.recordId === null || from === null || held === undefined) return true;
  const { subject } = row;
  const say = (own: string, other: string, at: string): false => {
    finding(
      row,
      'error',
      'other_record',
      `This form is about ${own}. Add the one ${other} as a new ${what}.`,
      at,
    );
    return false;
  };
  if (subject !== null && isHolder(subject) && subject !== from)
    return say(
      holderName(from),
      `of ${holderName(subject)}`,
      NAMING.find((name) => row.given.has(name)) ?? field,
    );
  return held === date || say(`the ${what} at ${fmtDate(held)}`, `at ${fmtDate(date)}`, field);
}

/* ---- A capital account statement ---- */

function compareStatement(plan: Plan, row: DraftRow): void {
  const at = ownPlace(plan, row, 'statement');
  periodSigns(plan, row);
  const { periodStart = null } = row.values;
  if (at === null) return;
  if (periodStart !== null && periodStart > at.asOf)
    finding(
      row,
      'error',
      'period_order',
      `The period starts on ${fmtDate(periodStart)} and ends on ${fmtDate(at.asOf)}. Correct one of the two dates.`,
      'periodStart',
    );
  addsUp(plan, row);
  otherCommitment(row, at.holder);
  compareStated(plan, row, { ...at, kind: 'capital_account', own: true });
}

/** The amounts of a period with the words for each: totals of one direction, whatever sign they are written with. */
const PERIOD = {
  contributionsInPeriod: { what: 'contributions', was: 'paid in' },
  distributionsInPeriod: { what: 'distributions', was: 'paid out' },
  feesInPeriod: { what: 'fees', was: 'charged' },
} as const;
type PeriodField = keyof typeof PERIOD;
const PERIOD_FIELDS = ['contributionsInPeriod', 'distributionsInPeriod', 'feesInPeriod'] as const;

/** How the statements of one sheet write their period. */
interface SheetSigns {
  /** How many rows give the amount with a minus, and how many without one. */
  count: Record<PeriodField, { minus: number; plain: number }>;
  /** Some row's balances add up only when a contribution with a minus is money that came back. */
  cameBack: boolean;
}
const signs = new WeakMap<Plan, Map<string, SheetSigns>>();

/** Read once for the file, before the first of its rows is turned round. */
function signsOf(plan: Plan, sheet: string): SheetSigns {
  let sheets = signs.get(plan);
  if (sheets === undefined) {
    sheets = new Map();
    for (const row of plan.rows) {
      if (row.kind !== 'statement') continue;
      const none = () => ({ minus: 0, plain: 0 });
      const here = sheets.get(row.sheet) ?? {
        count: {
          contributionsInPeriod: none(),
          distributionsInPeriod: none(),
          feesInPeriod: none(),
        },
        cameBack: false,
      };
      sheets.set(row.sheet, here);
      for (const field of PERIOD_FIELDS) {
        const amount = D(row.values[field] ?? '0');
        if (!amount.isZero()) here.count[field][amount.isNegative() ? 'minus' : 'plain'] += 1;
      }
      here.cameBack ||= wasPaidIn(plan, row.values) === false;
    }
    signs.set(plan, sheets);
  }
  const found = sheets.get(sheet);
  if (found === undefined) throw new Error('a statement stands on a sheet that was not read');
  return found;
}

/** What the balances of a row say of a contribution with a minus; null when they do not tell. */
function wasPaidIn(plan: Plan, values: BookValues): boolean | null {
  const paid = values.contributionsInPeriod ?? null;
  if (paid === null || !D(paid).lt(0)) return null;
  const asWritten = carried(plan, values)?.passed ?? false;
  const turned = { ...values, contributionsInPeriod: D(paid).abs().toFixed(2) };
  const paidIn = carried(plan, turned)?.passed ?? false;
  return asWritten === paidIn ? null : paidIn;
}

/**
 * Statements write what leaves an account with a minus, and some write what we paid that way too.
 * Each amount is kept as the amount it is. A contribution with a minus is money we paid when the
 * balances of its row say so, or when every contribution of its sheet is written like it.
 */
function periodSigns(plan: Plan, row: DraftRow): void {
  const { count, cameBack } = signsOf(plan, row.sheet);
  for (const field of ['distributionsInPeriod', 'feesInPeriod'] as const) {
    const amount = D(row.values[field] ?? '0');
    if (amount.isZero()) continue;
    const { minus, plain } = count[field];
    const kept = amount.abs().toFixed(2);
    row.values[field] = kept;
    const [alike, others] = amount.isNegative() ? [minus, plain] : [plain, minus];
    if (alike > others) continue;
    const { what, was } = PERIOD[field];
    finding(
      row,
      'warning',
      'sign_differs',
      `The ${what} of the period have another sign here than in the other rows of the sheet. They are read as ${fmtAmount(kept)} ${was}: check the row.`,
      field,
    );
  }
  const field = 'contributionsInPeriod';
  const paid = D(row.values[field] ?? '0');
  if (!paid.lt(0)) return;
  if (wasPaidIn(plan, row.values) ?? (count[field].plain === 0 && !cameBack)) {
    row.values[field] = paid.abs().toFixed(2);
    finding(
      row,
      'note',
      'sign_turned',
      `The contributions of the period are written with a minus: read as ${fmtAmount(row.values[field])} paid in.`,
      field,
    );
  } else
    finding(
      row,
      'error',
      'sign_differs',
      'The contributions of the period are negative. Give them without the sign, or as distributions if the money came back.',
      field,
    );
}

/** What a statement carries its opening balance to (docs/08 section 7), beside the closing balance it states. */
interface Carried {
  passed: boolean;
  /** The closing balance less what the lines come to. */
  difference: ReturnType<typeof D>;
  /** Its fees stand beside the gain and not in it. */
  feesApart: boolean;
}

/** Null while a balance or the gain is missing. Fees may be in the gain or beside it: the nearer of the two counts. */
function carried(plan: Plan, values: BookValues): Carried | null {
  const { opening = null, gainInPeriod: gain = null, value = null } = values;
  if (opening === null || gain === null || value === null) return null;
  const contributions = values.contributionsInPeriod ?? '0';
  const distributions = D(values.distributionsInPeriod ?? '0')
    .abs()
    .toFixed();
  const fees = D(values.feesInPeriod ?? '0')
    .abs()
    .toFixed();
  const lines = [opening, contributions, distributions, fees, gain, value];
  const tolerance = statementTieTolerance([unitOf(lines)], plan.input.tie);
  const [within, apart] = ['0', fees].map((less) =>
    navRollForward(
      {
        beginNav: opening,
        contributions,
        distributions,
        gainLoss: D(gain).minus(less),
        endNav: value,
      },
      tolerance,
    ),
  );
  if (within === undefined || apart === undefined) return null;
  const feesApart = apart.difference.abs().lt(within.difference.abs());
  return { ...(feesApart ? apart : within), feesApart };
}

function addsUp(plan: Plan, row: DraftRow): void {
  const come = carried(plan, row.values);
  const { value = null } = row.values;
  if (come === null || come.passed || value === null) return;
  finding(
    row,
    'warning',
    'does_not_add_up',
    `The balances do not add up: ${linesOf(row.values, come.feesApart)} comes to ${fmtAmount(D(value).minus(come.difference).toFixed(2))}, and the closing balance is ${fmtAmount(value)}. Check the row against the statement.`,
    'value',
  );
}

/** "the opening balance of 7,000,000, plus contributions of 500,000 and less a loss of 100,000". */
function linesOf(values: BookValues, withFees: boolean): string {
  const line = (words: string, field: string): string[] => {
    const amount = values[field] ?? null;
    return amount === null || D(amount).isZero()
      ? []
      : [`${words} of ${fmtAmount(D(amount).abs().toFixed(2))}`];
  };
  const loss = D(values.gainInPeriod ?? '0').isNegative();
  return joinList([
    `the opening balance of ${fmtAmount(values.opening ?? '0')}`,
    ...line('plus contributions', 'contributionsInPeriod'),
    ...line('less distributions', 'distributionsInPeriod'),
    ...(withFees ? line('less fees', 'feesInPeriod') : []),
    ...line(loss ? 'less a loss' : 'plus a gain', 'gainInPeriod'),
  ]);
}

/** What was committed is a fact of the commitment, and a statement is no reason to change it unseen. */
function otherCommitment(row: DraftRow, holder: Holder): void {
  const stated = row.values.committed ?? null;
  const kept = holder.kind === 'commitment' ? factNow(holder, 'committed') : null;
  if (stated === null || kept === null || D(stated).equals(kept)) return;
  finding(
    row,
    'warning',
    'commitment_differs',
    `The statement says ${fmtAmount(stated)} was committed, and the record says ${fmtAmount(kept)}. The statement is kept as it is and the record is not changed: correct the commitment in its own form if the statement is right.`,
    'committed',
  );
}

/* ---- A statement against the record ---- */

/** The commitment is asked about by `otherCommitment`, and the value by the version it would lock. */
const ASKED_ELSEWHERE: ReadonlySet<StatementLine> = new Set(['committed', 'closing']);

/**
 * Each line of a statement that is not what our record gives for its account, once every row of
 * the file is known: a payment may stand on another sheet of it (docs/08 section 28, D41).
 */
function settleStatements(plan: Plan): void {
  const accountOf = accountsIn(plan);
  for (const row of plan.rows) {
    if (row.kind !== 'statement' || row.done || hasError(row)) continue;
    for (const write of row.writes) {
      if (write.what !== 'statement') continue;
      const said = linesIn(write);
      for (const check of linesThatDiffer(
        checkLines(said, accountOf(write.holder), plan.input.tie),
      ))
        if (!ASKED_ELSEWHERE.has(check.line))
          finding(
            row,
            'warning',
            'record_differs',
            lineInFull(check, said.source),
            FIELD_OF_LINE[check.line],
          );
    }
  }
}
