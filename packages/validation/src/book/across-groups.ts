import { D } from '@pb/calc';
import type { BookFinding, BookKind, BookSheet } from '@pb/contracts';
import { cellReference, columnLetters } from '@pb/xlsx';
import { blocksAt, levelsOf } from './across-blocks.js';
import type { Beside, Block, Blocks, Part } from './across-blocks.js';
import { apartFrom, cellOf, notTheSum, sortLabelled } from './across-parts.js';
import type { Labelled, Row } from './across-parts.js';
import { isAmount as isAmountUnder, withoutSums } from './across-sums.js';
import { SAID_OF_ITS_ROWS } from './by-figure.js';
import type { ReadByFigure, Turned } from './by-figure.js';
import { clientParts, partsNotRead, readTheWhole } from './client-parts.js';
import { isMeasure, isMoney } from './columns.js';
import { contentsOf } from './contents.js';
import type { Contents } from './contents.js';
import { withFigureOfCorner } from './corner-figure.js';
import { cornerOf, sayInTheCorner, wordOfNames } from './corner-word.js';
import type { Corner } from './corner-word.js';
import { wordsAround } from './figures.js';
import { namesFigure, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { nameByContents } from './identity.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import type { FileNames } from './names.js';
import { askLastAmount, valueAtTheEnd } from './no-payment.js';
import { withPlanned } from './planned.js';
import { asSaved, cellsHeld, columnOf, whyLeftOut } from './read-table.js';
import type { BookCell } from './reading.js';
import { recognizeTable } from './recognize-table.js';
import { noRecordsReason } from './recognize.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { columnsRead, REASONS, rowText } from './rows.js';
import { counted, listed, say, spans } from './say.js';
import { factsAround, titlesOf } from './sheet-facts.js';
import { cellAt, placeAt, titlesOver } from './table.js';
import type { GridTable, TableColumn, WorthAt } from './table.js';
import { laidOut } from './turn.js';
import type { Laid, Placed } from './turn.js';
import { isValue } from './unfold.js';
import {
  askWhose,
  besideOthers,
  CALLED,
  isOneCompany,
  isParty,
  partiesUnder,
  partyAcross,
  partyUnder,
} from './whose.js';
import type { Party } from './whose.js';
import { notRead, unread } from './wide.js';

/*
 * A table with several columns under each name across the top (decision 0041, D51): the cost, the
 * value and the multiple of each vehicle, two lists side by side with the vehicle of each over
 * it, a date and an amount under each deal. A row is a record of every name it has a figure
 * under. The table is put together again with a row for each of them, the name in a column and
 * one column for each figure, and read like any other; its entry on the page is of the sheet as
 * the file has it. As with one column for each name, nothing is read where it is not certain
 * whose the names are.
 */

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };
/** What the column of the names is known by, where those of a sheet are known by their letters. */
const NAMES = 'the names';
const ONLY_NOUGHT = 'It has nothing but 0 under the names.';

/** The kinds whose figures are of a company or a fund, and so of every vehicle that holds it. */
const OF_THE_INVESTMENT: ReadonlySet<BookKind> = new Set(['quarter', 'fund']);
/** No vehicle commits an amount of 0, and no payment is one of 0. */
const NEVER_NOUGHT: ReadonlySet<string> = new Set(['committed', 'amount']);

/** The columns of the table that is put together. */
interface Put {
  names: TableColumn;
  /** The columns of the sheet that say something of a whole row, as they are read. */
  shared: ReadonlyMap<TableColumn, TableColumn>;
  parts: ReadonlyMap<Part, TableColumn>;
  all: readonly TableColumn[];
}
/** The table that is put together, and what is made of it. */
interface Together {
  put: Put;
  laid: readonly Laid[];
  together: GridTable;
  found: Recognition;
}
/** What it is read as, and whose the names are. */
interface Read extends Together {
  kind: BookKind;
  party: Party;
}

class AcrossGroups {
  private readonly contents: ReadonlyMap<number, Contents>;
  private readonly rows: ReadonlyMap<Block, ReadonlyMap<number, Row>>;
  /** Each name has a list of its own under it, with what its rows are of. */
  private readonly areLists: boolean;
  /** Amounts that are given once for a whole row, and are of none of its names. */
  private readonly once = new Set<TableColumn>();
  /** The rows on which a name has nothing that is kept, with why. */
  private readonly nothing = new Map<Block, Map<number, string>>();
  /** What was made of the table where its rows are not read, for a reason that is theirs. */
  private told: Together | null = null;
  /** What was made of it, whether it is read or not. */
  private made: Together | null = null;
  /** Where the last line under a name says what it is worth. */
  private readonly worth: WorthAt[] = [];
  /** What to ask of the names where nothing on the sheet is read, and only a person can tell. */
  question: Recognition | null = null;
  private readonly blocks: Blocks;
  /** The word over the first column, where it says what the names are. */
  private readonly corner: Corner | null;

  constructor(
    all: Blocks,
    private readonly context: SheetContext,
    private readonly file: FileNames,
  ) {
    this.contents = contentsOf(all.around);
    this.corner = this.inTheCorner(all);
    this.blocks =
      this.corner === null ? withFigureOfCorner(all, this.contents) : withCorner(all, this.corner);
    const { shared, parts } = this.blocks;
    this.areLists = shared.size === 0 || parts.some((part) => this.partyOf(part) !== null);
    this.rows = this.sortRows();
  }

  private get table(): GridTable {
    return this.blocks.around;
  }

  private at(row: number, column: TableColumn | undefined): BookCell | undefined {
    return column === undefined ? undefined : cellOf(this.table, row, column);
  }

  /** What a person said of a column of the sheet. */
  private given({ letter }: TableColumn): string | null | undefined {
    return this.context.given?.[letter];
  }

  /* ---- Whose the names are ---- */

  /** The word over the first column where it is one of the names across: "Vehicle" over companies. */
  private inTheCorner(blocks: Blocks): Corner | null {
    const column = cornerOf(blocks);
    if (column === null) return null;
    const cells = this.contents.get(column.index);
    const across = blocks.names.map(({ name }) => name);
    return wordOfNames({ column, cells, across, told: this.toldOf(column) }, this.file);
  }

  /** Whose names a person says a column of the rows has. */
  private toldOf(column: TableColumn): Party | null {
    const field = this.given(column) ?? '';
    const party = bookField(this.context.kind ?? 'holding', field)?.party;
    return isParty(party) ? party : null;
  }

  /** Whose names some columns hold; "Investments" over amounts holds none. */
  private partyOf({ heading, columns }: Pick<Part, 'heading' | 'columns'>): Party | null {
    const held = columns.flatMap(({ index }) => this.contents.get(index) ?? []);
    const numbers = held.reduce((all, one) => all + one.numbers, 0);
    const filled = held.reduce((all, one) => all + one.filled, 0);
    if (numbers * 2 > filled) return null;
    const texts = held.flatMap((one) => [...one.texts]);
    return partyUnder(heading, new Set(texts), this.file);
  }

  /** The heading the names are read under, and how sure that is; null where nothing says it. */
  private over(): { heading: Heading; isGuess: boolean; open: Party | null } | null {
    const { table, context, file, blocks } = this;
    const { names, shared, parts, called } = blocks;
    const ofRows = [...shared].map(([column, heading]) => ({ heading, columns: [column] }));
    const { fileName } = context;
    const rows = new Set([...ofRows, ...parts].flatMap((one) => this.partyOf(one) ?? []));
    // "Investor" beside them is over a column of theirs in a list, and is no other word for the rows.
    const [word, another] = called;
    if (word !== undefined && another === undefined) {
      const heading = readHeading(word);
      const could = partiesUnder(heading);
      const [party, other] = could.filter((one) => !rows.has(one));
      const isOne = party !== undefined && other === undefined && could.length > 1;
      const sure = { isGuess: false, open: null };
      if (isOne) return { heading: readHeading(CALLED[party].heading), ...sure };
      if (party !== undefined) return { heading, ...sure };
    }
    const whose = partyAcross({
      names,
      rows,
      said: [
        ...called.map((one) => `by ${one}`),
        ...wordsAround(table, fileName, true).map(({ text }) => text),
      ],
      file,
      lists: context,
      // Where a person says what the rows are, what they have under the names is of somebody.
      areOfSomebody:
        (rows.size === 0 && this.haveDays()) ||
        (rows.size > 0 && context.choice?.kind !== undefined) ||
        [...shared.keys()].some((column) => this.toldOf(column) !== null),
      isOfOne: factsAround(table, 'mark', fileName).names.some(({ value }) => isOneCompany(value)),
    });
    if (whose === null) return null;
    const { party, isGuess = false, isOpen = false } = whose;
    const heading = readHeading(CALLED[party].heading);
    return { heading, isGuess, open: isOpen ? party : null };
  }

  /** Asks of names that nothing explains, where the same amount stands under several of them. */
  private askWhose(party: Party): void {
    const { blocks, table } = this;
    const isSaid = Object.keys(this.context.given ?? {}).length > 0;
    const isOfSeveral = (part: Part): boolean =>
      blocks.names.filter(({ columns }) => columns.has(part)).length > 1;
    const isAsked = blocks.parts.some((part) => isOfSeveral(part) && isAmountUnder(table, part));
    if (isSaid || this.areLists || !isAsked) return;
    const [first] = blocks.names;
    const cell = first === undefined ? null : cellReference(first.at);
    const finding = askWhose({ party, ...this.whichNames(), figure: '', cell });
    this.question = notRead(table, null, finding);
  }

  /** Whether each name has days of its own under it, as its payments have. */
  private haveDays(): boolean {
    return this.blocks.parts.some(({ columns }) =>
      columns.every(({ index }) => {
        const { filled = 0, dates = 0 } = this.contents.get(index) ?? {};
        return dates * 2 > filled;
      }),
    );
  }

  /* ---- What the rows are ---- */

  /** The rows of the table for each name: by what they begin with, or by what its own list does. */
  private sortRows(): Map<Block, Map<number, Row>> {
    const { table, context, blocks, areLists } = this;
    const settled = new Map<number, Row>();
    for (const row of table.repeats) settled.set(row, { is: 'left', reason: REASONS.repeat });
    for (const row of context.choice?.leaveOut ?? [])
      settled.set(row - 1, { is: 'left', reason: REASONS.leftOut });
    const sort = (labels: readonly TableColumn[], figures: readonly TableColumn[]) => {
      const rows: Labelled = {
        table,
        end: table.end,
        label: (row) => {
          const first = labels.find((column) => isValue(this.at(row, column)));
          return this.at(row, first)?.text.trim() ?? '';
        },
        wordsOf: (row) => labels.filter((column) => isValue(this.at(row, column))).length,
        cells: (row) => figures.map((column) => this.at(row, column)),
      };
      const own = new Map(settled);
      // "IRR" under the dates of a deal: a line that is worked out, and no payment.
      for (let row = table.header + 1; row < table.end; row += 1)
        if (!own.has(row) && namesFigure(readHeading(rows.label(row))))
          own.set(row, { is: 'every' });
      return sortLabelled(rows, own, (cell) => !isValue(cell));
    };
    const columnsOf = ({ columns }: Block): TableColumn[] => [...columns.values()];
    if (areLists)
      return new Map(
        blocks.names.map((block) => [block, sort(columnsOf(block), columnsOf(block))]),
      );
    const all = sort([...blocks.shared.keys()], blocks.names.flatMap(columnsOf));
    return new Map(blocks.names.map((block) => [block, all]));
  }

  /** Whether a name has something on a row that is kept. */
  private holds(block: Block, row: number): boolean {
    return (
      this.nothing.get(block)?.has(row) !== true &&
      [...block.columns.values()].some((column) => isValue(this.at(row, column)))
    );
  }
  private setAside(block: Block, row: number, reason: string): void {
    this.nothing.set(
      block,
      (this.nothing.get(block) ?? new Map<number, string>()).set(row, reason),
    );
  }

  /* ---- The table put together ---- */

  private put(over: Heading): Put {
    const { table, once, blocks, file } = this;
    const width = Math.max(...table.columns.map(({ index }) => index)) + 1;
    const [first] = blocks.names;
    const names: TableColumn = {
      index: width,
      letter: NAMES,
      heading: over,
      cell: first === undefined ? '' : cellReference(first.at),
      place: 'the name over each group of columns',
      isMadeUp: true,
    };
    const party = partyUnder(over, new Set(blocks.names.map(({ name }) => name)), file);
    const headingOf = (column: TableColumn, heading: Heading): Heading =>
      party === null
        ? heading
        : besideOthers(heading, this.contents.get(column.index)?.texts ?? new Set(), party, file);
    const shared = new Map(
      [...blocks.shared].flatMap(([column, heading]) =>
        once.has(column)
          ? []
          : [[column, { ...column, heading: headingOf(column, heading) }] as const],
      ),
    );
    const parts = new Map(
      blocks.parts.flatMap((part, i) => {
        const [own, another] = part.columns;
        if (own === undefined) return [];
        const place = another === undefined ? {} : { place: 'the column under each name' };
        const { heading, cell } = part;
        return [[part, { ...own, ...place, cell, index: width + 1 + i, heading }] as const];
      }),
    );
    return { names, shared, parts, all: [...shared.values(), names, ...parts.values()] };
  }

  /** The rows of the table that is put together: those of the sheet once for every name. */
  private lay({ names, shared, parts }: Put): Laid[] {
    const { blocks } = this;
    return blocks.names.flatMap((block) =>
      [...(this.rows.get(block) ?? [])]
        .sort(([a], [b]) => a - b)
        .flatMap(([row, { is }]): Laid[] => {
          const isNamed = is === 'record' && this.holds(block, row);
          if (!isNamed && is !== 'every') return [];
          const cells = new Map<number, Placed>(
            [...shared.keys()].map(({ index }) => [index, { at: { row, column: index } }]),
          );
          // A name on a line that is none of its records would make one of it.
          if (isNamed)
            cells.set(names.index, {
              at: block.at,
              cell: { text: block.name, kind: 'text', percent: false },
            });
          for (const [part, { index }] of parts) {
            const own = block.columns.get(part);
            const isRead = own !== undefined && (this.given(own) !== null || this.isLeftOut(part));
            const at = { row, column: own?.index ?? block.at.column };
            cells.set(index, isRead ? { at } : { at, cell: EMPTY });
          }
          return [{ row, cells, currency: block.currency, under: block.name }];
        }),
    );
  }

  /** Whether a person left a figure out under every name. */
  private isLeftOut({ columns }: Part): boolean {
    return columns.every((column) => this.given(column) === null);
  }

  /** What a person said of the columns, by those of the table that is put together. */
  private givenTogether({ parts }: Put): Record<string, string | null> {
    const given = new Map(Object.entries(this.context.given ?? {}));
    for (const [part, { letter }] of parts) {
      const told = part.columns.map((column) => this.given(column));
      for (const column of part.columns) given.delete(column.letter);
      const field = told.find((one) => typeof one === 'string');
      if (typeof field === 'string') given.set(letter, field);
      else if (this.isLeftOut(part)) given.set(letter, null);
    }
    return Object.fromEntries(given);
  }

  /** The table put together and recognized, or null where it holds no amount of any name. */
  private read(over: Heading): Read | null {
    const { table, context, file } = this;
    const put = this.put(over);
    const laid = this.lay(put);
    const together = { ...laidOut(table, put.all, laid), titles: titlesOver(table) };
    const asked = { ...context, titles: titlesOf(table), given: this.givenTogether(put) };
    const known = nameByContents(together, recognizeTable(together, asked), file);
    const found = withPlanned(together, known, table);
    const { kind, use, finding } = found;
    this.made = { put, laid, together, found };
    if (!use && SAID_OF_ITS_ROWS.has(finding?.code ?? '')) this.told = this.made;
    if (kind === null || !use) return null;
    const read = { put, laid, together, found, kind };
    const { party } = fieldAt(read, put.names) ?? {};
    const hasAmount = [...put.parts.keys()].some((part) => isAmount(fieldOf(read, part)));
    return isParty(party) && hasAmount ? { ...read, party } : null;
  }

  /* ---- What is of no name, and what is no record ---- */

  /** Finds an amount that is given once for a whole row: whose it is, nothing says. */
  private findOnce(read: Read): boolean {
    if (OF_THE_INVESTMENT.has(read.kind)) return false;
    const found = [...read.put.shared].filter(([column, own]) => {
      const field = fieldAt(read, own);
      return this.given(column) === undefined && (isAmount(field) || isShare(field));
    });
    for (const [column] of found) this.once.add(column);
    return found.length > 0;
  }

  /** Finds the rows on which every amount of a name is nought: it has no part in them. */
  private findNoughts(read: Read): void {
    const amounts = this.blocks.parts.flatMap((part) => {
      const field = fieldOf(read, part);
      return isAmount(field) ? [{ part, field }] : [];
    });
    for (const [block, rows] of this.rows)
      for (const [row, { is }] of rows) {
        const own = amounts.flatMap(({ part, field }) => {
          const cell = this.at(row, block.columns.get(part));
          return isValue(cell) ? [{ amount: amountIn(cell), field }] : [];
        });
        const isNought = own.every(({ amount }) => amount !== null && D(amount).isZero());
        const isNone = own.length > 1 || own.some(({ field }) => NEVER_NOUGHT.has(field.key));
        if (is === 'record' && isNought && isNone) this.setAside(block, row, ONLY_NOUGHT);
      }
  }

  /** Finds the last line of the payments of each name where it is what the investment is worth today. */
  private findValues(read: Read): BookFinding[] {
    if (read.kind !== 'cash_flow') return [];
    const { table, blocks } = this;
    const partOf = (key: string): Part | undefined =>
      blocks.parts.find((part) => fieldOf(read, part)?.key === key);
    const [days, amounts] = [partOf('date'), partOf('amount')];
    if (days === undefined || amounts === undefined) return [];
    const last = blocks.names.flatMap((block) => {
      const [date, amount] = [block.columns.get(days), block.columns.get(amounts)];
      if (date === undefined || amount === undefined) return [];
      const within = [...block.columns.values()].map(({ index }) => index);
      const words = within.filter((index) => index !== date.index && index !== amount.index);
      const rows = [...(this.rows.get(block) ?? [])]
        .flatMap(([row, { is }]) => (is === 'record' && this.holds(block, row) ? [row] : []))
        .sort((a, b) => a - b);
      const columns = { date: date.index, amount: amount.index, words, within };
      const { today } = this.context;
      const value = valueAtTheEnd(table, columns, rows, { today });
      return value === null ? [] : [{ ...value, block, date, amount }];
    });
    /** Two investments are not sold on the last day of the same quarter. */
    const isOfSeveral = (one: (typeof last)[number]): boolean =>
      last.some((other) => other !== one && other.day === one.day);
    const found = last.flatMap((one) => {
      const { block, row, date, amount } = one;
      const isGuess = !isOfSeveral(one);
      if (isGuess && one.is === 'perhaps') return [];
      this.setAside(block, row, REASONS.valueAtDate);
      const [value, day] = [placeAt(table, row, amount.index), placeAt(table, row, date.index)];
      this.worth.push({ amount: value, day, isGuess });
      return [{ block, row, day: this.at(row, date)?.text ?? '', amount }];
    });
    const open = last.filter((one) => one.is === 'perhaps' && !isOfSeveral(one));
    const asked = open.map(({ row, day, date }) =>
      askLastAmount(row + 1, day, cellAt(table, row, date.index)),
    );
    const [first] = found;
    if (first === undefined) return asked;
    const on = [...new Set(found.map(({ day }) => day))];
    const under = listed(found.map(({ block: { name } }) => `"${name}"`));
    const [is, it] = found.length > 1 ? ['are', 'they are'] : ['is', 'it is'];
    return [
      say(
        'value_at_end',
        'warning',
        `The last amount${found.length > 1 ? 's' : ''} under ${under}, on ${listed(on)}, ${is} not read: a return is worked out beside them, so ${it} what each investment is worth and no money received. If one was received, write "Distribution" beside it in the file.`,
        null,
        cellReference({ row: first.row, column: first.amount.index }),
      ),
      ...asked,
    ];
  }

  /* ---- What is said of the columns ---- */

  private layout({ party }: Read): BookFinding {
    const [first] = this.blocks.names;
    const { has, which } = this.whichNames();
    const each = this.areLists
      ? `each is read for the ${party} over it`
      : `each row is read once for every ${party} it has a figure under`;
    return say(
      'by_name',
      'note',
      this.areLists
        ? `It has a list for each ${party}, one beside the other (${which}): ${each}.`
        : `It has ${has} for each ${party} (${which}): ${each}.`,
      null,
      first === undefined ? null : cellReference(first.at),
    );
  }

  /** Why nothing is read of a column, with the cells it holds on the sheet. */
  private columnsNotRead({ put, found, party }: Read): BookFinding[] {
    const { table, once, blocks } = this;
    const held = (columns: Iterable<TableColumn>): number =>
      [...columns].reduce((all, column) => all + cellsHeld(table, column), 0);
    const useOf = (column: TableColumn | undefined): ColumnUse | undefined =>
      found.columns.find((use) => use.column.index === column?.index);
    const ofShared = [...blocks.shared.keys()].flatMap((column) => {
      if (once.has(column)) {
        const why = `it is given once for all the ${CALLED[party].many}, and nothing says whose it is`;
        return [whyLeftOut({ ...unread(column, why), unknown: true }, held([column]))];
      }
      const use = useOf(put.shared.get(column));
      return use?.field === null ? [whyLeftOut(use, held([column]))] : [];
    });
    const ofParts = blocks.parts.flatMap((part) => {
      const use = useOf(put.parts.get(part));
      if (use?.field === null) return [whyLeftOut(use, held(part.columns))];
      return part.columns.flatMap((column) =>
        this.given(column) === null
          ? [whyLeftOut(unread(column, 'you left it out'), held([column]))]
          : [],
      );
    });
    const ofBeside = blocks.beside.map((beside) =>
      whyBeside(beside, party, held(beside.columns.keys())),
    );
    return [...ofShared, ...ofParts, ...ofBeside];
  }

  /** The totals of rows that are not what the names of the row add up to. */
  private sumsApart(read: Read): BookFinding[] {
    const { blocks, table } = this;
    const [all] = this.rows.values();
    if (this.areLists || all === undefined) return [];
    const others = blocks.beside.filter(({ is }) => is === 'of nobody');
    return blocks.beside.flatMap(({ is, columns }) =>
      [...columns].flatMap(([column, part]) => {
        if (is !== 'a sum' || part === null || !isAmount(fieldOf(read, part))) return [];
        const own = blocks.names.map((block) => block.columns.get(part));
        const ofNobody = others.flatMap((one) =>
          [...one.columns].flatMap(([other, of]) => (of === part ? [other] : [])),
        );
        const rows = [...all].flatMap(([row, one]) => {
          if (one.is !== 'record') return [];
          const compare = (parts: readonly (TableColumn | undefined)[]) =>
            apartFrom(
              this.at(row, column),
              parts.map((of) => this.at(row, of)),
            );
          const said = compare(own);
          const isApart =
            said?.isApart === true && compare([...own, ...ofNobody])?.isApart === true;
          return isApart ? [{ row, ...said }] : [];
        });
        return notTheSum(table, column, read.party, rows);
      }),
    );
  }

  /* ---- What each client has in each investment ---- */

  /** The table by what all the clients come to, where the book does not keep the part of each. */
  private ofClients(made: Together | null): ReadByFigure | null {
    const { context, file, blocks, table } = this;
    if (made === null || this.areLists) return null;
    const { put, together, found } = made;
    const texts = new Set(blocks.names.map(({ name }) => name));
    if (partyUnder(put.names.heading, texts, file) !== 'client') return null;
    const parts = context.kind === undefined ? clientParts(together, found, file) : null;
    const isKept = context.kind !== undefined && bookField(context.kind, 'client') !== undefined;
    if (isKept || (context.kind === undefined && parts === null)) return null;
    const sums = blocks.beside.flatMap(({ is, columns }) =>
      is === 'a sum'
        ? [...columns].flatMap(([column, part]): [TableColumn, Heading][] => {
            if (part === null) return [];
            const { unit, currency } = column.heading;
            const as = part.heading;
            const said = { unit: unit ?? as.unit, currency: currency ?? as.currency };
            return [[column, { ...as, ...said }]];
          })
        : [],
    );
    const across = this.whichNames();
    const [rows = new Map<number, Row>()] = this.rows.values();
    const whole =
      sums.length === 0 || !this.addUpMost()
        ? null
        : readTheWhole(
            {
              table,
              end: table.end,
              parts: blocks.names.flatMap(({ columns }) => [...columns.values()]),
              sums: new Map(sums),
              others: put.shared,
              ...across,
              cell: put.names.cell,
              why: '',
              given: { ...context.given },
              left: [...rows].flatMap(([row, one]) =>
                one.is === 'left' ? [[row, one.reason] as const] : [],
              ),
              titles: titlesOf(table),
              notes: sayInTheCorner(this.corner),
            },
            context,
            file,
          );
    if (whole !== null || parts === null) return whole;
    return { recognition: notRead(table, null, partsNotRead(parts, across)), turned: null };
  }

  /** Whether the columns called a total are those of the names, but for a slip in a row or two. */
  private addUpMost(): boolean {
    const { blocks } = this;
    const [rows = new Map<number, Row>()] = this.rows.values();
    const compared = blocks.beside.flatMap(({ is, columns }) =>
      [...columns].flatMap(([column, part]) => {
        if (is !== 'a sum' || part === null || !isAmountUnder(this.table, part)) return [];
        const own = blocks.names.map((block) => block.columns.get(part));
        return [...rows].flatMap(([row, one]) =>
          one.is === 'record'
            ? (apartFrom(
                this.at(row, column),
                own.map((of) => this.at(row, of)),
              ) ?? [])
            : [],
        );
      }),
    );
    return compared.filter(({ isApart }) => !isApart).length * 2 > compared.length;
  }

  /** How many columns each name has, and the names with the column each begins in. */
  private whichNames(): { has: string; which: string } {
    const { names } = this.blocks;
    const shown = names.slice(0, 3).map(({ at, name }) => `${columnLetters(at.column)} "${name}"`);
    const more = names.length - shown.length;
    const size = names[0]?.columns.size ?? 0;
    const isEven = names.every(({ columns }) => columns.size === size);
    return {
      has: isEven ? counted(size, 'column') : 'several columns',
      which: more > 0 ? `${shown.join(', ')} and ${more} more` : listed(shown),
    };
  }

  /* ---- All of it ---- */

  run(): ReadByFigure | null {
    const { blocks } = this;
    // A person who says what a column of sums is wants the row as a whole.
    const isWhole = blocks.beside.some(({ columns }) =>
      [...columns.keys()].some((column) => typeof this.given(column) === 'string'),
    );
    const over = isWhole ? null : this.over();
    if (over === null) return null;
    const { heading, isGuess, open } = over;
    if (open !== null) {
      this.askWhose(open);
      return null;
    }
    let read = this.read(heading);
    const whole = this.ofClients(this.made);
    if (whole !== null) return whole;
    // Without the first "FMV" of the row a second one would be taken in its place.
    while (read !== null && this.findOnce(read)) read = this.read(heading);
    if (read === null) {
      const { told } = this;
      if (told === null || isGuess) return null;
      return { recognition: { ...told.found, use: false }, turned: this.turned(told) };
    }
    this.findNoughts(read);
    const values = this.findValues(read);
    if (this.nothing.size > 0) read = this.read(heading);
    if (read === null) return null;
    const { put, found } = read;
    // What is only taken for granted is said, and teaches the other sheets nothing.
    const guessed = new Set([
      ...(isGuess ? [put.names.index] : []),
      ...(this.corner?.isGuess === true ? [this.corner.column.index] : []),
    ]);
    const sureOf = (use: ColumnUse): ColumnUse =>
      guessed.has(use.column.index) ? { ...use, strength: 'weak' } : use;
    return {
      recognition: {
        ...found,
        columns: columnsRead(found.columns).map(sureOf),
        notes: [
          this.layout(read),
          ...sayInTheCorner(this.corner),
          ...this.columnsNotRead(read),
          ...this.sumsApart(read),
          ...values,
          ...(found.notes ?? []),
        ],
        worth: this.worth,
      },
      turned: this.turned(read),
    };
  }

  private turned(read: Together): Turned {
    const { around } = this.blocks;
    return {
      table: read.together,
      around,
      facts: (facts) => ({ ...facts, titles: titlesOf(around) }),
      entry: (sheet) => this.entryOf(sheet, read),
    };
  }

  /** The entry of the sheet as the file has it, from that of the table that was put together. */
  private entryOf(sheet: BookSheet, { put, laid, together }: Together): BookSheet {
    const { table, blocks } = this;
    const isNamed = ({ cells }: Laid): boolean => cells.has(put.names.index);
    // A row can hold the total of one list and a line of the next, and is read then.
    const read = new Set(laid.filter(isNamed).map(({ row }) => row));
    const ofNobody = new Set(
      laid.flatMap((one, i) =>
        isNamed(one) ? [] : [`${one.row + 1} ${rowText(together.grid.rows[i + 1] ?? [])}`],
      ),
    );
    const skipped = new Map<number, BookSheet['skipped'][number]>();
    const skip = (row: number, reason: string): void => {
      const text = rowText(table.grid.rows[row] ?? []);
      const why = text === '' ? REASONS.empty : reason;
      if (!skipped.has(row)) skipped.set(row, { row: row + 1, reason: why, text });
    };
    for (let row = table.top; row < table.header; row += 1) skip(row, REASONS.title);
    for (const rows of this.nothing.values())
      for (const [row, reason] of rows) if (!read.has(row)) skip(row, reason);
    for (const { row, reason, text } of sheet.skipped)
      if (!read.has(row - 1) || !ofNobody.has(`${row} ${text}`)) skip(row - 1, reason);
    for (const rows of this.rows.values())
      for (const [row, one] of rows) if (one.is === 'left' && !read.has(row)) skip(row, one.reason);
    const entries = new Map(
      together.columns.map((column, i) => [column.index, sheet.columns[i]] as const),
    );
    return {
      ...sheet,
      headerRow: table.header + 1,
      columns: table.columns.map((column) => {
        const part = blocks.parts.find(({ columns }) => columns.includes(column));
        const own = part === undefined ? put.shared.get(column) : put.parts.get(part);
        const entry = columnOf(table, column);
        const from = own === undefined ? undefined : entries.get(own.index);
        return from === undefined || this.given(column) === null
          ? entry
          : { ...entry, field: from.field, scale: from.scale };
      }),
      skipped: [...skipped.values()].sort((a, b) => a.row - b.row),
      findings: [...asSaved(table), ...sheet.findings],
    };
  }
}

/** The parts of a table with the word over its first column given to the names. */
const withCorner = (blocks: Blocks, { column: corner, rows, names }: Corner): Blocks => ({
  ...blocks,
  shared: new Map(
    [...blocks.shared].map(([column, heading]) => [column, column === corner ? rows : heading]),
  ),
  called: [names],
});

/** The field a column of the table that is put together is read as. */
function fieldAt(
  { found, kind }: Pick<Read, 'found' | 'kind'>,
  column: TableColumn | undefined,
): BookField | undefined {
  const use = found.columns.find((one) => one.column.index === column?.index);
  return bookField(kind, use?.field ?? '');
}
const fieldOf = (read: Pick<Read, 'found' | 'kind' | 'put'>, part: Part): BookField | undefined =>
  fieldAt(read, read.put.parts.get(part));
const isAmount = (field: BookField | undefined): field is BookField =>
  field !== undefined && isMoney(field);
const isShare = (field: BookField | undefined): boolean => field !== undefined && isMeasure(field);

/** Why nothing is read of the columns under a word that is no name. */
function whyBeside({ is, text, at, columns }: Beside, party: Party, held: number): BookFinding {
  const isOne = columns.size === 1;
  const letters = spans(
    [...columns.keys()].map(({ index }) => index),
    columnLetters,
  );
  const [are, they] = isOne ? ['is', 'it'] : ['are', 'they'];
  const which = `Column${isOne ? '' : 's'} ${letters}, "${text}", ${are} not read`;
  const cell = cellReference(at);
  if (is === 'of nobody') {
    const why = `${which}: that is the name of no ${party}.`;
    const holds = `${isOne ? 'It holds' : 'They hold'} ${counted(held, 'cell')}.`;
    return held === 0
      ? say('column_left_out', 'note', why, null, cell)
      : say('column_unknown', 'warning', `${why} ${holds}`, null, cell);
  }
  const why =
    is === 'a sum'
      ? `${they} add${isOne ? 's' : ''} up the columns of the ${CALLED[party].many}`
      : `${they} check${isOne ? 's' : ''} the others`;
  return say('column_left_out', 'note', `${which}: ${why}.`, null, cell);
}

/**
 * Reads a table with several columns under each name, or gives null where it is none, or where it
 * is not certain whose the names are or what stands under them.
 */
export function recognizeGroups(
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): ReadByFigure | null {
  // One that checks the others is known by its name.
  if (context.kind === undefined && noRecordsReason(table.grid.name, context.alone) !== null)
    return null;
  for (const groups of groupsOf(table, context, names)) {
    const read = groups.run();
    if (read !== null) return read;
  }
  return null;
}

/** What to ask of names over several columns each that only a person can tell; null for every other table. */
export function askOfGroups(
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): Recognition | null {
  for (const groups of groupsOf(table, context, names)) {
    if (groups.run() !== null) return null;
    if (groups.question !== null) return groups.question;
  }
  return null;
}

/** The groups of columns a table has, by each row of its headings. */
function* groupsOf(
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): Generator<AcrossGroups> {
  if (table.headerTop === table.header) return;
  for (const level of levelsOf(table)) {
    const all = blocksAt(table, level);
    const blocks = all === null ? null : withoutSums(all, names);
    if (blocks !== null) yield new AcrossGroups(blocks, context, names);
  }
}
