import type { BookFinding, BookKind } from '@pb/contracts';
import { columnWords } from './columns.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import { notMadeSheet, tellsWhich } from './not-made-sheet.js';
import { makingOf } from './not-made.js';
import {
  NOT_ON_RECORD,
  canBePlanned,
  isActual,
  isBaseCase,
  isOfPlans,
  isOtherCase,
  isPlanned,
  wordSet,
} from './plan-words.js';
import type { Recognition } from './recognize.js';
import { say, upper } from './say.js';
import { DAY_OF } from './sections.js';
import { filledIn, mergedRanges, titlesOver } from './table.js';
import type { GridTable, PlacedCell, TableColumn } from './table.js';
import { isGap, letteredPeriod } from './values.js';
import { areWhich, isOnRecord, notOfTheDay, whichFigures } from './which-figures.js';

/*
 * Figures nobody has yet (decision 0041, D7): a budget, a forecast of cash flows, the commitments
 * of a year to come. They stand in the same columns as the ones on record and look the same, so
 * what says that they are planned is looked for wherever a team writes it: in the name of a sheet,
 * in a title, in a line over some rows, in a column beside them. None of them is recorded.
 *
 * A plan itself is on record, the base case an investment was made on, and a model has others beside
 * it in the same columns: a downside, an upside. Those are looked for in the same places (D22).
 */

/* ---- A column that says it ---- */

const YES = /^(?:yes|y|true|x|1|[\u2713\u2714])$/i;
const NO = /^(?:no|n|false|0)$/i;
/** "Actual / Forecast", "A/F": a heading that names both. */
const FIRST = wordSet('a act actual actuals');
const SECOND = wordSet(
  'f b e p fcst forecast budget bud proj projected projection plan planned expected est estimate estimated',
);
const BESIDE_BOTH = wordSet('or vs versus and type flag status indicator figure data flow cash');
const LETTERS_ALONE = /^\W*(?:a\W+f|f\W+a)\W*$/i;
function namesBoth({ text }: Heading): boolean {
  if (LETTERS_ALONE.test(text)) return true;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const isLong = words.some((word) => word.length > 2 && (FIRST.has(word) || SECOND.has(word)));
  return (
    isLong &&
    words.some((word) => FIRST.has(word)) &&
    words.some((word) => SECOND.has(word)) &&
    words.every((word) => FIRST.has(word) || SECOND.has(word) || BESIDE_BOTH.has(word))
  );
}
/** What a column with one of several scenarios calls the one that came true. */
const CAME_TRUE =
  /^(?:a|act|actuals?|historicals?|reported|realized|realised|current|live|real|final|confirmed|paid|settled|received)$/i;
/** The words of a heading whose column can say it: "Exit status" says it of the exit alone. */
const CAN_SAY = wordSet(
  'status state type kind basis nature category classification class flag indicator comment note ' +
    'remark description detail memo source data record row line cash flow transaction payment ' +
    'figure value valuation nav period version deal investment position holding commitment fund ' +
    'capital call distribution contribution amount certainty approval',
);

/** Whether a payment was made, or a commitment signed: "Paid?", "Has it closed". */
const IS_DONE: Partial<Record<BookKind, RegExp>> = {
  cash_flow:
    /^(?:is |was |has )?(?:it )?(?:been )?(?:paid|settled|funded|received|cleared|wired|made)\W*$/i,
  commitment: /^(?:is |was |has )?(?:it )?(?:been )?(?:signed|closed)\W*$/i,
};
/** Beside "Paid", a payment that is open or due has not been made. By itself "Open" can be an investment. */
const PAID = /^(?:paid|settled|received|cleared|funded|wired|completed?|done)$/i;
const OWED = /^(?:open|due|outstanding|overdue|not due|owed|owing)$/i;
/** There it is on its way as well: "Approved", "Notice in", "Instructed". */
const ON_ITS_WAY =
  /^(?:approved|called|instructed|queued|processing|in (?:process|progress)|(?:call )?(?:notice|invoice) (?:in|sent|received|issued|out)|draft|tb[acd]|on hold|to (?:pay|follow)|with (?:the )?bank)\b/i;
/** Whether a status says of a payment, beside others that were made, that it was not. */
const isUnpaid = (text: string): boolean => {
  const making = makingOf(text, 'cash_flow');
  return making === 'not made' || making === 'meant' || ON_ITS_WAY.test(text);
};
const IS_STATUS = /\b(?:status|state|stage)\b/;
/** Beside these what is pending is the checking of a row. */
const CHECKED = /^(?:reviewed|checked|verified|reconciled|tied(?: out)?|signed off)$/i;

/** What a column says of whether its rows are planned, by its heading and all it holds; null for nothing. */
function sayingOf(
  { heading }: TableColumn,
  kind: BookKind | undefined,
  texts: ReadonlySet<string>,
): ((text: string) => boolean) | null {
  const all = [...texts];
  if (namesBoth(heading))
    return (text) => /^(?:f|b|e|p|fcst|bud|proj|est)\.?$/i.test(text) || isPlanned(text, true);
  if (all.every((text) => YES.test(text) || NO.test(text))) {
    if (isPlanned(heading.text, true)) return (text) => YES.test(text);
    const isDone = kind !== undefined && IS_DONE[kind]?.test(heading.text) === true;
    return isDone || isActual(heading.text) ? (text) => NO.test(text) : null;
  }
  if (heading.key === 'scenario') return (text) => !CAME_TRUE.test(text);
  const isScale = all.some(isActual);
  const canSay =
    isScale ||
    heading.key === 'case' ||
    heading.key.split(' ').every((word) => word === '' || CAN_SAY.has(word));
  if (!canSay) return null;
  // Under "Description" or "Type" the same words can be of the payment: "Called for fees".
  const isStatus = IS_STATUS.test(heading.key);
  const isPaidScale =
    kind === 'cash_flow' &&
    all.some((text) => PAID.test(text) || (isStatus && makingOf(text, 'cash_flow') === 'made'));
  const awaits = all.some((text) => CHECKED.test(text)) ? undefined : kind;
  return (text) =>
    isPlanned(text, isScale || isPaidScale, awaits) ||
    (isPaidScale && (OWED.test(text) || (isStatus && awaits !== undefined && isUnpaid(text))));
}

/** "Case", "Scenario name": what a column is called that says which case each of its rows is. */
const WHICH_CASE = /^(?:\w+ )?(?:case|scenario)(?: (?:name|type))?$/;
/** What a column of a plan says of the rows of another case: any but the base case where one is called that. */
function otherCaseOf(
  { heading }: TableColumn,
  texts: ReadonlySet<string>,
): ((text: string) => boolean) | null {
  if (!WHICH_CASE.test(heading.key)) return null;
  return [...texts].some(isBaseCase) ? (text) => !isBaseCase(text) : isOtherCase;
}

/** A remark is of the row it stands on, however many rows under it have none. */
const IS_REMARK = /\b(?:comment|note|remark|description|detail|memo)s?\b/i;

/**
 * What a column holds, by row: its own words, or the ones above where it gives them once over its
 * rows, which more than one of them must show, or a merged cell.
 */
function saidBy(
  table: GridTable,
  { index, heading }: TableColumn,
  kind: BookKind | undefined,
): Map<number, { text: string; own: boolean }> {
  const { grid, header, end, repeats } = table;
  const said = new Map<number, { text: string; own: boolean }>();
  const blank: number[] = [];
  let above: string | null = null;
  let isOnce = !IS_REMARK.test(heading.text);
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    if (repeats.has(row) || cells.every(({ kind }) => kind === 'empty')) continue;
    const text = cells[index]?.text ?? '';
    // "Pending" is a gap where a figure should stand, and says something here.
    if (isGap(text) && !isPlanned(text, true, kind)) {
      if (above === null) isOnce = false;
      else {
        blank.push(row);
        said.set(row, { text: above, own: false });
      }
      continue;
    }
    if (text.trim() === above) isOnce = false;
    above = text.trim();
    said.set(row, { text: above, own: true });
  }
  const isSparse = blank.length * 2 >= said.size;
  const values = new Set([...said.values()].map(({ text }) => text));
  if (!isOnce || !isSparse || values.size < 2) for (const row of blank) said.delete(row);
  for (const { top, bottom, left, right } of mergedRanges(grid)) {
    const one = left <= index && index <= right ? said.get(top) : undefined;
    if (one === undefined) continue;
    for (let row = top + 1; row <= Math.min(bottom, end - 1); row += 1)
      said.set(row, { text: one.text, own: false });
  }
  return said;
}

/** Every text of its own that a column has on the rows of its table. */
function textsIn(
  { grid, header, end, repeats }: GridTable,
  { index }: TableColumn,
  kind: BookKind | undefined,
): Set<string> {
  const texts = new Set<string>();
  for (let row = header + 1; row < end; row += 1) {
    const text = grid.rows[row]?.[index]?.text.trim() ?? '';
    if (text === '' || texts.has(text) || repeats.has(row)) continue;
    if (!isGap(text) || isPlanned(text, true, kind)) texts.add(text);
  }
  return texts;
}

/** The rows that a column calls planned, zero-based, with the reason of each. */
export type PlannedRows = ReadonlyMap<number, string>;
const SAYS_WHICH = 'it says which rows are planned, and those are left out';
const SAYS_WHICH_CASE = 'it says which case a row is, and only the base case is kept';
const SAYS_WHICH_OF_ALL =
  'it says which figures each row gives, and only those of the day are kept';
const NOT_THE_BASE_CASE = 'and only the base case is kept.';

/** Why a column that leaves such rows out is not read itself. */
export const saysWhich = (planned: PlannedRows): string =>
  [...planned.values()].some((reason) => reason.endsWith(NOT_ON_RECORD))
    ? SAYS_WHICH
    : SAYS_WHICH_OF_ALL;

/** The columns that say of some rows that they are planned, or of a plan that they are of another case. */
export function plannedBy(
  table: GridTable,
  columns: readonly TableColumn[],
  kind?: BookKind,
): Map<TableColumn, PlannedRows> {
  const found = new Map<TableColumn, PlannedRows>();
  const isPlan = kind !== undefined && isOfPlans(kind);
  const why = isPlan ? NOT_THE_BASE_CASE : NOT_ON_RECORD;
  const sayingIn = (
    column: TableColumn,
    texts: ReadonlySet<string>,
  ): ReturnType<typeof sayingOf> =>
    isPlan ? otherCaseOf(column, texts) : sayingOf(column, kind, texts);
  for (const column of columns) {
    const texts = textsIn(table, column, kind);
    const says = texts.size === 0 ? null : sayingIn(column, texts);
    // "This year" and "Last year" say it under any heading, of rows that have only one day over them.
    const isWhich = !isPlan && areWhich(texts) && [...texts].some(isOnRecord);
    if (says === null && !isWhich) continue;
    const said = saidBy(table, column, kind);
    // Beside those that came true, last year's figures and a variance are no figures of the day either.
    const other = new Map(
      isPlan ? [] : [...texts].map((text) => [text, notOfTheDay(text)] as const),
    );
    const isLeftOut = (text: string): boolean => {
      if ((other.get(text) ?? null) !== null) return true;
      if (isWhich && isOnRecord(text)) return false;
      return says?.(text) ?? whichFigures(text) === 'case';
    };
    const planned = new Set([...texts].filter(isLeftOut));
    const where = upper(columnWords(column));
    const rows = new Map(
      [...said].flatMap(([row, { text, own }]) =>
        planned.has(text)
          ? [
              [
                row,
                `${where} says "${text}"${own ? '' : ' over it'}, ${other.get(text) ?? why}`,
              ] as const,
            ]
          : [],
      ),
    );
    if (rows.size > 0) found.set(column, rows);
  }
  return found;
}

/** Whether a period is one of figures nobody has yet: "Q4 2026F", "Budget 2026". */
const isPlannedPeriod = (text: string): boolean =>
  letteredPeriod(text)?.isActual === false || isPlanned(text, true);
/** The rows whose own period says that they are planned. */
export function plannedPeriods(table: GridTable, column: TableColumn): PlannedRows {
  const { grid, header, end } = table;
  const rows = new Map<number, string>();
  for (let row = header + 1; row < end; row += 1) {
    const { kind, text } = grid.rows[row]?.[column.index] ?? { kind: 'empty', text: '' };
    if (kind === 'text' && isPlannedPeriod(text))
      rows.set(row, `${upper(columnWords(column))} says "${text.trim()}", ${NOT_ON_RECORD}`);
  }
  return rows;
}

/**
 * What a column of a table says of its rows. In one that was put together from a sheet the words are
 * looked for where they stand on it: the rows are in another order there, and each stands once.
 */
function plannedIn(
  table: GridTable,
  sheet: GridTable,
  column: TableColumn,
  rowsOf: (grid: GridTable, column: TableColumn) => PlannedRows | undefined,
): PlannedRows {
  const { origin, header, end } = table;
  if (sheet === table || origin === undefined) return rowsOf(table, column) ?? new Map();
  const places = Array.from({ length: end - header - 1 }, (_, i) => {
    const row = header + 1 + i;
    return { row, at: origin.cell(row, column.index) };
  });
  const said = new Map(
    [...new Set(places.map(({ at }) => at.column))].flatMap((index) => {
      const own = sheet.columns.find((one) => one.index === index);
      // The words two rows of headings have over it are of one name, and the lower ones are its own.
      const rows = own && rowsOf(sheet, { ...own, heading: column.heading });
      return rows === undefined ? [] : [[index, rows] as const];
    }),
  );
  return new Map(
    places.flatMap(({ row, at }) => {
      const why = said.get(at.column)?.get(at.row);
      return why === undefined ? [] : [[row, why] as const];
    }),
  );
}

/**
 * A recognition whose columns say which rows are planned, where one of them does. The sheet is given
 * beside a table that was put together from it.
 */
export function withPlanned(
  table: GridTable,
  recognition: Recognition,
  sheet: GridTable = table,
): Recognition {
  const { kind, use, plain, columns } = recognition;
  if (kind === null || !use) return recognition;
  // The entry workbook asks for no other case, and a person can add a column that says which one it is.
  const isPlan = isOfPlans(kind);
  if (!isPlan && (plain === true || !canBePlanned(kind))) return recognition;
  const found = new Map<TableColumn, PlannedRows>();
  for (const { field, column, strength } of columns) {
    // One that a person left out says nothing: its rows are read.
    const couldSay =
      field === null ? strength !== 'given' : bookField(kind, field)?.type === 'text';
    if (!couldSay && field !== DAY_OF[kind]) continue;
    const rows = plannedIn(table, sheet, column, (grid, one) =>
      couldSay ? plannedBy(grid, [one], kind).get(one) : plannedPeriods(grid, one),
    );
    if (rows.size > 0) found.set(column, rows);
  }
  if (found.size === 0) return recognition;
  return {
    ...recognition,
    columns: columns.map((one) => {
      const planned = found.get(one.column);
      if (planned === undefined) return one;
      if (one.field !== null) return { ...one, planned };
      const { unknown: _unknown, ...own } = one;
      return { ...own, reason: isPlan ? SAYS_WHICH_CASE : saysWhich(planned), planned };
    }),
  };
}

/* ---- A sheet of nothing else ---- */

const SAID = new Set(
  (
    'forecast forecasts forecasted reforecast fcst budget budgets budgeted projection projections ' +
    'projected planned pacing underwriting underwritten scenarios sensitivity sensitivities ' +
    'expect expects illustrative hypothetical simulation simulations simulated'
  ).split(' '),
);
const BEFORE_CASE = new Set(
  (
    'base upside downside management sponsor underwriting lender bank stress best worst ic ' +
    'investment deal business approval approved committee acquisition original target'
  ).split(' '),
);
/** What an "IC model" or a "deal model" gives is expected. A "valuation model" is how a value was made. */
const BEFORE_MODEL = new Set(
  'ic investment deal lbo operating financial entry acquisition transaction buyout returns'.split(
    ' ',
  ),
);
/** Words that names have too, "Outlook Partners": they count behind what can be ahead, "Cash planning". */
const NAMED_TOO = new Set('planning outlook guidance expectation expectations targets'.split(' '));
const CAN_BE_AHEAD = new Set(
  (
    'cash cashflow cashflows flow flows liquidity capital call calls contribution contributions ' +
    'distribution distributions commitment commitments funding deployment investment closing ' +
    'revenue sales ebitda earnings return returns value nav budget financial annual'
  ).split(' '),
);
/** "Investment plan" and "Retirement plan" are clients. */
const BEFORE_PLAN = new Set(
  (
    'commitment commitments pacing business operating annual budget strategic deployment exit ' +
    'creation liquidity funding financial year capital forward'
  ).split(' '),
);
const AHEAD = new Set(
  'expected anticipated upcoming pending scheduled proposed prospective'.split(' '),
);
const OF_AHEAD = new Set(
  (
    'cash cashflow cashflows flow flows call calls contribution contributions distribution ' +
    'distributions drawdown drawdowns commitment commitments investment investments closing ' +
    'closings proceeds exit exits realization realizations value values nav navs return returns ' +
    'funding fundings deployment payment payments figures results'
  ).split(' '),
);
/** Right before what moves they say that it has not; before a value they say how it was made. */
const LOOSELY_AHEAD = new Set('future estimated estimate target targeted'.split(' '));
const THAT_MOVES = new Set(
  'cash cashflow cashflows flows calls contributions distributions drawdowns commitments fundings proceeds'.split(
    ' ',
  ),
);
const NOT = new Set('no not without excluding excludes exclude excl ex before'.split(' '));
/** "KPIs vs budget": the figures of both stand on the sheet. */
const AGAINST = new Set('vs versus against v compared relative'.split(' '));
/** "In line with the investment case", "Below the IC case": what came true is measured on it. */
const MEASURED_ON = new Set('line ahead behind above below'.split(' '));
/** "Investment case studies" are of something else. */
const OF_A_STUDY = new Set('study studies law'.split(' '));
/** How many words before one can take it back, and how many after it can say of what it is. */
const NEAR = 3;

const plainWords = (text: string): string[] => text.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
/** The parts of a title between its marks, without the ones that are labels: "Outlook: stable". */
const partsOf = (text: string): string[] =>
  (text.match(/[^,:;()[\]]+:?/g) ?? []).filter((part) => !part.endsWith(':'));

/**
 * What a title or a name says of the figures under it: "Trial Cedar Holdings, 2027 budget" that all
 * of them are planned, "KPIs vs budget" that some are. Null when it says nothing of it.
 */
function saysOf(text: string): 'planned' | 'actual' | 'both' | null {
  if (isPlanned(text)) return 'planned';
  const words = plainWords(text);
  const planned = words.flatMap((word, at) => {
    const [before = '', next = ''] = [words[at - 1], words[at + 1]];
    // "In line with the investment case": what is said of a case stands before both its words.
    const from = word === 'case' ? at - 1 : at;
    const near = words.slice(Math.max(0, from - NEAR), from);
    const isAgainst =
      before === 'to' ||
      near.some((one) => AGAINST.has(one) || (word === 'case' && MEASURED_ON.has(one)));
    const isPlan = BEFORE_PLAN.has(before) || /^20\d\d$/.test(before);
    const isSaid =
      SAID.has(word) ||
      (NAMED_TOO.has(word) && CAN_BE_AHEAD.has(before)) ||
      (word === 'case' && BEFORE_CASE.has(before) && !OF_A_STUDY.has(next)) ||
      (word === 'model' && (BEFORE_MODEL.has(before) || next === 'output')) ||
      (word === 'plan' && (isPlan || isAgainst || AGAINST.has(next))) ||
      (AHEAD.has(word) && words.slice(at + 1, at + 1 + NEAR).some((one) => OF_AHEAD.has(one))) ||
      (LOOSELY_AHEAD.has(word) && THAT_MOVES.has(next));
    return isSaid && !near.some((one) => NOT.has(one)) ? [isAgainst ? 'both' : 'planned'] : [];
  });
  const isTrue = words.some((word) => /^(?:actuals?|historicals?)$/.test(word));
  if (planned.length === 0 && !partsOf(text).some((part) => isPlanned(part)))
    return isTrue ? 'actual' : null;
  return isTrue || planned.includes('both') ? 'both' : 'planned';
}

const ROWS_LOOKED_AT = 2000;
/**
 * Whether a table says itself which of its figures came true, so that each row or column is told
 * apart. Where a title says that both are there, one that says which are planned is enough.
 */
export function tellsApart({ grid, header, end, columns }: GridTable, areBoth: boolean): boolean {
  const tells = (text: string): boolean => {
    const isOfActual = letteredPeriod(text)?.isActual ?? isActual(text);
    return isOfActual || (areBoth && isPlannedPeriod(text));
  };
  return (
    columns.some(
      ({ heading }) =>
        /\bactuals?\b|\d\d ?A\b/i.test(heading.text) ||
        (areBoth &&
          (heading.flags.has('forecast') ||
            namesBoth(heading) ||
            saysOf(heading.text) === 'planned')),
    ) ||
    grid.rows
      .slice(header + 1, Math.min(end, header + 1 + ROWS_LOOKED_AT))
      .some((row) => row.some(({ kind, text }) => kind === 'text' && tells(text)))
  );
}

/** A text over a table or its name, how to say where it stands, and its cell. */
type SaidAt = readonly [text: string, says: string, cell: string | null];
/** What to say of a sheet of plans that is called another case than the base case; the nearest text counts. */
function otherCaseSheet(places: readonly SaidAt[]): BookFinding | null {
  const said = places.find(([text]) => isBaseCase(text) || isOtherCase(text));
  if (said === undefined || isBaseCase(said[0])) return null;
  const [text, says, cell] = said;
  const message = `${says} "${text}". Only the base case of an investment is kept, so nothing on it is read. If these figures are the base case, say what its rows are and they are read.`;
  return say('planned', 'warning', message, null, cell);
}

/**
 * What to say of a sheet whose name or title says that its figures are planned: why none of them is
 * read (`planned`), or that they are read and some can be planned (`planned_among`, `planned_file`).
 */
export function plannedSheet(
  table: GridTable,
  recognition: Recognition,
  { titleRows, fileName, only }: { titleRows: number; fileName: string; only: boolean },
): BookFinding | null {
  const { kind, use } = recognition;
  if (kind === null || !use || !(canBePlanned(kind) || isOfPlans(kind))) return null;
  const above = Array.from({ length: Math.min(titleRows, table.top) }, (_, row) =>
    filledIn(table.grid, row),
  );
  const titles = [...titlesOver(table).reverse(), ...above.reverse()].flat();
  const inTitle = ({ cell: { text }, at }: PlacedCell): SaidAt => [
    text.trim(),
    `The title in ${at} says`,
    at,
  ];
  const name = fileName.replace(/\.[a-z]{2,5}$/i, '');
  const places = [
    ...titles.filter(({ cell }) => cell.kind === 'text').map(inTitle),
    [table.grid.name, 'Its name is', null] as const,
    [name, 'The file is called', null] as const,
  ];
  // A file of several sheets is called by one of them, and has the base case on another.
  if (isOfPlans(kind)) return otherCaseSheet(only ? places : places.slice(0, -1));
  const said = places.find(([text]) => saysOf(text) !== null);
  if (said === undefined)
    return notMadeSheet(
      table,
      { kind, columns: recognition.columns },
      only ? places : places.slice(0, -1),
    );
  const [text, says, cell] = said;
  const what = saysOf(text);
  if (what === 'actual' || tellsApart(table, what === 'both') || tellsWhich(table, kind))
    return null;
  if (what === 'both')
    return say(
      'planned_among',
      'warning',
      `${says} "${text}", and nothing on the sheet says which of its figures are planned. All of them are read: leave out the rows that are not on record.`,
      null,
      cell,
    );
  // The name of a file with several sheets can be that of one of the others.
  if (text === name && cell === null && !only && text !== table.grid.name)
    return say(
      'planned_file',
      'warning',
      `${says} "${text}", and nothing on the sheet says whether its figures are planned. They are read: leave the sheet out if they are not on record.`,
    );
  const message = `${says} "${text}". What is planned or expected is not on record, so nothing on it is read. If these figures are the actual ones, say what its rows are and they are read.`;
  return say('planned', 'warning', message, null, cell);
}
