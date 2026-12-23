import type { BookKind } from '@pb/contracts';
import { bookField, bookFieldsOf } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { joinList, plural } from '../common/format.js';
import { entityName, finding, hasError, holderName, isHolder } from './model.js';
import type { DraftRow, Entity, Holder, Party, Position, Text } from './model.js';
import { quarterAt } from './plan-quarters.js';
import type { Plan } from './plan.js';

/*
 * What the amounts of a row are in (docs/08 section 19, rule 19.1; decision 0041, D26). Nothing is
 * converted on the way in. An investment and a commitment have one currency, and every figure of
 * theirs is in it: a row that gives another one is asked about. A row that names none is read in
 * the currency of what it is about, and says so when that is not the currency of the book. What a
 * new record is in is said by its own row; where that row is silent it follows what the file and
 * the record do say, in the order written below, and the book last.
 */

/** Reads the currency of the rows, once all of them are linked and before any amount is compared. */
export async function settleCurrencies(plan: Plan, rows: readonly DraftRow[]): Promise<void> {
  const waiting = rows.filter((row) => !row.done);
  await state(plan, waiting);
  const file = new Told(plan, waiting);
  const followed = follow(plan, waiting, file);
  for (const row of rows) read(plan, row, file, followed);
}

/** What a row says its amounts are in. The form of a record starts from what that record is in. */
const saidBy = (row: DraftRow): Text =>
  row.recordId !== null || row.given.has('currency') ? (row.values.currency ?? null) : null;

/** What the amounts of a record are in as the rows leave it, one with a problem of its own among them. */
export const currencyOf = (plan: Plan, entity: Entity): string =>
  entity.said.get('currency')?.value ?? entity.facts.currency ?? plan.input.currency;

/** Reads the currency of the payments an answer adds: other rows of the file have settled their investments. */
export function settleAdded(plan: Plan, rows: readonly DraftRow[]): void {
  const file = new Told(plan, []);
  for (const row of rows) read(plan, row, file, new Map());
}

/**
 * What the form of a record says its amounts are in, when that is not what the record says: they
 * are read in it from here on, as they are written. Null while the currency stays.
 */
export const putRight = (row: DraftRow, held: { currency: string } | null): Text =>
  held === null || row.recordId === null || row.currency === held.currency ? null : row.currency;

/** An amount of money, or what one share or note of a class costs. */
export const hasAmount = (row: DraftRow): boolean =>
  bookFieldsOf(row.kind).some(
    ({ key, type, counts }) =>
      (type === 'amount' || type === 'signed' || counts === 'price') &&
      (row.values[key] ?? null) !== null,
  );

/** The one there is; null for none, and for several. */
function only<T>(found: Iterable<T>): T | null {
  const [first, ...others] = new Set(found);
  return first === undefined || others.length > 0 ? null : first;
}

/* ---- What the rows say of the records themselves ---- */

/** The rows that say what a record is, and with it its currency. A vehicle's and a fund's do so when they are linked. */
const SAYS_WHAT_IT_IS: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'deal',
  'base_case',
  'base_case_year',
]);

/**
 * Whether the row may say what its record is in: a new one, or in the form of the record itself. A
 * file changes no record on file, but for a deal, whose one amount it gives again beside it.
 */
function maySay(row: DraftRow, subject: Entity): boolean {
  if (!SAYS_WHAT_IT_IS.has(row.kind) || saidBy(row) === null) return false;
  if (!subject.onRecord) return true;
  if (row.recordId !== null) return row.kind !== 'base_case_year' && row.given.has('currency');
  return (
    subject.kind === 'deal' &&
    (row.given.has('targetCommitment') || (subject.facts.targetCommitment ?? null) === null)
  );
}

async function state(plan: Plan, rows: readonly DraftRow[]): Promise<void> {
  const says: { row: DraftRow; subject: Entity }[] = [];
  for (const row of rows) {
    const { subject } = row;
    if (subject?.kind === 'vehicle' && row.kind === 'vehicle') alongWithVehicle(plan, row, subject);
    else if (subject !== null && maySay(row, subject)) says.push({ row, subject });
  }
  const changing = says.filter(
    ({ row, subject }) => subject.onRecord && saidBy(row) !== currencyOf(plan, subject),
  );
  const kept =
    changing.length === 0
      ? new Set<string>()
      : await plan.input.withAmounts(changing.map(({ subject }) => subject));
  for (const { row, subject } of says)
    if (kept.has(subject.id)) stays(plan, row, subject);
    else {
      plan.fact(row, subject, 'currency', { firm: true });
      // The position that carries the value of a commitment is in its currency.
      const carrier = subject.kind === 'commitment' ? subject.position : null;
      if (carrier?.onRecord === true)
        plan.fact(row, carrier, 'currency', { firm: true, silent: true });
    }
}

function stays(plan: Plan, row: DraftRow, subject: Entity): void {
  const currency = currencyOf(plan, subject);
  finding(
    row,
    'error',
    'currency',
    `${entityName(subject)} has amounts on record in ${currency}, so it stays in ${currency}: none of them is converted, or read in another currency than it was given in. If the currency is wrong, take those amounts out first.`,
    'currency',
  );
}

/** What clients committed to a vehicle is always in its currency, so it follows the vehicle to another one. */
function alongWithVehicle(plan: Plan, row: DraftRow, vehicle: Entity): void {
  const change = row.writes.find(
    (write) => write.what === 'fact' && write.entity === vehicle && write.field === 'currency',
  );
  if (!vehicle.onRecord || change?.what !== 'fact' || change.after === null) return;
  const { after } = change;
  const committed = plan.input.record.clientCommitments.filter((one) => one.vehicle === vehicle);
  for (const one of committed) plan.fact(row, one, 'currency', { after });
  const also =
    committed.length === 0
      ? ''
      : ` What ${plural(committed.length, 'client')} committed to it is read in ${after} from here on, as it is written: no amount is converted.`;
  finding(
    row,
    'warning',
    'currency_changes',
    `${entityName(vehicle)} is in ${after} from here on. The investments and the fund commitments it has on record stay in their own currency.${also}`,
    'currency',
  );
}

/* ---- What the file says of others ---- */

/** The rows that give a figure of an investment or a commitment. */
const GIVES_FIGURES: ReadonlySet<BookKind> = new Set(['cash_flow', 'mark', 'statement', 'notice']);

/** The rows of the file that speak of each record, and what they say its amounts are in. */
class Told {
  /** By what each row is about, by the vehicle a client committed to, and by the fund of an account. */
  private readonly about = new Map<Entity, DraftRow[]>();
  /** What the file says the quarters of each investment are in. */
  private readonly reported = new Map<Position, string[]>();

  constructor(
    private readonly plan: Plan,
    rows: readonly DraftRow[],
  ) {
    const keep = (entity: Entity | null | undefined, row: DraftRow): void => {
      if (entity === null || entity === undefined) return;
      const list = this.about.get(entity);
      if (list === undefined) this.about.set(entity, [row]);
      else list.push(row);
    };
    for (const row of rows) {
      const { subject } = row;
      keep(subject, row);
      if (row.kind === 'client_commitment') keep(row.named.get('vehicle'), row);
      if (subject?.kind === 'commitment' || subject?.kind === 'fund_holding')
        keep(subject.fund, row);
      const said = row.kind === 'quarter' ? saidBy(row) : null;
      if (said === null) continue;
      for (const holder of row.holders)
        if (holder.kind === 'investment')
          this.reported.set(holder, [...(this.reported.get(holder) ?? []), said]);
    }
  }

  /** The one currency that some of the rows about a record all name; null for none, and for several. */
  agreed(entity: Entity, is: (row: DraftRow) => boolean): string | null {
    const rows = this.about.get(entity) ?? [];
    return only(rows.flatMap((row) => (is(row) ? (saidBy(row) ?? []) : [])));
  }

  /** Whether an investment or a commitment is listed with amounts of its own. */
  isListed(holder: Holder): boolean {
    const rows = this.about.get(holder) ?? [];
    return rows.some((row) => SAYS_WHAT_IT_IS.has(row.kind) && hasAmount(row));
  }

  /** What the quarters of some investments are in, on record and in the file. */
  quartersOf(positions: readonly Position[]): string[] {
    return positions.flatMap((position) => [
      ...(this.plan.figures.quarters.get(position.id) ?? []).map(({ currency }) => currency),
      ...(this.reported.get(position) ?? []),
    ]);
  }
}

/* ---- What nobody says ---- */

/** A currency, and what it is the one of: "the vehicle". */
interface Taken {
  currency: string;
  of: string;
}

/** What others point at comes first. */
const IN_TURN: readonly Entity['kind'][] = [
  'vehicle',
  'fund',
  'client_commitment',
  'commitment',
  'investment',
  'base_case',
];

/**
 * The new records nobody names a currency for, each with what it follows. It is written where it is
 * not the book's, by the first row that opens the record and has no problem.
 */
function follow(plan: Plan, rows: readonly DraftRow[], file: Told): ReadonlyMap<Entity, Taken> {
  const followed = new Map<Entity, Taken>();
  const openers = new Map<Entity, DraftRow>();
  for (const row of rows)
    for (const entity of row.opens) {
      const first = openers.get(entity);
      if (first === undefined || (hasError(first) && !hasError(row))) openers.set(entity, row);
    }
  for (const kind of IN_TURN)
    for (const [entity, row] of openers) {
      if (entity.kind !== kind || entity.said.has('currency')) continue;
      const taken = followedBy(plan, entity, file);
      if (taken === null || taken.currency === plan.input.currency) continue;
      followed.set(entity, taken);
      plan.fact(row, entity, 'currency', { after: taken.currency, firm: true });
    }
  return followed;
}

function followedBy(plan: Plan, entity: Entity, file: Told): Taken | null {
  const agreed = (of: string, is: (row: DraftRow) => boolean): Taken | null => {
    const currency = file.agreed(entity, is);
    return currency === null ? null : { currency, of };
  };
  switch (entity.kind) {
    case 'vehicle':
      return agreed('what its clients committed', ({ kind }) => kind === 'client_commitment');
    case 'fund':
      return agreed(
        'what was committed to it or what it holds',
        ({ subject }) => subject !== entity,
      );
    case 'client_commitment':
      return { currency: currencyOf(plan, entity.vehicle), of: 'the vehicle' };
    case 'commitment':
    case 'investment': {
      // One that is listed with amounts is in the currency of its vehicle, whatever its flows say.
      const figures = file.isListed(entity)
        ? null
        : agreed('its figures', ({ kind }) => GIVES_FIGURES.has(kind));
      return figures ?? { currency: currencyOf(plan, entity.vehicle), of: 'the vehicle' };
    }
    case 'base_case': {
      const reported = only(file.quartersOf([entity.position]));
      return reported === null
        ? { currency: currencyOf(plan, entity.position), of: 'the investment' }
        : { currency: reported, of: 'the company\u2019s quarters' };
    }
    case 'deal':
    case 'fund_holding':
    case 'security_class':
    case 'sponsor':
    case 'company':
    case 'client':
    case 'contact':
      return null;
  }
}

/* ---- What each row is in ---- */

/** What a row is in when it says nothing, and why it cannot be in another currency when it says one. */
interface About extends Taken {
  /** Null where the row decides. */
  refuse: ((given: string) => string) | null;
}

function read(plan: Plan, row: DraftRow, file: Told, followed: ReadonlyMap<Entity, Taken>): void {
  // A rate is one of the currency it names, and a right has no amount.
  if (row.kind === 'exchange_rate' || bookField(row.kind, 'currency') === undefined) return;
  const given = saidBy(row);
  const about = aboutOf(plan, row, file, followed);
  row.currency = given ?? about?.currency ?? null;
  if (row.done || row.subject === null) return;
  if (about === null) {
    if (given === null && hasAmount(row)) asksForIt(plan, row);
  } else if (given === null) readAs(plan, row, about);
  // Its own form has been told why the record stays in the currency it is in (stays).
  else if (about.refuse !== null && given !== about.currency && !isAskedAbout(row))
    finding(row, 'error', 'currency', about.refuse(given), 'currency');
}

const isAskedAbout = (row: DraftRow): boolean =>
  row.findings.some(({ severity, code }) => severity === 'error' && code === 'currency');

/** A row that names no currency is read in one that is not the book's: the row carries it from here on and says so. */
function readAs(plan: Plan, row: DraftRow, { currency, of }: About): void {
  const { subject } = row;
  if (currency === plan.input.currency) {
    // What an earlier reading put there: another row, or the record, has spoken since.
    if ((row.values.currency ?? null) !== null) row.values.currency = null;
  } else if (
    hasAmount(row) ||
    // The companies of a fund are names alone, in no currency, until a row has an amount of one.
    (subject !== null && subject.kind !== 'fund_holding' && row.opens.has(subject))
  ) {
    row.values.currency = currency;
    finding(
      row,
      'note',
      'currency_taken',
      `No currency is given: ${currency} is used, the one of ${of}.`,
      'currency',
    );
  }
  if (subject?.kind === 'commitment' && row.opens.has(subject)) fundIsInAnother(plan, row, subject);
}

/** A new commitment that names no currency follows its vehicle, also into a fund that is kept in another one. */
function fundIsInAnother(
  plan: Plan,
  row: DraftRow,
  commitment: Holder & { fund: Party | null },
): void {
  const { fund } = commitment;
  if (fund === null || commitment.said.get('currency')?.row.given.has('currency') === true) return;
  const [currency, its] = [currencyOf(plan, commitment), currencyOf(plan, fund)];
  if (currency === its) return;
  finding(
    row,
    'warning',
    'fund_currency',
    `No currency is given, and ${fund.name} is kept in ${its}: this is read in ${currency}. If the commitment is in ${its}, give ${its} as its currency.`,
    'currency',
  );
}

const AS_GIVEN = 'Nothing is converted on the way in';

function aboutOf(
  plan: Plan,
  row: DraftRow,
  file: Told,
  followed: ReadonlyMap<Entity, Taken>,
): About | null {
  const { subject } = row;
  if (subject === null) return null;
  if (row.kind === 'quarter') return ofQuarter(plan, row, file);
  if (row.kind === 'commitment_plan') return ofPlan(plan, row, subject);
  // What a class of shares cost is in the currency of the investment, like every figure of it.
  const owner = subject.kind === 'security_class' ? subject.position : subject;
  const currency = currencyOf(plan, owner);
  /** The row of the record itself says whose currency a new one took. */
  const own = (of: string): Taken => followed.get(subject) ?? { currency, of };
  if (isHolder(owner)) {
    const what = owner.kind === 'commitment' ? 'commitment' : 'investment';
    return {
      ...(SAYS_WHAT_IT_IS.has(row.kind) ? own(`the ${what}`) : { currency, of: `the ${what}` }),
      refuse: (given) =>
        `This is in ${given}, and ${holderName(owner)} is kept in ${currency}. ${AS_GIVEN}: give it in ${currency}, or ${
          owner.onRecord
            ? `leave this row out. The currency of ${what === 'investment' ? 'an investment' : 'a commitment'} is changed in its own form, while it has no amounts.`
            : `give ${given} in the row that adds the ${what}.`
        }`,
    };
  }
  switch (owner.kind) {
    case 'client_commitment': {
      const kept = currencyOf(plan, owner.vehicle);
      return {
        ...(followed.get(owner) ?? { of: 'the vehicle' }),
        currency: kept,
        refuse: (given) =>
          `This is in ${given}, and ${owner.vehicle.name} is kept in ${kept}. What a client commits is kept in the currency of the vehicle: give it in ${kept}, or give ${given} as the currency of the vehicle.`,
      };
    }
    case 'base_case':
      return {
        ...own('the base case'),
        refuse: (given) =>
          `This is in ${given}, and ${entityName(owner)} is in ${currency}. A base case has one currency: give its figures in ${currency}, or ${
            owner.onRecord
              ? 'change the currency in the form of the base case.'
              : `give ${given} in its row on Base cases.`
          }`,
      };
    case 'fund_holding': {
      const { asOf = null } = row.values;
      const held = owner.dated.find((one) => one.asOf === asOf);
      return {
        currency: held?.currency ?? currencyOf(plan, owner.fund),
        of: held === undefined ? 'the fund' : 'the figures on record for that day',
        refuse:
          held === undefined || row.recordId !== null
            ? null
            : (given) =>
                `This is in ${given}, and the figures on record at ${fmtDate(held.asOf)} are in ${held.currency}. ${AS_GIVEN}: give them in ${held.currency}, or put the currency right in the form of that record.`,
      };
    }
    case 'deal':
      return {
        ...own('the deal'),
        refuse: (given) =>
          `This is in ${given}, and the deal is on record in ${currency}. ${AS_GIVEN}: give it in ${currency}, or change the currency in the deal\u2019s own form.`,
      };
    case 'vehicle':
    case 'fund':
      return { ...own(`the ${owner.kind}`), refuse: null };
    // No row of theirs has an amount.
    case 'sponsor':
    case 'company':
    case 'client':
    case 'contact':
      return null;
  }
}

/** A plan is one amount, so a row that gives another currency gives all of it anew. */
function ofPlan(plan: Plan, row: DraftRow, vehicle: Entity): About {
  const { year = null } = row.values;
  const held = plan.input.record.commitmentPlans.find(
    (one) => one.vehicleId === vehicle.id && one.year === year,
  );
  return {
    currency: held?.currency ?? currencyOf(plan, vehicle),
    of: held === undefined ? 'the vehicle' : 'the plan on record for that year',
    refuse: null,
  };
}

/* ---- The quarters of a company ---- */

const investmentsOf = (row: DraftRow): Position[] =>
  row.holders.filter((holder) => holder.kind === 'investment');

/**
 * A company reports in a currency of its own, which need not be that of our investment. A row that
 * names none is read like the quarters already known, and like the investment where there are none.
 */
function ofQuarter(plan: Plan, row: DraftRow, file: Told): About | null {
  const positions = investmentsOf(row);
  const { periodEnd = null } = row.values;
  const kept =
    periodEnd === null
      ? null
      : only(positions.flatMap((one) => quarterAt(plan, one, periodEnd)?.currency ?? []));
  if (kept !== null && periodEnd !== null)
    return {
      currency: kept,
      of: 'the quarter on record',
      refuse:
        row.recordId !== null
          ? null
          : (given) =>
              `This is in ${given}, and the quarter at ${fmtDate(periodEnd)} is on record in ${kept}. ${AS_GIVEN}: give the figures in ${kept}, or put the currency right in the form of that quarter.`,
    };
  const others = only(file.quartersOf(positions));
  const held = only(positions.map((one) => currencyOf(plan, one)));
  const currency = others ?? held;
  return currency === null
    ? null
    : {
        currency,
        of: others === null ? 'the investment' : 'the company\u2019s other quarters',
        refuse: null,
      };
}

/** Several vehicles hold the company in currencies of their own, and nobody says what it reports in. */
function asksForIt(plan: Plan, row: DraftRow): void {
  const held = [...new Set(investmentsOf(row).map((one) => currencyOf(plan, one)))].sort();
  if (held.length < 2) return;
  finding(
    row,
    'error',
    'currency',
    `Give the currency of these figures. The investments in the company are in ${joinList(held)}, and nothing says which one it reports in.`,
    'currency',
  );
}
