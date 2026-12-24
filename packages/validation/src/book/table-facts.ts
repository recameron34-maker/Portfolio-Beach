import { D, dateWords } from '@pb/calc';
import type { BookFinding, BookKind, BookParty, BookSheet, BookSheetChoice } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { clientOver } from './client-of-sheet.js';
import { columnWords } from './columns.js';
import type { Details } from './details.js';
import type { Writing } from './columns.js';
import {
  contentsOf,
  isCompanyLike,
  isFundLike,
  isNumbered,
  isOneVehicle,
  isOurs,
  isProjectName,
  isVehicleLike,
} from './contents.js';
import { firstWord } from './headings.js';
import { isVehicleInBrackets } from './in-brackets.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookField, BookFieldType } from './kinds.js';
import { PAID_IN } from './ledger-lines.js';
import { wordsOfName } from './names.js';
import type { FileNames } from './names.js';
import {
  OF_A_VEHICLE,
  couldBeOurs,
  isOfOthers,
  offered,
  paidOnThat,
  sayWhence,
} from './names-around.js';
import { isNoName } from './no-name.js';
import { answerTo } from './questions.js';
import type { BookGrid } from './reading.js';
import type { Recognition } from './recognize.js';
import { inSentence, listed, say, upper } from './say.js';
import { DAY_OF, IDENTITY } from './sections.js';
import { tabAndFile, titlesOf, trustOf } from './sheet-facts.js';
import type { Fact, NamedFact, OpenDay, SheetFacts } from './sheet-facts.js';
import { signsOfHeading } from './sign-words.js';
import { stageOfList } from './stands-at.js';
import { askDay, isAhead, ownDaysOf } from './still-to-come.js';
import { filledIn, rowsUnder } from './table.js';
import type { GridTable } from './table.js';
import { termIn, termKey, wordsOfList } from './terms.js';
import { isAssetOf } from './one-asset.js';
import type { Unlisted } from './unlisted.js';
import { PLAIN_STYLE, isUnplaced, readCell } from './values.js';
import type { ValueContext } from './values.js';
import { wayOfTitle } from './way-of-title.js';
import { dayElsewhere } from './workbook-day.js';
import type { WorkbookFacts } from './workbook-facts.js';
import { whyNoYear } from './years.js';
import type { YearsTaken } from './years.js';

/*
 * What holds for every row of a sheet where no column gives it (decision 0041, D7): the day of
 * the figures, the vehicle in a title, what the notices are. What a record needs and nothing
 * gives is asked once for the sheet, with what the file does say of it beside the question.
 */

/** What the rest of the file tells of one of its tables. */
export interface FileContext extends ValueContext {
  fileName: string;
  names: FileNames;
  /** How the file writes its figures and dates, all its sheets together. */
  writing: Writing;
  /** What sheets without figures say of the investments the others have them for. */
  details: Details;
  /** Values its cells give that are on no list. */
  unlisted: Unlisted;
  /** The workbook the private area gives out, in which a share is written as a part of one. */
  isTemplate: boolean;
  /** Whether no other sheet of the file has rows that this one could add up or check. */
  isAlone: (grid: BookGrid) => boolean;
  /** Whose figures the workbook holds, as its own cover or summary says it. */
  workbook?: ReadonlyMap<BookParty, Fact>;
  /** Whose its other sheets seem to be, for a question to offer. */
  elsewhere?: ReadonlyMap<BookParty, Fact>;
  /** What its cover, its read-me and its notes say of the currency, the unit and the day. */
  saidOfAll?: WorkbookFacts | undefined;
  /** The day it is at the firm; not given for the portal's own workbook, which is read as filled in. */
  today?: string | undefined;
}

export interface FactsInput {
  table: GridTable;
  kind: BookKind;
  recognition: Recognition;
  facts: SheetFacts;
  /** The years of days in the headings that name none, and the headings whose year nothing gives. */
  years: YearsTaken;
  choice: BookSheetChoice | undefined;
  file: FileContext;
  /** Whether a column, a heading over a group or the person gives a field. */
  gives: (field: string) => boolean;
  /** Whether a column gives a field. */
  hasColumn: (field: string) => boolean;
}

export interface FactsTaken {
  taken: Map<string, Fact>;
  needs: BookSheet['needs'];
  findings: BookFinding[];
}

/** Figures that are of a day, of a commitment or of what a fund holds: either is itself of none. */
const FIGURES_OF_A_DAY: Partial<Record<BookKind, readonly string[]>> = {
  commitment: ['paidIn', 'distributions', 'recallable', 'unfunded', 'value'],
  fund_holding: ['cost', 'value', 'ownership'],
};
/** What a record that is new must have, beyond what every row of the kind must. */
const WANTED_WHEN_NEW: Partial<Record<BookKind, string>> = {
  client_commitment: 'commitmentDate',
  deal: 'receivedDate',
};

/** What is measured, and so is of one record alone, or of all of them together. */
const OF_FIGURES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
]);

/**
 * Words for a type of cash that say in a title what the list is about: "Co-investment cash flows",
 * "Cash in and out", "Sample Income Fund II".
 */
const SUBJECTS: ReadonlySet<string> = new Set(
  'investment|invested|initial investment|additional investment|acquisition|purchase|cash in|cash out|exit|income|gain|interest|principal|costs'.split(
    '|',
  ),
);
const whyBothSigns = (from: string, title: string): string =>
  `${upper(from)} says ${quoted(title)}, and some of the amounts are above zero and some below, so not all of them are one thing. If they are, say which. If the sign tells money paid in from money that came back, choose for the column of a comment what it holds, or put the type of each in a column of its own.`;

const PAID =
  '(?:calls?|contributions?|drawdowns?|draw downs?|investments?|invested|outflows?|paid)';
const MINUS = '(?:negatives?|minus|below (?:zero|nought)|in (?:brackets|parentheses|red))';
/** What a sign means, as a title says it: "calls negative", "money paid in is negative", "(-) contributions". */
const OF_SIGNS = new RegExp(
  `\\b${PAID}\\b[^.;]{0,40}?(?:\\b${MINUS}\\b|\\(-\\))|(?:\\b${MINUS}\\b|\\(-\\))[^.;]{0,20}?\\b${PAID}\\b`,
  'i',
);

/** "Paid to funds (in $m)": what stands in brackets says nothing of the way. */
const IN_BRACKETS = /\([^()]*\)/g;
/** Longer than this a text says something about an investment, and does not name it. */
const LONGEST_NAME = 60;

const quoted = (text: string): string => `"${text}"`;
/** What the day of some figures is called. */
export const dayOrQuarter = ({ type }: BookField): string =>
  type === 'quarter_end' ? 'quarter' : 'day';

/** Whether a name can be the answer to who a party is: "SBCI II" is no company and no sponsor. */
const couldBe = (party: BookParty, name: string): boolean =>
  (party !== 'company' && party !== 'sponsor') ||
  !(isNumbered(name) || isOurs(name) || isFundLike(name));

/** Whether a name only repeats words of another: "Beach I" beside "Sample Beach Co-Invest I, L.P." */
function isShortFor(name: string, whole: string): boolean {
  const all = new Set(wordsOfName(whole));
  return wordsOfName(name).every((word) => all.has(word));
}
/** The one name among some facts, from the best place that has any; undefined when it has two. */
function onlyName(facts: readonly Fact[]): Fact | undefined {
  const best = Math.min(...facts.map(trustOf));
  const said = facts.filter((fact) => trustOf(fact) === best);
  const names = new Set(said.map(({ value }) => normalizeName(value)));
  return names.size === 1 ? said[0] : undefined;
}

class Taker {
  private readonly out: FactsTaken = { taken: new Map(), needs: [], findings: [] };
  /** The fields nothing gives yet. */
  private readonly open: readonly BookField[];
  /** Whether the table has one record, so that a figure over it can be one of it. */
  private readonly isOne: boolean;

  constructor(private readonly input: FactsInput) {
    this.open = BOOK_KIND_SPECS[input.kind].fields.filter(({ key }) => !input.gives(key));
    const { table } = input;
    this.isOne =
      rowsUnder(table).filter((row) => filledIn(table.grid, row).length > 0).length === 1;
  }

  run(): FactsTaken {
    const { facts, kind } = this.input;
    const { taken } = this.out;
    const day = this.wants(DAY_OF[kind] ?? '');
    if (day !== undefined) this.takeDay(day);
    if (facts.start !== null && this.wants('periodStart') !== undefined)
      taken.set('periodStart', facts.start);
    this.takeLabelled();
    this.takeNames();
    const type = this.wants('noticeType') ?? this.wants('flowType');
    if (type !== undefined) this.takeType(type);
    if (this.wants('stage') !== undefined) {
      const { table, recognition, file } = this.input;
      const stage = stageOfList(table, recognition.columns, file.fileName);
      if (stage !== null) taken.set('stage', stage);
    }
    this.ask();
    this.sayFigures();
    this.out.findings.push(...sayWhence(this.input.kind, this.out.taken, this.input.file.workbook));
    return this.out;
  }

  private wants(key: string): BookField | undefined {
    return this.out.taken.has(key) ? undefined : this.open.find((field) => field.key === key);
  }

  private need({ key, label }: BookField, reason: string): void {
    this.out.needs.push({ field: key, label, reason });
  }

  /* ---- The day of the figures ---- */

  private takeDay(field: BookField): void {
    const { kind, recognition, facts, file, years, hasColumn } = this.input;
    if (FIGURES_OF_A_DAY[kind]?.some(hasColumn) === false) return;
    const { dated } = recognition;
    // The figures are of the day over them, whatever the titles say.
    if (dated !== null && years.open !== null && isUnplaced(dated.value)) {
      this.need(field, whyNoYear(years.open, dayOrQuarter(field)));
      return;
    }
    const own: Fact[] = [
      ...(dated === null ? [] : [{ value: dated.value, from: `the heading in ${dated.cell}` }]),
      ...facts.days,
      ...facts.open.flatMap((open) => this.settled(open)),
    ];
    const isLate = ({ value }: Fact): boolean =>
      ownDaysOf(kind).includes(field.key) && isAhead(value, file.today);
    // What the workbook says of all its sheets comes before what the file is called.
    const { day, question } = dayElsewhere(
      this.input.table,
      facts,
      dated === null ? own.filter((one) => !isLate(one)) : own,
    );
    if (question !== null) {
      this.need(field, question);
      return;
    }
    const days = day === null ? own : [day, ...own];
    // The day over the figures is theirs. Of those around them, one that has not come is not.
    const [nearest] = days;
    const first = (dated === null ? days.find((one) => !isLate(one)) : undefined) ?? nearest;
    if (first === undefined) {
      this.need(field, this.whyNoDay(field));
      return;
    }
    if (isLate(first)) {
      this.need(field, askDay(upper(first.from), first.value, dayOrQuarter(field)));
      return;
    }
    const cell = { text: first.value, kind: 'date' as const, percent: false };
    const { value, problem } = readCell(field, cell, PLAIN_STYLE, file);
    if (value === null) {
      this.need(
        field,
        `${upper(first.from)} says ${dateWords(first.value)}. ${problem?.message ?? ''}`.trimEnd(),
      );
      return;
    }
    this.out.taken.set(field.key, { value, from: first.from });
    const other = days.find(({ value: another }) => another !== first.value);
    if (other === undefined) return;
    this.out.findings.push(
      say(
        'two_days',
        'warning',
        isLate(other)
          ? `${upper(other.from)} says ${dateWords(other.value)}, which has not come yet, and ${first.from} says ${dateWords(first.value)}. The second is taken.`
          : `${upper(first.from)} says ${dateWords(first.value)} and ${other.from} says ${dateWords(other.value)}. The first is taken.`,
        field.key,
      ),
    );
  }

  /** What the file does say, for the question about the day. */
  private whyNoDay(field: BookField): string {
    const { facts } = this.input;
    const [open] = facts.open;
    if (open !== undefined) {
      const either = listed([dateWords(open.dayFirst), dateWords(open.monthFirst)], 'or');
      return `${upper(open.from)} says ${quoted(open.text)}, which could be ${either}.`;
    }
    const none = `Nothing in the file says which ${dayOrQuarter(field)} the figures are of.`;
    const { day } = facts.unread;
    if (day !== undefined)
      return `${none} ${upper(day.from)} says ${quoted(day.value)} and gives no full date.`;
    const column = this.undatedColumn();
    if (column !== null) return `${none} ${upper(column)} holds dates, and nothing says of what.`;
    const other = facts.otherDays[0] ?? facts.elsewhere?.otherDay ?? null;
    if (other === null) return none;
    return `${none} ${upper(other.from)} says ${dateWords(other.value)}, and not that the figures are of that day.`;
  }

  /** A day that could be two, once the file's other dates or the person say which way round they go. */
  private settled({ dayFirst, monthFirst, from }: OpenDay): Fact[] {
    const { choice, file } = this.input;
    const { dates } = file.writing;
    const shown = dates.dayFirst ? 'day first' : 'month first';
    const order =
      answerTo(choice, 'dateOrder') ?? (dates.dayFirst === dates.monthFirst ? null : shown);
    return order === null ? [] : [{ value: order === 'day first' ? dayFirst : monthFirst, from }];
  }

  /** A column that is not read and holds dates, for the question about the day to point at. */
  private undatedColumn(): string | null {
    const contents = contentsOf(this.input.table);
    const found = this.input.recognition.columns.find(({ unknown, column }) => {
      const { dates = 0, filled = 0 } = contents.get(column.index) ?? {};
      return unknown === true && dates > 0 && dates * 2 > filled;
    });
    if (found === undefined) return null;
    const words = columnWords(found.column);
    return words.endsWith(',') ? words.slice(0, -1) : words;
  }

  /* ---- Labels and names ---- */

  private takeLabelled(): void {
    const { facts, file, table } = this.input;
    for (const field of this.open) {
      const labelled = facts.labelled.get(field.key);
      if (labelled === undefined || field.type === 'currency') continue;
      // "Net IRR" over a list is of all its rows together, and of none of them.
      if (OF_FIGURES.has(field.type) && !this.isOne) continue;
      // "Vehicle: (All)" over a pivot table says that none was chosen, so one is asked for.
      if (field.party !== undefined && isNoName(labelled.value)) continue;
      const { value, problem } = readCell(field, labelled.cell, PLAIN_STYLE, file);
      const { whole } = labelled;
      const isListed =
        whole !== undefined && field.party !== undefined && file.names.has(field.party, whole);
      if (value !== null)
        this.out.taken.set(field.key, { value: isListed ? whole : value, from: labelled.from });
      else if (problem?.code === 'unknown_term')
        file.unlisted.meet(field, labelled.value, table.name, labelled.from);
      else if (problem !== undefined)
        this.out.findings.push(
          say('label_unread', 'warning', `${upper(labelled.from)}: ${problem.message}`, field.key),
        );
    }
  }

  /** Says of the figures over the table that no row has them, and why. */
  private sayFigures(): void {
    const { facts, kind } = this.input;
    const taken = new Set([...this.out.taken.values()].map(({ from }) => from));
    const left = facts.figures.filter(({ from }) => !taken.has(from));
    const [first] = left;
    if (first === undefined) return;
    const [is, it] = left.length === 1 ? ['is', 'it'] : ['are', 'them'];
    const shown = left.slice(0, 2).map(({ value }) => quoted(value));
    if (left.length > 2) shown.push(`${left.length - 2} more`);
    const [severity, why] =
      kind === 'quarter'
        ? ([
            'warning',
            `these rows are the accounts of a company, which keep no cost and no value. Put ${it} on a sheet with the name of the company, the day and what was paid.`,
          ] as const)
        : this.isOne
          ? (['warning', `put ${it} among its rows to have ${it} read.`] as const)
          : ([
              'note',
              left.length === 1
                ? 'it is a figure of all its rows together.'
                : 'they are figures of all its rows together.',
            ] as const);
    this.out.findings.push(
      say(
        'figures_over',
        severity,
        `${listed(shown)} over the table ${is} not read: ${why}`,
        null,
        /^[A-Z]+\d+/.exec(first.from.replace('the title in ', ''))?.[0] ?? null,
      ),
    );
  }

  /** The names nothing is taken from yet; what is only a shorter way to write a taken one is none. */
  private free(): NamedFact[] {
    const taken = [...this.out.taken].flatMap(([key, { value }]) =>
      bookField(this.input.kind, key)?.type === 'name' ? [value] : [],
    );
    return this.input.facts.names.filter(
      ({ value }) => !taken.some((whole) => isShortFor(value, whole)),
    );
  }

  /**
   * The names that could be of something else than what is taken, each once: "Trial Cedar" is not
   * beside "Trial Cedar Holdings".
   */
  private unlikeTaken(): Fact[] {
    const { kind } = this.input;
    const taken = [...this.out.taken].flatMap(([key, { value }]) =>
      bookField(kind, key)?.party === undefined ? [] : [firstWord(value)],
    );
    const names = new Map<string, Fact>();
    for (const fact of this.free()) {
      const name = normalizeName(fact.value);
      if (!taken.includes(firstWord(fact.value)) && !names.has(name)) names.set(name, fact);
    }
    return [...names.values()];
  }

  /**
   * The one name among those that can be of a party. The title and the tab say it of the sheet; then
   * comes what the workbook says of itself on its cover, and then what the file is called.
   */
  private bestOf(party: BookParty, could: readonly Fact[]): Fact | undefined {
    const near = could.filter((fact) => trustOf(fact) < 2);
    if (near.length > 0) return onlyName(near);
    const { facts, file } = this.input;
    const isVehicle = party === 'vehicle';
    const inside = isVehicle ? (facts.inside ?? []) : [];
    const beside = onlyName(inside.filter(({ value }) => isVehicleInBrackets(value)));
    if (beside !== undefined) return beside;
    const elsewhere = isVehicle && this.isApart() ? undefined : file.workbook?.get(party);
    // A file is named in a hurry: a name that stands there alone is asked about, unless it is known.
    return elsewhere ?? onlyName(could.filter(({ value }) => file.names.has(party, value)));
  }

  /** Whether the sheet is of what is not with the rest, and so perhaps of another vehicle. */
  private isApart(): boolean {
    const { table, facts } = this.input;
    return isOfOthers([table.name, ...(facts.titles ?? titlesOf(table))]);
  }

  /**
   * The company every row is of, where no heading and no list names it. A title names it as it
   * stands. A tab is called by what it holds as often ("Development", "charts"), so from there only
   * a name with the form of one is taken, and any other is asked about.
   */
  private companyOver(): Fact | undefined {
    const names = this.free().filter(({ value }) => !isNumbered(value));
    // "Project Crane: Example Granite Foods" is the name of a deal, and then the company's own.
    const inTitle = names.filter((fact) => trustOf(fact) === 0);
    const title = inTitle.find(({ value }) => !isProjectName(value)) ?? inTitle[0];
    return (
      title ??
      this.bestOf(
        'company',
        names.filter(({ value }) => isCompanyLike(value)),
      )
    );
  }

  /** The names in the titles, the tab and the file that say what every row is of. */
  private takeNames(): void {
    const { kind, file, gives } = this.input;
    // What the file lists as a vehicle or a fund is one wherever it is named.
    for (const { key, party } of this.open) {
      if (party === undefined || this.wants(key) === undefined) continue;
      const { phrases = [], inside = [] } = this.input.facts;
      const all: NamedFact[] = [...this.free(), ...phrases, ...(party === 'vehicle' ? inside : [])];
      const listed = all.flatMap(({ value, whole, from }): Fact[] =>
        whole !== undefined && file.names.has(party, whole)
          ? [{ value: whole, from }]
          : file.names.has(party, value)
            ? [{ value, from }]
            : [],
      );
      const known = listed.length === 0 ? undefined : this.bestOf(party, listed);
      if (known !== undefined) this.out.taken.set(key, known);
    }
    const unnamed = !IDENTITY[kind].some((key) => gives(key) || this.out.taken.has(key));
    if (this.wants('fund') !== undefined && (unnamed || kind === 'fund_holding')) {
      const could = this.free().filter(({ value }) => isFundLike(value) && !isOurs(value));
      const fund = this.bestOf('fund', could);
      if (fund !== undefined) this.out.taken.set('fund', fund);
    }
    if (this.wants('client')?.required === true) {
      const client = clientOver(this.input.facts, file.names);
      if (client !== undefined) this.out.taken.set('client', client);
    }
    if (this.wants('vehicle') !== undefined) {
      // A shorter name of the fund just taken is no vehicle of ours.
      const fund = firstWord(this.out.taken.get('fund')?.value ?? '');
      const isLike = ({ value }: Fact): boolean =>
        isVehicleLike(value) && (isOurs(value) || firstWord(value) !== fund);
      // Nobody but one of our vehicles plans what to commit: a name of a row of them is enough.
      const isPlan = kind === 'commitment_plan';
      const could = this.free().filter(
        (fact) => isLike(fact) || (isPlan && trustOf(fact) === 0 && isOneVehicle(fact.value)),
      );
      const vehicle = this.bestOf('vehicle', could);
      if (vehicle !== undefined) this.out.taken.set('vehicle', vehicle);
    }
    if (!unnamed || this.out.taken.has('fund') || this.wants('company') === undefined) return;
    // "Sample Water Testing CV" is a vehicle, and the title names the one company it holds.
    const held = this.out.taken.get('vehicle')?.value ?? '';
    const company =
      this.companyOver() ?? this.input.facts.names.find(({ value }) => isAssetOf(value, held));
    if (company !== undefined) this.out.taken.set('company', company);
  }

  /** What the notices or the flows are, from what the sheet is called: "Capital calls 2026". */
  private takeType(field: BookField): void {
    const { key, domain = '' } = field;
    const { table, facts, file, hasColumn } = this.input;
    if (key === 'flowType' && !hasColumn('amount')) return;
    const words = wordsOfList(file, domain);
    const own = new Map([...words].filter(([word]) => !SUBJECTS.has(word)));
    const named: Fact[] = [
      ...(facts.titles ?? titlesOf(table)).map((value) => ({
        value,
        from: 'the title over the table',
      })),
      ...tabAndFile(table, file.fileName).map(({ text, from }) => ({ value: text, from })),
    ];
    // Where the title says what a minus is, the sign of each amount is its type.
    const areSigned = key === 'flowType' && this.hasBothSigns();
    const saysSigns = facts.signs !== undefined || this.amountSaysSigns();
    if (areSigned && (saysSigns || named.some(({ value }) => OF_SIGNS.test(value)))) return;
    for (const { value, from } of named) {
      const code =
        termIn(value, own)?.code ??
        (key === 'flowType' ? wayOfTitle(termKey(value.replace(IN_BRACKETS, ' '))) : null);
      if (code === null) continue;
      if (!areSigned) this.out.taken.set(key, { value: code, from });
      // Under "Distributions" what went out is below zero. Under "Capital calls" either can be.
      else if (PAID_IN.includes(code)) this.need(field, whyBothSigns(from, value));
      return;
    }
  }

  /** Whether the heading over the amounts says it: "Contributions / (distributions)". */
  private amountSaysSigns(): boolean {
    const amount = this.input.recognition.columns.find(({ field }) => field === 'amount');
    return amount !== undefined && signsOfHeading(amount.column.heading.text) !== null;
  }

  /** Whether some of the amounts are above zero and some below, so that the sign says what they are. */
  private hasBothSigns(): boolean {
    const { table, recognition, file } = this.input;
    const { column } = recognition.columns.find((use) => use.field === 'amount') ?? {};
    const amount = bookField('cash_flow', 'amount');
    if (column === undefined || amount === undefined) return false;
    const signs = rowsUnder(table).map((row) => {
      const cell = table.grid.rows[row]?.[column.index];
      const value = cell === undefined ? null : readCell(amount, cell, PLAIN_STYLE, file).value;
      return value === null ? 0 : D(value).cmp(0);
    });
    return signs.includes(1) && signs.includes(-1);
  }

  /* ---- What is left ---- */

  /** A column that could hold the names, for the question about them to point at. */
  private maybeNames({ label }: BookField): string {
    const contents = contentsOf(this.input.table);
    for (const { column, field, strength, unknown } of this.input.recognition.columns) {
      const { filled = 0, numbers = 0, dates = 0, texts = [] } = contents.get(column.index) ?? {};
      const isOpen = unknown === true || (field === 'note' && strength === 'weak');
      const some = [...texts];
      if (!isOpen || filled === 0 || numbers + dates > 0) continue;
      if (some.some((text) => text.length > LONGEST_NAME)) continue;
      const shown = listed(some.slice(0, 2).map(quoted));
      return ` ${upper(columnWords(column))} says ${shown}: if those are the names, choose ${label} for that column.`;
    }
    return '';
  }

  /** The names around the table that could be of a party, the nearest first. */
  private namesAround({ party }: BookField): readonly Fact[] {
    if (party === undefined) return [];
    const { file } = this.input;
    const open = this.unlikeTaken();
    // "Sample Water Testing CV" begins like the company it holds, and is no other name of it.
    const ours =
      party === 'vehicle'
        ? this.free().filter((fact) => isOurs(fact.value) && !open.includes(fact))
        : [];
    return offered(
      [...open, ...ours].filter(({ value }) => couldBe(party, value)),
      file.workbook?.get(party) ?? file.elsewhere?.get(party),
    ).slice(0, 2);
  }

  /** The names that could be the answer: "The name of the file says "Trial Cedar": is that it?" */
  private namesBeside(field: BookField): string {
    const said = this.namesAround(field).map(({ value, from }) => `${from} says ${quoted(value)}`);
    const one = said.length === 1 ? 'is that it' : 'is it one of these';
    return said.length === 0 ? '' : ` ${upper(listed(said))}: ${one}?`;
  }

  /** That nothing gives a field. A name the title has is offered, and not said to be missing there. */
  private noneGives(field: BookField): string {
    const { names } = this.input.facts;
    const isInTitle = this.namesAround(field).some((fact) =>
      names.some((own) => own === fact && trustOf(own) === 0),
    );
    return `No column${isInTitle ? '' : ' and no title'} gives the ${inSentence(field.label)}.${this.namesBeside(field)}`;
  }

  /** Payments and values go on record without a vehicle. A tab that is called like one is asked about. */
  private askVehicle(): void {
    const { kind, gives, hasColumn } = this.input;
    const field = OF_A_VEHICLE.has(kind) ? this.wants('vehicle') : undefined;
    const has = (key: string): boolean => gives(key) || this.out.taken.has(key);
    if (field === undefined || !IDENTITY[kind].some(has)) return;
    const areCompanies = has('company') && !hasColumn('fund');
    const ours = this.free().filter(({ value }) => couldBeOurs(value, areCompanies));
    if (new Set(ours.map(({ value }) => normalizeName(value))).size !== 1) return;
    this.need(field, this.noneGives(field));
  }

  /** The day in the name of a tab or a file, for the question when all of a list was paid. */
  private dayBeside({ key, type }: BookField): string {
    const { table, file } = this.input;
    return type === 'date' && key === 'date' ? paidOnThat(tabAndFile(table, file.fileName)) : '';
  }

  private ask(): void {
    const { kind, gives } = this.input;
    const identity = IDENTITY[kind];
    const [main] = identity.flatMap((key) => this.wants(key) ?? []);
    if (
      main !== undefined &&
      main.required !== true &&
      !identity.some((key) => gives(key) || this.out.taken.has(key))
    )
      this.need(
        main,
        `No heading and no title says what the rows are of. Name the ${inSentence(main.label)} here if it is one for them all, or say which column holds the names.${this.maybeNames(main) || this.namesBeside(main)}`,
      );
    for (const field of this.open) {
      if (field.required !== true || field.key === DAY_OF[kind]) continue;
      if (this.out.taken.has(field.key)) continue;
      this.need(field, `${this.noneGives(field)}${this.dayBeside(field)}`);
    }
    this.askVehicle();
    const wanted = this.wants(WANTED_WHEN_NEW[kind] ?? '');
    if (wanted !== undefined) {
      const one = BOOK_KIND_SPECS[kind].label.toLowerCase();
      const { columns } = this.input.recognition;
      const maybe = columns.find(({ couldBe }) => couldBe?.field === wanted.key)?.couldBe;
      const none = `No column gives it, and a ${one} that is not on record yet needs one.`;
      this.need(wanted, maybe?.asked ?? this.input.facts.asks?.[wanted.key] ?? none);
    }
  }
}

/** Finds what holds for every row of a table outside it, and what must be asked. */
export const takeFacts = (input: FactsInput): FactsTaken => new Taker(input).run();

/** The words of a field for a sentence. */
export const labelOf = (kind: BookKind, key: string): string =>
  inSentence(bookField(kind, key)?.label ?? key);
