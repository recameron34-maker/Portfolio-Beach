import { D } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { normalizeName } from '@pb/validation';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, joinList } from '../common/format.js';
import { datesOnRecord, isEquity } from './finish.js';
import { listNames, showLink } from './links.js';
import {
  FIRST_ON_RECORD,
  NOT_STATED,
  STATED,
  beginning,
  factNow,
  finding,
  holderName,
  isHolder,
  labelOf,
  mention,
  pointedAt,
  positionOf,
  statedBeginning,
} from './model.js';
import type { Commitment, DraftRow, Entity, Holder, Party, Position, Text } from './model.js';
import { fundSponsor } from './plan-parties.js';
import type { FactOptions, KindPlanner, Plan } from './plan.js';
import { PositionLinks } from './positions.js';
import { PART_SOLD, STATED_FIGURES, compareStated, dateOfFigures } from './stated.js';

/*
 * The rows that say what the vehicles hold and what they committed to funds: a schedule of
 * investments, a list of commitments, or the form of one (decision 0041, D8 and D9). A row says
 * what the position is, and how it stood at a date. What it is follows the latest schedule: one
 * of an earlier date than the record's only fills gaps. How it stood is kept with its own date.
 */

export const POSITION_PLANNERS = {
  holding: { link: linkHolding, compare: compareHolding },
  commitment: { link: linkCommitment, compare: compareCommitment },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/* ---- Which position a row is about ---- */

function linkHolding(plan: Plan, row: DraftRow): void {
  for (const field of ['asOf', 'entryDate', 'exitDate']) plan.notYet(row, field);
  if (row.recordId !== null) return linkHeld(plan, row);
  const vehicle = plan.party(row, 'vehicle');
  plan.currency(row, vehicle);
  const held = heldUnder(plan, row.values.company ?? null, vehicle);
  if (namesFund(plan, row, vehicle, held)) return linkListedFund(plan, row, vehicle, held);
  const company = plan.party(row, 'company');
  linkManager(plan, row);
  if (company === null || vehicle === null) return;
  const number = row.values.investmentNumber ?? null;
  const at = row.values.asOf ?? null;
  const position = plan.positions.position(row, { number, company, vehicle, at }, true);
  if (position !== null) isAbout(row, position);
}

function isAbout(row: DraftRow, holder: Holder): void {
  row.subject = holder;
  row.holders.push(holder);
}

/** The sponsor and the fund a row names; a fund of another sponsor is said to be one. */
function linkManager(plan: Plan, row: DraftRow, held: Position | null = null): void {
  const fund = plan.party(row, 'fund', 'fund', held?.fund);
  const sponsor = plan.party(row, 'sponsor', 'sponsor', held?.sponsor);
  if (fund === null || sponsor === null) return;
  // A form that names another fund still shows the sponsor of the first: the new fund's own counts.
  const left = held !== null && fund !== held.fund && sponsor === held.sponsor;
  if (left && fund.onRecord) row.named.delete('sponsor');
  else fundSponsor(plan, row, fund, sponsor, false);
}

/** The investment a form changes, with the names the form gives now. */
function linkHeld(plan: Plan, row: DraftRow): void {
  const position = plan.input.record.positions.find((p) => p.id === row.recordId);
  if (position === undefined) return;
  showLink(row, 'investment', position.number ?? '', position);
  isAbout(row, position);
  plan.party(row, 'company', 'company', position.company);
  plan.currency(row, plan.party(row, 'vehicle', 'vehicle', position.vehicle));
  linkManager(plan, row, position);
}

/** The investments the vehicle has in a company of this name, when one is on record. */
function heldUnder(plan: Plan, name: Text, vehicle: Party | null): readonly Position[] {
  const company = name === null ? undefined : plan.parties.known('company', name)[0];
  if (company === undefined || vehicle === null) return [];
  return plan.positions.heldIn(company, vehicle).filter((p) => p.commitment === null);
}

/**
 * Many schedules list a vehicle's fund commitments among its holdings. A row is one when its deal
 * type says so; else when its number is a commitment's, when the company it names is a fund on
 * record and no company, or one the vehicle committed to, or when the vehicle is a program of fund
 * commitments and no company is named beside a fund. What the vehicle already holds as an
 * investment stays one.
 */
function namesFund(
  plan: Plan,
  row: DraftRow,
  vehicle: Party | null,
  held: readonly Position[],
): boolean {
  const { dealType = null, investmentNumber = null, company = null, fund = null } = row.values;
  if (dealType !== null)
    return (
      dealType === FUND_COMMITMENT_DEAL_TYPE &&
      !held.some((p) => p.facts.dealType === FUND_COMMITMENT_DEAL_TYPE)
    );
  const numbered = investmentNumber === null ? null : plan.positions.numbered(investmentNumber);
  if (numbered !== null) return numbered.commitment !== null;
  if (held.length > 0 || company === null) return false;
  const { parties, positions } = plan;
  const funds = parties.known('fund', company);
  if (funds.length > 0 && parties.known('company', company).length === 0) return true;
  if (vehicle === null) return false;
  return (
    funds.some((known) => positions.hasAccount(known, vehicle)) ||
    (factNow(vehicle, 'vehicleType') === 'vehicle_type.primary_program' &&
      (fund === null || normalizeName(fund) === normalizeName(company)))
  );
}

/** A fund among the holdings: it is the vehicle's commitment to that fund, and is kept as one. */
function linkListedFund(
  plan: Plan,
  row: DraftRow,
  vehicle: Party | null,
  held: readonly Position[],
): void {
  const fund = plan.party(row, 'fund', (row.values.fund ?? null) === null ? 'company' : 'fund');
  const sponsor = plan.party(row, 'sponsor');
  if (fund !== null && sponsor !== null) fundSponsor(plan, row, fund, sponsor, false);
  if (fund === null || vehicle === null) return;
  const other = held[0];
  if (other !== undefined) {
    mention(row, other);
    finding(
      row,
      'error',
      'held_as_company',
      other.onRecord
        ? `${holderName(other)} is on record as an investment in a company, not as a commitment to a fund. Give the deal type it has there, or correct the record first.`
        : `Another row of the file reads ${holderName(other)} as an investment in a company. Give both rows the same deal type.`,
      'dealType',
    );
    return;
  }
  const commitment = plan.positions.account(row, { fund, vehicle, client: null }, 'first');
  if (commitment === null) return;
  isAbout(row, commitment);
  finding(
    row,
    'note',
    'read_as_commitment',
    `Read as what ${vehicle.name} committed to the fund ${fund.name}: it is kept under fund commitments.`,
    'company',
  );
}

function linkCommitment(plan: Plan, row: DraftRow): void {
  for (const field of ['asOf', 'commitmentDate']) plan.notYet(row, field);
  const held = plan.input.record.commitments.find((c) => c.id === row.recordId);
  const vehicle = plan.party(row, 'vehicle', 'vehicle', held?.vehicle);
  plan.currency(row, vehicle);
  const fund = plan.party(row, 'fund', 'fund', held?.fund);
  const sponsor = plan.party(row, 'sponsor', 'sponsor', held?.fund.sponsor);
  const client = plan.party(row, 'client', 'client', held?.client);
  if (vehicle === null || fund === null) return;
  if ((row.values.client ?? null) !== null && client === null) return;
  if (held !== undefined) {
    // What a commitment is known by is never changed under it: its flows and its values are of that fund.
    const other =
      held.vehicle !== vehicle
        ? 'vehicle'
        : held.fund !== fund
          ? 'fund'
          : held.client !== client
            ? 'client'
            : null;
    isAbout(row, held);
    if (other !== null) {
      finding(
        row,
        'error',
        'other_record',
        `This is the commitment to ${holderName(held)}. Add what another vehicle, fund or client committed as a new one.`,
        other,
      );
      return;
    }
    showLink(row, 'commitment', holderName(held), held);
  }
  if (sponsor !== null) fundSponsor(plan, row, fund, sponsor, false);
  if (held !== undefined) return;
  const commitment = plan.positions.account(row, { fund, vehicle, client }, true);
  if (commitment === null) return;
  isAbout(row, commitment);
  if (!commitment.onRecord) alsoHeld(plan, row, commitment);
}

/** An investment in a company of the fund's own name was most likely this commitment, taken in from a list without types. */
function alsoHeld(plan: Plan, row: DraftRow, { fund, vehicle }: Commitment): void {
  const held = heldUnder(plan, fund.name, vehicle).find((position) => position.onRecord);
  if (held === undefined) return;
  mention(row, held);
  finding(
    row,
    'warning',
    'also_held',
    `${holderName(held)} is on record as an investment in a company, ${held.number ?? 'without a number'}, and both are counted. If it is the same money, reject this row, or empty the figures of that investment in its form first.`,
    'fund',
  );
}

/**
 * What a vehicle committed and what a client committed through it are two accounts, and both
 * count. A list that leaves the client out, or the first to name it, would open a second one for
 * money that is on record: the row that opens it says so, unless the file has a row for each.
 */
function otherAccount(plan: Plan, row: DraftRow, commitment: Commitment): void {
  const { fund, vehicle, client } = commitment;
  const others = plan.positions
    .beside(commitment)
    .filter((other) => !plan.rows.some((r) => r.subject === other));
  if (others.length === 0) return;
  mention(row, ...others);
  const list = others.map(
    (other) =>
      `${other.client?.name ?? 'the vehicle itself'}, ${fmtAmount(other.facts.committed ?? '0')}`,
  );
  finding(
    row,
    'warning',
    'other_account',
    `${fund.name} for ${vehicle.name} is on record too: ${list.join('; ')}. ${others.length === 1 ? 'Both' : 'All'} are counted. If this row is about the same money, ${client === null ? 'name the client' : 'leave the client out'}.`,
    'client',
  );
}

/* ---- What the row says of the position ---- */

/** The facts a row states of a position: against a later schedule on record it only fills gaps. */
class Stating {
  private readonly kept: string[] = [];
  /** The later date the position is on record at; null when nothing on record is later than the row. */
  private readonly later: Text;

  constructor(
    private readonly plan: Plan,
    readonly row: DraftRow,
    holder: Holder,
  ) {
    const asOf = row.values.asOf ?? null;
    const { statedUntil } = plan.input.record;
    const until = [holder.id, positionOf(holder)?.id ?? '']
      .map((id) => statedUntil.get(id) ?? '')
      .reduce((a, b) => (b > a ? b : a));
    this.later = row.recordId === null && asOf !== null && until > asOf ? until : null;
  }

  /** States one fact; false when a later schedule has the word and keeps it. */
  fact(entity: Entity, field: string, options: FactOptions = {}): boolean {
    const { plan, row } = this;
    if (this.later === null || !entity.onRecord || this.isGap(entity, field, options)) {
      plan.fact(row, entity, field, options);
      return true;
    }
    const from = options.from ?? field;
    const same =
      options.points !== undefined
        ? pointedAt(entity, field) === options.points
        : (entity.facts[field] ?? null) === (row.values[from] ?? null);
    if (!same) this.kept.push(labelOf(row, from).toLowerCase());
    return false;
  }

  private isGap(entity: Entity, field: string, options: FactOptions): boolean {
    if (options.points !== undefined) {
      const held = pointedAt(entity, field);
      return held === null || held === this.plan.parties.sponsorNotStated();
    }
    if (isHolder(entity) && field === beginning(entity).field)
      return entity.facts[beginning(entity).basis] === FIRST_ON_RECORD;
    return (entity.facts[field] ?? null) === null;
  }

  /** Says once what a later schedule kept. */
  done(): void {
    if (this.later === null || this.kept.length === 0) return;
    finding(
      this.row,
      'note',
      'later_statement_kept',
      `The record already holds ${fmtDate(this.later)}, a later date than this row's, so it keeps its own ${joinList(this.kept)}. The figures of this row stay with their own date.`,
    );
  }
}

function compareHolding(plan: Plan, row: DraftRow): void {
  const [holder] = row.holders;
  if (holder === undefined) return;
  const stating = new Stating(plan, row, holder);
  if (holder.kind === 'commitment') compareListedFund(plan, stating, holder);
  else compareInvestment(plan, stating, holder);
  stating.done();
  plan.share(row, 'ownership');
  const asOf = dateOfFigures(plan, row);
  if (asOf === null) return;
  beforeItBegan(row, holder, asOf, 'asOf');
  afterItEnded(row, holder, { date: asOf, field: 'asOf', what: 'value' });
  // What a vehicle committed to a fund is a fact of the commitment, whatever the date, and no part
  // of one is sold in this record (compareListedFund).
  const except = holder.kind === 'commitment' ? ['committed', ...PART_SOLD] : [];
  compareStated(plan, row, { holder, kind: 'schedule', asOf, except });
  plan.countsOnce(row, holder, asOf, STATED_FIGURES);
}

function compareInvestment(plan: Plan, stating: Stating, position: Position): void {
  const { row } = stating;
  const edit = row.recordId !== null;
  number(plan, row, position);
  const company = row.named.get('company') ?? position.company;
  const vehicle = row.named.get('vehicle') ?? position.vehicle;
  if (edit) {
    plan.fact(row, position, 'company', { after: company.name, points: company });
    plan.fact(row, position, 'vehicle', { after: vehicle.name, points: vehicle });
  }
  sponsorAndFund(plan, stating, position);
  dealType(stating, position);
  keepsItsClasses(plan, row, position, company);
  began(plan, stating, position, 'entryDate');
  if (plan.speaks(row, 'exitDate')) stating.fact(position, 'exitDate', { firm: true });
  const [entry, exit] = [statedBeginning(position), factNow(position, 'exitDate')];
  if (entry !== null && exit !== null && exit < entry)
    finding(
      row,
      'error',
      'exit_before_entry',
      `The exit date, ${fmtDate(exit)}, is before the investment date, ${fmtDate(entry)}. Correct one of the two.`,
      (row.values.exitDate ?? null) === null ? 'entryDate' : 'exitDate',
    );
  if (exit !== null && exit === row.values.exitDate && exit !== position.facts.exitDate)
    notGoneYet(plan, row, position, exit);
  for (const field of ['sector', 'geography']) {
    if (!plan.speaks(row, field)) continue;
    // A form that moves the investment to another company still shows what it knew of the first.
    const shown = company !== position.company ? position.company.facts[field] : undefined;
    if (edit && (row.values[field] ?? null) === shown) continue;
    stating.fact(company, field);
  }
}

/** The number the team knows the position by: it takes the place of one the book gave. */
function number(plan: Plan, row: DraftRow, holder: Holder): void {
  const given = row.values.investmentNumber ?? null;
  const position = holder.kind === 'commitment' ? plan.positions.positionFor(holder) : holder;
  if (given === null) {
    if (row.recordId !== null && row.given.has('investmentNumber'))
      finding(
        row,
        'note',
        'number_kept',
        'An investment always has a number, so the one on record is kept. Give another to change it.',
        'investmentNumber',
      );
    return;
  }
  if (position === null) {
    finding(
      row,
      'note',
      'number_not_kept',
      `A client's own account has no investment number: ${given} is not kept.`,
      'investmentNumber',
    );
    return;
  }
  const { number: held } = position;
  const same = held !== null && PositionLinks.numberKey(held) === PositionLinks.numberKey(given);
  // Files differ in case and spaces; only a form changes how the number is written.
  if (same && (row.recordId === null || held === given)) return;
  if (!same && !plan.positions.giveNumber(row, position, given)) return;
  plan.fact(row, position, 'investmentNumber', { firm: true });
  // A commitment on record that has no position yet is given one, to carry the number.
  if (holder.onRecord && !position.onRecord)
    row.changes.push({
      label: labelOf(row, 'investmentNumber'),
      field: 'investmentNumber',
      before: null,
      after: given,
    });
}

/**
 * Who manages an investment. One made through a fund has the fund's sponsor, so the two are
 * changed together; a form that empties the sponsor of one without a fund says nobody has.
 */
function sponsorAndFund(plan: Plan, stating: Stating, position: Position): void {
  const { row } = stating;
  const notStated = plan.parties.sponsorNotStated();
  const sponsor = row.named.get('sponsor') ?? null;
  const fund = row.named.get('fund') ?? null;
  const to = (points: Party): FactOptions => ({ after: points.name, points });
  if (fund !== null) {
    const of = plan.sponsorOf(fund);
    if (of !== null) stating.fact(position, 'sponsor', to(of));
    stating.fact(position, 'fund', to(fund));
    return;
  }
  const emptied = (field: string): boolean =>
    plan.speaks(row, field) && (row.values[field] ?? null) === null;
  const through = emptied('fund') ? null : position.fund;
  if (sponsor !== null) {
    const of = through === null ? null : plan.sponsorOf(through);
    if (through === null || of === sponsor) stating.fact(position, 'sponsor', to(sponsor));
    else if (of === notStated) fundSponsor(plan, row, through, sponsor, false);
    else {
      if (of !== null) mention(row, of);
      finding(
        row,
        'error',
        'fund_of_another',
        `${holderName(position)} is held through ${through.name}, a fund of ${of?.name ?? 'another sponsor'}, not of ${sponsor.name}. Name the fund too, or correct the sponsor.`,
        'sponsor',
      );
    }
  } else if (emptied('sponsor') && through === null) {
    if (!notStated.onRecord) row.opens.add(notStated);
    stating.fact(position, 'sponsor', { after: NOT_STATED, points: notStated });
  }
  if (emptied('fund')) stating.fact(position, 'fund', { after: null, points: null });
}

function dealType(stating: Stating, position: Position): void {
  const { row } = stating;
  const given = row.values.dealType ?? null;
  if (given === null) return;
  if (given === FUND_COMMITMENT_DEAL_TYPE && position.facts.dealType !== given) {
    finding(
      row,
      'error',
      'held_as_company',
      `${holderName(position)} is an investment in a company. What a vehicle commits to a fund is added as a fund commitment.`,
      'dealType',
    );
    return;
  }
  stating.fact(position, 'dealType');
}

/**
 * Its classes of shares are those of its company, and a loan has none: an investment that has some
 * on record is not moved from under them, because their terms would be read as those of another.
 */
function keepsItsClasses(plan: Plan, row: DraftRow, position: Position, company: Party): void {
  const classes = plan.figures.securities.get(position.id)?.classes ?? [];
  if (classes.length === 0) return;
  const has = `${holderName(position)} has ${listNames(classes.map(({ name }) => name))} on record`;
  if (company !== position.company)
    finding(
      row,
      'error',
      'moves_securities',
      `${has}, and those are shares of ${position.company.name}. Add the investment in ${company.name} as one of its own. If only the name is wrong, correct it in the form of the company.`,
      'company',
    );
  else if (!isEquity(position))
    finding(
      row,
      'error',
      'moves_securities',
      `${has}, and a loan has no classes of shares. The deal type stays as it is.`,
      'dealType',
    );
}

/** The date a position began, once somebody states it. The position of a commitment began with it. */
function began(plan: Plan, stating: Stating, holder: Holder, from: string): void {
  const { row } = stating;
  const date = row.values[from] ?? null;
  const { field, basis, label } = beginning(holder);
  const before = holder.facts[field] ?? null;
  const firstKnown = holder.facts[basis] === FIRST_ON_RECORD;
  if (date === null) {
    // Where only the first one known is on record the form shows none, and there is none to keep.
    if (row.recordId !== null && row.given.has(from) && before !== null && !firstKnown)
      finding(row, 'note', 'date_kept', `${label}: the one on record is kept.`, from);
    return;
  }
  if (!stating.fact(holder, field, { from, firm: true })) return;
  const [first] = datesOnRecord(plan, holder).sort();
  if (before !== date && first !== undefined && first < date)
    finding(
      row,
      'warning',
      'before_it_began',
      `The record has figures of ${fmtDate(first)}, before this ${label.toLowerCase()}. Nothing of them counts until then. Check the date.`,
      from,
    );
  const silent = { from, after: STATED, silent: true };
  plan.fact(row, holder, basis, silent);
  if (firstKnown && before === date)
    plan.show(row, holder, field, {
      label: labelOf(row, from),
      field: from,
      before: null,
      after: date,
    });
  const position = holder.kind === 'commitment' ? holder.position : null;
  if (position?.onRecord !== true || position.facts.entryDate !== before) return;
  plan.fact(row, position, 'entryDate', { from, silent: true });
  plan.fact(row, position, 'entryDateBasis', silent);
}

/** The fund of a schedule of holdings, as the commitment it is. */
function compareListedFund(plan: Plan, stating: Stating, commitment: Commitment): void {
  const { row } = stating;
  number(plan, row, commitment);
  const { company = null } = row.values;
  if (company !== null && row.named.get('company')?.kind !== 'fund')
    if (normalizeName(company) !== normalizeName(commitment.fund.name))
      finding(
        row,
        'note',
        'company_not_kept',
        `"${company}" is not kept as a company: the commitment is to the fund ${commitment.fund.name}.`,
        'company',
      );
  began(plan, stating, commitment, 'entryDate');
  const left = ['exitDate', ...PART_SOLD, 'sector', 'geography'].filter(
    (f) => (row.values[f] ?? null) !== null,
  );
  if (left.length > 0)
    finding(
      row,
      ['sector', 'geography'].includes(left[0] ?? '') ? 'note' : 'warning',
      'not_kept_for_fund',
      `Not kept for a fund commitment: ${joinList(left.map((f) => labelOf(row, f).toLowerCase()))}.`,
      left[0],
    );
  if ((row.values.committed ?? null) !== null)
    stating.fact(commitment, 'committed', { firm: true });
  else if (
    !commitment.onRecord &&
    !plan.rows.some((r) => r.subject === commitment && (r.values.committed ?? null) !== null)
  )
    finding(
      row,
      'error',
      'missing',
      `${commitment.fund.name} is read as a fund ${commitment.vehicle.name} commits to, and the amount committed is missing. Give it, or give the deal type if this is an investment in a company.`,
      'committed',
    );
}

function compareCommitment(plan: Plan, row: DraftRow): void {
  const [commitment] = row.holders;
  if (commitment?.kind !== 'commitment') return;
  const stating = new Stating(plan, row, commitment);
  if ((row.values.committed ?? null) !== null)
    stating.fact(commitment, 'committed', { firm: true });
  began(plan, stating, commitment, 'commitmentDate');
  for (const field of ['vintage', 'strategy'])
    if (plan.speaks(row, field)) stating.fact(commitment.fund, field);
  stating.done();
  if (row.opens.has(commitment)) otherAccount(plan, row, commitment);
  const asOf = dateOfFigures(plan, row, ['committed']);
  if (asOf !== null) {
    beforeItBegan(row, commitment, asOf, 'asOf');
    compareStated(plan, row, { holder: commitment, kind: 'schedule', asOf, except: ['committed'] });
  }
  plan.countsOnce(row, commitment, asOf, STATED_FIGURES);
}

/* ---- Dates that cannot be right ---- */

/** A figure from before the day somebody says the position began: one of the two dates is a slip. */
export function beforeItBegan(row: DraftRow, holder: Holder, date: string, field: string): void {
  const began = statedBeginning(holder);
  if (began !== null && date < began)
    finding(
      row,
      'warning',
      'before_it_began',
      `${fmtDate(date)} is before the ${beginning(holder).label.toLowerCase()}, ${fmtDate(began)}. Check the two dates.`,
      field,
    );
}

/**
 * An exit before a value on record: that value says what is still owed for the sale from then on. One
 * before a part that was sold later cannot be right: something was still held then.
 */
function notGoneYet(plan: Plan, row: DraftRow, position: Position, exit: string): void {
  const part = plan.figures.statements
    .get(position.id)
    ?.find(({ asOf, figures }) => asOf > exit && (figures.shareSold ?? null) !== null);
  if (part !== undefined)
    finding(
      row,
      'warning',
      'after_it_ended',
      `A part sold on ${fmtDate(part.asOf)} is on record, after this exit date. Check the two dates: an investment ends on the day the rest of it is sold.`,
      'exitDate',
    );
  const later = plan.figures.values
    .get(position.id)
    ?.filter(({ state, asOf, value }) => state === 'Locked' && asOf > exit && D(value).gt(0))
    .at(-1);
  if (later !== undefined)
    finding(
      row,
      'warning',
      'after_it_ended',
      `The record has a value of ${fmtAmount(later.value)} at ${fmtDate(later.asOf)}, after this exit date: it counts as what is still owed for the sale. Check the date if the investment was still held then.`,
      'exitDate',
    );
}

/**
 * A figure from after the day an investment ended: a slip again. A value above zero need not be
 * one: it counts as what is still owed for the sale, and the row says so.
 */
export function afterItEnded(
  row: DraftRow,
  holder: Holder,
  { date, field, what }: { date: string; field: string; what: 'figure' | 'value' },
): void {
  const ended = holder.kind === 'investment' ? factNow(holder, 'exitDate') : null;
  if (ended === null || date <= ended) return;
  const isValue = what === 'value';
  if (isValue && !D(row.values.value ?? '0').gt(0)) return;
  const dates = `${fmtDate(date)} is after the exit date, ${fmtDate(ended)}`;
  finding(
    row,
    'warning',
    'after_it_ended',
    isValue
      ? `${dates}: the value counts as what is still owed for the sale. Check the two dates if the investment was still held.`
      : `${dates}. Check the two dates.`,
    field,
  );
}
