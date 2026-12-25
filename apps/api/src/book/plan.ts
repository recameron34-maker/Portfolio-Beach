import { D } from '@pb/calc';
import type { TieTolerances } from '@pb/calc';
import type {
  BookChange,
  BookFinding,
  BookKind,
  BookNameChoice,
  BookValues,
  UnderwritingRevenueBounds,
} from '@pb/contracts';
import { BOOK_KIND_ORDER, bookFieldsOf } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtPct, fmtShare } from '../common/format.js';
import { Asked } from './asked.js';
import type { Asking } from './asked.js';
import { settleAdded, settleCurrencies } from './currency.js';
import { NO_FIGURES } from './figures.js';
import type { FiguresOnRecord } from './figures.js';
import { finishRows } from './finish.js';
import type { Planned } from './finish.js';
import { PartyLinks } from './links.js';
import {
  PARTY_KINDS,
  beginning,
  entityName,
  finding,
  hasError,
  isHolder,
  labelOf,
  pointedAt,
  rowWords,
} from './model.js';
import type {
  DraftRow,
  Entity,
  FactWrite,
  Holder,
  Party,
  PartyKind,
  Said,
  Text,
  Unsaid,
} from './model.js';
import { vehiclesFromTheFile } from './own-rows.js';
import { nameIsKnown } from './paper.js';
import { PositionLinks } from './positions.js';
import { BASE_CASE_PLANNERS } from './plan-base-cases.js';
import { CLIENT_RECORD_PLANNERS } from './plan-client-records.js';
import { COMMITMENT_PLAN_PLANNERS } from './plan-commitment-plan.js';
import { EXCHANGE_RATE_PLANNERS } from './plan-exchange-rates.js';
import { FLOW_PLANNERS } from './plan-flows.js';
import { NOTICE_PLANNERS } from './plan-notices.js';
import { PARTY_PLANNERS } from './plan-parties.js';
import { POSITION_PLANNERS } from './plan-positions.js';
import { QUARTER_PLANNERS } from './plan-quarters.js';
import { SECURITY_PLANNERS } from './plan-securities.js';
import { SECURITY_RIGHT_PLANNERS } from './plan-security-rights.js';
import { STATED_PLANNERS } from './plan-stated.js';
import type { OnRecord, ReaderSees } from './record.js';
import type { SanityLimits, UnusualTerms } from './settings.js';
import { mayOpen, openedBy, unlistedIn } from './unlisted.js';

/*
 * What taking a file in would do (decision 0041, D6 to D9). Two passes over the rows: the first
 * links every row to the record, in the order a new book is filled, so what one row opens the
 * next one finds; then the figures of the positions they are about are read once, and the second
 * pass compares. Nothing is written here. The same code answers when a file is only read, when it
 * is staged and when it is approved, against the record as it is each time.
 */

/** One row to plan: what the reader or the form gave, with its values checked. */
export interface RowInput {
  /** Its number over the whole file, from 1. */
  no: number;
  sheet: string;
  row: number;
  kind: BookKind;
  /** The record a form changes. */
  recordId?: string | null;
  /** The fields a form gives; every field with a value when left out. */
  given?: ReadonlySet<string>;
  /** Set where nothing in its file says what its amounts are in: the currency on it is the reader's. */
  unsaid?: Unsaid | undefined;
  values: BookValues;
  cells: Readonly<Record<string, string>>;
  /** The words each value was read from on a paper. */
  words?: Readonly<Record<string, string>> | undefined;
  findings: readonly BookFinding[];
  /**
   * Already taken in: it changes nothing any more, and the flow it stands for is its own, so an
   * equal row that still waits is not mistaken for it.
   */
  done?: boolean;
}

export interface PlanInput {
  rows: readonly RowInput[];
  record: OnRecord;
  sees: ReaderSees;
  /** What the person said about names that are close to one on record. */
  names: readonly BookNameChoice[];
  /** The currency of the book: what an amount is in when neither the file nor the record says. */
  currency: string;
  /** Which of some records have amounts on record already, by id: those stay in their currency. */
  withAmounts: (records: readonly Entity[]) => Promise<ReadonlySet<string>>;
  /** Today, for a date that has not come yet. */
  today: string;
  /** How far a date may sit from a quarter end and still report for that quarter, in days. */
  quarterTolerance: number;
  /** How many days apart two flows of one amount may be and still read like one flow with a slip in it. */
  sameFlowDays: number;
  /** The id of the investment or commitment each figure that a form changes belongs to, by the figure's id. */
  figureHolders: ReadonlyMap<string, string>;
  /** How far apart the balances of a statement may be and still add up. */
  tie: TieTolerances;
  /** From where on the figures of a company cannot be in one unit. */
  sanity: SanityLimits;
  /** From where on a fund's fee, its share of the profit or its preferred return is asked about. */
  unusualTerms: UnusualTerms;
  /** From how many times the nearest rate of its currency an exchange rate is asked about. */
  askAboveTimes: string;
  /** The revenue the plan of a base case may hold. */
  revenueBounds: UnderwritingRevenueBounds;
  /** How many points of a gross IRR make no difference. */
  irrTolerance: string;
  /** What was said last beside each record a form gives another note, by the record's id (notes.ts). */
  notes: ReadonlyMap<string, Text>;
  figuresOf: (holders: ReadonlySet<Holder>) => Promise<FiguresOnRecord>;
  /** What a file is asked about its totals, while it is read and taken in: nobody is asked twice. */
  asking?: Asking;
  /**
   * The rows being approved, by number: only they say when a position began. Every row counts
   * while a file is read and staged.
   */
  taking?: ReadonlySet<number>;
  /** The one row is a form somebody filled in: no file says where its figures come from. */
  isForm?: true;
}

/** How one kind is linked, and how its figures are compared once the ones on record are read. */
export interface KindPlanner {
  link(plan: Plan, row: DraftRow): void;
  /** Whose figures on record are read beside those of what the rows are about. */
  alsoRead?(plan: Plan): readonly Holder[];
  compare?(plan: Plan, row: DraftRow): void;
  /** What can only be said once every row of the kind is compared. */
  settle?(plan: Plan): void;
}

const PLANNERS: Partial<Record<BookKind, KindPlanner>> = {
  ...PARTY_PLANNERS,
  ...CLIENT_RECORD_PLANNERS,
  ...POSITION_PLANNERS,
  ...FLOW_PLANNERS,
  ...STATED_PLANNERS,
  ...QUARTER_PLANNERS,
  ...NOTICE_PLANNERS,
  ...BASE_CASE_PLANNERS,
  ...COMMITMENT_PLAN_PLANNERS,
  ...EXCHANGE_RATE_PLANNERS,
  ...SECURITY_PLANNERS,
  ...SECURITY_RIGHT_PLANNERS,
};

export interface FactOptions {
  /** The row's own field, when it is called something else there. */
  from?: string;
  after?: Text;
  /** The record a name field points at. */
  points?: Party | null;
  /** A figure or a term of the investment: two rows that disagree stop the later one. */
  firm?: boolean;
  /** It only follows from another fact of the row, which is the one shown. */
  silent?: boolean;
}

/** A figure as the rows of a file say it, for the sentence that holds one row against another. */
export interface SaidOf {
  field: string;
  label: string;
  /** What the figure is of, with its date. */
  about: string;
  /** A note or a commentary, and no figure. */
  isText?: boolean;
  /** What else may explain the difference. */
  hint?: string;
}

/** The names of parties the rows give, each with what it is a name of. */
function* namesIn(rows: readonly DraftRow[]): Generator<{ kind: PartyKind; name: string }> {
  for (const row of rows)
    for (const { key, party } of bookFieldsOf(row.kind)) {
      const name = row.values[key] ?? null;
      const kind = PARTY_KINDS.find((one) => one === party);
      if (name !== null && kind !== undefined) yield { kind, name };
    }
}

/** What the planners of the kinds share. */
export class Plan {
  readonly parties: PartyLinks;
  readonly positions: PositionLinks;
  /** Every row, in the order a new book is filled. */
  rows: readonly DraftRow[];
  figures: FiguresOnRecord = NO_FIGURES;
  /** New records that are neither a party nor a position, by what they are known by. */
  readonly newPairs = new Map<string, Entity>();
  /** What was said of a figure at a date first in this file, by holder, date and field. */
  readonly figuresSaid = new Map<string, Said>();
  /** The flows and notices on record that a row of the file stands for: each is one row's alone. */
  readonly taken = new Set<string>();
  /** What is asked about rows of the file, where a person can answer it: while it is read and taken in. */
  asked: Asked | null = null;
  /** The first row to give each flow or notice. */
  private readonly firstGiven = new Map<string, DraftRow>();

  constructor(readonly input: PlanInput) {
    this.rows = inFillOrder(input.rows).map(draftOf);
    this.parties = new PartyLinks(input.record, input.sees, input.names, namesIn(this.rows));
    this.positions = new PositionLinks(
      input.record,
      input.sees,
      this.parties,
      new Set(
        this.rows.flatMap((row) => {
          const number = row.values.investmentNumber ?? null;
          return number === null ? [] : [PositionLinks.numberKey(number)];
        }),
      ),
    );
  }

  /** Links a row to the record, and to what the rows before it open. */
  link(row: DraftRow): void {
    const planner = PLANNERS[row.kind];
    if (planner === undefined)
      finding(row, 'error', 'kind', 'Records of this kind cannot be taken in yet.');
    else planner.link(this, row);
  }

  /** Adds rows that no row of the file gives, and links them: what an answer stands for (asked.ts). */
  add(inputs: readonly RowInput[]): void {
    if (inputs.length === 0) return;
    const added = inputs.map(draftOf);
    this.rows = inFillOrder([...this.rows, ...added]);
    for (const row of added) this.link(row);
    settleAdded(this, added);
  }

  /** The planners of the kinds there are rows of. */
  planners(): KindPlanner[] {
    return [...new Set(this.rows.map((row) => row.kind))].flatMap((kind) => PLANNERS[kind] ?? []);
  }

  /**
   * The record a name field of the row means; null when the field is empty or the name is a
   * question. A form sends back the name it was shown, which is `own`, whoever else goes by it.
   */
  party(
    row: DraftRow,
    kind: PartyKind,
    field: string = kind,
    own: Party | null = null,
  ): Party | null {
    const name = row.values[field] ?? null;
    if (name === null) return null;
    const party =
      own !== null && own.name === name
        ? this.parties.implied(row, own)
        : this.parties.link(row, kind, field, name);
    if (party === null) return null;
    row.named.set(field, party);
    if (party.onRecord) nameIsKnown(row, field);
    return party;
  }

  /**
   * True when the row speaks of this field. A gap in a file says nothing; a field that the form
   * of a record on file sends empty is meant to be emptied.
   */
  speaks(row: DraftRow, field: string): boolean {
    return (row.values[field] ?? null) !== null || (row.recordId !== null && row.given.has(field));
  }

  /** A note stands on the row that gave it, so the form of a record changes it by its own row (notes.ts). */
  noteOf(row: DraftRow): void {
    if (row.recordId === null || !this.input.notes.has(row.recordId)) return;
    const before = this.input.notes.get(row.recordId) ?? null;
    const after = row.values.note ?? null;
    if (before !== after) row.changes.push({ label: 'Note', field: 'note', before, after });
  }

  /**
   * A fact the row gives of a record: written when the record holds another value, shown as a
   * change when the record was there before. Of two rows that say different things the later date
   * counts; at one date the first row does, and the other is told so.
   */
  fact(row: DraftRow, entity: Entity, field: string, options: FactOptions = {}): void {
    const from = options.from ?? field;
    const points = options.points;
    const after = options.after !== undefined ? options.after : (row.values[from] ?? null);
    const mark = points === undefined ? after : (points?.id ?? null);
    const label = labelOf(row, from);
    const said = entity.said.get(field);
    // What the row has said once already: a fund and its positions name their sponsor together.
    if (said?.row === row && said.value === mark) return;
    if (said !== undefined && said.value !== mark && !hasError(said.row)) {
      const dates = { theirs: said.row.values.asOf ?? null, mine: row.values.asOf ?? null };
      const about = `${rowWords(said.row, row)} gives another ${label.toLowerCase()} for ${entityName(entity)}`;
      if (dates.theirs !== null && dates.mine !== null && dates.theirs > dates.mine) {
        const message = `${about}, at a later date: that one is kept.`;
        return finding(row, 'note', 'later_row_kept', message, from);
      }
      if (dates.theirs !== null && dates.mine !== null && dates.theirs < dates.mine)
        takeBack(said.row, entity, field);
      // A row that is not approved with this one says nothing against it: it may never be.
      else if (this.input.taking !== undefined && !this.input.taking.has(said.row.no))
        takeBack(said.row, entity, field);
      else if (options.firm === true)
        return finding(
          row,
          'error',
          'rows_disagree',
          `${about}. Correct one of the two.`,
          from,
          placeOf(said.row),
        );
      else {
        const message = `${about}: that one is kept, this one is not.`;
        return finding(row, 'warning', 'rows_differ', message, from);
      }
    }
    if (said?.value !== mark || said === undefined) entity.said.set(field, { value: mark, row });
    const held = points === undefined ? null : pointedAt(entity, field);
    const before = !entity.onRecord
      ? null
      : points === undefined
        ? (entity.facts[field] ?? null)
        : (held?.name ?? null);
    const same = points === undefined ? before === after : entity.onRecord && held === points;
    if (same) return;
    const write: FactWrite = { what: 'fact', entity, field, before, after };
    if (points !== undefined) write.points = points;
    row.writes.push(write);
    if (entity.onRecord && options.silent !== true)
      this.show(row, entity, field, { label, field: from, before, after });
  }

  /** Shows what the row changes of a fact. Two records that change alike read as one change. */
  show(row: DraftRow, entity: Entity, field: string, change: BookChange): void {
    const alike = [...row.shown.values()].find(
      (c) => c.field === change.field && c.before === change.before && c.after === change.after,
    );
    if (alike === undefined) row.changes.push(change);
    row.shown.set(factKey(entity, field), alike ?? change);
  }

  /**
   * Whether the rows of the file agree on a figure of a date: the first to give it is held against
   * every later one. Two figures cannot both be right; of two texts the first is kept.
   */
  agrees(row: DraftRow, key: string, after: Text, say: SaidOf): boolean {
    const said = this.figuresSaid.get(key);
    if (said === undefined || hasError(said.row)) {
      this.figuresSaid.set(key, { value: after, row });
      return true;
    }
    if (said.value === after) return true;
    const about = `${rowWords(said.row, row)} gives another ${say.label.toLowerCase()} for ${say.about}`;
    if (say.isText === true)
      finding(row, 'note', 'rows_differ', `${about}: that one is kept.`, say.field);
    else {
      const message = `${about}. Correct one of the two.${say.hint ?? ''}`;
      finding(row, 'error', 'rows_disagree', message, say.field, placeOf(said.row));
    }
    return false;
  }

  /** The row of the file that says the same as this one before it does. */
  twinOf(row: DraftRow, key: string): DraftRow | null {
    const first = this.firstGiven.get(key);
    if (first !== undefined && !hasError(first)) return first === row ? null : first;
    this.firstGiven.set(key, row);
    return null;
  }

  /** Where the figure that a form changes stands on record. */
  heldFigure(row: DraftRow): Holder | null {
    const id = row.recordId === null ? undefined : this.input.figureHolders.get(row.recordId);
    if (id === undefined) return null;
    const { positions, commitments } = this.input.record;
    const position = positions.find((p) => p.id === id);
    if (position !== undefined) return PositionLinks.holderOf(position);
    return commitments.find((c) => c.id === id) ?? null;
  }

  /** What a code of a list is called, for a sentence: "a distribution". */
  term(domain: string, code: string): string {
    const term = this.input.record.lists.get(domain)?.find((t) => t.code === code);
    return (term?.label ?? code).toLowerCase();
  }

  /** The sponsor of a fund as the rows of the file leave it. */
  sponsorOf(fund: Party): Party | null {
    const said = fund.said.get('sponsor');
    const id = said === undefined || hasError(said.row) ? null : said.value;
    return (id === null ? undefined : this.parties.find(id)) ?? fund.sponsor;
  }

  /** A share is some part of the whole: 12.5 for 12.5% would be kept as twelve times all of it. */
  share(row: DraftRow, field: string, most = 1): void {
    const share = row.values[field] ?? null;
    if (share !== null && (D(share).isNegative() || D(share).gt(most)))
      finding(
        row,
        'error',
        'share',
        `The ${labelOf(row, field).toLowerCase()} must be between 0 and ${String(most)}, where 1 is all of it.`,
        field,
      );
  }

  /**
   * What somebody takes for managing money: a share of more than all of it is refused, and one far
   * above or below what is usual is asked about.
   */
  charge(row: DraftRow, field: string, usual: string, papers: string): void {
    this.share(row, field);
    const share = D(row.values[field] ?? '0');
    if (share.isNegative() || share.isZero() || share.gt(1)) return;
    const full = share.times('100');
    // 0.015 in a column of 2, 1.5 and 1.75 is read as 0.015%, which nobody charges.
    const says = share.gt(usual)
      ? `is far above the usual. Check it against ${papers}.`
      : full.lte(usual)
        ? `is far below the usual. If ${fmtShare(full.toFixed())} is meant, correct the figure.`
        : null;
    if (says === null) return;
    const name = labelOf(row, field).toLowerCase();
    const message = `A ${name} of ${fmtShare(share.toFixed())} ${says}`;
    finding(row, 'warning', 'unusual_term', message, field);
  }

  /**
   * A return a hundred times too large or too small is asked about: 12.5 for 12.5% would be shown as
   * more than a thousand percent a year, and 0.22 in a column of 18 and 9.5 is read as 0.22%.
   */
  returnScale(row: DraftRow, field: string, name: string): void {
    const irr = row.values[field] ?? null;
    if (irr === null) return;
    const size = D(irr).abs();
    const isLarge = size.gt(1);
    if (!isLarge && (size.isZero() || size.gte('0.01'))) return;
    const [reads, meant] = isLarge ? [fmtPct(irr), D(irr)] : [fmtShare(irr), D(irr).times('10000')];
    finding(
      row,
      'warning',
      'irr_scale',
      `The ${name} reads as ${reads} a year. If ${meant.toFixed()}% is meant, correct the figure.`,
      field,
    );
  }

  /**
   * One sheet that gives a figure of one thing twice may well list two things of one amount, such
   * as two tranches. They are kept as one, and the later row says so.
   */
  countsOnce(row: DraftRow, entity: Entity, at: Text, fields: Iterable<string>): void {
    for (const field of fields) {
      if ((row.values[field] ?? null) === null) continue;
      const twin = this.twinOf(row, ['once', row.sheet, entity.id, at, field].join('|'));
      if (twin === null || hasError(row) || row.findings.some((f) => f.code === 'counts_once'))
        continue;
      finding(
        row,
        'warning',
        'counts_once',
        `${rowWords(twin, row)} gives the same ${labelOf(row, field).toLowerCase()} for ${entityName(entity)}: the two are kept as one, and counted once. ${
          entity.kind === 'investment'
            ? 'If they are two investments, give each its own investment number.'
            : 'If they are two commitments, give the total in one row.'
        }`,
        field,
      );
    }
  }

  /** A date that has not come yet is pointed out: it is more often a slip than a plan. */
  notYet(row: DraftRow, field: string): void {
    const date = row.values[field] ?? null;
    if (date !== null && date > this.input.today)
      finding(row, 'warning', 'date_ahead', `${fmtDate(date)} has not come yet.`, field);
  }
}

/** The row that says something else, for whoever keeps one of the two. */
const placeOf = ({ sheet, row }: DraftRow): Pick<BookFinding, 'otherRow'> => ({
  otherRow: { sheet, row },
});

const factKey = (entity: Entity, field: string): string => `${entity.id} ${field}`;

/** A later row speaks of a later date: what this one said of the fact is neither written nor shown. */
function takeBack(row: DraftRow, entity: Entity, field: string): void {
  const written = row.writes.findIndex(
    (w) => w.what === 'fact' && w.entity === entity && w.field === field,
  );
  if (written >= 0) row.writes.splice(written, 1);
  const change = row.shown.get(factKey(entity, field));
  row.shown.delete(factKey(entity, field));
  if (change !== undefined && ![...row.shown.values()].includes(change))
    row.changes.splice(row.changes.indexOf(change), 1);
  // With the day a position began goes the word that somebody stated it.
  if (isHolder(entity) && field === beginning(entity).field)
    takeBack(row, entity, beginning(entity).basis);
}

function draftOf(input: RowInput): DraftRow {
  const recordId = input.recordId ?? null;
  const { unsaid = null, done = false } = input;
  const isOpen = unsaid !== null && unsaid.by !== 'total';
  return {
    no: input.no,
    sheet: input.sheet,
    row: input.row,
    kind: input.kind,
    recordId,
    given:
      input.given ??
      new Set(Object.keys(input.values).filter((key) => (input.values[key] ?? null) !== null)),
    unsaid,
    // What nothing in the file says is no word on what the row is about (currency.ts).
    values: { ...input.values, ...(isOpen && !done ? { currency: null } : {}) },
    cells: input.cells,
    words: input.words ?? {},
    done,
    findings: input.findings.map((f) => ({ ...f })),
    // A copy: what an answer says is added to it, and the same rows are read again.
    read: [...input.findings],
    links: [],
    named: new Map(),
    title: '',
    subject: null,
    currency: null,
    holders: [],
    figureIsNew: null,
    figure: null,
    changes: [],
    shown: new Map(),
    writes: [],
    opens: new Set(),
    needs: new Set(),
    mentions: new Set(),
    about: new Map(),
    aboutNew: new Map(),
  };
}

const FILL_ORDER = new Map(BOOK_KIND_ORDER.map((kind, i) => [kind, i]));

/** The rows in the order a new book is filled: what others name comes first, then as the file has them. */
export const inFillOrder = <T extends { kind: BookKind; no: number }>(rows: readonly T[]): T[] =>
  [...rows].sort(
    (a, b) => (FILL_ORDER.get(a.kind) ?? 0) - (FILL_ORDER.get(b.kind) ?? 0) || a.no - b.no,
  );

/** Every row linked to the record and to what the rows before it open. */
function linked(input: PlanInput): Plan {
  const plan = new Plan(input);
  vehiclesFromTheFile(plan);
  for (const row of plan.rows) plan.link(row);
  plan.positions.settleNumbers();
  return plan;
}

export async function planBook(input: PlanInput): Promise<Planned> {
  const { rows, asking } = input;
  let plan = linked(input);
  let unlisted = asking === undefined ? [] : unlistedIn(plan);
  const said = asking === undefined || unlisted.length === 0 ? null : mayOpen(asking, plan.rows);
  if (asking !== undefined && said === true) {
    const last = rows.reduce((most, { no }) => Math.max(most, no), 0);
    const opened = openedBy(unlisted, asking, last);
    if (opened.length > 0) plan = linked({ ...input, rows: [...rows, ...opened] });
  }
  if (said !== null) unlisted = [];
  const asked = asking === undefined ? null : new Asked(plan, asking, unlisted);
  plan.asked = asked;
  plan.figures = await input.figuresOf(
    new Set([
      ...plan.rows.flatMap((row) => row.holders),
      ...plan.planners().flatMap((planner) => planner.alsoRead?.(plan) ?? []),
      ...(asked?.alsoRead() ?? []),
    ]),
  );
  await settleCurrencies(plan, plan.rows);
  await asked?.take();
  // Rows already taken in go first: what is on record because of them is theirs.
  for (const done of [true, false])
    for (const row of plan.rows) if (row.done === done) PLANNERS[row.kind]?.compare?.(plan, row);
  for (const planner of plan.planners()) planner.settle?.(plan);
  const planned = finishRows(plan);
  return asked === null ? planned : { ...planned, asks: asked.questions() };
}
