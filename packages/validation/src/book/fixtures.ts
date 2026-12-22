import type { BookCell, BookGrid, BookLists } from './reading.js';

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
  list('strategy', 'buyout=Buyout|growth=Growth|credit=Private credit|secondaries=Secondaries'),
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
    'valuation_method',
    'sponsor_mark=Sponsor mark|market_multiple=Market multiple|dcf=Discounted cash flow|cost=Cost|par_plus_accrued=Par plus accrued (credit)|weekly_report=Weekly report value|report_indication=Indication from sponsor report',
  ),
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
