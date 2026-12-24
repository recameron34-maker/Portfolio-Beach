import { columnWords } from './columns.js';
import { dayIn } from './days-under.js';
import { headingKey } from './headings.js';
import { stageOf } from './in-pipeline.js';
import type { ColumnUse } from './recognize.js';
import { upper } from './say.js';
import type { Fact } from './sheet-facts.js';
import { tabAndFile, titlesOf } from './sheet-facts.js';
import type { GridTable } from './table.js';
import { filledIn, rowsUnder } from './table.js';
import type { TermLists } from './terms.js';

/*
 * How far the deals of a whole list are (decision 0041, D51). Teams keep the deals they passed and
 * the ones they closed on lists of their own, and then no column has the stage: the tab says
 * "Passed 2026", the title "Deals we said no to", or every row has a day under "Date passed".
 * Without a stage they would stand among the live ones.
 */

const PASSED = 'deal_stage.passed';
const CLOSED = 'deal_stage.closed';

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
/** Headings whose day is the one a deal was passed on, or closed. */
const DAY_OF_STAGE: readonly (readonly [string, ReadonlySet<string>])[] = [
  [
    PASSED,
    keysOf(
      'passed|date passed|pass date|declined|date declined|turned down|rejected|killed|dropped',
    ),
  ],
  [CLOSED, keysOf('closed|date closed|completed|date completed')],
];
/** "Stage when passed" gives how far a deal came that was passed. */
const HOW_FAR = keysOf('stage passed|stage when passed|stage pass|stage reached|stage declined');

/** "Deals passed", "Passed on", "Deals we said no to", and not "passed IC" or "passed first look". */
const SAYS_PASSED =
  /\b(?:passed|declined|dead|killed|rejected|dropped|turned down|(?:said|say|saying) no to)\b(?! (?:ic|the|to|by|our|all|first|initial|screening|diligence|committee|investment)\b)/i;
/** "Closed", "Closed deals 2026", "Deals done", and not "closed-end" or "closed to new money". */
const SAYS_CLOSED =
  /^(?:closed|completed)(?: \d{4}(?: ytd)?)?$|\b(?:closed|completed|done) (?:deals|transactions|investments|co-?investments)\b|\b(?:deals|transactions) (?:we )?(?:closed|completed|done)\b/i;
/** What takes back the word behind it: "excluding passed deals", "not yet closed". */
const TAKES_BACK =
  /\b(?:excl|excluding|exclude|without|except|not|never|other than|before|incl|including|live|open|active)\b/i;

/** A tab with one of these beside the words of the file: "Pipeline" in "Closed deals.xlsx". */
const SAYS_LIVE = /\b(?:live|open|active|pipeline|current|new|watch(?:list)?)\b/i;

/** The one stage some words name for every deal under them. */
export function stageNamed(text: string): string | null {
  const plain = text.replace(/[_\s]+/g, ' ').trim();
  if (TAKES_BACK.test(plain)) return null;
  const [isPassed, isClosed] = [SAYS_PASSED.test(plain), SAYS_CLOSED.test(plain)];
  if (isPassed === isClosed) return null;
  return isPassed ? PASSED : CLOSED;
}

/** Where all deals of a list stand, with what says so; null where nothing does. */
export function stageOfList(
  table: GridTable,
  uses: readonly ColumnUse[],
  fileName: string,
): Fact | null {
  const { grid, header } = table;
  const rows = rowsUnder(table).filter((row) => filledIn(grid, row).length > 1);
  const byDay = uses.flatMap(({ column: { index, letter, heading } }) => {
    const from = `the heading in ${letter}${header + 1}`;
    if (HOW_FAR.has(heading.key)) return [{ value: PASSED, from }];
    const stage = DAY_OF_STAGE.find(([, keys]) => keys.has(heading.key))?.[0];
    const isEach = rows.every((row) => dayIn(grid.rows[row]?.[index]?.text ?? '') !== null);
    return stage === undefined || !isEach || rows.length === 0 ? [] : [{ value: stage, from }];
  });
  const [first] = byDay;
  if (first !== undefined)
    return new Set(byDay.map(({ value }) => value)).size === 1 ? first : null;
  for (const text of titlesOf(table)) {
    const value = stageNamed(text);
    if (value !== null) return { value, from: 'the title over the table' };
  }
  for (const { text, from, where } of tabAndFile(table, fileName)) {
    const value = stageNamed(text);
    if (value !== null) return { value, from };
    if (where === 'sheet' && SAYS_LIVE.test(text)) return null;
  }
  return null;
}

/* ---- The day on such a list ---- */

/** "Date" alone, which does not say of what. */
const ANY_DAY = keysOf('date|day|dates|when');

/** The one stage that a column gives every deal of a list, where it is the end of each. */
function stageOfEach(
  table: GridTable,
  uses: readonly ColumnUse[],
  lists: TermLists,
): string | null {
  const at = uses.find(({ field }) => field === 'stage')?.column.index;
  if (at === undefined) return null;
  const each = new Set(
    rowsUnder(table).flatMap((row) => {
      const text = table.grid.rows[row]?.[at]?.text.trim() ?? '';
      return text === '' ? [] : [stageOf(text, lists) ?? ''];
    }),
  );
  const [stage = ''] = each;
  return each.size === 1 && [PASSED, CLOSED].includes(stage) ? stage : null;
}

/**
 * Leaves out the day on a list of deals that were turned down or closed whose heading says only
 * "Date". The day a deal came in has a place, and here it can as well be the day it was let go.
 */
export function leaveDayOfStage(
  table: GridTable,
  uses: readonly ColumnUse[],
  context: TermLists & { fileName: string },
): void {
  const day = uses.find(
    ({ field, strength, column }) =>
      field === 'receivedDate' && strength !== 'given' && ANY_DAY.has(column.heading.key),
  );
  if (day === undefined) return;
  const stage =
    stageOfEach(table, uses, context) ?? stageOfList(table, uses, context.fileName)?.value;
  if (stage === undefined) return;
  const became = stage === PASSED ? 'turned down' : 'closed';
  const both = `can be the day each deal came in, or the day it was ${became}`;
  day.field = null;
  day.strength = null;
  day.reason = `it ${both}`;
  day.couldBe = {
    field: 'receivedDate',
    asked: `${upper(columnWords(day.column))} ${both}. If it is the day they came in, choose "Date received" for the column. If not, give the day here.`,
  };
}
