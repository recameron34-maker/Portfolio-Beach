import { D, isCalendarDate } from '@pb/calc';
import type { BookSheet, BookSheetChoice } from '@pb/contracts';
import { clientTermLists } from './client-sheets.js';
import { UNSAVED_FORMULA } from './grids.js';
import { readBookFile } from './read-file.js';
import type { BookCell, BookFileReading, BookGrid, BookLists } from './reading.js';

/*
 * What the tests of the file reader share. The lists are the ones the database is seeded with
 * (packages/db, core.taxonomy_term); every name in the tests is invented.
 */

const list = (domain: string, terms: string): [string, { code: string; label: string }[]] => [
  domain,
  terms.split('|').map((term) => {
    const [code = '', label = ''] = term.split('=');
    return { code: `${domain}.${code}`, label };
  }),
];

export const LISTS: BookLists = new Map([
  list(
    'deal_type',
    'co_invest_equity=Co-investment (equity)|cv_single_asset=Continuation vehicle (single asset)|cv_multi_asset=Continuation vehicle (multi asset)|primary_fund=Primary fund commitment|private_credit=Private credit',
  ),
  list(
    'vehicle_type',
    'co_invest=Co-invest fund|cv=CV fund|primary_program=Primary program (fund of funds)|private_credit=Private credit vehicle|client_sma=Client separately managed account',
  ),
  list('sponsor_tier', 'core=Core relationship|active=Active|watch=Watch|new=New'),
  list(
    'deal_stage',
    'sourced=Sourced|screening=Screening|prescreen=Prescreen|diligence=Diligence|ic=IC|approved=Approved|closing=Closing|closed=Closed|passed=Passed',
  ),
  list('strategy', 'buyout=Buyout|growth=Growth|credit=Private credit|secondaries=Secondaries'),
  list('deal_outcome', 'taken=Taken|passed=Passed'),
  list(
    'pass_reason',
    'valuation=Valuation|fund_fit=Fund fit|sponsor=Sponsor|sector=Sector|timing=Timing|lost_to_competitor=Lost to a competitor|diligence_findings=Diligence findings|other=Other',
  ),
  list(
    'sector',
    'software=Software|healthcare=Healthcare|industrials=Industrials|consumer=Consumer|business_services=Business services|financials=Financial services|energy_transition=Energy transition',
  ),
  list(
    'geography',
    'north_america=North America|europe=Europe|asia_pacific=Asia Pacific|other=Other',
  ),
  list(
    'flow_type',
    'contribution=Contribution|distribution=Distribution|fee=Fee|expense=Expense|interest=Interest|principal=Principal|recallable=Recallable distribution',
  ),
  list(
    'notice_type',
    'capital_call=Capital call|distribution=Distribution|equalization=Equalization|interest_payment=Interest payment|principal_repayment=Principal repayment|fee_notice=Fee notice',
  ),
  list(
    'security_type',
    'common=Common|preferred=Preferred|shareholder_loan_note=Shareholder loan note|convertible_note=Convertible note|safe=SAFE|warrant=Warrant|option=Option|profits_interest=Profits interest|other=Other',
  ),
  list(
    'preference_base',
    'issue_price=Issue price|issue_price_and_accrued=Issue price and accrued dividends|stated_amount=Stated amount',
  ),
  list(
    'participation',
    'none=Non-participating|full=Fully participating|capped=Capped participation',
  ),
  list('cap_basis', 'total=Cap on the total|participation_only=Cap on participation only'),
  list(
    'dividend_form',
    'cash=Paid in cash|pik_accrete=Accrues to the preference|pik_shares=Paid in shares|election=Chosen at each payment',
  ),
  list(
    'compounding',
    'none=Simple|monthly=Monthly|quarterly=Quarterly|semiannual=Semiannual|annual=Annual',
  ),
  list('day_count', 'actual_365=Actual/365|actual_360=Actual/360|thirty_360=30/360'),
  list(
    'accrued_on_conversion',
    'forfeited=Given up on conversion|converts=Converts with the shares|paid=Paid on conversion',
  ),
  list('anti_dilution', 'none=None|full_ratchet=Full ratchet|weighted_average=Weighted average'),
  list(
    'right_type',
    'redemption=Redemption|mandatory_conversion=Mandatory conversion|pay_to_play=Pay to play|protective_provision=Protective provision|board_seat=Board seat|pre_emptive=Pre-emptive right|first_refusal=Right of first refusal|co_sale=Co-sale|tag_along=Tag-along|drag_along=Drag-along|registration=Registration rights|information=Information rights|deemed_liquidation=Deemed liquidation|most_favored_nation=Most favored nation|management_ratchet=Management ratchet|catch_up=Catch-up|other_economic=Other economic right|other=Other right',
  ),
  list(
    'valuation_method',
    'sponsor_mark=Sponsor mark|market_multiple=Market multiple|dcf=Discounted cash flow|cost=Cost|par_plus_accrued=Par plus accrued (credit)|weekly_report=Weekly report value|report_indication=Indication from sponsor report',
  ),
  ...clientTermLists(),
]);

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };

/**
 * A sheet written as rows of text. A cell of plain digits is a number, as a workbook holds one;
 * anything a spreadsheet would keep as typed is text. A cell can be given whole when its kind or
 * its format matters.
 */
export function gridOf(name: string, rows: readonly (readonly (string | BookCell)[])[]): BookGrid {
  return {
    name,
    rows: rows.map((row) =>
      row.map((cell) => {
        if (typeof cell !== 'string') return cell;
        if (cell.trim() === '') return EMPTY;
        const kind = /^-?\d+(?:\.\d+)?$/.test(cell) ? 'number' : 'text';
        return { text: cell, kind, percent: false };
      }),
    ),
  };
}

/** A date as a workbook holds one. */
export const dateCell = (text: string): BookCell => ({ text, kind: 'date', percent: false });
/** A cell that holds an error, as a workbook holds one. */
const errorCell = (text: string): BookCell => ({ text, kind: 'error', percent: false });
/** A number in a cell that shows percentages, given as it is shown: "12.5%" holds 0.125. */
export const shareCell = (text: string): BookCell => ({
  text: D(text.slice(0, -1)).div(100).toFixed(),
  kind: 'number',
  percent: true,
});
const EXCEL_ERROR = /^#(?:N\/A|REF!|DIV\/0!|VALUE!|NAME\?|NULL!|NUM!)$/;
/**
 * A sheet drawn as lines, with a bar between two cells. A day written 2021-03-15 is a date and
 * 12.5% a share, both as a workbook holds them, #REF! is an error, a cell that begins with "=" is
 * a formula whose result was never saved, and \\n is a line break inside a cell.
 */
export const drawnSheet = (name: string, lines: string): BookGrid =>
  gridOf(
    name,
    lines
      .split('\n')
      .slice(1, -1)
      .map((line) =>
        line.split('|').map((part) => {
          const text = part.trim().replaceAll('\\n', '\n');
          if (isCalendarDate(text)) return dateCell(text);
          if (text.startsWith('=')) return errorCell(UNSAVED_FORMULA);
          if (EXCEL_ERROR.test(text)) return errorCell(text);
          return /^-?\d+(?:\.\d+)?%$/.test(text) ? shareCell(text) : text;
        }),
      ),
  );

/** What the reader makes of some sheets, in a book kept in dollars. */
export const readSheets = (
  grids: BookGrid | readonly BookGrid[],
  choices: BookSheetChoice[] = [],
  fileName = 'Book.xlsx',
  today?: string,
): BookFileReading =>
  readBookFile({
    fileName,
    grids: 'rows' in grids ? [grids] : grids,
    choices: { sheets: choices },
    lists: LISTS,
    bookCurrency: 'USD',
    today,
    limits: { maxRows: 5000 },
  });

/** The entry of one sheet: the first, or the one with a name. */
export function sheetOf({ sheets }: BookFileReading, name?: string): BookSheet {
  const sheet = name === undefined ? sheets[0] : sheets.find((one) => one.name === name);
  if (sheet === undefined) throw new Error(`no sheet ${name ?? ''}`);
  return sheet;
}

/** Each row on a line: its number, its values and the cells they came from. */
export const rowLines = ({ rows }: BookFileReading, sheet?: string): string[] =>
  rows
    .filter((row) => sheet === undefined || row.sheet === sheet)
    .map(({ row, kind, values, cells }) => {
      const words = Object.entries(values).map(
        ([key, value]) =>
          `${key} ${value ?? 'none'}${cells[key] === undefined ? '' : ` ${cells[key]}`}`,
      );
      return `${row} ${kind}: ${words.join(', ')}`;
    });
/** Each column on a line, with what it is read as. */
export const columnLines = ({ columns }: BookSheet): string[] =>
  columns.map(({ letter, heading, field }) => `${letter} ${heading}: ${field ?? 'none'}`);
/** Each row set aside on a line, with its reason. */
export const skippedLines = ({ skipped }: BookSheet): string[] =>
  skipped.map(({ row, reason }) => `${row}: ${reason}`);
/** All that is said of a sheet, each on a line. */
export const saidLines = ({ findings }: Pick<BookSheet, 'findings'>): string[] =>
  findings.map(
    ({ severity, cell, message }) => `${severity}${cell === null ? '' : ` ${cell}`}: ${message}`,
  );
/** The codes of all that is said, a row's with its number. */
export const codesOf = ({ sheets, rows }: BookFileReading): string[] => [
  ...sheets.flatMap(({ findings }) => findings.map(({ code }) => code)),
  ...rows.flatMap(({ row, findings }) => findings.map(({ code }) => `${row} ${code}`)),
];
/**
 * All that a reading says, line by line: each sheet with its columns, what was taken from around
 * the table, what is asked, set aside, added up and said, then its rows with what is said of them.
 * A line break inside a cell is written as \n.
 */
export function linesOf(reading: BookFileReading): string[] {
  const { sheets, rows, findings } = reading;
  const ofSheet = (sheet: BookSheet): string[] => {
    const { name, use, kind, confidence, headerRow, scale, fixed, needs, totals, rowCount } = sheet;
    const what = use
      ? `${kind ?? 'nothing'}, ${confidence}, headings in row ${headerRow ?? 'none'}, times ${scale}, rows: ${rowCount}`
      : `not read, ${confidence}`;
    return [
      `${name}: ${what}`,
      ...(use ? columnLines(sheet).map((line) => `  ${line}`) : []),
      ...fixed.map(({ field, value, from }) => `  ${field} is ${value}, from ${from}`),
      ...needs.map(({ field, reason }) => `  asks for ${field}: ${reason}`),
      ...skippedLines(sheet).map((line) => `  not row ${line}`),
      ...totals.map(
        ({ row, field, stated, added, agrees }) =>
          `  total in row ${row}: ${field} ${stated} ${agrees ? 'agrees' : `against ${added}`}`,
      ),
      ...saidLines(sheet).map((line) => `  ${line}`),
      ...rows
        .filter((row) => row.sheet === name)
        .flatMap((row) => [
          ...rowLines({ ...reading, rows: [row] }).map((line) => `  row ${line}`),
          ...saidLines(row).map((line) => `    ${line}`),
        ]),
    ];
  };
  return [...sheets.flatMap(ofSheet), ...saidLines({ findings })].map((line) =>
    line.replace(/\n/g, '\\n'),
  );
}
/** A block of lines in a test, without the indent it has there. */
export function block(text: string): string[] {
  const lines = text.split('\n').slice(1, -1);
  const indent = Math.min(...lines.map((line) => line.length - line.trimStart().length));
  return lines.map((line) => line.slice(indent));
}
