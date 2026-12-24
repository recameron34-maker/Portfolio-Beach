import { D } from '@pb/calc';
import type { BookFinding, BookValues } from '@pb/contracts';
import { fmtDate } from '../common/dates.js';
import { plural } from '../common/format.js';
import { FROM_ANSWER, noteOfAnswer } from './answered.js';
import type { SignQuestion } from './answered.js';
import { datesIn, datesOnRecord, isReadable } from './finish.js';
import { listNames } from './links.js';
import { factNow, hasError, isHolder, statedBeginning } from './model.js';
import type { DraftRow, Facts, Holder, Position, Text } from './model.js';
import { PAID_TO_US } from './paper.js';
import { heldBeside, signWords } from './plan-flows.js';
import type { Plan } from './plan.js';
import { readsAll } from './record.js';
import { namedOnes } from './unlisted.js';
import type { Unlisted } from './unlisted.js';

/*
 * What a file is asked about its totals (decision 0041, D23; docs/08 section 18). A list of
 * holdings gives what was paid in to date and seldom when, so they show a multiple and no IRR;
 * one that leaves every distribution empty shows neither. Both are asked once for the sheet, about
 * the rows that nothing in the file or on record speaks against: never assumed, and not asked
 * again about what somebody said no to. A yes becomes a value of the row, or a row of its own,
 * which is shown, staged and approved like every other.
 *
 * A notice that is close to one on record and says something of it otherwise is asked about in the
 * same way (D39): whether it replaces that one is known to a person and not from the figures.
 */

export type AskedQuestion = 'noneReceived' | 'paidOnce' | 'sameNotice';
/** All that is asked while a file is compared: what its odd signs mean and what no list has among it. */
type Question = AskedQuestion | SignQuestion | 'openHeld';

/** What was said about each sheet, and with the files before this one. */
export interface Asking {
  /** The answer for a sheet; for one of its rows, a no where the yes does not hold for it. */
  answer(sheet: string, question: Question, row?: number): Text;
  /** Whether a row was taken out of what is answered for its sheet, or will be. */
  isApart(sheet: string, question: Question, row: number): boolean;
  /** What somebody said no to before, by the id of the investment or commitment. */
  declined(holders: readonly Holder[]): Promise<Declined>;
}
export type Declined = ReadonlyMap<string, ReadonlySet<AskedQuestion>>;

/** A question a sheet leaves open, and the rows of the sheet it is about. */
export interface OpenQuestion {
  sheet: string;
  field: Question;
  label: string;
  reason: string;
  rows: number[];
  /** What it is asked about, one by one, where that is not a row each. */
  about?: ReturnType<typeof namedOnes>;
}

/** The note that keeps a no on the row it was said of: the next file finds it there (compare.ts). */
export const DECLINED_AS: Readonly<Record<AskedQuestion, string>> = {
  noneReceived: 'some_received',
  paidOnce: 'not_paid_once',
  sameNotice: 'another_notice',
};
/** The note on a notice that corrects the one on record by a yes: every value of it is its own. */
const CORRECTS_NOTICE = 'corrects_notice';

interface Payment {
  row: DraftRow;
  position: Position;
  date: string;
  amount: string;
}

const isAbove = (figure: Text | undefined): boolean => D(figure ?? '0').gt(0);
const isGiven = (value: Text | undefined): value is string => value !== null && value !== undefined;

/**
 * What was paid in to date as a list or a statement gives it: the cost still held is all of it
 * where nothing came back (docs/08 rule 18.1).
 */
const paidInOf = ({ paidIn, cost, distributions }: Facts | BookValues): Text =>
  paidIn ?? (isGiven(distributions) && D(distributions).isZero() ? (cost ?? null) : null);

/**
 * What a row is about. One that waits for a name or a number to be put right is about every
 * investment it may turn out to be of: its payment is in the file, so nobody is asked as if there
 * were none.
 */
function mayBeOf({ positions }: Plan, row: DraftRow): Iterable<Holder> {
  const { subject, values, named, mentions } = row;
  if (subject !== null) return isHolder(subject) ? [subject] : [];
  const found = new Set<Holder>();
  if (!hasError(row)) return found;
  const number = values.investmentNumber ?? null;
  const numbered = number === null ? null : positions.numbered(number);
  if (numbered !== null) found.add(numbered);
  for (const one of [...mentions, ...named.values()])
    if (one.kind === 'company') for (const held of positions.holding(one)) found.add(held);
    else if (isHolder(one)) found.add(one);
  return found;
}

export class Asked {
  /** Every row of the file about each investment and commitment, or that may be. */
  private readonly about = new Map<Holder, DraftRow[]>();
  /** The sheets that give no distribution at all, not even one that could not be read. */
  private readonly silent: ReadonlySet<string>;
  private readonly open: Readonly<Record<AskedQuestion | SignQuestion, DraftRow[]>> = {
    noneReceived: [],
    paidOnce: [],
    sameNotice: [],
    paidOtherWay: [],
    receivedOtherWay: [],
    costOtherWay: [],
  };
  private declined: Declined = new Map();

  constructor(
    private readonly plan: Plan,
    private readonly asking: Asking,
    /** The investments that figures of the file name and no list has, while nobody has said whether to open them. */
    private readonly unlisted: readonly Unlisted[],
  ) {
    const says = new Map<string, boolean>();
    for (const row of plan.rows) {
      for (const holder of mayBeOf(plan, row)) {
        const rows = this.about.get(holder);
        if (rows === undefined) this.about.set(holder, [row]);
        else rows.push(row);
      }
      if (!isStanding(row)) continue;
      const speaks =
        isGiven(row.values.distributions) || row.findings.some((f) => f.field === 'distributions');
      says.set(row.sheet, speaks || says.get(row.sheet) === true);
    }
    this.silent = new Set([...says].filter(([, speaks]) => !speaks).map(([sheet]) => sheet));
  }

  /** The flows a payment may be the same money as, once a sheet is answered with a yes. */
  alsoRead(): readonly Holder[] {
    const sheets = new Set(this.plan.rows.map((row) => row.sheet));
    return [...sheets].some((sheet) => this.asking.answer(sheet, 'paidOnce') === 'yes')
      ? heldBeside(this.plan, 'holding')
      : [];
  }

  /**
   * Takes the answers there are, before any row is compared: whether something was received first,
   * because only then is it known what a payment is measured against.
   */
  async take(): Promise<void> {
    this.declined = await this.asking.declined(
      [...this.about.keys()].filter((holder) => holder.onRecord),
    );
    for (const row of this.plan.rows)
      if (this.mayHaveNone(row)) this.settle('noneReceived', row, noneReceived);
    const payments = this.payments();
    const once: Payment[] = [];
    for (const payment of payments) this.settle('paidOnce', payment.row, () => once.push(payment));
    let no = this.plan.rows.reduce((last, row) => Math.max(last, row.no), 0);
    this.plan.add(
      once.map((payment) => ({
        no: (no += 1),
        sheet: payment.row.sheet,
        row: payment.row.row,
        kind: 'cash_flow' as const,
        ...this.written(payment),
      })),
    );
  }

  /** What was answered of the odd signs of a sheet; null for a row that is asked about still. */
  said(question: SignQuestion, row: DraftRow): Text {
    const said = this.asking.answer(row.sheet, question, row.row);
    if (said === null) this.open[question].push(row);
    return said;
  }

  settle(question: AskedQuestion, row: DraftRow, yes: (row: DraftRow) => void): void {
    const said = this.asking.answer(row.sheet, question, row.row);
    if (said === null) this.open[question].push(row);
    else if (said === 'yes') yes(row);
    else noteOfAnswer(row, DECLINED_AS[question], SAID_NO[question], ABOUT[question]);
  }

  /** The questions left open, once every row is compared and it is known who may read it. */
  questions(): OpenQuestion[] {
    const { sees } = this.plan.input;
    const about = (
      field: AskedQuestion | SignQuestion,
      words: (rows: readonly DraftRow[]) => Words,
    ): OpenQuestion[] => {
      const sheets = new Map<string, DraftRow[]>();
      for (const row of this.open[field])
        if (readsAll(row.about, sees))
          sheets.set(row.sheet, [...(sheets.get(row.sheet) ?? []), row]);
      return [...sheets].map(([sheet, rows]) => {
        for (const row of rows) settledBy(row, 'sign_differs', field);
        return { sheet, field, ...words(rows), rows: rows.map((row) => row.row) };
      });
    };
    return [
      ...this.whetherToOpen(),
      ...(['paidOtherWay', 'receivedOtherWay', 'costOtherWay'] as const).flatMap((field) =>
        about(field, (rows) => ({
          label: rows.length === 1 ? 'What is it?' : 'What are they?',
          reason: signWords(this.plan, field, rows),
        })),
      ),
      ...(['noneReceived', 'paidOnce', 'sameNotice'] as const).flatMap((field) =>
        about(field, WORDS[field]),
      ),
    ];
  }

  /** Asked once for the file, under the first sheet that names one of them. */
  private whetherToOpen(): OpenQuestion[] {
    const { sees } = this.plan.input;
    const shown = this.unlisted.filter(({ rows }) =>
      rows.every((row) => readsAll(row.about, sees)),
    );
    const rows = shown.flatMap((one) => one.rows).sort((a, b) => a.no - b.no);
    const [first] = rows;
    if (first === undefined) return [];
    for (const row of rows) settledBy(row, 'no_investment', 'openHeld');
    const about = namedOnes(shown);
    const names = shown.map(({ company, vehicle }) => `${company.name} in ${vehicle.name}`);
    return [
      {
        sheet: first.sheet,
        field: 'openHeld',
        label: shown.length === 1 ? 'Open it as an investment?' : 'Open them as investments?',
        reason: `${plural(rows.length, 'row')} ${rows.length === 1 ? 'is' : 'are'} about ${plural(shown.length, 'investment')} that no list of holdings has: ${listNames(names)}.`,
        rows: rows.filter(({ sheet }) => sheet === first.sheet).map(({ row }) => row),
        about,
      },
    ];
  }

  /** Whether the row, and everything else in the file about the same position, is the reader's to answer for. */
  private isTheirs(holder: Holder): boolean {
    return (this.about.get(holder) ?? []).every((row) => isReadable(this.plan, row));
  }

  private saidNo(question: AskedQuestion, { id }: Holder): boolean {
    return this.declined.get(id)?.has(question) === true;
  }

  /** What the file, beside one row, and the record state of a position at their dates. */
  private statedOf(holder: Holder, beside: DraftRow): { asOf: string; figures: Facts }[] {
    return [
      ...(this.about.get(holder) ?? []).flatMap((row) => {
        const { asOf = null } = row.values;
        return row === beside || asOf === null ? [] : [{ asOf, figures: row.values }];
      }),
      ...(this.plan.figures.statements.get(holder.id) ?? []),
    ];
  }

  /** Whether the file or the record has a flow of a position, one that was taken out again among them. */
  private hasFlows(holder: Holder): boolean {
    const { flows, takenOut } = this.plan.figures;
    return (
      [flows, takenOut].some((of) => (of.get(holder.id) ?? []).length > 0) ||
      (this.about.get(holder) ?? []).some((row) => row.kind === 'cash_flow')
    );
  }

  /** The types of the notices there are for a position, in the file and on record. */
  private noticesOf(holder: Holder): Text[] {
    return [
      ...(this.about.get(holder) ?? []).flatMap(({ kind, values }) =>
        kind === 'notice' ? [values.noticeType ?? null] : [],
      ),
      ...(this.plan.figures.notices.get(holder.id) ?? []).map(({ noticeType }) => noticeType),
    ];
  }

  /* ---- Whether nothing was received ---- */

  /**
   * A row with a total paid in, on a sheet that gives no distribution. Not one that was sold, or
   * that anything shows to have paid out: there the empty cell is a gap. Nor one whose total is
   * known by that date or later, nor a client's own commitment, which counts in no figure.
   */
  private mayHaveNone(row: DraftRow): boolean {
    const { subject: holder, values } = row;
    const { asOf = null } = values;
    if (!isStanding(row) || !this.silent.has(row.sheet) || hasError(row)) return false;
    if (holder === null || !isHolder(holder) || asOf === null) return false;
    if (holder.kind === 'commitment' && holder.client !== null) return false;
    if (!isAbove(values.paidIn ?? values.cost) || isGiven(values.exitDate)) return false;
    if (holder.kind === 'investment' && factNow(holder, 'exitDate') !== null) return false;
    return (
      !this.saidNo('noneReceived', holder) &&
      !this.hasFlows(holder) &&
      !this.noticesOf(holder).some((type) => PAID_TO_US.has(type ?? '')) &&
      !this.statedOf(holder, row).some(
        ({ asOf: at, figures }) =>
          (at >= asOf && isGiven(figures.distributions)) ||
          [figures.distributions, figures.recallable, figures.distributionsInPeriod].some(isAbove),
      ) &&
      this.isTheirs(holder)
    );
  }

  /* ---- Whether it was paid in once ---- */

  /** The one payment each investment would have, on the first row that gives all of it. */
  private payments(): Payment[] {
    const found = new Map<Position, Payment>();
    for (const row of this.plan.rows) {
      const { subject } = row;
      if (row.kind !== 'holding' || subject?.kind !== 'investment' || found.has(subject)) continue;
      const payment = this.paymentOf(row, subject);
      if (payment !== null) found.set(subject, payment);
    }
    return [...found.values()];
  }

  /**
   * The payment a holding's total would be. What was received has to be known too: beside a
   * payment on record nothing received reads as nothing at all, and the multiple would be wrong.
   */
  private paymentOf(row: DraftRow, position: Position): Payment | null {
    const { asOf = null, distributions } = row.values;
    const amount = paidInOf(row.values);
    if (hasError(row) || asOf === null || !isGiven(distributions)) return null;
    if (amount === null || !isAbove(amount) || this.saidNo('paidOnce', position)) return null;
    const date = this.madeOn(position);
    if (date === null || date > this.plan.input.today) return null;
    const payment = { row, position, date, amount };
    return this.speaksAgainst(payment) || !this.isTheirs(position) ? null : payment;
  }

  /** The day an investment was made, when everyone who states one states the same. */
  private madeOn(position: Position): Text {
    const days = new Set(
      [
        ...(this.about.get(position) ?? []).map((row) => row.values.entryDate),
        statedBeginning(position),
      ].filter(isGiven),
    );
    const [day] = days;
    return days.size === 1 ? (day ?? null) : null;
  }

  /**
   * A payment or a notice there is, a date before the investment (the one of its own total among
   * them), another total at any other date, money that may be called again, or payments in a later
   * period: it was not paid in once, or somebody has the payments.
   */
  private speaksAgainst({ row, position, date, amount }: Payment): boolean {
    const { plan } = this;
    if (this.hasFlows(position) || this.noticesOf(position).length > 0) return true;
    const known = [
      ...(this.about.get(position) ?? []).flatMap(datesIn),
      ...datesOnRecord(plan, position),
    ];
    if (known.some((day) => day < date)) return true;
    const isOther = (total: Text | undefined): boolean =>
      isGiven(total) && !D(total).equals(amount);
    return this.statedOf(position, row).some(({ figures }) => {
      const { recallable, contributionsInPeriod: inPeriod, periodStart } = figures;
      return (
        isAbove(recallable) ||
        isOther(paidInOf(figures)) ||
        (isAbove(inPeriod) && (isOther(inPeriod) || (periodStart ?? date) > date))
      );
    });
  }

  /** The payment as a row writes it, under the names its holding was found by. */
  private written({ row, position, date, amount }: Payment): {
    values: BookValues;
    cells: Record<string, string>;
    findings: BookFinding[];
  } {
    const { company = null, vehicle = null, investmentNumber = null, currency = null } = row.values;
    const { company: of, vehicle: by, number } = position;
    // Held more than once, it is told apart by its number alone.
    const isOne = this.plan.positions.pair(of, by).length < 2;
    const values = {
      investmentNumber: investmentNumber ?? (isOne ? null : number),
      company,
      vehicle,
      date,
      flowType: 'flow_type.contribution',
      amount,
      currency,
      note: 'Paid in once, on the investment date: from the answer given for the file.',
    };
    const from: Record<string, string | undefined> = {
      ...row.cells,
      date: row.cells.entryDate,
      amount: row.cells[isGiven(row.values.paidIn) ? 'paidIn' : 'cost'],
    };
    const given = Object.entries(values).filter(([, value]) => value !== null);
    return {
      values: Object.fromEntries(given),
      cells: Object.fromEntries(
        given.flatMap(([key]) => {
          const cell = from[key];
          return cell === undefined ? [] : [[key, cell]];
        }),
      ),
      findings: [
        {
          code: FROM_ANSWER,
          severity: 'note',
          message:
            'From the answer given for this sheet: what was paid in was paid once, on the investment date.',
          field: null,
          cell: null,
        },
      ],
    };
  }
}

/** A row that says how a position stood: what it leaves empty is a gap, where a flow has no such column. */
const isStanding = (row: DraftRow): boolean => row.kind === 'holding' || row.kind === 'commitment';

/** What was answered of a notice, as the row keeps it for when it is planned again. */
export function saidOfNotice({ read }: DraftRow): 'yes' | 'no' | null {
  if (read.some(({ code }) => code === CORRECTS_NOTICE)) return 'yes';
  return read.some(({ code }) => code === DECLINED_AS.sameNotice) ? 'no' : null;
}

/** That a notice takes the place of one on record, by the answer given for its sheet. */
export const saidToReplace = (row: DraftRow): void =>
  noteOfAnswer(
    row,
    CORRECTS_NOTICE,
    'By the answer given for this sheet it takes the place of the notice on record, which is corrected.',
    null,
  );

function noneReceived(row: DraftRow): void {
  row.values.distributions = '0.00';
  noteOfAnswer(
    row,
    FROM_ANSWER,
    `From the answer given for this sheet: nothing was received by ${fmtDate(row.values.asOf ?? '')}.`,
    ABOUT.noneReceived,
  );
}

/* ---- In words ---- */

const ABOUT: Readonly<Record<AskedQuestion, string>> = {
  noneReceived: 'distributions',
  paidOnce: 'paidIn',
  sameNotice: 'amount',
};

const SAID_NO: Readonly<Record<AskedQuestion, string>> = {
  noneReceived:
    'By the answer given for this sheet there were distributions: there is no multiple until their total is known.',
  paidOnce:
    'By the answer given for this sheet it was not paid in once, on the investment date: there is no IRR until its payments are on record.',
  sameNotice: 'By the answer given for this sheet both count: this notice and the one on record.',
};

/** Says of what holds a row back that the answer to a question of the file settles it. */
function settledBy(row: DraftRow, code: string, question: Question): void {
  for (const finding of row.findings) if (finding.code === code) finding.askedAs = question;
}

type Words = Pick<OpenQuestion, 'label' | 'reason'>;

const WORDS: Readonly<Record<AskedQuestion, (rows: readonly DraftRow[]) => Words>> = {
  noneReceived: (rows) => {
    const one = rows.length === 1;
    const what = rows[0]?.kind === 'commitment' ? 'fund commitment' : 'holding';
    return {
      label: 'No distributions are given: were there none?',
      reason: `The sheet gives what was paid in for ${plural(rows.length, what)} and no distribution for ${one ? 'it' : 'any of them'}. An empty cell is not read as a zero, so ${one ? 'it shows' : 'they show'} no multiple.`,
    };
  },
  paidOnce: (rows) => {
    const one = rows.length === 1;
    const back = rows.filter((row) => isAbove(row.values.distributions)).length;
    const [from, whom] = one
      ? ['it', 'it']
      : back === rows.length
        ? ['each of them', 'them']
        : [`${back} of them`, back === 1 ? 'that one' : 'those'];
    return {
      label: 'Were these paid in once, on the investment date?',
      reason: `${plural(rows.length, 'holding')} ${one ? 'has' : 'have'} an investment date and a total paid in, and no payment with a date, so ${one ? 'it has' : 'they have'} no IRR.${back === 0 ? '' : ` Money came back from ${from} on days nobody gave: there is no IRR for ${whom} until those days are on record too.`}`,
    };
  },
  sameNotice: (rows) =>
    rows.length === 1
      ? {
          label: 'Does it replace the notice on record?',
          reason:
            'A notice of the same type is on record for the same investment or fund, and it says nearly the same. The row says what is on record.',
        }
      : {
          label: 'Do they replace the notices on record?',
          reason: `For ${plural(rows.length, 'notice')} one of the same type is on record for the same investment or fund, and it says nearly the same. Each row says what is on record.`,
        },
};
