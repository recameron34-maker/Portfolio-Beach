import type {
  BookChange,
  BookEffect,
  BookFinding,
  BookKind,
  BookLink,
  BookValues,
  RelationKind,
  UnderwritingCaseBody,
  UnderwritingCaseState,
} from '@pb/contracts';
import { bookField, normalizeName } from '@pb/validation';
import type { UnsaidCurrency } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import type { DealEnd } from '../deals/ended.js';

/*
 * The book as the staging works on it (decision 0041): what is on record, with what the rows of a
 * file add laid over it. A record a row would open has its id from the start, so the next row
 * finds it and points at it as if it were there; nothing is written until a person approves.
 */

export type Text = string | null;
export const PARTY_KINDS = ['vehicle', 'sponsor', 'fund', 'company', 'client'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

/** The kinds that say a figure of a position. Its form may name another position for it. */
export const POSITION_FIGURES: ReadonlySet<BookKind> = new Set([
  'cash_flow',
  'mark',
  'statement',
  'quarter',
  'notice',
  'security',
  'security_right',
]);
/** Every kind whose rows are about a figure, and not about what the figure is of. */
export const FIGURE_KINDS: ReadonlySet<BookKind> = new Set([
  ...POSITION_FIGURES,
  'base_case_year',
  'commitment_plan',
  'exchange_rate',
]);
/** The fields that say where a figure belongs. */
export const NAMING = ['investmentNumber', 'company', 'fund', 'vehicle', 'client'] as const;

/** The sponsor a position or a fund is kept under when nobody has said who manages it: a gap, not a name. */
export const NOT_STATED = 'Not stated';
export const isNotStated = (name: string): boolean =>
  normalizeName(name) === normalizeName(NOT_STATED);
export const namedSponsor = (name: Text): Text =>
  name !== null && isNotStated(name) ? null : name;

/** Facts by the field keys of the kind that holds them (packages/validation/src/book/kinds.ts). */
export type Facts = Record<string, Text>;

/** What a row said of a fact, kept so that a later row that says otherwise can be held against it. */
export interface Said {
  value: Text;
  row: DraftRow;
}

interface Kept {
  readonly id: string;
  /** False for one a row of this file would open. */
  readonly onRecord: boolean;
  /** What is on record; for a new one, what the rows have said of it. */
  facts: Facts;
  /** The row that spoke of each fact first, by field. */
  readonly said: Map<string, Said>;
}

export interface Party extends Kept {
  readonly kind: PartyKind;
  name: string;
  /** A fund's sponsor. Null only while a fund being opened has none named. */
  sponsor: Party | null;
  /** A company that only stands for a fund in a fund position (docs/03): never offered, never matched as a company. */
  readonly standsForFund: boolean;
}

/** An investment of one of our vehicles. */
export interface Position extends Kept {
  readonly kind: 'investment';
  /** Null while a new one has no number of its own: one is given when it is opened. */
  number: Text;
  vehicle: Party;
  company: Party;
  fund: Party | null;
  sponsor: Party | null;
  /** The pooled commitment this position carries the value of (core.commitment.position_id). */
  commitment: Commitment | null;
}

/** What a vehicle, or one client through it, committed to a fund. */
export interface Commitment extends Kept {
  readonly kind: 'commitment';
  readonly vehicle: Party;
  readonly fund: Party;
  readonly client: Party | null;
  /** Null for a client's own commitment, and until a pooled one is given its position. */
  position: Position | null;
}

export interface ClientCommitment extends Kept {
  readonly kind: 'client_commitment';
  readonly client: Party;
  readonly vehicle: Party;
}

export interface FundHolding extends Kept {
  readonly kind: 'fund_holding';
  readonly fund: Party;
  readonly company: Party;
  /** What the whole fund has in the company, by date: the figures in force. */
  readonly dated: readonly HeldOnRecord[];
}

/**
 * What the sponsor planned for an investment, as of the day it was made (mon.underwriting_case):
 * its terms as facts, and each figure of its plan as one too, by date (plan-base-cases.ts).
 */
export interface BaseCase extends Kept {
  readonly kind: 'base_case';
  readonly position: Position;
  readonly caseDate: string;
  /** Where it stands in docs/18 section 13; null for one that is not on record. */
  readonly state: UnderwritingCaseState | null;
  /** Its number among the versions of the position; 0 for one that is not on record. */
  readonly version: number;
  /** The dates of its plan on record, each with the id of its row. */
  readonly years: ReadonlyMap<string, string>;
  /** Where its figures come from, as its record says it (SEC-9.4). */
  readonly source: CaseSource;
  /** As it was read: whoever changes it changes that version of it. */
  readonly rowVersion: number;
}
/** Where the facts of a case keep one figure of its plan: "2026-12-31 netDebt". */
export const planKey = (date: string, field: string): string => `${date} ${field}`;
export interface CaseSource {
  documentId: Text;
  page: number | null;
  locator: Text;
  note: Text;
}

export interface Contact extends Kept {
  readonly kind: 'contact';
  readonly sponsor: Party;
  /** What the person is reached under beside the main address, since two entries of them were joined. */
  readonly otherEmails: readonly string[];
}

export interface Deal extends Kept {
  readonly kind: 'deal';
  sponsor: Party;
  fund: Party | null;
  /** On a deal that is a fund: the fund of the same manager before it. */
  previousFund: Party | null;
  /** How it ended on its page. Null while it goes on, and for one brought in with its answer. */
  readonly ended: DealEnd | null;
}

/** A name on the register of those we may not invest in unasked (core.restricted_name). */
export interface RestrictedName extends Kept {
  readonly kind: 'restricted_name';
}

/** What investor relations keeps of a client: a person, a talk, a request, a term, an answer (D40). */
export interface ClientRecord extends Kept {
  readonly kind: 'client_record';
  readonly of: RelationKind;
  /** Null for an answer, which is the firm's to every client. */
  readonly client: Party | null;
}

/** A class of shares or notes of a company, as one investment in it knows it (docs/03). */
export interface SecurityClass extends Kept {
  readonly kind: 'security_class';
  readonly position: Position;
  /** What it is called on record; for a new one, as the first row that names it does. */
  readonly name: string;
}

/** Where money flows, a statement or a value belongs. */
export type Holder = Position | Commitment;
export type Entity =
  | Party
  | Position
  | Commitment
  | ClientCommitment
  | FundHolding
  | BaseCase
  | Contact
  | Deal
  | RestrictedName
  | ClientRecord
  | SecurityClass;

/* ---- What a row would write ---- */

/** One fact of a record: the value it has and the value it would have. */
export interface FactWrite {
  what: 'fact';
  entity: Entity;
  field: string;
  before: Text;
  after: Text;
  /** The record a name field now points at. */
  points?: Party | null;
}

export interface AliasWrite {
  what: 'alias';
  party: Party;
  name: string;
}

export interface FlowWrite {
  what: 'flow';
  holder: Holder;
  date: string;
  type: string;
  /** Signed as mon.cash_flow keeps it: money out is negative. A flow corrected to zero is taken out. */
  amount: string;
  /** The flow on record it corrects, from its own form. */
  corrects: FlowOnRecord | null;
  /** Where that flow stands on record, when it moves to another investment or fund. */
  movedFrom: Holder | null;
}

export type StatementKind = 'schedule' | 'capital_account';
export interface StatementWrite {
  what: 'statement';
  holder: Holder;
  kind: StatementKind;
  asOf: string;
  /** What the row gives and nothing else, by field key, its note and the start of its period among them. */
  figures: Facts;
  /** The approved statement it restates. */
  replaces: StatementOnRecord | null;
}

/** What a fund has in one of its companies at a date. */
export interface FundHeldWrite {
  what: 'fund_held';
  holding: FundHolding;
  asOf: string;
  /** What the row gives and nothing else, by field key. */
  figures: Facts;
  /** The figures of that date they restate. */
  replaces: HeldOnRecord | null;
}

/** What a vehicle plans to commit in a vintage year. */
export interface PlanWrite {
  what: 'plan';
  vehicle: Party;
  year: string;
  figures: Facts;
  /** The plan of that year it takes the place of. */
  replaces: PlanOnRecord | null;
}

/** What one unit of a currency was worth in US dollars on a day (docs/08 section 19). */
export interface RateWrite {
  what: 'rate';
  currency: string;
  date: string;
  /** The rate, and what was said beside it. */
  figures: Facts;
  /** The rate of that day it takes the place of. Its currency is what a rate is of, never what it is in. */
  replaces: Omit<RateOnRecord, 'currency'> | null;
}

/** A base case with its whole plan, as every row about it leaves it: written once, by one of them. */
export interface CaseWrite {
  what: 'case';
  kase: BaseCase;
  /** All of it but its source, which is the file or the form it comes with. */
  body: UnderwritingCaseBody;
}

export interface ValueWrite {
  what: 'value';
  holder: Holder;
  asOf: string;
  value: string;
  /** Null when the row names none: the value is then what the sponsor says it is. */
  method: Text;
  note: Text;
  /** The locked value it takes the place of. */
  replaces: ValueOnRecord | null;
}

export interface QuarterWrite {
  what: 'quarter';
  position: Position;
  /** The last day of the quarter. */
  periodEnd: string;
  /** What the record does not hold yet, by field key, the commentary among them. */
  figures: Facts;
  /** What its figures are in from here on, when its own form puts that right; null while it stays. */
  currency: Text;
  existing: QuarterOnRecord | null;
  /** Whether it is the quarter the investment is measured from, from here on. */
  atEntry: boolean;
  /** It puts right what that quarter held: an approver does that, with a reason. */
  putsRight: boolean;
}

export interface NoticeWrite {
  what: 'notice';
  holder: Holder;
  noticeType: string;
  issueDate: string;
  dueDate: string;
  /** Without a sign: the type says which way the money goes. */
  amount: string;
  /** The notice on record its form puts right. */
  corrects: NoticeOnRecord | null;
  /** Where it stood, when the form moves it. */
  movedFrom: Holder | null;
}

/** What a class entitles to from a day on: a version of its terms (docs/18 section 24). */
export interface TermsWrite {
  what: 'terms';
  cls: SecurityClass;
  from: string;
  /** The class as the row writes it; null when a form does not speak of its name. */
  nameInDocuments: Text;
  /** What the row states, by field key, its note among them; null for a term its form takes out. */
  terms: Facts;
  /** The version it puts right, which had another day when that day was wrong. */
  replaces: TermsOnRecord | null;
}

/** Shares that came in or went out on a day, read from what is held from then on. */
export interface HeldWrite {
  what: 'held';
  cls: SecurityClass;
  date: string;
  /** Signed. Null when nothing is left of the movement on record: it is taken out. */
  moved: { kind: string; shares: string; cost: Text } | null;
  /** The first of the class: what was held when the record began. */
  opening: boolean;
  replaces: MovementOnRecord | null;
}

export interface CountWrite {
  what: 'count';
  cls: SecurityClass;
  asOf: string;
  /** Every share of the class, ours and the others'. Null when the count on record is taken out. */
  outstanding: Text;
  replaces: CountOnRecord | null;
}

export interface RightWrite {
  what: 'right';
  cls: SecurityClass;
  /** Its type, its words, whether it changes who is paid what, and its note, by field key. */
  right: Facts;
  replaces: RightOnRecord | null;
}

export type SecurityWrite = TermsWrite | HeldWrite | CountWrite | RightWrite;
export type Write =
  | FactWrite
  | AliasWrite
  | FlowWrite
  | StatementWrite
  | FundHeldWrite
  | PlanWrite
  | RateWrite
  | CaseWrite
  | ValueWrite
  | QuarterWrite
  | NoticeWrite
  | SecurityWrite;

/* ---- The figures on record that rows are compared with ---- */

export interface FlowOnRecord {
  id: string;
  date: string;
  type: string;
  amount: string;
  currency: string;
  /** The capital notice it is the cash flow of. */
  noticeId: Text;
  /** It settled that notice (docs/18 section 3), which is open again once the two do not agree. */
  settles: boolean;
}

export interface StatementOnRecord {
  id: string;
  kind: StatementKind;
  asOf: string;
  /** Every figure by field key, with the note and the start of the period. */
  figures: Facts;
}

export interface HeldOnRecord {
  id: string;
  asOf: string;
  currency: string;
  /** Cost, value and ownership, by field key: the whole fund's (mon.fund_holding_value). */
  figures: Facts;
}

export interface PlanOnRecord {
  id: string;
  vehicleId: string;
  year: string;
  currency: string;
  /** The amount, by the name of its column (mon.pacing_plan). */
  figures: Facts;
}

export interface RateOnRecord {
  id: string;
  currency: string;
  date: string;
  /** The rate and its note, by field key (core.exchange_rate). */
  figures: Facts;
}

export interface ValueOnRecord {
  id: string;
  /** The note kept beside it (mon.valuation.inputs). */
  note: Text;
  asOf: string;
  value: string;
  version: number;
  method: string;
  state: string;
}

export interface QuarterOnRecord {
  id: string;
  periodEnd: string;
  currency: string;
  /** Every figure by field key, with the commentary. */
  figures: Facts;
  status: string;
  isEntrySnapshot: boolean;
}

export interface NoticeOnRecord {
  id: string;
  noticeType: string;
  issueDate: string;
  dueDate: string;
  amount: string;
  currency: string;
  /** How far its workflow has taken it (docs/18 section 3). */
  state: string;
  /** It was paid through its trade ticket, so it is never open again. */
  fundedHere: boolean;
  /** Its amount is split into parts, which add up to it. */
  inParts: boolean;
}

/** The terms of a class from a day on, each as its version states it. */
export interface TermsOnRecord {
  id: string;
  from: string;
  /** By field key; `convertsInto` holds the id of the class. */
  terms: Facts;
}

export interface MovementOnRecord {
  id: string;
  recordKey: string;
  version: number;
  date: string;
  kind: string;
  shares: string;
  cost: Text;
}

export interface CountOnRecord {
  id: string;
  recordKey: string;
  version: number;
  asOf: string;
  outstanding: string;
  /** Its table counts this class and nothing else, so a row about the class can put it right. */
  alone: boolean;
}

export interface RightOnRecord {
  id: string;
  recordKey: string;
  version: number;
  /** As a write gives it. */
  right: Facts;
}

/** A class on record with what is Current of it, each list by its date. */
export interface ClassOnRecord {
  id: string;
  name: string;
  securityType: string;
  terms: readonly TermsOnRecord[];
  movements: readonly MovementOnRecord[];
  counts: readonly CountOnRecord[];
  rights: readonly RightOnRecord[];
}

export interface SecuritiesOnRecord {
  classes: readonly ClassOnRecord[];
  /** Somebody said that these are all the classes of the company. */
  saidToBeAll: boolean;
}

/* ---- A row on its way ---- */

/**
 * Nothing in the file says what the amounts of a row are in: what the reader did then
 * (UnsaidCurrency), or that a total settles it (currency.ts).
 */
export type Unsaid = Omit<UnsaidCurrency, 'by'> & { by: UnsaidCurrency['by'] | 'total' };

export interface DraftRow {
  /** Its number over the whole file, from 1 (stg.intake_row.row_no). */
  readonly no: number;
  readonly sheet: string;
  readonly row: number;
  readonly kind: BookKind;
  /** The record a form changes; null for a new one and for every row of a file. */
  readonly recordId: string | null;
  /** The fields the form or the file gives at all: what a form leaves out it does not touch. */
  readonly given: ReadonlySet<string>;
  /** Null where the file says what its amounts are in, and for a form. */
  unsaid: Unsaid | null;
  readonly values: BookValues;
  readonly cells: Readonly<Record<string, string>>;
  /** The words each value was read from on a paper; none for a row of a sheet. */
  readonly words: Readonly<Record<string, string>>;
  /** Taken in before: it only keeps what is its own from being matched by another row. */
  readonly done: boolean;
  readonly findings: BookFinding[];
  /** What was said of the row before it was linked: kept apart, because the rest is worked out again at approval. */
  readonly read: BookFinding[];
  readonly links: BookLink[];
  /** The record each name of the row was linked to, by the field that gives it. */
  readonly named: Map<string, Party>;
  title: string;
  /** What the row is about; null when it could not be linked. */
  subject: Entity | null;
  /** What its amounts are in (currency.ts). Null where it has none, and where nobody can tell. */
  currency: Text;
  /** Where the row's figures belong: one investment or commitment, or every one that holds a company. */
  readonly holders: Holder[];
  /** A figure the row gives is not on record yet, or is. Null while the row is not about a figure. */
  figureIsNew: boolean | null;
  /** The figure on record it is about: the one its form changes, or the one it says again. */
  figure: Text;
  /** As the person sees them. A derived one is never held against the approval. */
  readonly changes: BookChange[];
  /** The change that shows each fact the row changes, by record and field: a later row may take it back. */
  readonly shown: Map<string, BookChange>;
  readonly writes: Write[];
  /** New records the row names: taking it in opens the ones not open yet. */
  readonly opens: Set<Entity>;
  /** New records the row needs and cannot open itself: another row of the file does. */
  readonly needs: Set<Entity>;
  /** Other records its questions and notes name: whoever reads the row reads their names. */
  readonly mentions: Set<Entity>;
  /** The records that may stand behind a wall and that the row is about (stg.intake_row payload.about). */
  readonly about: Map<string, Walled>;
  /** Those that are not on record yet: the row is about them once it is taken in. */
  readonly aboutNew: Map<string, Walled>;
}

/** What a wall is put around (core.walled_record). */
export type Walled = 'investment' | 'sponsor' | 'opportunity';

/** Said beside a question that names records: the row is about them too, so their walls are the row's (SEC-5.3). */
export function mention(row: DraftRow, ...records: Entity[]): void {
  for (const record of records) row.mentions.add(record);
}

/** A row compared with the record: what taking it in would do. */
export interface PlannedRow extends DraftRow {
  effect: BookEffect;
  /**
   * An approver takes it in: it changes a figure that is locked, which they say why of, or it is of
   * a kind that not everyone who keeps the book reads.
   */
  needsApprover: boolean;
}

export const isParty = (entity: Entity): entity is Party =>
  entity.kind === 'vehicle' ||
  entity.kind === 'sponsor' ||
  entity.kind === 'fund' ||
  entity.kind === 'company' ||
  entity.kind === 'client';

export const isHolder = (entity: Entity): entity is Holder =>
  entity.kind === 'investment' || entity.kind === 'commitment';

/** When a position began: the field that holds the date, and the one that says whether anyone stated it. */
export const beginning = (holder: Holder): { field: string; basis: string; label: string } =>
  holder.kind === 'commitment'
    ? { field: 'commitmentDate', basis: 'dateBasis', label: 'Commitment date' }
    : { field: 'entryDate', basis: 'entryDateBasis', label: 'Investment date' };
export const FIRST_ON_RECORD = 'first_on_record';
export const STATED = 'stated';

/**
 * What the rows of the file say of a fact, else what is on record. A row with an error says nothing
 * to the others; where the question is about that row itself, give it, and what it says counts.
 */
export function factNow(entity: Entity, field: string, row?: DraftRow): Text {
  const said = entity.said.get(field);
  const counts = said !== undefined && (said.row === row || !hasError(said.row));
  return counts ? said.value : (entity.facts[field] ?? null);
}

/** The date a position began as somebody stated it; null while it is only the first date known. */
export function statedBeginning(holder: Holder): Text {
  const { field, basis } = beginning(holder);
  return factNow(holder, basis) === FIRST_ON_RECORD ? null : factNow(holder, field);
}

/** The columns that key a figure to its holder: what belongs to a commitment is kept by the commitment alone (docs/03). */
export const keyOf = (holder: Holder): { investmentId: Text; commitmentId: Text } => ({
  investmentId: holder.kind === 'investment' ? holder.id : null,
  commitmentId: holder.kind === 'commitment' ? holder.id : null,
});

/** The position whose wall decides who may read a holder: a commitment's own, when it has one. */
export const positionOf = (holder: Holder): Position | null =>
  holder.kind === 'investment' ? holder : holder.position;

export function holderName(holder: Holder): string {
  if (holder.kind === 'commitment')
    return `${holder.fund.name} for ${holder.vehicle.name}${holder.client === null ? '' : `, ${holder.client.name}`}`;
  return `${holder.company.name} in ${holder.vehicle.name}`;
}

/** What a record of a client is called: what it says first, and whose it is. */
function clientRecordName({ of, client, facts: held, said: now }: ClientRecord): string {
  const value = (field: string): Text => now.get(field)?.value ?? held[field] ?? null;
  const own =
    of === 'client_person'
      ? value('fullName')
      : of === 'client_answer'
        ? value('question')
        : of === 'client_interest'
          ? value('about')
          : value('subject');
  return [own, client?.name].filter((part) => part !== null && part !== undefined).join(', ');
}

/** The words that name any record in a finding or a list. */
export function entityName(entity: Entity): string {
  switch (entity.kind) {
    case 'investment':
    case 'commitment':
      return holderName(entity);
    case 'client_commitment':
      return `${entity.client.name} in ${entity.vehicle.name}`;
    case 'fund_holding':
      return `${entity.company.name} held by ${entity.fund.name}`;
    case 'base_case':
      return `the base case of ${holderName(entity.position)} dated ${fmtDate(entity.caseDate)}`;
    case 'contact':
      return entity.facts.fullName ?? entity.sponsor.name;
    case 'deal':
      return entity.facts.name ?? entity.sponsor.name;
    case 'restricted_name':
      return entity.facts.name ?? 'A restricted name';
    case 'client_record':
      return clientRecordName(entity);
    case 'security_class':
      return `${entity.name} of ${holderName(entity.position)}`;
    case 'vehicle':
    case 'sponsor':
    case 'fund':
    case 'company':
    case 'client':
      return entity.name;
  }
}

/** The record a name field of another record points at. */
export function pointedAt(entity: Entity, field: string): Party | null {
  if (entity.kind === 'fund' && field === 'sponsor') return entity.sponsor;
  if (entity.kind === 'deal')
    return field === 'sponsor' || field === 'fund' || field === 'previousFund'
      ? entity[field]
      : null;
  if (entity.kind !== 'investment') return null;
  if (field === 'company' || field === 'vehicle') return entity[field];
  return field === 'sponsor' || field === 'fund' ? entity[field] : null;
}

export function finding(
  row: DraftRow,
  severity: BookFinding['severity'],
  code: string,
  message: string,
  field: string | null = null,
  other: Pick<BookFinding, 'otherName' | 'otherRow'> = {},
): void {
  if (row.findings.some((f) => f.code === code && f.message === message)) return;
  row.findings.push({
    code,
    severity,
    message,
    field,
    cell: field === null ? null : (row.cells[field] ?? null),
    ...other,
  });
}

export const hasError = (row: DraftRow): boolean =>
  row.findings.some((f) => f.severity === 'error');

/** What a field of the row is called on its form. */
export const labelOf = (row: DraftRow, field: string): string =>
  bookField(row.kind, field)?.label ?? field;

/** "Row 14", or "Row 14 of Holdings" when it is on another sheet. */
export const rowWords = (row: DraftRow, from: DraftRow): string =>
  row.sheet === from.sheet ? `Row ${row.row}` : `Row ${row.row} of ${row.sheet}`;
