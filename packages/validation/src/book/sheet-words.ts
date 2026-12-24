import { wordsOfName } from './names.js';

/*
 * The words that sheets, files and their titles are called by (decision 0041, D51): "backup",
 * "Board pack", "Fund monitoring", "Rates used". A name is said of nobody only when every word of
 * it is one of these, so that "Sample Capital" and "Trial Development Company" stay names; and one
 * that a sheet of the file lists is a name whatever its words are.
 */

const SHEET_WORDS: ReadonlySet<string> = new Set(
  [
    // What a sheet or a file is.
    'sheet tab table page pages book workbook file files document documents doc deck pack packs packet',
    'presentation slide slides memo paper papers report reports reporting summary overview index cover',
    'content contents toc intro introduction instructions guide readme info information note notes',
    'comment comments appendix annex exhibit attachment schedule schedules list lists register log',
    'record records ledger ledgers journal history tracker tracking monitor monitoring dashboard chart',
    'charts graph graphs figure figures number numbers data dataset export import upload download dump',
    'extract template form checklist calendar timeline timetable workplan plan plans agenda minutes',
    'update updates status review reviews backup support supporting detail details main master general',
    'misc miscellaneous other others various new old archive temp test tests tested final draft version',
    'copy tables matrix matrices grid pivot pivots',
    // What is worked out on it.
    'analysis analytics calc calcs calculation calculations model models modelling modeling assumption',
    'assumptions input inputs output outputs result results score scores rating ratings scenario',
    'scenarios sensitivity sensitivities case cases base bull bear upside downside budget budgets',
    'forecast forecasts estimate estimates actual actuals projection projections outlook guidance target',
    'targets bridge waterfall attribution reconciliation reconciliations recon rec tie tieout check',
    'checks control controls comparison variance change changes movement movements trend trends',
    'development developments driver drivers breakdown split mix composition concentration',
    'diversification exposure exposures allocation allocations equalisation equalization pacing ranking',
    'rankings top bottom largest biggest smallest best worst key highlight highlights headline headlines',
    // What it is of.
    'sector sectors industry industries region regions geography geographies country countries currency',
    'currencies strategy strategies vintage vintages stage stages type types class classes category',
    'categories theme themes sponsor sponsors manager managers gp gps client clients investor investors',
    'lp lps partner partners member members team teams staff people person persons contact contacts name',
    'names owner owners company companies vehicle vehicles fund funds deal deals investment investments',
    'holding holdings position positions asset assets liability liabilities equity debt loan loans bond',
    'bonds credit security securities share shares unit units level levels portfolio portfolios',
    'programme programmes program programs mandate mandates account accounts bank banks cash flow flows',
    'cashflow cashflows capital call calls drawdown drawdowns distribution distributions contribution',
    'contributions commitment commitments payment payments receipt receipts purchase purchases sale',
    'sales exit exits proceeds income expense expenses fee fees cost costs interest tax taxes rate rates',
    'fx exchange price prices pricing value values valuation valuations nav navs mark marks fair market',
    'net gross total totals subtotal all overall whole irr irrs xirr moic tvpi dpi rvpi return returns',
    'performance kpi kpis metric metrics pnl financial financials statement statements balance balances',
    'profit loss earnings revenue ebitda trading activity activities transaction transactions event',
    'events subscription subscriptions line lines facility facilities borrowing borrowings hedge hedges',
    'forward forwards restriction restrictions limit limits guideline guidelines compliance policy',
    'policies covenant covenants risk risks issue issues action actions item items task tasks question',
    'questions answer answers request requests primary primaries secondary secondaries coinvest',
    'coinvestment coinvestments direct directs private public invoice invoices vendor vendors headcount',
    'lender lenders borrower borrowers counterparty counterparties payee payees beneficiary custodian',
    'adviser advisers advisor advisors broker brokers headroom payer customer customers supplier suppliers',
    'travel payroll wire wires cv spv sma fof feeder sidecar continuation single',
    // Its time and what it is for.
    'day days date dates daily week weeks weekly month months monthly quarter quarters quarterly year',
    'years yearly annual annually half fiscal period periods ytd qtd mtd itd ltm ttm fy cy qoq yoy',
    'current latest previous prior last next first recent today internal external board committee ic',
    'meeting meetings management administrator admin auditor auditors audit legal closing close closings',
    'signing dd diligence due approval approvals vote votes notice notices letter letters mail mailing',
    'email emails',
    // The small words between them, and what was done with them.
    'the a an of in on at by for to from with without and or vs versus per as is are we our ours us',
    'their its it this that these those what which who how when where not no yes so far more less than',
    'over under out up down between across within into through after before since until used shown seen',
    'held made done sent paid received open late outstanding come back',
    'anlage aufstellung bericht beteiligung beteiligungen entwicklung liste quartalsbericht stand',
    'ubersicht apercu portefeuille rapport releve',
  ]
    .join(' ')
    .split(' '),
);
/** "Fund III", "Co-Invest 2": a short name of one of a row, whose words are all of them above. */
const ONE_OF_A_ROW =
  /\b(?:funds?|fof|co-?\s?invest(?:ments?)?|vehicle|program(?:me)?|primar(?:y|ies)|secondar(?:y|ies))\s(?:[ivx]{1,5}|\d{1,2})$/i;

/** Whether every word of a name is one that sheets and files are called by, so that it names nobody. */
export function isOfSheet(name: string): boolean {
  if (ONE_OF_A_ROW.test(name.trim())) return false;
  const words = wordsOfName(name.replace(/\bco-?\s?(?=invest)/gi, 'co')).filter(
    (word) => !/^\p{Nd}+$/u.test(word),
  );
  return words.every((word) => word.length === 1 || SHEET_WORDS.has(word) || /^[qh]\d$/.test(word));
}
