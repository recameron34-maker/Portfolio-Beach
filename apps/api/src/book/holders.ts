import { bookField, normalizeName } from '@pb/validation';
import { listNames, showLink } from './links.js';
import { NAMING, factNow, finding, holderName, mention } from './model.js';
import type { DraftRow, Holder, Party, Position, Text } from './model.js';
import { nameIsKnown } from './paper.js';
import type { Plan } from './plan.js';
import { PositionLinks } from './positions.js';

/*
 * Which investment or fund account the figures of a row belong to (decision 0041, D6). An
 * investment is named by its number, or by its company and vehicle; a fund account by the fund,
 * the vehicle and the client. A figure never opens either one: what nobody has added yet is asked
 * for. Ledgers and statements are kept by people who know both, so a fund may stand in the column
 * of the companies, and a continuation fund's own name means the one company it holds.
 */

/** Links the row, checks its currency, and answers where its figures belong; null with the reason on the row. */
export function linkFigure(plan: Plan, row: DraftRow, at: Text): Holder | null {
  const held = plan.heldFigure(row);
  // A form that names nothing anew is about the investment the figure stands on.
  const holder =
    held !== null && !NAMING.some((field) => row.given.has(field))
      ? asHeld(row, held)
      : namedHolder(plan, row, at);
  plan.currency(row, holder?.vehicle ?? row.named.get('vehicle') ?? null);
  row.subject = holder;
  if (holder !== null) row.holders.push(holder);
  // Where the figure stands now is part of what the row is about.
  if (held !== null && held !== holder) row.holders.push(held);
  return holder;
}

function asHeld(row: DraftRow, holder: Holder): Holder {
  if (holder.kind === 'commitment') showLink(row, 'commitment', holderName(holder), holder);
  else showLink(row, 'investment', holder.number ?? '', holder);
  return holder;
}

function namedHolder(plan: Plan, row: DraftRow, at: Text): Holder | null {
  const { positions } = plan;
  const { investmentNumber: number = null, company = null, fund = null } = row.values;
  investorIsClient(plan, row);
  const vehicle = plan.party(row, 'vehicle');
  const field = company === null || boughtByFund(plan, row, vehicle) ? 'fund' : 'company';
  const named =
    company === null && fund === null ? null : plan.party(row, meantBy(plan, row, field), field);
  // A name that a person has to settle first is not read as a gap.
  const asked =
    (vehicle === null && (row.values.vehicle ?? null) !== null) ||
    (named === null && (company ?? fund) !== null);
  if (asked) return null;
  if (named?.kind === 'fund' && (number === null || positions.numbered(number) === null)) {
    const account = fundAccount(plan, row, named, vehicle);
    return account === null || number === null
      ? account
      : positions.accountUnder(row, number, account);
  }
  const position = positions.position(row, { number, company: named, vehicle, at }, false);
  if (position === null) return null;
  sameFund(plan, row, position);
  return forClient(plan, row, PositionLinks.holderOf(position));
}

/**
 * A statement or a notice names its investor, and for a client's own account that is the client,
 * not the vehicle it is held through. A name that only a client has is the client's.
 */
function investorIsClient({ parties }: Plan, row: DraftRow): void {
  const { vehicle: name = null, client = null } = row.values;
  if (name === null || client !== null || bookField(row.kind, 'client') === undefined) return;
  if (parties.known('vehicle', name).length > 0 || parties.known('client', name).length === 0)
    return;
  row.values.client = name;
  row.values.vehicle = null;
  nameIsKnown(row, 'vehicle');
  finding(
    row,
    'note',
    'read_as_client',
    `${name} is a client, not a vehicle: read as the client\u2019s own account.`,
    'vehicle',
  );
}

/** What a name column means: the fund a company column names, and the other way round. */
export function meantBy(plan: Plan, row: DraftRow, field: 'company' | 'fund'): 'company' | 'fund' {
  const name = row.values[field] ?? '';
  const other = field === 'company' ? 'fund' : 'company';
  const { parties } = plan;
  if (parties.known(field, name).length > 0) return field;
  if (parties.known(other, name).length > 0) return other;
  return !parties.isClose(field, name) && parties.isClose(other, name) ? other : field;
}

/**
 * A fund's ledger often says which company a call was for. When the vehicle holds no such company
 * and has an account with the fund, the money is the fund's.
 */
function boughtByFund(plan: Plan, row: DraftRow, vehicle: Party | null): boolean {
  const { investmentNumber = null, company = null, fund = null } = row.values;
  if (investmentNumber !== null || company === null || fund === null) return false;
  if (meantBy(plan, row, 'company') === 'fund' || plan.parties.isClose('company', company))
    return false;
  const holds = plan.parties
    .known('company', company)
    .some((c) =>
      vehicle === null
        ? plan.positions.holding(c).length > 0
        : plan.positions.pair(c, vehicle).length > 0,
    );
  const [account] = plan.parties.known('fund', fund);
  if (holds || account === undefined || !plan.positions.hasAccount(account, vehicle)) return false;
  finding(
    row,
    'warning',
    'read_as_fund',
    `${company} is not on record as an investment${vehicle === null ? '' : ` of ${vehicle.name}`}, so this is read as part of the commitment to ${account.name}. If it is an investment of its own, add it as a holding first.`,
    'company',
  );
  return true;
}

/** The account with a fund, or the company of a continuation fund. */
function fundAccount(plan: Plan, row: DraftRow, fund: Party, vehicle: Party | null): Holder | null {
  if (!plan.positions.hasAccount(fund, vehicle)) {
    const through = madeThrough(plan, fund, vehicle);
    const assets = through.filter((position) => isContinuation(plan, position));
    const only = assets.length === 1 ? assets[0] : undefined;
    if (only !== undefined) {
      finding(
        row,
        'note',
        'read_as_investment',
        `${fund.name} is the fund that holds ${only.company.name}: read as the investment in it.`,
        row.named.get('company') === fund ? 'company' : 'fund',
      );
      if (only.onRecord) asHeld(row, only);
      else row.needs.add(only);
      return forClient(plan, row, only);
    }
    if (through.length > 0) {
      const one = through.length === 1;
      mention(row, ...through);
      finding(
        row,
        'error',
        'no_commitment',
        `No commitment to ${fund.name} is on record. ${listNames(through.map(holderName))} ${one ? 'is' : 'are'} held through it: if this is about ${one ? 'that investment' : 'one of them'}, name the company or its number.`,
        'fund',
      );
      return null;
    }
  }
  const client = plan.party(row, 'client');
  if (client === null && (row.values.client ?? null) !== null) return null;
  return plan.positions.account(row, { fund, vehicle, client }, false);
}

/** The investments in companies made through a fund, those that rows of this file add among them. */
function madeThrough(plan: Plan, fund: Party, vehicle: Party | null): Position[] {
  const found = new Set(plan.positions.through(fund));
  for (const row of plan.rows)
    if (row.subject?.kind === 'investment' && !row.subject.onRecord)
      if (row.kind === 'holding' && row.named.get('fund') === fund) found.add(row.subject);
  return [...found].filter((position) => vehicle === null || position.vehicle === vehicle);
}

/** A continuation fund holds what it was made for, so its name says which investment is meant. */
function isContinuation(plan: Plan, position: Position): boolean {
  const type =
    position.facts.dealType ??
    plan.rows.find((row) => row.subject === position)?.values.dealType ??
    null;
  return type === null
    ? factNow(position.vehicle, 'vehicleType') === 'vehicle_type.cv'
    : type.startsWith('deal_type.cv_');
}

/** The fund a row names beside the company: said when the investment is held through another. */
function sameFund(plan: Plan, row: DraftRow, position: Position): void {
  const name = row.values.fund ?? null;
  if (name === null || row.named.has('fund') || !position.onRecord) return;
  const { fund } = position;
  if (fund !== null && normalizeName(fund.name) === normalizeName(name)) return;
  if (fund !== null && plan.parties.known('fund', name).includes(fund)) return;
  finding(
    row,
    fund === null ? 'note' : 'warning',
    'fund_differs',
    `On record ${holderName(position)} is held through ${fund === null ? 'no fund' : fund.name}. The fund this row names, ${name}, is not kept.`,
    'fund',
  );
}

/** The client's own account when a row names one; an investment is the whole vehicle's. */
function forClient(plan: Plan, row: DraftRow, holder: Holder): Holder | null {
  const name = row.values.client ?? null;
  if (name === null) return holder;
  if (holder.kind === 'investment') {
    // One client's statement would stand for the whole investment; one client's flow adds up with the others'.
    const whole = `${holderName(holder)} is held for the vehicle as a whole`;
    if (row.kind === 'statement')
      finding(
        row,
        'error',
        'client_not_kept',
        `${whole}, so the statement of ${name} alone cannot be kept for it. Leave the client out if this is the statement of the whole vehicle.`,
        'client',
      );
    else
      finding(
        row,
        'warning',
        'client_not_kept',
        `${whole}: this is counted there, and the client ${name} is not kept.`,
        'client',
      );
    return holder;
  }
  const client = plan.party(row, 'client');
  if (client === null || holder.client === client) return client === null ? null : holder;
  const { fund, vehicle } = holder;
  return plan.positions.account(row, { fund, vehicle, client }, false);
}
