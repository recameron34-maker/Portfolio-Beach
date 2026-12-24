import { D } from '@pb/calc';
import type {
  BookChoices,
  BookColumn,
  BookFinding,
  BookKind,
  BookPlace,
  BookScale,
  BookSheet,
  BookSheetChoice,
} from '@pb/contracts';
import {
  BOOK_KIND_SPECS,
  Unlisted,
  answerTo,
  bookField,
  inSentence,
  mainFields,
  samePlace,
  scaleOf,
  typedAnswer,
} from '@pb/validation';
import type { BookFileReading, BookLists, BookReadRow } from '@pb/validation';
import { parseCellReference } from '@pb/xlsx';
import { doubtsOf, undoubted } from './answers.js';
import {
  byReason,
  cents,
  headings,
  joined,
  placed,
  plus,
  typedValue,
  unitOf,
  unplaced,
} from './book-facts.js';
import type { Fact, Placed, Said } from './book-facts.js';
import { byAccount } from './by-account.js';
import type { OwnName } from './by-account.js';
import { PAPER_KINDS } from './figures.js';
import type { PaperKind } from './figures.js';
import { heldCompanies, saidOf } from './held.js';
import type { HeldCompany } from './held.js';
import { titlesOf } from './kind.js';
import { AT_THE_HEAD } from './names.js';
import type { Paper } from './paper.js';
import { cellsOn, pageCell, placesOn } from './pieces.js';
import type { PaperPlace } from './pieces.js';
import { settlePeriod } from './period-parts.js';
import { readPointed } from './pointed.js';
import type { PointedFigure } from './pointed.js';
import { NOTHING_TO_READ, blankNotes, openPaper, papersIn } from './read.js';
import type { OpenPaper } from './read.js';
import { NOT_STATED, gap } from './reading.js';
import type { PaperCheck, PaperReading, ReadFigure } from './reading.js';
import { standsOn } from './remembered.js';
import type { RememberedLabel } from './remembered.js';
import { ended, grouped, listed, pagesSaid } from './say.js';

/*
 * A paper as rows of the book (decision 0041, D10). A statement, a notice or a report says what a
 * row of a workbook says, so it becomes the same rows and goes the same way: checked, linked to
 * the record, approved by a person, written. Each value keeps the page it stands on, and the sheet
 * keeps the words it was read from. A figure that something on the paper speaks against is shown
 * and holds the row until a person says to take it as printed or to leave it out. A figure the
 * paper does not give is a gap, with the reason when there is one. A person who sees it on the page
 * points at it, and it goes to its field from there (D41).
 */

export interface BookPaperInput {
  fileName: string;
  paper: Paper;
  choices?: BookChoices | undefined;
  lists: BookLists;
  /** Taken only when neither the paper nor the person names a currency, and said so. */
  bookCurrency: string;
  /** The vehicle or client of ours a name means by the record, or is close to; left out, none is known. */
  whose?: ((name: string) => OwnName | null) | undefined;
  /** What is remembered for the manager of a paper; left out, nothing is. */
  remembered?: ((paper: PaperOf) => readonly RememberedLabel[]) | undefined;
}

/** Whose paper it is, as it says itself or as a person says of it. */
export interface PaperOf {
  kind: PaperKind;
  fund: string | null;
  company: string | null;
  manager: string | null;
}

type Read = Pick<BookFileReading, 'rows'> & { sheet: BookSheet };

export function readBookPaper(input: BookPaperInput): BookFileReading {
  const papers = papersOf(input);
  const read = papers.map(readEach);
  const all = read.flatMap(({ papers: some }) => some);
  const sheets = all.map(({ sheet }) => sheet);
  return {
    sheets: papers[0]?.unlisted.askUnder(sheets) ?? sheets,
    rows: all.flatMap(({ rows }) => rows),
    findings: read.flatMap(({ findings }) => findings),
  };
}

/** The papers a file holds, each by the name of its sheet with what a person said of it. */
export function papersOf(input: BookPaperInput): SheetInput[] {
  const papers = papersIn(input.paper);
  const lists = { lists: input.lists, terms: new Map() };
  const unlisted = new Unlisted(lists, input.choices?.sheets ?? []);
  // A sheet's name is what the person's choices go by, and may have 200 letters.
  const file = input.fileName.replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 160);
  return papers.map((paper) => {
    const name = papers.length === 1 ? file : `${file}, ${pageWords(pagesOf(paper))}`;
    const choice = choiceOf(input, name);
    return { ...input, name, paper, file: input.paper, choice, unlisted };
  });
}

const choiceOf = ({ choices }: BookPaperInput, name: string): BookSheetChoice | undefined =>
  choices?.sheets?.find(({ sheet }) => sheet === name);

/**
 * A paper as one sheet, or with a sheet for each account it gives (D41). What a person said of the
 * paper as a whole, its kind and how its amounts are written, holds for each account until they
 * say otherwise of that one.
 */
export function readEach(input: SheetInput): { papers: Read[]; findings: BookFinding[] } {
  const opened = openAs(input);
  const parted =
    opened === null
      ? null
      : byAccount(opened.reading, input.name, {
          whose: input.whose ?? (() => null),
          said: (sheet) => choiceOf(input, sheet)?.use,
        });
  if (opened === null || parted === null)
    return { papers: [readOne(input, opened?.reading ?? null)], findings: [] };
  const { whole, accounts, finding } = parted;
  const { currency } = opened.reading;
  const papers = [
    whole.use || whole.finding === null
      ? readOne(input, opened.reading)
      : leftOut(input.name, opened.reading, [whole.finding]),
    ...accounts.map(({ name, account, known, use, finding: why }): Read => {
      const own: SheetInput = { ...input, name, choice: withPaper(input, choiceOf(input, name)) };
      const reading = use ? readFor(own, input, opened, account.name) : null;
      const read =
        reading === null
          ? leftOut(name, opened.reading, why === null ? [LEFT_OUT] : [why])
          : readOne(own, reading);
      const { name: called, page, amount } = account;
      const sheet = {
        ...read.sheet,
        account: { of: input.name, name: called, page, amount, currency, known },
      };
      return { ...read, sheet };
    }),
  ];
  return { papers, findings: [finding] };
}

/** What was said of the paper as a whole, under what was said of one account of it. */
function withPaper(
  { choice: paper }: SheetInput,
  own: BookSheetChoice | undefined,
): BookSheetChoice | undefined {
  if (paper === undefined) return own;
  const { kind, scale, fixed = {} } = paper;
  const said = Object.entries(fixed).filter(([key]) => OF_THE_PAPER.has(key));
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(scale === undefined ? {} : { scale }),
    ...(own ?? { sheet: paper.sheet, use: true }),
    fixed: { ...Object.fromEntries(said), ...own?.fixed },
  };
}
/** Answers that hold for every account of a paper: whose it is does not. */
const OF_THE_PAPER = new Set(['noticeType', 'currency']);

/** One account's own reading. Said to be a paper of another kind, it is read as that. */
function readFor(
  own: SheetInput,
  whole: SheetInput,
  opened: OpenPaper,
  account: string,
): PaperReading | null {
  const asWhole =
    own.choice?.kind === whole.choice?.kind &&
    noticeTypeSaid(own.choice) === noticeTypeSaid(whole.choice);
  return (asWhole ? opened : openAs(own))?.readFor(account) ?? null;
}

/** The pages a paper has in its file, in order. */
const pagesOf = ({ lines, blankPages }: Paper): number[] =>
  [...new Set([...lines.map(({ page }) => page), ...blankPages])].toSorted((a, b) => a - b);

/** "page 3", "pages 3 to 5", or "pages 1 and 4" of a paper that another one interrupts. */
const pageWords = (pages: readonly number[]): string =>
  `${pages.length > 1 ? 'pages' : 'page'} ${pagesSaid(pages)}`;

const say = (
  code: string,
  severity: BookFinding['severity'],
  message: string,
  field: string | null = null,
  cell: string | null = null,
): BookFinding => ({ code, severity, message, field, cell });

/** The code of what is said of a name no label gives: whoever finds it on record can leave it unsaid. */
export const NAME_AT_HEAD = 'name_at_head';
const doubtCode = (why: string): string => (why === AT_THE_HEAD ? NAME_AT_HEAD : 'unsure');
/** The code of what is said of a paper without a word on it: its figures are typed beside its pages. */
const ONLY_PICTURES = 'only_pictures';
const noteCode = (note: string, code: string): string =>
  note === NOTHING_TO_READ ? ONLY_PICTURES : code;

/* ---- What it is ---- */

export const AS_BOOK: Readonly<Record<PaperKind, BookKind>> = {
  capital_account: 'statement',
  capital_call: 'notice',
  distribution: 'notice',
  company_report: 'quarter',
  fund_report: 'fund_holding',
};
const AS_PAPER: Readonly<Partial<Record<BookKind, PaperKind>>> = {
  statement: 'capital_account',
  quarter: 'company_report',
  fund_holding: 'fund_report',
};
const NOTICE_TYPES = {
  capital_call: 'notice_type.capital_call',
  distribution: 'notice_type.distribution',
} as const;

export interface SheetInput extends BookPaperInput {
  name: string;
  /** The whole file the paper is in: what a person points at may stand on a page of none. */
  file: Paper;
  choice: BookSheetChoice | undefined;
  /** What the paper says for a field with a list that the list does not have. */
  unlisted: Unlisted;
  /** What its tab says it is, where a sheet has no title of its own. */
  told?: PaperKind;
}

const LEFT_OUT = say('left_out', 'note', 'You left it out.');

/** A sheet that gives no row, with the reason. */
function leftOut(name: string, reading: PaperReading | null, findings: BookFinding[]): Read {
  const kind = reading?.kind ?? null;
  return {
    sheet: {
      name,
      use: false,
      kind: kind === null ? null : AS_BOOK[kind],
      confidence: kind === null ? 'unsure' : 'sure',
      headerRow: null,
      scale: '1',
      columns: [],
      fixed: [],
      needs: [],
      skipped: [],
      totals: [],
      findings,
      rowCount: kind === null ? 0 : 1,
    },
    rows: [],
  };
}

function readOne(input: SheetInput, reading: PaperReading | null): Read {
  const { name, paper, choice } = input;
  const wanted = choice?.kind;
  const kind = reading?.kind ?? null;
  const left = (findings: BookFinding[]): Read => leftOut(name, reading, findings);
  if (choice?.use === false) return left([LEFT_OUT]);
  if (reading === null) {
    const other = inSentence(BOOK_KIND_SPECS[wanted ?? 'statement'].plural);
    const what = paper.isSheet === true ? 'A sheet laid out as a page' : 'A PDF';
    return left([
      say(
        'not_a_paper',
        'warning',
        `${what} is read as a capital account statement, a capital notice, a company quarter or fund holdings, and not as ${other}.`,
      ),
    ]);
  }
  if (kind === null)
    return left(
      reading.notes.map((note) => say(noteCode(note, 'not_recognized'), 'warning', note)),
    );
  const titled = wanted !== undefined || input.told !== undefined || titlesOf(paper).length > 0;
  return new PaperSheet(input, reading, kind, titled).run();
}

/**
 * The paper read as what it is, and once more by what is remembered for its manager where words of
 * that stand on it (D41). Who its manager is only the paper says, or a person of it.
 */
export function openAs(input: SheetInput): OpenPaper | null {
  const { paper, choice, remembered } = input;
  const opened = openFor(input, []);
  const kind = opened?.reading.kind ?? null;
  if (opened === null || kind === null || remembered === undefined) return opened;
  const { fund, company, manager } = opened.reading;
  const labels = remembered({
    kind,
    fund: saidFor(choice, 'fund') ?? fund.value,
    company: saidFor(choice, 'company') ?? company.value,
    manager: saidFor(choice, 'sponsor') ?? manager.value,
  });
  const here = labels.filter((one) => one.paperKind === kind && standsOn(paper, one));
  return here.length === 0 ? opened : openFor(input, here);
}

/** The paper read as what the person says it is, or as what it says itself; null for what no paper is. */
function openFor(
  { paper, choice, told, ...from }: SheetInput,
  remembered: readonly RememberedLabel[],
): OpenPaper | null {
  const wanted = choice?.kind;
  const as = wanted === undefined ? undefined : AS_PAPER[wanted];
  if (as !== undefined) return openPaper(paper, { as, remembered });
  if (wanted !== undefined && wanted !== 'notice') return null;
  const type = typedAnswer('notice', 'noticeType', noticeTypeSaid(choice), from)?.value;
  for (const notice of ['capital_call', 'distribution'] as const)
    if (type === NOTICE_TYPES[notice]) return openPaper(paper, { as: notice, remembered });
  const own = openPaper(paper, { ...(told === undefined ? {} : { as: told }), remembered });
  const { kind } = own.reading;
  if (wanted !== 'notice' || kind === 'capital_call' || kind === 'distribution') return own;
  // A notice that does not say which: the one it has more figures for.
  const call = openPaper(paper, { as: 'capital_call', remembered });
  const payment = openPaper(paper, { as: 'distribution', remembered });
  const count = ({ reading: { figures } }: OpenPaper): number =>
    Object.values(figures).filter(({ value }) => value !== null).length;
  return count(payment) > count(call) ? payment : call;
}

/** What a person said of a field, or pointed at for it, in the words they gave. */
function saidFor(choice: BookSheetChoice | undefined, field: string): string | null {
  const typed = choice?.fixed?.[field];
  if (typed !== undefined) return typed;
  const at = choice?.pointed?.find((one) => one.field === field);
  return at?.typed ?? at?.pieces?.map(({ words }) => words).join(' ') ?? null;
}
const noticeTypeSaid = (choice: BookSheetChoice | undefined): string =>
  saidFor(choice, 'noticeType') ?? '';

/* ---- What it says ---- */

/** What a notice says its money is for: the record keeps it as a note. */
const PARTS = new Set(
  (
    'investments management_fees partnership_expenses other return_of_capital realized_gain ' +
    'income withheld carried_interest'
  ).split(' '),
);
/** The dates that decide what a figure counts for. Another date is only looked at. */
const DECIDING = new Set(['asOf', 'periodEnd', 'dueDate']);
const YOU = 'you';
/** The figures of a fund's holding that need a day. */
const OF_A_DAY = ['cost', 'value', 'ownership'];

/** What a paper names beside its figures: what it is, and whom it is about. */
const NAMED = ['type', 'fund', 'vehicle', 'company', 'sponsor'];

/**
 * The letters a person's answers go by: each figure's place among all that papers of this kind can
 * say. It moves neither with what one paper leaves out nor with another answer, so what was said
 * of a figure is never taken for the one beside it.
 */
function lettersOf(kind: BookKind): ReadonlyMap<string, string> {
  const figures = Object.values(PAPER_KINDS).filter((spec) => AS_BOOK[spec.kind] === kind);
  const keys = figures.flatMap((spec) => spec.figures.map(({ key }) => key));
  return new Map([...new Set([...NAMED, ...keys])].map((key, index) => [key, letterAt(index)]));
}

/** A company of a fund's report with what is said of it. */
interface OfCompany extends HeldCompany {
  /** Its own row on a sheet; its place in the list of a paper. */
  row: number;
  /** Its name, where the paper has it. */
  named: Fact;
  facts: Fact[];
}

class PaperSheet {
  private readonly kind: BookKind;
  private readonly findings: BookFinding[] = [];
  /** What is said beside the one row of a statement, a notice or a company's report. */
  private readonly beside: BookFinding[] = [];
  private readonly needs: BookSheet['needs'] = [];
  private readonly given = new Map<string, string>();
  private readonly pointed: PointedFigure[];
  /** What the paper adds up to, of the figures that are still the reader's own. */
  private readonly checks: readonly PaperCheck[];
  private readonly facts: Fact[];
  /** The companies a fund's report lists, each a row of its own. */
  private readonly companies: readonly OfCompany[];
  private readonly placeOf: (figure: Pick<ReadFigure, 'page' | 'quote'>) => PaperPlace | null;
  private readonly cellOf: (figure: Pick<ReadFigure, 'page' | 'quote'>) => string | null;
  private readonly unit: BookScale | null;
  /** The unit of some of its amounts is open. */
  private readonly isUnitOpen: boolean;
  private readonly asPrinted: string | null;

  constructor(
    private readonly input: SheetInput,
    private readonly reading: PaperReading,
    private readonly paperKind: PaperKind,
    private readonly titled: boolean,
  ) {
    this.kind = AS_BOOK[paperKind];
    this.unit = scaleOf(input.choice);
    this.asPrinted = answerTo(input.choice, 'asPrinted');
    this.placeOf = placesOn(input.file);
    this.cellOf = cellsOn(input.file);
    this.sayKind();
    this.takeAnswers();
    this.pointed = this.takePointed();
    const own = this.place(this.said());
    const [stand, fallen] = this.checksBeside(own);
    this.checks = stand;
    const reasons = fallen.flatMap(({ about }) => about?.why ?? []);
    this.facts = this.withPointed(own).map((fact) => ({
      ...fact,
      figure: undoubted(fact.figure, reasons),
    }));
    this.companies = this.isOneRow() ? [] : this.companiesHeld();
    this.isUnitOpen = this.all().some(
      ({ field, figure }) => field !== null && doubtsOf(figure.why).unit !== null,
    );
  }

  run(): Read {
    this.sayNotes();
    const currency = this.settleCurrency();
    const rows = this.isOneRow() ? this.oneRow(currency.value) : this.holdings(currency.value);
    return {
      sheet: {
        name: this.input.name,
        use: true,
        kind: this.kind,
        confidence: this.titled ? 'sure' : 'likely',
        headerRow: null,
        scale: this.scale(),
        columns: this.columns(),
        fixed: [
          ...[...this.given].map(([field, value]) => ({ field, value, from: YOU })),
          ...(this.given.has('currency') || this.isPointed('currency') || !this.hasAmounts()
            ? []
            : [{ field: 'currency', ...currency }]),
        ],
        needs: this.needs,
        skipped: [],
        totals: this.totals(),
        findings: this.findings,
        rowCount: rows.length,
      },
      rows,
    };
  }

  /** It is a sheet of a workbook, read by its labels as a paper is. */
  private get isSheet(): boolean {
    return this.input.file.isSheet === true;
  }

  /** A statement, a notice or a company's report is one row; the holdings of a fund are many. */
  private isOneRow(): boolean {
    return this.kind !== 'fund_holding';
  }

  /** Everything it says: of itself, and of each company it lists. */
  private all(): Fact[] {
    return [...this.facts, ...this.companies.flatMap(({ facts }) => facts)];
  }

  /** A list of the names of companies has no amounts, and so no currency. */
  private hasAmounts(): boolean {
    return this.isOneRow() || this.amounts().length > 0;
  }

  /** The amounts that go to the record: what a fund's report says of the fund itself has no place there. */
  private amounts(): Fact[] {
    return this.all().filter(
      ({ type, figure, of }) =>
        type === 'money' && figure.value !== null && (this.isOneRow() || of !== undefined),
    );
  }

  private isPointed(field: string): boolean {
    return this.pointed.some((one) => one.field === field);
  }

  /* ---- The paper as a whole ---- */

  private sayKind(): void {
    if (this.titled) return;
    const what = inSentence(PAPER_KINDS[this.paperKind].label);
    this.findings.push(
      say(
        'kind_by_figures',
        'warning',
        `Nothing on the paper says what it is. It is taken for a ${what} because it gives ${listed(this.reading.evidence)}.`,
      ),
    );
  }

  private sayNotes(): void {
    const pictures = new Set([...blankNotes(this.input.paper), NOTHING_TO_READ]);
    for (const note of this.reading.notes)
      this.findings.push(
        say(noteCode(note, 'paper_note'), pictures.has(note) ? 'warning' : 'note', note),
      );
  }

  private takeAnswers(): void {
    for (const [key, text] of Object.entries(this.input.choice?.fixed ?? {})) {
      const answer = typedAnswer(this.kind, key, text, this.input);
      if (answer === null) continue;
      if (answer.value !== null) {
        this.given.set(key, answer.value);
        continue;
      }
      const label = inSentence(bookField(this.kind, key)?.label ?? key);
      const message = `Your answer for the ${label} was not used. ${answer.why}`;
      this.findings.push(say('answer_unread', 'warning', message, key));
    }
  }

  /** What a person pointed at on its pages. What they typed for the same field goes before it. */
  private takePointed(): PointedFigure[] {
    const { file, lists, bookCurrency, choice } = this.input;
    const asked = (choice?.pointed ?? []).filter(({ field }) => !this.given.has(field));
    const { figures, inVain } = readPointed({
      file,
      kind: this.kind,
      paperKind: this.paperKind,
      pointed: asked,
      lists,
      bookCurrency,
    });
    for (const { field, page, why, typed } of inVain) {
      const label = inSentence(bookField(this.kind, field)?.label ?? field);
      const did = typed ? 'typed' : 'pointed at';
      const message = `What you ${did} for the ${label} was not used: ${why}`;
      this.findings.push(say('pointed_unread', 'warning', message, field, pageCell(page)));
    }
    return figures;
  }

  /**
   * What the paper adds up to, and what of it no longer holds: a sum over a figure that a person
   * put another in the place of. Whether the row adds up is asked again when it is compared.
   */
  private checksBeside(facts: readonly Fact[]): [PaperCheck[], PaperCheck[]] {
    const replaced = new Set(
      facts.flatMap(({ key, field, figure }) => {
        const other = this.pointed.find((one) => one.field === field)?.figure;
        return other === undefined || other.value === figure.value ? [] : [key];
      }),
    );
    const isGone = ({ about }: PaperCheck): boolean =>
      about?.keys.some((key) => replaced.has(key)) === true;
    const { checks } = this.reading;
    return [checks.filter((one) => !isGone(one)), checks.filter(isGone)];
  }

  /** The currency of its amounts, with what says so. */
  private settleCurrency(): { value: string; from: string } {
    const { bookCurrency } = this.input;
    const own = this.pointed.find(({ field }) => field === 'currency')?.figure.value;
    if (own) return { value: own, from: 'the paper' };
    const [currency, ...others] = new Set(
      [this.reading.currency, ...this.pointed.map((one) => one.currency)].filter(
        (one) => one !== null,
      ),
    );
    const isMixed = others.length > 0 && !this.given.has('currency');
    if (currency !== undefined && !isMixed) return { value: currency, from: 'the paper' };
    const from = 'the currency of the book, because the paper names none';
    const amounts = this.amounts();
    if (amounts.length === 0 || this.given.has('currency')) return { value: bookCurrency, from };
    if (isMixed || amounts.some(({ figure }) => !doubtsOf(figure.why).currency)) {
      const reason = 'The paper\u2019s figures are in more than one currency.';
      this.need('currency', 'Currency', reason);
      this.beside.push(
        say('currency_unsure', 'error', `${reason} Say which it is, and correct the others.`),
      );
      return { value: bookCurrency, from };
    }
    this.findings.push(
      say(
        'currency_of_book',
        'warning',
        `The paper does not name its currency. Its amounts are taken in ${bookCurrency}, the currency of the book.`,
        'currency',
      ),
    );
    return { value: bookCurrency, from };
  }

  /* ---- Its figures ---- */

  /** Everything the paper is read for, in the order the record has it. */
  private said(): Said[] {
    const { fund, investor, company, manager, figures } = this.reading;
    const name = (field: string, figure: ReadFigure, goes = true): Said[] => {
      const spec = bookField(this.kind, field);
      if (spec === undefined) return [];
      return [
        { key: field, heading: spec.label, type: 'name', figure, field: goes ? field : null },
      ];
    };
    // What a fund calls for a company is still a call of the fund; a quarter is the company's own.
    const ofFund =
      this.kind !== 'quarter' &&
      (fund.value !== null ||
        this.given.has('fund') ||
        this.pointed.some(({ field }) => field === 'fund'));
    const parties = [
      ...name('fund', fund),
      // A company's quarter is the same for every vehicle that holds it.
      ...(this.kind === 'quarter' ? [] : name('vehicle', investor)),
      ...(this.kind === 'fund_holding' ? [] : name('company', company, !ofFund)),
      ...name('sponsor', manager),
    ];
    // What a total of the period is made of goes to its field, where it is added up.
    const period = settlePeriod(this.reading);
    const own = PAPER_KINDS[this.paperKind].figures.map(({ key, label, kind, record }): Said => {
      const asRead = { field: record?.field ?? null, figure: figures[key] ?? gap(), isOff: false };
      const { field, figure, isOff } = period.get(key) ?? asRead;
      return { key, heading: isOff ? `${label} (taken off)` : label, type: kind, figure, field };
    });
    const all = [...this.noticeType(), ...parties, ...own];
    const order = BOOK_KIND_SPECS[this.kind].fields.map(({ key }) => key);
    const placeOf = ({ field }: { field: string | null }): number =>
      field === null ? order.length : order.indexOf(field);
    return all.toSorted((a, b) => placeOf(a) - placeOf(b));
  }

  private noticeType(): Said[] {
    if (this.paperKind !== 'capital_call' && this.paperKind !== 'distribution') return [];
    const code = NOTICE_TYPES[this.paperKind];
    const listedIn = this.input.lists.get('notice_type')?.some((term) => term.code === code);
    const [title] = titlesOf(this.input.paper);
    // Which of the two a picture is, nothing says: that is asked.
    const isTold = listedIn === true && this.input.paper.lines.length > 0;
    const figure: ReadFigure = {
      ...gap(),
      value: isTold ? code : null,
      page: title?.page ?? null,
      quote: title?.text ?? null,
      sure: true,
      why: null,
    };
    return [{ key: 'type', heading: 'Type', type: 'term', figure, field: 'noticeType' }];
  }

  private place(facts: readonly Said[]): Fact[] {
    const letters = lettersOf(this.kind);
    return facts.map((said): Fact => {
      const letter = said.figure.value === null ? undefined : letters.get(said.key);
      if (letter === undefined)
        return { ...said, letter: null, moved: false, place: null, cell: null };
      const fact = { ...said, letter, ...this.standing(said.figure) };
      const to = this.input.choice?.columns?.[letter];
      const known = to === null || (to !== undefined && bookField(this.kind, to) !== undefined);
      return known ? { ...fact, field: to, moved: true } : { ...fact, moved: false };
    });
  }

  /** Where a figure stands: on its page, and what it is found by. */
  private standing(figure: ReadFigure): Pick<Fact, 'place' | 'cell'> {
    return { place: this.placeOf(figure), cell: this.cellOf(figure) };
  }

  /**
   * The figures with those a person pointed at, each in its field. What the reader had for the
   * field is left out and stays listed; what it had at the same place under no field is the same
   * figure, and is told once.
   */
  private withPointed(facts: readonly Fact[]): Fact[] {
    if (this.pointed.length === 0) return [...facts];
    const { fields } = BOOK_KIND_SPECS[this.kind];
    const first = lettersOf(this.kind).size;
    const taken = new Set(this.pointed.map(({ field }) => field));
    const own = facts.flatMap((fact): Fact[] => {
      if (fact.field !== null && taken.has(fact.field))
        return [{ ...fact, field: null, moved: true }];
      const isTold =
        fact.field === null &&
        this.pointed.some(
          ({ figure, place }) =>
            figure.page === fact.figure.page &&
            place !== null &&
            fact.place !== null &&
            samePlace(place, fact.place),
        );
      return isTold ? [] : [fact];
    });
    const pointed = this.pointed.map(({ field, heading, type, figure, place }): Fact => {
      const letter = letterAt(first + fields.findIndex(({ key }) => key === field));
      const key = `pointed ${field}`;
      const cell = this.cellOf(figure);
      return { key, heading, type, figure, field, letter, moved: true, place, cell, pointed: true };
    });
    return [...own, ...pointed];
  }

  private columns(): BookColumn[] {
    return this.facts.flatMap(({ letter, heading, field, type, figure, place, cell, pointed }) =>
      letter === null
        ? []
        : [
            {
              letter,
              heading,
              field,
              scale: type === 'money' ? (this.givenUnit(figure) ?? unitOf(figure) ?? '1') : '1',
              samples: figure.quote === null ? [] : [figure.quote],
              ...(this.isSheet ? (cell === null ? {} : { cell }) : pageOf(figure)),
              ...(place === null ? {} : { place }),
              ...(pointed === undefined ? {} : { pointed }),
            },
          ],
    );
  }

  /** The unit its amounts are printed in, when they share one. */
  private scale(): BookScale {
    if (this.unit !== null) return this.unit;
    const units = new Set(
      this.all().flatMap(({ type, figure }) =>
        type === 'money' && figure.ownUnit !== true ? (unitOf(figure) ?? []) : [],
      ),
    );
    const [only, ...others] = units;
    return only === undefined || others.length > 0 ? '1' : only;
  }

  /**
   * The unit a person gave, for the amounts it is said of: those whose unit is open, or where none
   * is, all that are printed without one.
   */
  private givenUnit({ why, ownUnit }: ReadFigure): BookScale | null {
    const isMeant = this.isUnitOpen ? doubtsOf(why).unit !== null : ownUnit !== true;
    return isMeant ? this.unit : null;
  }

  /** A figure as the record writes it. */
  private canonical({ type, figure }: Pick<Fact, 'type' | 'figure'>): string | null {
    const { value, amount } = figure;
    if (value === null) return null;
    if (type === 'money') {
      const unit = this.givenUnit(figure);
      const whole = unit === null ? amount : D(value).times(unit).toFixed();
      return whole === null ? null : cents(whole);
    }
    return type === 'percent' || type === 'multiple' ? D(value).toFixed() : value;
  }

  /* ---- A statement, a notice, a company's quarter ---- */

  private oneRow(currency: string): BookReadRow[] {
    const values = new Map<string, Placed>();
    const kept = this.lookAt(this.facts.filter(({ field }) => !this.given.has(field ?? '')));
    const added = new Map<string, Fact[]>();
    for (const fact of kept) {
      const value = this.canonical(fact);
      if (fact.field === null || value === null) continue;
      const before = values.get(fact.field);
      if (before === undefined) values.set(fact.field, placed(value, fact));
      else if (fact.type === 'money') values.set(fact.field, plus(before, value, fact.figure));
      else continue;
      added.set(fact.field, [...(added.get(fact.field) ?? []), fact]);
    }
    if (!values.has('currency')) values.set('currency', unplaced(currency));
    this.addNote(values, this.note(kept));
    for (const [field, value] of this.given) values.set(field, typedValue(value));
    this.sayChecks();
    for (const [field, facts] of added) {
      if (facts.length < 2) continue;
      const label = inSentence(bookField(this.kind, field)?.label ?? field);
      const message = `${headings(facts, true)} are added up as the ${label}.`;
      this.beside.push(say('added_up', 'note', message));
    }
    this.askMissing(values);
    this.sayGaps(kept);
    this.sayOthers(this.beside);
    return [this.row(this.rowOfMain(values), values, this.beside)];
  }

  /**
   * The row of a sheet that the figure it is about stands on: that is what a person looks for in
   * the workbook. The lines of a page have no numbers to look for.
   */
  private rowOfMain(values: ReadonlyMap<string, Placed>): number {
    if (!this.isSheet) return 1;
    const inOrder = [...mainFields(this.kind).toReversed(), ...values.keys()];
    const rows = inOrder.map((key) => rowOf(values.get(key)?.cell ?? null));
    return rows.find((row) => row !== null) ?? 1;
  }

  /** What the money is for, behind the note a person pointed at. */
  private addNote(values: Map<string, Placed>, note: string | null): void {
    if (note === null) return;
    const own = values.get('note');
    const first = own === undefined ? '' : `${own.value}${/[.!?]$/.test(own.value) ? '' : '.'} `;
    values.set('note', { ...(own ?? unplaced(note)), value: `${first}${note}` });
  }

  /** A row of the record from its values, in the order the record has its fields. */
  private row(
    row: number,
    values: ReadonlyMap<string, Placed>,
    findings: BookFinding[],
  ): BookReadRow {
    const fields = BOOK_KIND_SPECS[this.kind].fields.flatMap(({ key }) => {
      const said = values.get(key);
      return said === undefined ? [] : [{ key, ...said }];
    });
    const read = {
      sheet: this.input.name,
      row,
      kind: this.kind,
      values: Object.fromEntries(fields.map(({ key, value }) => [key, value])),
      cells: Object.fromEntries(
        fields.flatMap(({ key, cell }) => (cell === null ? [] : [[key, cell]])),
      ),
      findings,
    };
    // A row of a sheet says its cells and no more: the words, places and answers are those of a paper.
    if (this.isSheet) return read;
    const pointed = fields.flatMap(({ key, pointed: is }) => (is === undefined ? [] : [key]));
    const byHand = fields.flatMap(({ key, byHand: is }) => (is ? [key] : []));
    return {
      ...read,
      // Two figures that are added up are checked against the words of both.
      words: Object.fromEntries(
        fields.flatMap(({ key, words }) => (words.length === 0 ? [] : [[key, words.join('; ')]])),
      ),
      places: Object.fromEntries(
        fields.flatMap(({ key, place }): [string, BookPlace][] =>
          place === null ? [] : [[key, place]],
        ),
      ),
      ...(pointed.length === 0 ? {} : { pointed }),
      ...(byHand.length === 0 ? {} : { byHand }),
    };
  }

  /** Says what is not certain, asks once about the figures, and gives back what goes on the row. */
  private lookAt(facts: readonly Fact[]): Fact[] {
    const doubted: { fact: Fact; why: string }[] = [];
    let unit: string | null = null;
    for (const fact of facts) {
      const { field, figure } = fact;
      if (field === null || figure.value === null || figure.why === null) continue;
      const doubts = doubtsOf(figure.why);
      unit ??= doubts.unit;
      if (doubts.rest === null) continue;
      if (!isDeciding(fact))
        this.beside.push(
          say(
            ...([doubtCode(doubts.rest), 'warning'] as const),
            `${headings([fact], true)}: ${doubts.rest}`,
            ...[field, fact.cell],
          ),
        );
      else doubted.push({ fact, why: doubts.rest });
    }
    if (unit !== null && this.unit === null) {
      this.need('scale', 'Amounts are in', unit);
      const message =
        'It is not settled whether the amounts are whole, in thousands or in millions.';
      this.beside.push(say('unit_unsure', 'error', message, 'scale'));
    }
    if (doubted.length === 0) return [...facts];
    const all = headings(
      doubted.map(({ fact }) => fact),
      false,
    );
    if (this.asPrinted === 'no') {
      this.beside.push(say('left_out', 'note', ended(`Left out at your word: ${all}`)));
      return facts.filter((fact) => !doubted.some((one) => one.fact === fact));
    }
    if (this.asPrinted === 'yes')
      this.beside.push(
        say('as_printed', 'warning', ended(`Taken as printed at your word: ${all}`)),
      );
    else {
      const reasons = byReason(doubted).map(([why, ones]) => `${headings(ones, true)}: ${why}`);
      const reason = reasons.join(' ');
      this.need('asPrinted', 'Figures to check on the paper', reason);
      this.beside.push(say('asked', 'error', reason, 'asPrinted'));
    }
    return [...facts];
  }

  private need(field: string, label: string, reason: string): void {
    this.needs.push({ field, label, reason });
  }

  private sayChecks(): void {
    for (const { name, agrees, says } of this.checks)
      this.beside.push(
        say(
          agrees ? 'check_agrees' : 'check_differs',
          agrees ? 'note' : 'warning',
          `${name}: ${says}`,
        ),
      );
  }

  /** Why a figure the record has a place for is not there, each reason once. */
  private sayGaps(facts: readonly Fact[]): void {
    const main = new Set(mainFields(this.kind));
    const asked = new Set(this.needs.map(({ field }) => field));
    const gaps = facts.flatMap((fact) => {
      const { field, figure } = fact;
      const { value, why, quote } = figure;
      if (field === null || value !== null || why === null) return [];
      // What a paper of its kind need not have is told only when there is more to say of it.
      const isPlain = why === NOT_STATED && quote === null;
      return isPlain && !main.has(field) ? [] : [{ fact, why }];
    });
    for (const [why, ones] of byReason(gaps)) {
      if (ones.every(({ field }) => asked.has(field ?? ''))) continue;
      const severity = ones.some(({ field }) => main.has(field ?? '')) ? 'warning' : 'note';
      const [is, was] = ones.length === 1 ? ['is', 'was'] : ['are', 'were'];
      const message =
        why === NOT_STATED ? `${was} not found on the paper.` : `${is} left out. ${why}`;
      this.beside.push(say('figure_gap', severity, `${headings(ones, true)} ${message}`));
    }
  }

  /** What the record cannot be without, asked with the reason the paper does not give it. */
  private askMissing(values: ReadonlyMap<string, unknown>): void {
    const { fields, oneOf } = BOOK_KIND_SPECS[this.kind];
    const ask = (field: string): void => {
      const { figure } = this.facts.find((fact) => fact.field === field) ?? { figure: gap() };
      // An amount whose unit is open is there, and the unit is what is asked.
      if (figure.value !== null && doubtsOf(figure.why).unit !== null) return;
      this.need(field, bookField(this.kind, field)?.label ?? field, figure.why ?? NOT_STATED);
    };
    // Of a group that one is enough of, the one a paper names is asked for, in the order of the form.
    const lacking = (oneOf ?? []).filter((group) => !group.some((key) => values.has(key)));
    const first = lacking.map((group) => group.find((key) => key !== 'investmentNumber'));
    for (const { key, required } of fields)
      if ((required === true && !values.has(key)) || first.includes(key)) ask(key);
  }

  /** What the money of a notice is for, in words. */
  private note(facts: readonly Fact[]): string | null {
    if (this.kind !== 'notice') return null;
    const company = facts.find(({ key, field }) => key === 'company' && field === null);
    const parts = facts.filter(
      (fact) => this.isPart(fact) && (fact.figure.sure || this.asPrinted === 'yes'),
    );
    const said = parts.map((fact) => `${fact.heading} ${this.words(fact)}`);
    const first = company?.figure.sure === true ? `For ${String(company.figure.value)}.` : '';
    const rest = said.length === 0 ? '' : `${joined(said)}.`;
    return `${first} ${rest}`.trim() || null;
  }

  private readonly isPart = ({ key, field, figure }: Fact): boolean =>
    this.kind === 'notice' && field === null && figure.value !== null && PARTS.has(key);

  /** The figures the book has no field for, so that nothing on the paper goes unsaid. */
  private sayOthers(findings: BookFinding[]): void {
    const others = this.facts.filter(
      (fact) =>
        fact.field === null &&
        !fact.moved &&
        fact.type !== 'name' &&
        fact.figure.value !== null &&
        !this.isPart(fact),
    );
    if (others.length === 0) return;
    const said = others.map((fact) => `${inSentence(fact.heading)} ${this.words(fact)}`);
    findings.push(
      say(
        'no_field',
        'note',
        `The paper also gives figures the book has no field for: ${listed(said)}.`,
      ),
    );
  }

  /** A figure as a sentence has it. */
  private words(fact: Fact): string {
    const value = this.canonical(fact) ?? fact.figure.value ?? '';
    if (fact.type === 'percent') return `${D(value).times(100).toFixed()}%`;
    if (fact.type === 'multiple') return `${value}x`;
    return fact.type === 'date' ? value : grouped(value.replace(/\.00$/, ''));
  }

  /* ---- The companies of a fund ---- */

  /** What the paper lists, company by company, with what a list of ours has no value for asked about. */
  private companiesHeld(): OfCompany[] {
    const { held, sold } = heldCompanies(this.reading.holdings);
    if (sold.length > 0) {
      const [are, they] = sold.length === 1 ? ['is', 'it is'] : ['are', 'they are'];
      const message = `${listed(sold)} ${are} listed as sold, so ${they} not among what the fund holds.`;
      this.findings.push(say('sold', 'note', message));
    }
    return held.map((one, index) => {
      const { company, cost, value } = one;
      const at = [...cost, ...value].find(({ page }) => page !== null) ?? gap();
      const located = (said: Said): Fact => ({
        ...{ ...said, letter: null, moved: false },
        ...this.standing(said.figure),
      });
      const name = { ...gap(), value: company, page: at.page, quote: at.quote };
      const heading = bookField(this.kind, 'company')?.label ?? '';
      const row = rowOf(this.cellOf(name)) ?? index + 1;
      return {
        ...{ ...one, row },
        named: located({ key: 'company', heading, type: 'name', figure: name, field: 'company' }),
        facts: saidOf(one, (field, figure) => this.termOf(field, figure, row)).map(located),
      };
    });
  }

  /** The value of a list that the paper means by its own words. */
  private termOf(field: string, figure: ReadFigure, row: number): ReadFigure {
    const { lists, bookCurrency, unlisted, name } = this.input;
    const { value: text, page, quote } = figure;
    const spec = bookField(this.kind, field);
    if (text === null || spec === undefined) return figure;
    const from = { lists, bookCurrency, answers: unlisted.answers };
    const answer = typedAnswer(this.kind, field, text, from);
    if (answer === null) return gap();
    if (answer.value !== null) return { ...figure, value: answer.value };
    const isAsked = answer.isUnlisted === true && (lists.get(spec.domain ?? '') ?? []).length > 0;
    if (!isAsked)
      return page === null || quote === null ? gap(answer.why) : gap(answer.why, { page, quote });
    // Said once for all who have it, as a question of the sheet.
    unlisted.meet(spec, text, name, row);
    return gap();
  }

  private holdings(currency: string): BookReadRow[] {
    const isOpen = ({ field }: Fact): boolean => !this.given.has(field ?? '');
    const own = this.companies.flatMap(({ facts }) => facts).filter(isOpen);
    const isDated = own.some(({ field, figure }) => isOfADay(field) && figure.value !== null);
    // A day is said of the figures alone: a list of names has none.
    const shared = this.facts.filter(
      (fact) => fact.field !== null && isOpen(fact) && (isDated || fact.field !== 'asOf'),
    );
    const kept = new Set(this.lookAt([...shared, ...own]));
    const rows = this.companies.map((one) => {
      const facts = [...shared, ...one.facts.filter(isOpen)].filter((fact) => kept.has(fact));
      return this.companyRow(one, facts, currency);
    });
    this.sayChecks();
    // What keeps a row from being taken in is said on the row.
    this.findings.push(...this.beside.filter(({ severity }) => severity !== 'error'));
    this.sayOfCompanies(own.filter((fact) => kept.has(fact)));
    if (rows.length === 0)
      this.findings.push(
        say(
          'no_rows',
          'warning',
          'No list of the companies the fund holds could be read from it, so there is nothing to take in as records.',
        ),
      );
    else this.askShared(rows);
    this.sayOthers(this.findings);
    return rows;
  }

  /** One company with what is said of it and of all of them. Its securities are added up. */
  private companyRow(
    { named, securities, row }: OfCompany,
    facts: readonly Fact[],
    currency: string,
  ): BookReadRow {
    const values = new Map([['company', placed(named.figure.value ?? '', named)]]);
    const isDated = facts.some(({ field, figure }) => isOfADay(field) && figure.value !== null);
    const own = facts.filter(({ field }) => isDated || field !== 'asOf');
    for (const fact of own) {
      const value = this.canonical(fact);
      if (fact.field === null || value === null) continue;
      const before = values.get(fact.field);
      values.set(
        fact.field,
        before === undefined ? placed(value, fact) : plus(before, value, fact.figure),
      );
    }
    const hasAmount = own.some(({ type, figure }) => type === 'money' && figure.value !== null);
    if (hasAmount && !values.has('currency')) values.set('currency', unplaced(currency));
    for (const [field, value] of this.given) values.set(field, typedValue(value));
    const findings = this.heldBack(own);
    if (securities.length > 1 && hasAmount) {
      const message = ended(`Its securities are added up: ${listed(securities)}`);
      findings.push(say('added_up', 'note', message));
    }
    return this.row(row, values, findings);
  }

  /** What is open about the figures of one company, which keeps its row from being taken in. */
  private heldBack(facts: readonly Fact[]): BookFinding[] {
    const stated = facts.filter(({ figure }) => figure.value !== null);
    const out: BookFinding[] = [];
    for (const fact of stated) {
      const { rest } = doubtsOf(fact.figure.why);
      if (rest !== null && fact.of !== undefined && !isDeciding(fact))
        out.push(say('unsure', 'warning', `${fact.heading}: ${rest}`, fact.field, fact.cell));
    }
    const asked = stated.filter(isDeciding).flatMap((fact) => {
      const { rest } = doubtsOf(fact.figure.why);
      return rest === null ? [] : [{ fact: { ...fact, of: undefined }, why: rest }];
    });
    if (asked.length > 0 && this.asPrinted === null) {
      const reasons = byReason(asked).map(([why, ones]) => `${headings(ones, true)}: ${why}`);
      out.push(say('asked', 'error', reasons.join(' '), 'asPrinted'));
    }
    const amounts = stated.filter(({ type }) => type === 'money');
    const isUnsettled = (code: string): boolean =>
      this.beside.some((one) => one.code === code && one.severity === 'error');
    if (amounts.some(({ figure }) => doubtsOf(figure.why).unit !== null))
      out.push(...this.beside.filter(({ code }) => code === 'unit_unsure'));
    if (amounts.length > 0 && isUnsettled('currency_unsure'))
      out.push(...this.beside.filter(({ code }) => code === 'currency_unsure'));
    return out;
  }

  /** What is left out of the rows, each reason once, and what a day stands for. */
  private sayOfCompanies(facts: readonly Fact[]): void {
    const gaps = facts.flatMap((fact) => {
      const { value, why, quote } = fact.figure;
      return value !== null || why === null || (why === NOT_STATED && quote === null)
        ? []
        : [{ fact, why }];
    });
    for (const [why, ones] of byReason(gaps)) {
      const isMain = ones.some(({ type }) => type === 'money');
      const is = new Set(ones.map(({ heading }) => heading)).size === 1 ? 'is' : 'are';
      const message = `${headings(ones, true)} ${is} left out. ${why}`;
      this.findings.push(say('figure_gap', isMain ? 'warning' : 'note', message));
    }
    const months = facts.filter(({ figure }) => figure.monthOnly === true);
    if (months.length > 0) {
      const message = `${headings(months, true)} is given by its month alone, and kept by the last day of it.`;
      this.findings.push(say('period_end', 'note', message));
    }
  }

  /** Whose companies they are, and the day of their figures, where the paper does not say it. */
  private askShared(rows: readonly BookReadRow[]): void {
    const lacks = (field: string): boolean =>
      rows.some(({ values }) => (values[field] ?? null) === null);
    const isDated = rows.some(({ values }) =>
      OF_A_DAY.some((key) => (values[key] ?? null) !== null),
    );
    for (const field of ['fund', ...(isDated ? ['asOf'] : [])]) {
      if (!lacks(field) || this.needs.some((need) => need.field === field)) continue;
      const { figure } = this.facts.find((fact) => fact.field === field) ?? { figure: gap() };
      const why = figure.value === null ? (figure.why ?? NOT_STATED) : NOT_STATED;
      this.need(field, bookField(this.kind, field)?.label ?? field, why);
    }
  }

  /** What its schedules print as totals, against what their rows come to. */
  private totals(): BookSheet['totals'] {
    return this.reading.totals.flatMap(({ page, label, of, stated, added, agrees }, index) => {
      const [says, comes] = [stated, added].map((figure) =>
        this.canonical({ type: 'money', figure }),
      );
      if (says === undefined || comes === undefined || says === null || comes === null) return [];
      const total = { field: of, label, stated: says, added: comes, agrees };
      if (!this.isSheet) return [{ row: index + 1, page, ...total }];
      return [{ row: rowOf(this.cellOf(stated)) ?? index + 1, ...total }];
    });
  }
}

const pageOf = ({ page }: ReadFigure): { page?: number } => (page === null ? {} : { page });
/** The row of a cell as a spreadsheet counts it; null for a place that is none. */
const rowOf = (place: string | null): number | null => {
  const at = parseCellReference(place ?? '');
  return at === null ? null : at.row + 1;
};
/** Whether a figure says something of one day. */
const isOfADay = (field: string | null): boolean => field !== null && OF_A_DAY.includes(field);
/** Whether what is open about it keeps it out of the record until a person has looked. */
const isDeciding = ({ type, field }: Fact): boolean =>
  type !== 'name' && (type !== 'date' || DECIDING.has(field ?? ''));

/* ---- Words and numbers ---- */

/** A, B, ... Z, AA: what a figure is called in a person's choices. */
function letterAt(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : `${letterAt(Math.floor(index / 26) - 1)}${letter}`;
}
