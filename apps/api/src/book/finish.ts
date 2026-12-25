import type { BookEffect, BookFinding, BookKind, BookParty } from '@pb/contracts';
import { BOOK_KIND_SPECS, bookField } from '@pb/validation';
import { EQUITY_DEAL_TYPES, FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { plural } from '../common/format.js';
import { partsOf } from './flows.js';
import {
  FIRST_ON_RECORD,
  beginning,
  entityName,
  factNow,
  finding,
  hasError,
  holderName,
  isHolder,
  isParty,
  positionOf,
  rowWords,
} from './model.js';
import type {
  DraftRow,
  Entity,
  Holder,
  Party,
  PlannedRow,
  Position,
  Text,
  Walled,
} from './model.js';
import type { OpenQuestion } from './asked.js';
import type { Plan } from './plan.js';
import { readsRow } from './record.js';
import { titleOf } from './titles.js';

/*
 * The last step of the plan, once every row is linked and compared: when a position began, what a
 * new record needs and nobody said, which rows wait for another row, and what each row would do.
 * A gap that has to be filled for a record to exist is filled the one way decision 0041 (D9)
 * names, and the row says so. No figure is ever filled in.
 */

export interface Planned {
  /** Every row that is not taken in yet, in the order a new book is filled. */
  rows: PlannedRow[];
  /** The records the rows would open, in the order they are first named. */
  opens: { party: BookParty; name: string }[];
  /** About the file as a whole. */
  findings: BookFinding[];
  /** What the rows leave open about their totals; nothing where nobody is asked. */
  asks: OpenQuestion[];
  /**
   * The records behind walls that rows are about, each with the position it is, if it is one. With
   * any, not everyone who opens the file may read all of it.
   */
  behindWalls: ReadonlyMap<string, Position | null>;
}

type Counts = (row: DraftRow) => boolean;

/** What a record cannot be opened without: taken from any row that reads well, approved or not. */
const NEEDED: Partial<Record<Entity['kind'], readonly string[]>> = {
  vehicle: ['vehicleType', 'currency'],
  fund: ['sponsor', 'currency'],
  investment: ['sponsor', 'fund', 'dealType', 'entryDate', 'currency'],
  commitment: ['committed', 'commitmentDate', 'currency'],
  client_commitment: ['committed', 'commitmentDate', 'currency'],
  deal: ['dealType', 'receivedDate', 'currency'],
};

const DEAL_TYPE_OF: Readonly<Record<string, string>> = {
  'vehicle_type.cv': 'deal_type.cv_single_asset',
  'vehicle_type.private_credit': 'deal_type.private_credit',
};
const CO_INVESTMENT = 'deal_type.co_invest_equity';
/** The deal type of an investment nobody names one for: its vehicle's own, else a co-investment. */
export const dealTypeIn = (vehicleType: Text): string =>
  DEAL_TYPE_OF[vehicleType ?? ''] ?? CO_INVESTMENT;
/** What kind of deal an investment is, as the rows of the file leave it. */
export const dealTypeNow = (position: Position): string =>
  factNow(position, 'dealType') ?? dealTypeIn(factNow(position.vehicle, 'vehicleType'));

/**
 * Whether an investment is one in the equity of a company, as the rows of the file leave it: only
 * such a one has the quarters of its company (mon.quarterly_performance) and its classes of shares.
 */
export const isEquity = (position: Position): boolean =>
  EQUITY_DEAL_TYPES.includes(dealTypeNow(position));

export function finishRows(plan: Plan): Planned {
  const { taking, record, sees } = plan.input;
  const rows = plan.rows.filter((row) => !row.done);
  const counts: Counts = (row) => !hasError(row) && (taking?.has(row.no) ?? true);
  beginnings(plan, rows, counts);
  waitForOthers(rows, counts, taking);
  completeNew(plan, rows, counts);
  for (const row of rows) gatherWalls(plan, row);
  shareWalls(rows);
  const planned = rows.map((row): PlannedRow => {
    row.title = titleOf(row, record.lists);
    return Object.assign(row, { effect: effectOf(row), needsApprover: isForApprover(row) });
  });
  return {
    rows: planned,
    opens: opensOf(planned.filter((row) => counts(row) && readsRow(row, sees))),
    findings: currencyTaken(plan, rows),
    asks: [],
    behindWalls: new Map(
      planned
        .flatMap((row) => [...row.about.keys()])
        .filter((id) => record.walled.has(id))
        .map((id) => [id, record.positions.find((position) => position.id === id) ?? null]),
    ),
  };
}

/** What the rows would open, in the order they are first named, so nothing appears that nobody saw first. */
function opensOf(rows: readonly DraftRow[]): Planned['opens'] {
  const opens: Planned['opens'] = [];
  for (const entity of new Set(rows.flatMap((row) => [...row.opens])))
    if (isParty(entity)) opens.push({ party: entity.kind, name: entity.name });
    else if (isHolder(entity)) opens.push({ party: entity.kind, name: holderName(entity) });
  return opens;
}

export const changesLocked = (row: DraftRow): boolean =>
  row.writes.some(
    (write) =>
      (write.what === 'value' && write.replaces !== null) ||
      (write.what === 'quarter' && write.putsRight),
  );

/** An approver takes in what changes a locked figure, and what only some of the people may read. */
const isForApprover = (row: DraftRow): boolean =>
  changesLocked(row) || BOOK_KIND_SPECS[row.kind].readBy !== undefined;

function effectOf(row: DraftRow): BookEffect {
  if (hasError(row)) return 'problem';
  const isNew = row.figureIsNew ?? row.subject?.onRecord === false;
  if (isNew) return 'new';
  return row.changes.length > 0 ? 'changed' : 'unchanged';
}

/* ---- When a position began ---- */

const DATES_OF: Partial<Record<BookKind, readonly string[]>> = {
  holding: ['asOf', 'exitDate'],
  commitment: ['asOf'],
  cash_flow: ['date'],
  mark: ['asOf'],
  statement: ['asOf'],
};

/** The dates on which a row says something of the position it is about. */
export const datesIn = (row: DraftRow): string[] =>
  // On a day without an amount nothing happened, and a flow set to zero is taken out.
  row.kind === 'cash_flow' && partsOf(row.values).length === 0
    ? []
    : (DATES_OF[row.kind] ?? []).flatMap((field) => row.values[field] ?? []);

/**
 * A position whose date nobody states begins on the earliest date known for it, and is marked as
 * such (first_on_record). A flow that arrives later and is earlier moves it back; a stated date
 * takes its place.
 */
function beginnings(plan: Plan, rows: readonly DraftRow[], counts: Counts): void {
  const earliest = new Map<Holder, { date: string; row: DraftRow }>();
  const stated = new Set<Holder>();
  const opened = new Map<Holder, DraftRow[]>();
  for (const row of rows) {
    if (hasError(row)) continue;
    for (const write of row.writes)
      if (write.what === 'fact' && isHolder(write.entity)) {
        // Written only when somebody states the date, also when it is the one that was first known.
        const { basis } = beginning(write.entity);
        if (write.field === basis) stated.add(write.entity);
      }
    for (const entity of row.opens)
      if (isHolder(entity)) opened.set(entity, [...(opened.get(entity) ?? []), row]);
    if (!counts(row)) continue;
    const holder = row.subject;
    if (holder === null || !isHolder(holder)) continue;
    for (const date of datesIn(row)) {
      const known = earliest.get(holder);
      if (known === undefined || date < known.date) earliest.set(holder, { date, row });
    }
  }
  for (const [holder, openers] of opened) {
    // Rows that are not approved now open nothing yet, so nothing is missing from them.
    if (stated.has(holder) || !openers.some(counts)) continue;
    const { field, basis, label } = beginning(holder);
    const first = earliest.get(holder);
    const own = (row: DraftRow): string =>
      bookField(row.kind, field) === undefined ? 'entryDate' : field;
    if (first === undefined) {
      for (const row of openers)
        finding(
          row,
          'error',
          'missing',
          `${label} is missing, and there is no other date to take in its place. Give it here, or once for the whole sheet.`,
          own(row),
        );
      continue;
    }
    holder.facts[field] = first.date;
    holder.facts[basis] = FIRST_ON_RECORD;
    for (const row of openers)
      finding(
        row,
        'note',
        'date_first_known',
        `No ${label.toLowerCase()} is given: ${fmtDate(first.date)} is used, the earliest date known for it.`,
        own(row),
      );
  }
  for (const [holder, { date, row }] of earliest) {
    const before = firstKnown(holder, stated);
    if (before !== null && date < before) beganOn(row, holder, before, date);
  }
  for (const row of rows) {
    if (row.recordId === null || !counts(row)) continue;
    for (const write of row.writes) {
      if (write.what !== 'flow' || write.corrects === null) continue;
      // A flow that was the first date known, and is corrected or gone, leaves its place to the next one.
      const holder = write.movedFrom ?? write.holder;
      const before = firstKnown(holder, stated);
      if (before !== write.corrects.date) continue;
      const own = holder === row.subject ? datesIn(row) : [];
      const next = [...own, ...datesOnRecord(plan, holder, write.corrects.id)].sort()[0];
      if (next !== undefined && next > before) beganOn(row, holder, before, next);
    }
  }
}

/** The date a position on record began, while it is only the first one known and nobody states another. */
const firstKnown = (holder: Holder, stated: ReadonlySet<Holder>): string | null => {
  const { field, basis } = beginning(holder);
  if (!holder.onRecord || stated.has(holder) || holder.facts[basis] !== FIRST_ON_RECORD)
    return null;
  return holder.facts[field] ?? null;
};

/** Every date the record knows something of a position for, but for one flow. */
export function datesOnRecord(plan: Plan, holder: Holder, except = ''): string[] {
  const { flows, statements, values } = plan.figures;
  const position = positionOf(holder);
  const ended = position?.facts.exitDate ?? null;
  return [
    ...(flows.get(holder.id) ?? []).flatMap((f) => (f.id === except ? [] : f.date)),
    ...(statements.get(holder.id) ?? []).map((s) => s.asOf),
    ...((position === null ? undefined : values.get(position.id)) ?? []).map((v) => v.asOf),
    ...(ended === null ? [] : [ended]),
  ];
}

/** The beginning of a position as a row moves it: shown on the row, and written with it. */
function beganOn(row: DraftRow, holder: Holder, before: string, after: string): void {
  const { field, label } = beginning(holder);
  row.writes.push({ what: 'fact', entity: holder, field, before, after });
  // The position of a commitment began with it.
  const position = holder.kind === 'commitment' ? holder.position : null;
  if (position?.onRecord === true && position.facts.entryDate === before)
    row.writes.push({ what: 'fact', entity: position, field: 'entryDate', before, after });
  row.changes.push({
    label: holder === row.subject ? label : `${label} of ${holderName(holder)}`,
    field: [field, 'entryDate', 'date', 'asOf'].find((key) => bookField(row.kind, key)) ?? field,
    before,
    after,
    derived: true,
  });
}

/* ---- What one row needs another row for ---- */

function waitForOthers(
  rows: readonly DraftRow[],
  counts: Counts,
  taking: ReadonlySet<number> | undefined,
): void {
  const openers = new Map<Entity, DraftRow[]>();
  for (const row of rows)
    for (const entity of row.opens) openers.set(entity, [...(openers.get(entity) ?? []), row]);
  for (const row of rows)
    for (const entity of row.needs) {
      const by = openers.get(entity) ?? [];
      if (by.some(counts)) continue;
      const other = by.find((r) => !hasError(r)) ?? by[0];
      const where = other === undefined ? 'Another row' : rowWords(other, row);
      finding(
        row,
        'error',
        'waits_for_row',
        taking !== undefined && other !== undefined && !hasError(other)
          ? `${where} opens ${entityName(entity)}. Approve it with this one, or before it.`
          : `${where} opens ${entityName(entity)}, and has a problem. Settle that one first.`,
      );
    }
}

/* ---- What a new record needs and nobody said ---- */

function completeNew(plan: Plan, rows: readonly DraftRow[], counts: Counts): void {
  /** The first row that would open each record; a row that only reads well when none is approved. */
  const by = new Map<Entity, DraftRow>();
  for (const row of rows)
    if (counts(row)) for (const entity of row.opens) if (!by.has(entity)) by.set(entity, row);
  const lay = (row: DraftRow, needed: boolean): void => {
    for (const write of row.writes) {
      if (write.what !== 'fact' || write.entity.onRecord) continue;
      const { entity, field, after, points } = write;
      if (needed && NEEDED[entity.kind]?.includes(field) !== true) continue;
      if (needed && (entity.facts[field] ?? null) !== null) continue;
      entity.facts[field] = after;
      if (points !== undefined) pointTo(entity, field, points);
    }
  };
  for (const [entity] of by) if (entity.kind === 'fund') entity.sponsor = null;
  for (const row of rows) if (counts(row)) lay(row, false);
  for (const row of rows) if (!hasError(row) && !counts(row)) lay(row, true);
  // Funds before positions: a position takes its fund's sponsor.
  for (const [entity, row] of by) {
    if (entity.kind === 'vehicle') vehicleNeeds(rows, entity, row);
    if (entity.kind === 'sponsor') sponsorNeeds(entity, row);
    if (entity.kind === 'fund') fundNeeds(plan, rows, entity, row);
    if (entity.kind === 'deal') entity.facts.dealType ??= CO_INVESTMENT;
  }
  for (const [entity, row] of by)
    if (entity.kind === 'investment') positionNeeds(plan, entity, row);
}

function pointTo(entity: Entity, field: string, party: Party | null): void {
  if (entity.kind === 'fund' && field === 'sponsor') entity.sponsor = party;
  if (entity.kind === 'deal' && (field === 'fund' || field === 'previousFund'))
    entity[field] = party;
  if (entity.kind !== 'investment') return;
  if (field === 'sponsor' || field === 'fund') entity[field] = party;
}

/** A field of the row when its kind has it, else the one that names the record. */
const fieldOr = (row: DraftRow, field: string, name: string): string =>
  bookField(row.kind, field) === undefined ? name : field;

/**
 * The type nobody gives: a program of fund commitments while no row shows the vehicle holding a
 * company itself. What a vehicle plans to commit is planned for funds.
 */
function vehicleNeeds(rows: readonly DraftRow[], vehicle: Party, row: DraftRow): void {
  if ((vehicle.facts.vehicleType ?? null) !== null) return;
  const plans = row.kind === 'commitment_plan';
  const program =
    (plans || row.subject?.kind === 'commitment') &&
    !rows.some(
      (other) =>
        !hasError(other) &&
        other.subject?.kind === 'investment' &&
        other.subject.vehicle === vehicle,
    );
  vehicle.facts.vehicleType = program ? 'vehicle_type.primary_program' : 'vehicle_type.co_invest';
  const as = program
    ? `a primary program, because what it ${plans ? 'plans' : 'holds'} is a commitment to a fund`
    : 'a co-investment vehicle';
  finding(
    row,
    'warning',
    'vehicle_type_assumed',
    `No type is given for the vehicle ${vehicle.name}: it is opened as ${as}. Change it in the vehicle's form if it is another.`,
    fieldOr(row, 'vehicleType', 'vehicle'),
  );
}

function sponsorNeeds(sponsor: Party, row: DraftRow): void {
  if ((sponsor.facts.tier ?? null) !== null) return;
  sponsor.facts.tier = 'sponsor_tier.new';
  if (row.kind === 'sponsor')
    finding(row, 'note', 'tier_assumed', 'No tier is given: the sponsor is opened as new.', 'tier');
}

function fundNeeds(plan: Plan, rows: readonly DraftRow[], fund: Party, row: DraftRow): void {
  if (fund.sponsor !== null) return;
  // An investment made through it knows its sponsor.
  for (const { subject, writes } of rows)
    if (
      subject?.kind === 'investment' &&
      writes.some((w) => w.what === 'fact' && w.points === fund)
    )
      fund.sponsor ??= subject.sponsor;
  if (fund.sponsor !== null) return;
  fund.sponsor = notStated(plan, row, fund.name);
}

/** The word itself, or a place in a series at the end: "Example Growth Partners III, L.P." */
const FUND_NAME = /\bfunds?\b|\s(?:[ivx]+|\d{1,2})(?:,? ?l\.?p\.?)?$/i;

function positionNeeds(plan: Plan, position: Position, row: DraftRow): void {
  position.sponsor ??= position.fund?.sponsor ?? null;
  position.sponsor ??= notStated(plan, row, holderName(position));
  if ((position.facts.dealType ?? null) !== null) return;
  const type = dealTypeIn(position.vehicle.facts.vehicleType ?? null);
  position.facts.dealType = type;
  const label = (code: string): string =>
    plan.input.record.lists.get('deal_type')?.find((t) => t.code === code)?.label ?? code;
  const { name } = position.company;
  const hint =
    position.fund === null && FUND_NAME.test(name)
      ? ` ${name} reads like the name of a fund: if this is a commitment to one, give ${label(FUND_COMMITMENT_DEAL_TYPE)} as its deal type.`
      : '';
  finding(
    row,
    'warning',
    'deal_type_assumed',
    `No deal type is given: ${label(type)} is used, from the type of the vehicle.${hint}`,
    'dealType',
  );
}

function notStated(plan: Plan, row: DraftRow, what: string): Party {
  const sponsor = plan.parties.sponsorNotStated();
  if (!sponsor.onRecord) {
    sponsor.facts.tier = 'sponsor_tier.new';
    row.opens.add(sponsor);
  }
  finding(
    row,
    'warning',
    'sponsor_not_stated',
    `Nobody names the sponsor of ${what}: it is kept under "${sponsor.name}" until someone does.`,
    fieldOr(row, 'sponsor', 'fund'),
  );
  return sponsor;
}

/* ---- What is said for the record ---- */

/** The rows read in the currency of the book because nobody names one. Any other says so on its own row. */
function currencyTaken(plan: Plan, rows: readonly DraftRow[]): BookFinding[] {
  const { currency } = plan.input;
  const silent = rows.filter(
    (row) =>
      BOOK_KIND_SPECS[row.kind].figures &&
      // A rate is one of the currency it names, and of no amount.
      row.kind !== 'exchange_rate' &&
      bookField(row.kind, 'currency') !== undefined &&
      (row.values.currency ?? null) === null &&
      (row.currency ?? currency) === currency &&
      !row.findings.some((f) => f.code === 'currency') &&
      // The companies of a fund are names alone, in no currency, until a row has an amount of one.
      (row.kind !== 'fund_holding' ||
        ['cost', 'value'].some((field) => (row.values[field] ?? null) !== null)),
  ).length;
  if (silent === 0) return [];
  return [
    {
      code: 'currency_taken',
      severity: 'note',
      message:
        rows.length === 1
          ? `No currency is given: ${currency} is used, the currency of the book.`
          : `No currency is given on ${plural(silent, 'row')}: ${currency} is used, the currency of the book.`,
      field: null,
      cell: null,
    },
  ];
}

/**
 * The records behind walls a row is about: whoever may not read one of them is never shown the
 * row. One that the file opens has no wall yet: the row keeps it once it is taken in (write.ts),
 * for a wall that is put up later.
 */
function gatherWalls(plan: Plan, row: DraftRow): void {
  const keep = (record: { id: string; onRecord: boolean }, what: Walled): void => {
    (record.onRecord ? row.about : row.aboutNew).set(record.id, what);
  };
  const sponsor = (party: Party | null): void => {
    if (party !== null) keep(party, 'sponsor');
  };
  const position = (at: Position | null): void => {
    if (at === null) return;
    keep(at, 'investment');
    sponsor(at.sponsor);
  };
  const about = (entity: Entity): void => {
    if (entity.kind === 'investment') position(entity);
    else if (entity.kind === 'commitment') {
      // A new pooled commitment gets the position that carries its value in the same step.
      position(entity.onRecord ? entity.position : plan.positions.positionFor(entity));
      sponsor(entity.fund.sponsor);
    } else if (entity.kind === 'security_class') position(entity.position);
    else if (entity.kind === 'sponsor') sponsor(entity);
    else if (entity.kind === 'company') plan.parties.behindWalls(entity).forEach(position);
    else if (entity.kind === 'base_case') position(entity.position);
    else if (entity.kind === 'fund' || entity.kind === 'contact') sponsor(entity.sponsor);
    else if (entity.kind === 'deal') {
      sponsor(entity.sponsor);
      keep(entity, 'opportunity');
    }
  };
  row.holders.forEach(about);
  if (row.subject !== null) about(row.subject);
  for (const party of row.named.values()) about(party);
  row.mentions.forEach(about);
  for (const write of row.writes) {
    if (write.what === 'fact') {
      about(write.entity);
      if (write.points !== undefined && write.points !== null) about(write.points);
    }
  }
  for (const link of row.links) {
    const found = link.recordId === null ? undefined : plan.parties.find(link.recordId);
    if (found !== undefined) about(found);
  }
}

/** Whether the reader may read a row, as far as it is known what it is about: a comparison may add to that. */
export function isReadable(plan: Plan, row: DraftRow): boolean {
  gatherWalls(plan, row);
  return readsRow(row, plan.input.sees);
}

/**
 * Who a new investment or commitment is held with is said by the row that opens it, also by one
 * with a problem: every other row about it stands behind the same walls.
 */
function shareWalls(rows: readonly DraftRow[]): void {
  const walls = new Map<Entity, DraftRow['about']>();
  for (const row of rows)
    for (const entity of row.opens)
      if (isHolder(entity))
        walls.set(entity, new Map([...(walls.get(entity) ?? []), ...row.about]));
  for (const row of rows)
    for (const entity of [...row.opens, ...row.needs])
      for (const [id, what] of walls.get(entity) ?? []) row.about.set(id, what);
}
