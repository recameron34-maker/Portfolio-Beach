import { readFileSync } from 'node:fs';
import type { Harness } from './harness.js';

/*
 * The growth stack of docs/08 section 15 (worked examples 8, 10, 13 and 14; golden fixtures 39 to
 * 43) written onto a made-up co-investment, as promotion writes records (slice S11): each record
 * from a staged row of a securities form file of its position, entered by one person and approved
 * by another, a correction superseding the Current version in one transaction. Until the synthetic
 * cases of slice S12 seed these records, the reads are proven from this, read straight from the
 * fixture files so the two cannot drift. Every company, class, holder, figure and note is made up.
 *
 * A walled follow-on on the same company records its own Series C and its own purchase, so the
 * reads can show that nothing is totalled across positions (D21).
 */

interface StatedVersion {
  effectiveFrom: string;
  [term: string]: string | number | boolean;
}
interface StatedClass {
  id: string;
  securityType: string;
  versions: StatedVersion[];
}
interface StatedEvent {
  key: string;
  eventDate: string;
  eventKind: string;
  classId: string;
  counterClassId?: string;
  shares?: string;
  counterShares?: string;
  newConversionPrice?: string;
}
interface StatedMovement {
  key: string;
  classId: string;
  movementDate: string;
  movementKind: string;
  heldVia: string;
  shares: string;
  cost: string;
}
interface GrowthRecord {
  asOf: string;
  classes: StatedClass[];
  tables: {
    asOfDate: string;
    isComplete: boolean;
    reservedUnissuedOptions: string;
    lines: { classId: string; outstanding: string }[];
  }[];
  events: StatedEvent[];
  movements: StatedMovement[];
}

interface Fixture {
  input: { records: Record<string, GrowthRecord>; cases: { name: string }[] };
  expected: { results: unknown[] };
}
const fixture = (name: string): Fixture =>
  JSON.parse(
    readFileSync(new URL(`../../../../packages/calc/fixtures/${name}`, import.meta.url), 'utf8'),
  ) as Fixture;

/** Example 14's answer (fixture 43, its first case) and example 13's (fixture 42, its first). */
export const EXAMPLE_14 = fixture('43_mark_and_tie_out.json').expected.results[0];
export const EXAMPLE_13 = fixture('42_payoff_curve.json').expected.results[0];
const GROWTH = fixture('43_mark_and_tie_out.json').input.records.growth!;
const SHARES = fixture('39_shares_on_a_date.json');
/**
 * Example 8's answer (fixture 39): the growth table rolled to the date of example 14. The two
 * events fixture 43 adds to the record, a new conversion price and a transfer between holders,
 * change no count (rule 15.5).
 */
export const EXAMPLE_8 =
  SHARES.expected.results[SHARES.input.cases.findIndex((c) => c.name.startsWith('example 8:'))];
/** The growth record's table as its fixture states it. */
export const GROWTH_TABLE = GROWTH.tables[0]!;
/** Who holds two classes of the table, as a table may say: common in four groups, A in two. */
export const HOLDER_GROUPS: Record<string, Record<string, string>> = {
  common: {
    heldBySponsor: '0',
    heldByManagement: '900000',
    heldByCoInvestors: '0',
    heldByOthers: '90000',
  },
  'series-a': { heldBySponsor: '500000', heldByOthers: '200000' },
};

/** The date the growth stack is read on, and the mark and the quarter of example 14. */
export const GROWTH_DATE = GROWTH.asOf;
export const EXAMPLE_14_MARK = '3300000.00';
export const EXAMPLE_14_QUARTER = { ev: '52000000.00', netDebt: '7000000.00' };
/**
 * An earlier Locked mark of the position, before it held anything: the only quarter on record for
 * its period end is the entry snapshot, which is never read as a reported value.
 */
export const EARLY_MARK = { periodEnd: '2025-03-31', fairValue: '1000000.00' };
/** A period end after the Locked marks whose mark and quarter are drafts: never read. */
export const DRAFT_PERIOD = '2026-12-31';
/** Common bought from a founder after example 14's period end, at 15.00 a share. */
export const LATER_PURCHASE = { movementDate: '2026-11-16', shares: '20000', cost: '300000.00' };
/**
 * Options at 40.00 forfeited after every other date the reads are proven on, by a notice that
 * gives no pool after it: from that date the pool is not known, while every count stands.
 */
export const LATE_FORFEITURE = { eventDate: '2027-01-29', shares: '-25000' };
/**
 * Our share of a vehicle, recorded while every movement of the position is held directly: no figure
 * reads it, and the holdings read carries it with its source from its date on.
 */
export const VEHICLE_SHARE = { asOfDate: '2026-06-30', shareOfVehicle: '0.25' };

const id = (n: number): string => `5ec09000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/**
 * A third co-investment, of a second made-up company, with the smallest stack: common alone in a
 * complete table, a tenth of it bought, and a preferred class whose terms take effect between two
 * of its marks (none of it issued). Its Locked marks and approved quarters show which quarter rule
 * 15.9 reads a mark against: a period end within the quarter-end tolerance of docs/08 section 5
 * (seven days in config/definitions.json) reports for its calendar quarter end, so each pair is
 * one quarter but the last two.
 */
export const SMALL_STACK = {
  companyId: id(0x800),
  companyName: 'Synthetic Quarter Shift Co',
  positionId: id(0x801),
  positionNumber: 'INV-0965',
  commonId: id(0x810),
  preferredId: id(0x811),
  tableId: id(0x820),
  purchaseKey: id(0x830),
  /** 1,000,000 common outstanding, of which we bought 100,000 at 10.00 a share. */
  table: { asOfDate: '2026-01-15', common: '1000000' },
  purchase: { movementDate: '2026-01-15', shares: '100000', cost: '1000000.00' },
  /** The preferred class's first terms take effect after the mark dated three days early. */
  preferredFrom: '2026-08-01',
  /** The quarter end's mark, and its quarter reported three days early. */
  early: {
    mark: { periodEnd: '2026-03-31', fairValue: '500000.00' },
    quarter: { periodEnd: '2026-03-28', ev: '21000000.00', netDebt: '4000000.00' },
  },
  /** A mark dated three days early, and its quarter on the quarter end. */
  markEarly: {
    mark: { periodEnd: '2026-06-27', fairValue: '600000.00' },
    quarter: { periodEnd: '2026-06-30', ev: '23000000.00', netDebt: '3500000.00' },
  },
  /** A quarter ten days early: past the tolerance, it reports for no quarter end. */
  tooEarly: {
    mark: { periodEnd: '2026-09-30', fairValue: '700000.00' },
    quarter: { periodEnd: '2026-09-20', ev: '25000000.00', netDebt: '3000000.00' },
  },
  /** The entry snapshot, three days before a mark that came before the purchase: never a reported value. */
  entry: {
    mark: { periodEnd: '2025-12-31', fairValue: '400000.00' },
    quarter: { periodEnd: '2025-12-28', ev: '20000000.00', netDebt: '4500000.00' },
  },
} as const;

/** The fixture's class ids, in their own order: the record's ids sort the same way. */
const CLASS_NAMES = [...GROWTH.classes.map((c) => c.id)].sort();
const SHORT_NAMES: Record<string, string> = {
  common: 'Common',
  'options-2': 'Options at 2.00',
  'options-40': 'Options at 40.00',
  seed: 'Seed Preferred',
  'series-a': 'Series A Preferred',
  'series-b': 'Series B Preferred',
  'series-c': 'Series C Preferred',
};

export const SECURITIES_KIT = {
  companyId: id(0x100),
  companyName: 'Synthetic Growth Lattice Co',
  positionId: id(0x101),
  positionNumber: 'INV-0963',
  walledId: id(0x102),
  walledNumber: 'INV-0964',
  /** The record id of each fixture class, by its fixture id. */
  classIds: Object.fromEntries(CLASS_NAMES.map((name, n) => [name, id(n + 1)])) as Record<
    string,
    string
  >,
  /** The walled follow-on's own Series C class. */
  walledClassId: id(0x110),
  /** Common's first version, superseded by a correction, and the correction. */
  commonV1: id(0x120),
  commonV2: id(0x121),
  seriesCRight: id(0x122),
  /** The growth record's capitalization table, and the late forfeiture's record key. */
  tableId: id(0x500),
  forfeitureKey: id(0x602),
  /** The later purchase of common, and the vehicle share's record. */
  laterPurchaseKey: id(0x601),
  vehicleShareId: id(0x700),
  /** The record key of each fixture event and movement, by its fixture key. */
  keys: Object.fromEntries(
    [...GROWTH.events.map((e) => e.key), ...GROWTH.movements.map((m) => m.key)].map((key, n) => [
      key,
      id(0x200 + n),
    ]),
  ) as Record<string, string>,
} as const;

/** Where every kit record says it was read: no document. */
export const SOURCE_NOTE = 'Synthetic terms written for a read test; no document.';
const snake = (key: string): string => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const literal = (value: string | number | boolean | null): string =>
  value === null
    ? 'null'
    : typeof value === 'string'
      ? `'${value.replace(/'/g, "''")}'`
      : String(value);

/** The record ids of the growth stack mapped back to the fixture's names, for comparing answers. */
export function namesOfRecords(): Map<string, string> {
  const names = new Map<string, string>();
  for (const [name, recordId] of Object.entries(SECURITIES_KIT.classIds)) names.set(recordId, name);
  for (const [key, recordId] of Object.entries(SECURITIES_KIT.keys)) names.set(recordId, key);
  return names;
}

/** An answer with every record id replaced by the fixture's name for it. */
export function withFixtureNames(answer: unknown, names = namesOfRecords()): unknown {
  if (typeof answer === 'string') return names.get(answer) ?? answer;
  if (Array.isArray(answer)) return answer.map((item) => withFixtureNames(item, names));
  if (answer !== null && typeof answer === 'object') {
    return Object.fromEntries(
      Object.entries(answer).map(([key, value]) => [key, withFixtureNames(value, names)]),
    );
  }
  return answer;
}

/**
 * Writes the growth stack onto a new co-investment, and the walled follow-on, as the owner
 * connection: the company, the two positions, a securities form file and its staged rows for each,
 * the records, two Locked marks and the approved quarter of example 14.
 */
export async function writeGrowthStack(h: Harness): Promise<void> {
  const k = SECURITIES_KIT;
  const like = h.dataset.investments.find((i) => i.dealType === 'deal_type.co_invest_equity');
  if (like === undefined) throw new Error('no co-investment in the dataset');
  const user = (externalId: string): string => {
    const found = h.dataset.users.find((u) => u.externalId === externalId);
    if (found === undefined) throw new Error(`no user ${externalId}`);
    return found.id;
  };
  const enteredBy = user('deal.one');
  const approvedBy = user('ops.one');
  const corrector = user('ops.two');
  const wallMember = user('deal.three');
  const wallApprover = user('head.one');

  await h.runtime.db.query(
    'insert into core.portfolio_company (id, name, canonical_name) values ($1, $2, $3)',
    [k.companyId, k.companyName, k.companyName.toLowerCase()],
  );
  for (const [positionId, number] of [
    [k.positionId, k.positionNumber],
    [k.walledId, k.walledNumber],
  ] as const) {
    await h.runtime.db.query(
      `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date, currency)
       values ($1, $2, $3, $4, $5, $6, 'deal_type.co_invest_equity', '2026-02-15', 'USD')`,
      [positionId, number, like.vehicleId, k.companyId, like.sponsorFundId, like.sponsorId],
    );
  }
  // The follow-on sits behind the wall the dataset already walls a position with.
  const [walled] = await h.runtime.db.query<{ wall_id: string }>(
    "select wall_id from core.walled_record where entity = 'investment' order by wall_id limit 1",
  );
  if (walled === undefined) throw new Error('no wall in the dataset');
  await h.runtime.db.query(
    "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)",
    [walled.wall_id, k.walledId],
  );

  // One securities form file per position, one staged row per record.
  let rowNo = 0;
  const rows: string[] = [];
  const stagedRow = (file: string, positionId: string, number: string, target: string): string => {
    rowNo += 1;
    const rowId = id(0x1000 + rowNo);
    const payload = JSON.stringify({
      link: { status: 'matched', investmentId: positionId, investmentNumber: number },
    });
    rows.push(
      `('${rowId}', '${file}', ${rowNo}, 'securities read test ${rowNo}', '${target}', '${payload}', 'promoted', '${approvedBy}', now(), now())`,
    );
    return rowId;
  };
  const openFile = id(0x300);
  const walledFile = id(0x301);
  const company = k.companyId;
  const P = k.positionId;

  const classRows: string[] = [];
  const versionInserts: string[] = [];
  for (const cls of GROWTH.classes) {
    const classId = k.classIds[cls.id]!;
    const versions = cls.versions;
    versions.forEach((version, n) => {
      const rowId = stagedRow(openFile, P, k.positionNumber, 'security_class_version');
      if (n === 0) {
        classRows.push(
          `('${classId}', '${P}', '${company}', '${SHORT_NAMES[cls.id]}', '${cls.securityType}', '${rowId}')`,
        );
      }
      const terms = Object.entries(version).map(([term, value]) => [
        snake(term),
        term === 'underlyingClassId' ? literal(k.classIds[String(value)]!) : literal(value),
      ]);
      const versionId = cls.id === 'common' ? k.commonV1 : id(0x400 + versionInserts.length);
      versionInserts.push(
        `insert into mon.security_class_version (id, class_id, version, investment_id, portfolio_company_id, name_in_documents, ${terms.map(([c]) => c).join(', ')}, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
         values ('${versionId}', '${classId}', 1, '${P}', '${company}', '${SHORT_NAMES[cls.id]} (synthetic)', ${terms.map(([, v]) => v).join(', ')}, '${SOURCE_NOTE}', '${rowId}', '${enteredBy}', '{}', '${approvedBy}', now());`,
      );
    });
  }
  const rightRow = stagedRow(openFile, P, k.positionNumber, 'security_right');
  const correctionRow = stagedRow(openFile, P, k.positionNumber, 'security_class_version');
  const table = GROWTH_TABLE;
  const tableId = k.tableId;
  const groups = (classId: string): string =>
    ['heldBySponsor', 'heldByManagement', 'heldByCoInvestors', 'heldByOthers']
      .map((group) => HOLDER_GROUPS[classId]?.[group] ?? 'null')
      .join(', ');
  const tableRow = stagedRow(openFile, P, k.positionNumber, 'capital_table');
  const eventInserts = GROWTH.events.map((e) => {
    const key = k.keys[e.key]!;
    const rowId = stagedRow(openFile, P, k.positionNumber, 'capital_event');
    return `insert into mon.capital_event (id, record_key, version, investment_id, portfolio_company_id, event_date, event_kind, security_class_id, counter_class_id, shares, counter_shares, new_conversion_price, source_note, intake_row_id, entered_by, approved_by, approved_at)
      values ('${key}', '${key}', 1, '${P}', '${company}', '${e.eventDate}', '${e.eventKind}', '${k.classIds[e.classId]!}', ${e.counterClassId === undefined ? 'null' : `'${k.classIds[e.counterClassId]!}'`}, ${e.shares ?? 'null'}, ${e.counterShares ?? 'null'}, ${e.newConversionPrice ?? 'null'}, '${SOURCE_NOTE}', '${rowId}', '${enteredBy}', '${approvedBy}', now());`;
  });
  const movementInserts = GROWTH.movements.map((m) => {
    const key = k.keys[m.key]!;
    const rowId = stagedRow(openFile, P, k.positionNumber, 'holding_movement');
    return `insert into mon.holding_movement (id, record_key, version, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${key}', '${key}', 1, '${P}', '${company}', '${k.classIds[m.classId]!}', '${m.movementDate}', '${m.movementKind}', '${m.heldVia}', ${m.shares}, ${m.cost}, '${SOURCE_NOTE}', '${rowId}', '${enteredBy}', '{}', '${approvedBy}', now());`;
  });
  const forfeitureRow = stagedRow(openFile, P, k.positionNumber, 'capital_event');
  eventInserts.push(
    `insert into mon.capital_event (id, record_key, version, investment_id, portfolio_company_id, event_date, event_kind, security_class_id, shares, source_note, intake_row_id, entered_by, approved_by, approved_at)
      values ('${k.forfeitureKey}', '${k.forfeitureKey}', 1, '${P}', '${company}', '${LATE_FORFEITURE.eventDate}', 'capital_event_kind.option_forfeiture', '${k.classIds['options-40']!}', ${LATE_FORFEITURE.shares}, '${SOURCE_NOTE}', '${forfeitureRow}', '${enteredBy}', '${approvedBy}', now());`,
  );
  // A later purchase of common, from a founder after the mark of example 14: the holding grows and
  // the mark does not, for the mark covers what was held at its period end.
  const laterRow = stagedRow(openFile, P, k.positionNumber, 'holding_movement');
  const later = k.laterPurchaseKey;
  const vehicleRow = stagedRow(openFile, P, k.positionNumber, 'vehicle_interest');
  movementInserts.push(
    `insert into mon.holding_movement (id, record_key, version, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${later}', '${later}', 1, '${P}', '${company}', '${k.classIds.common!}', '${LATER_PURCHASE.movementDate}', 'movement_kind.purchase', 'held_via.direct', ${LATER_PURCHASE.shares}, ${LATER_PURCHASE.cost}, '${SOURCE_NOTE}', '${laterRow}', '${enteredBy}', '{}', '${approvedBy}', now());`,
  );
  // The walled follow-on: its own Series C, bought on the same day as the open position's.
  const walledClassRow = stagedRow(
    walledFile,
    k.walledId,
    k.walledNumber,
    'security_class_version',
  );
  const walledMovementRow = stagedRow(walledFile, k.walledId, k.walledNumber, 'holding_movement');
  const walledMovement = id(0x600);
  const seriesC = GROWTH.classes.find((c) => c.id === 'series-c')!.versions[0]!;
  const walledTerms = Object.entries(seriesC).filter(([term]) => term !== 'underlyingClassId');

  await h.runtime.db.exec(`
    insert into stg.intake_file (id, source, file_name, content_hash, received_by, received_at, row_count, status) values
      ('${openFile}', 'securities_form', 'Securities form entry 2026-02-20', 'securities-read-test-0001', '${enteredBy}', '2026-02-20T09:00:00Z', ${rowNo - 2}, 'validated'),
      ('${walledFile}', 'securities_form', 'Securities form entry 2026-02-21', 'securities-read-test-0002', '${wallMember}', '2026-02-21T09:00:00Z', 2, 'validated');
    insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload, status, reviewer_id, decided_at, promoted_at) values
      ${rows.join(',\n      ')};
    begin;
    insert into mon.security_class (id, investment_id, portfolio_company_id, short_name, security_type, intake_row_id) values
      ${classRows.join(',\n      ')},
      ('${k.walledClassId}', '${k.walledId}', '${company}', 'Series C Preferred', 'security_type.preferred', '${walledClassRow}');
    ${versionInserts.join('\n    ')}
    insert into mon.security_class_version (id, class_id, version, investment_id, portfolio_company_id, name_in_documents, ${walledTerms.map(([t]) => snake(t)).join(', ')}, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${id(0x480)}', '${k.walledClassId}', 1, '${k.walledId}', '${company}', 'Series C Preferred (synthetic)', ${walledTerms.map(([, v]) => literal(v)).join(', ')}, '${SOURCE_NOTE}', '${walledClassRow}', '${wallMember}', '{}', '${wallApprover}', now());
    commit;
    begin;
    insert into mon.security_right (id, record_key, version, investment_id, portfolio_company_id, security_class_id, right_type, summary, affects_waterfall, source_page, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${k.seriesCRight}', '${k.seriesCRight}', 1, '${P}', '${company}', '${k.classIds['series-c']!}', 'right_type.information', 'Receives the quarterly accounts within 45 days of each quarter end.', false, 4, '${SOURCE_NOTE}', '${rightRow}', '${enteredBy}', '{}', '${approvedBy}', now());
    commit;
    begin;
    update mon.security_class_version set state = 'Superseded' where id = '${k.commonV1}';
    insert into mon.security_class_version (id, class_id, version, revision_reason, investment_id, portfolio_company_id, name_in_documents, effective_from, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${k.commonV2}', '${k.classIds.common!}', 2, 'The name in the documents was read from the wrong page.', '${P}', '${company}', 'Common Stock (synthetic)', '${GROWTH.classes.find((c) => c.id === 'common')!.versions[0]!.effectiveFrom}', '${SOURCE_NOTE}', '${correctionRow}', '${enteredBy}', '{${corrector}}', '${approvedBy}', now());
    commit;
    begin;
    insert into mon.capital_table (id, record_key, version, investment_id, portfolio_company_id, as_of_date, is_complete, reserved_unissued_options, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${tableId}', '${tableId}', 1, '${P}', '${company}', '${table.asOfDate}', ${table.isComplete}, ${table.reservedUnissuedOptions}, '${SOURCE_NOTE}', '${tableRow}', '${enteredBy}', '{}', '${approvedBy}', now());
    insert into mon.capital_table_line (id, capital_table_id, investment_id, portfolio_company_id, security_class_id, outstanding, held_by_sponsor, held_by_management, held_by_co_investors, held_by_others) values
      ${table.lines.map((line, n) => `('${id(0x510 + n)}', '${tableId}', '${P}', '${company}', '${k.classIds[line.classId]!}', ${line.outstanding}, ${groups(line.classId)})`).join(',\n      ')};
    ${eventInserts.join('\n    ')}
    ${movementInserts.join('\n    ')}
    insert into mon.holding_movement (id, record_key, version, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${walledMovement}', '${walledMovement}', 1, '${k.walledId}', '${company}', '${k.walledClassId}', '2026-02-15', 'movement_kind.purchase', 'held_via.direct', 10000, 250000.00, '${SOURCE_NOTE}', '${walledMovementRow}', '${wallMember}', '{}', '${wallApprover}', now());
    insert into mon.vehicle_interest (id, record_key, version, investment_id, portfolio_company_id, as_of_date, share_of_vehicle, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${k.vehicleShareId}', '${k.vehicleShareId}', 1, '${P}', '${company}', '${VEHICLE_SHARE.asOfDate}', ${VEHICLE_SHARE.shareOfVehicle}, '${SOURCE_NOTE}', '${vehicleRow}', '${enteredBy}', '{}', '${approvedBy}', now());
    commit;
  `);

  // Two Locked marks of the open position, and the approved quarter of the later one.
  for (const mark of [{ periodEnd: GROWTH.asOf, fairValue: EXAMPLE_14_MARK }, EARLY_MARK]) {
    await h.runtime.db.query(
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state, lock_hash, prepared_by, deal_team_approved_by, approved_by, approved_at)
       values ($1, $2, 1, 'valuation_method.sponsor_mark', $3, 'Locked', 'crafted-for-a-test', $4, $5, $6, now())`,
      [P, mark.periodEnd, mark.fairValue, user('ops.two'), user('deal.two'), wallApprover],
    );
  }
  await h.runtime.db.query(
    `insert into mon.quarterly_performance (investment_id, period_end, ev, net_debt, status, approved_by, approved_at)
     values ($1, $2, $3, $4, 'record_status.approved', $5, now())`,
    [P, GROWTH.asOf, EXAMPLE_14_QUARTER.ev, EXAMPLE_14_QUARTER.netDebt, wallApprover],
  );
  // What the reads must pass over: a draft mark with a draft quarter after the Locked marks, and
  // the entry snapshot, approved, at the early mark's period end (docs/08 section 4).
  await h.runtime.db.query(
    `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state, prepared_by)
     values ($1, $2, 1, 'valuation_method.sponsor_mark', $3, 'Draft', $4)`,
    [P, DRAFT_PERIOD, '9900000.00', user('ops.two')],
  );
  await h.runtime.db.query(
    `insert into mon.quarterly_performance (investment_id, period_end, ev, net_debt, status)
     values ($1, $2, '61000000.00', '6000000.00', 'record_status.draft')`,
    [P, DRAFT_PERIOD],
  );
  await h.runtime.db.query(
    `insert into mon.quarterly_performance (investment_id, period_end, ev, net_debt, is_entry_snapshot, status, approved_by, approved_at)
     values ($1, $2, '40000000.00', '8000000.00', true, 'record_status.approved', $3, now())`,
    [P, EARLY_MARK.periodEnd, wallApprover],
  );
}

/**
 * Writes the third co-investment of SMALL_STACK as the owner: its securities form file and staged
 * rows, its two classes, its table and its purchase, then its Locked marks and its quarters.
 */
export async function writeSmallStack(h: Harness): Promise<void> {
  const q = SMALL_STACK;
  const like = h.dataset.investments.find((i) => i.dealType === 'deal_type.co_invest_equity');
  if (like === undefined) throw new Error('no co-investment in the dataset');
  const user = (externalId: string): string => {
    const found = h.dataset.users.find((u) => u.externalId === externalId);
    if (found === undefined) throw new Error(`no user ${externalId}`);
    return found.id;
  };
  const enteredBy = user('deal.one');
  const approvedBy = user('ops.one');
  await h.runtime.db.query(
    'insert into core.portfolio_company (id, name, canonical_name) values ($1, $2, $3)',
    [q.companyId, q.companyName, q.companyName.toLowerCase()],
  );
  await h.runtime.db.query(
    `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date, currency)
     values ($1, $2, $3, $4, $5, $6, 'deal_type.co_invest_equity', '2025-12-28', 'USD')`,
    [
      q.positionId,
      q.positionNumber,
      like.vehicleId,
      q.companyId,
      like.sponsorFundId,
      like.sponsorId,
    ],
  );
  const file = id(0x840);
  const row = (n: number): string => id(0x840 + n);
  const payload = JSON.stringify({
    link: { status: 'matched', investmentId: q.positionId, investmentNumber: q.positionNumber },
  });
  const targets = [
    'security_class_version',
    'security_class_version',
    'capital_table',
    'holding_movement',
  ];
  // The preferred terms are Series C's of the growth record, over this company's common.
  const preferred = Object.entries(
    GROWTH.classes.find((c) => c.id === 'series-c')!.versions[0]!,
  ).map(([term, value]): [string, string] => [
    snake(term),
    term === 'underlyingClassId'
      ? literal(q.commonId)
      : term === 'effectiveFrom'
        ? literal(q.preferredFrom)
        : literal(value),
  ]);
  const P = q.positionId;
  const C = q.companyId;
  await h.runtime.db.exec(`
    insert into stg.intake_file (id, source, file_name, content_hash, received_by, received_at, row_count, status) values
      ('${file}', 'securities_form', 'Securities form entry 2026-01-20', 'securities-read-test-0003', '${enteredBy}', '2026-01-20T09:00:00Z', ${targets.length}, 'validated');
    insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload, status, reviewer_id, decided_at, promoted_at) values
      ${targets.map((target, n) => `('${row(n + 1)}', '${file}', ${n + 1}, 'small stack ${n + 1}', '${target}', '${payload}', 'promoted', '${approvedBy}', now(), now())`).join(',\n      ')};
    begin;
    insert into mon.security_class (id, investment_id, portfolio_company_id, short_name, security_type, intake_row_id) values
      ('${q.commonId}', '${P}', '${C}', 'Common', 'security_type.common', '${row(1)}'),
      ('${q.preferredId}', '${P}', '${C}', 'Series A Preferred', 'security_type.preferred', '${row(2)}');
    insert into mon.security_class_version (id, class_id, version, investment_id, portfolio_company_id, name_in_documents, effective_from, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${id(0x812)}', '${q.commonId}', 1, '${P}', '${C}', 'Common (synthetic)', '2020-01-31', '${SOURCE_NOTE}', '${row(1)}', '${enteredBy}', '{}', '${approvedBy}', now());
    insert into mon.security_class_version (id, class_id, version, investment_id, portfolio_company_id, name_in_documents, ${preferred.map(([c]) => c).join(', ')}, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${id(0x813)}', '${q.preferredId}', 1, '${P}', '${C}', 'Series A Preferred (synthetic)', ${preferred.map(([, v]) => v).join(', ')}, '${SOURCE_NOTE}', '${row(2)}', '${enteredBy}', '{}', '${approvedBy}', now());
    commit;
    begin;
    insert into mon.capital_table (id, record_key, version, investment_id, portfolio_company_id, as_of_date, is_complete, reserved_unissued_options, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${q.tableId}', '${q.tableId}', 1, '${P}', '${C}', '${q.table.asOfDate}', true, 0, '${SOURCE_NOTE}', '${row(3)}', '${enteredBy}', '{}', '${approvedBy}', now());
    insert into mon.capital_table_line (id, capital_table_id, investment_id, portfolio_company_id, security_class_id, outstanding) values
      ('${id(0x821)}', '${q.tableId}', '${P}', '${C}', '${q.commonId}', ${q.table.common});
    insert into mon.holding_movement (id, record_key, version, investment_id, portfolio_company_id, security_class_id, movement_date, movement_kind, held_via, shares, cost, source_note, intake_row_id, entered_by, changed_by, approved_by, approved_at)
      values ('${q.purchaseKey}', '${q.purchaseKey}', 1, '${P}', '${C}', '${q.commonId}', '${q.purchase.movementDate}', 'movement_kind.purchase', 'held_via.direct', ${q.purchase.shares}, ${q.purchase.cost}, '${SOURCE_NOTE}', '${row(4)}', '${enteredBy}', '{}', '${approvedBy}', now());
    commit;
  `);
  for (const pair of [q.early, q.markEarly, q.tooEarly, q.entry]) {
    await h.runtime.db.query(
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state, lock_hash, prepared_by, deal_team_approved_by, approved_by, approved_at)
       values ($1, $2, 1, 'valuation_method.sponsor_mark', $3, 'Locked', 'crafted-for-a-test', $4, $5, $6, now())`,
      [
        P,
        pair.mark.periodEnd,
        pair.mark.fairValue,
        user('ops.two'),
        user('deal.two'),
        user('head.one'),
      ],
    );
    await h.runtime.db.query(
      `insert into mon.quarterly_performance (investment_id, period_end, ev, net_debt, is_entry_snapshot, status, approved_by, approved_at)
       values ($1, $2, $3, $4, $5, 'record_status.approved', $6, now())`,
      [
        P,
        pair.quarter.periodEnd,
        pair.quarter.ev,
        pair.quarter.netDebt,
        pair === q.entry,
        user('head.one'),
      ],
    );
  }
}
