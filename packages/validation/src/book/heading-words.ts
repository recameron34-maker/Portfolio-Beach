import type { BookKind, BookParty } from '@pb/contracts';

/*
 * The words people put over a column, by kind and field, and what they call a sheet (decision
 * 0041, D7). A heading is looked up here once it is taken apart (`headings.ts`), and nowhere else.
 * A word may stand under two fields of one kind: "Fund" over a list of holdings is our own
 * vehicle, unless another column already is.
 */

/* ---- The words, by kind and field ---- */

/**
 * The words that name a field for certain, the ones that only do when nothing better is there, and
 * the ones that name a part of it: parts are added up unless a column gives the whole.
 */
export type Words = readonly [certain: string, loose?: string | undefined, part?: string];

/** Every word of one list before every word of another: "begin nav", "begin balance", "opening nav". */
const each = (first: string, second: string): string =>
  first
    .split('|')
    .flatMap((before) => second.split('|').map((after) => `${before} ${after}`))
    .join('|');

const COMPANY =
  'company|company name|portfolio company|portfolio company name|portfolio investment|investment|investment name|investment company|holding|holding name|issuer|issuer name|target|target company|asset|asset name|underlying company|underlying investment|investee|investee company|borrower|borrower name|obligor|position|position name|security|security name|name of company|gesellschaft|unternehmen|beteiligung|societe|participation|entreprise|sociedad|empresa';
const VEHICLE =
  'vehicle|vehicle name|investment vehicle|holding vehicle|fund vehicle|house vehicle|invested through|invested via|investing through|held in|our entity|our fund|our vehicle|investing entity|investing fund|investing vehicle|investment entity|holding entity|legal entity|entity|entity name|fund entity|held by|held through|held via|holding fund|owning entity|owner|spv|investor entity|co invest vehicle|coinvest fund|coinvest vehicle';
/** What a team also calls its own vehicle, where nothing beside it is one of these. */
const OUR_VEHICLE =
  'fund|fund name|portfolio|portfolio name|account|account name|investor|investor name|lp|lp name|limited partner|program|programme|sleeve|fof|fund of funds';
const SPONSOR =
  'sponsor|sponsor name|gp|gp name|manager|manager name|fund manager|lead sponsor|lead gp|gp sponsor|sponsor gp|investment manager|pe sponsor|private equity sponsor|private equity firm|asset manager|fund sponsor|deal sponsor|gp manager|managing gp|lead manager|lead investor|equity sponsor|financial sponsor|pe firm|sponsor firm|sponsoring firm|gp firm|buyout firm|co sponsor|underlying manager|underlying gp|underlying sponsor';
const SPONSOR_FUND =
  'sponsor fund|sponsor fund name|manager fund|gp fund|gp fund name|underlying fund|underlying fund name|portfolio fund|target fund|investee fund|main fund|flagship fund|lead fund|source fund|partnership|partnership name|fund investment';
const CLIENT =
  'client|client name|investor|investor name|lp|lp name|end client|beneficial owner|client account|account holder|underlying investor|mandate';
const NUMBER =
  'investment number|investment id|investment code|investment ref|investment reference|holding id|holding number|holding code|position id|position number|position code|deal id|deal number|deal code|asset id|asset code|security id|company id|company code|internal id|internal code|portfolio id';
const CURRENCY =
  'currency|currency code|curr|cur|iso currency|local currency|base currency|reporting currency|fund currency|investment currency|deal currency|transaction currency|functional currency|denomination|waehrung|wahrung|devise|moneda|valuta|divisa';
const NOTE =
  'note|comment|remark|commentary|review note|additional comment|additional note|observation|memo|other information|anmerkung|bemerkung|commentaire|nota';
const WHY_PASSED =
  'pass reason|reason passed|reason for passing|passed reason|why passed|why we passed|reason declined|reason for decline|reason dead|reason for pass|decline reason|dead reason';
/** What a team writes of how a company or a fund is doing. */
const NEWS =
  'update|status update|latest update|quarterly update|business update|investment update|company update|operational update|operating update|performance update|key update|highlight|key highlight|key development|recent development|recent performance|performance summary|performance commentary|quarterly commentary|management commentary|narrative|update commentary|investment commentary';
/** What stands beside a value or a commitment for how it came about. */
const WHY = 'reason|why|main reason|rationale|reasoning|explanation|justification|decision';
/** What a date of figures is called after: "NAV date", "Valuation as of", "Last statement date". */
const OF_FIGURES =
  'nav|value|valuation|fmv|fv|fair value|market value|mark|data|pricing|price|statement|financials|balance|information';
const AS_OF =
  `${each(OF_FIGURES, 'date|as of|as of date')}|` +
  'as of|as of date|reporting date|report date|reference date|valuation date|period end|period end date|quarter end|quarter end date|statement date|nav date|mark date|measurement date|date of valuation|balance date|position date|effective date|fair value date|fmv date|value as of|data as of|reporting period|reporting quarter|valued as of|valued on|stichtag|date de valorisation';
/** A column of days under one of these is of the commitment, and one of "Y" is not. */
const SIGNED_ON =
  'admitted|date admitted|admitted on|signed|date signed on|signed on|subscribed|date subscribed|subscribed on|countersigned|date countersigned|countersigned on|accepted|date accepted|accepted on|executed|date executed|executed on|when';
const AS_OF_LOOSE =
  'date|quarter|period|snapshot date|end|last statement|latest statement|last pcap|latest pcap|pcap date|last report|last reported|last report date|last valued|last valuation|last mark|last nav|valued at|date valued';
const YEARS = 'year|year end|fiscal year|financial year|reporting year|calendar year|fy';
const SECTOR =
  'sector|sector name|industry|industry sector|industry group|gics sector|gics industry|vertical|primary sector|industry vertical|gics|industry classification|sector classification|primary industry|sector focus|industry focus|gics industry group|sektor|branche|secteur|sector economico';
const GEOGRAPHY =
  'geography|region|country|location|geographic region|geographic focus|headquarters country|headquarters region|headquarters location|headquarters|country region|country headquarters|country of operation|geografie|geographie|land|pays|region geographique|primary geography|primary region';
const COMMITTED =
  'commitment|commitment amount|committed|committed capital|capital commitment|capital committed|original commitment|commitment size|our commitment|amount committed|subscription|subscription amount|subscribed|subscribed capital|total capital commitment|commitment taken over|commitment acquired|acquired commitment|commitment purchased|purchased commitment|commitment bought|commitment assumed|assumed commitment|zusage|kapitalzusage|engagement';
/** What a vehicle was given of a deal, or a client of a vehicle. Over percentages "Allocation" is a share. */
const ALLOCATED =
  'allocated|allocated amount|amount allocated|our allocation|final allocation|allocation amount|allocated commitment|commitment allocation|allocation to vehicle|vehicle allocation';
const PAID_IN =
  'paid in|paid in capital|capital paid in|contribution|contributed|contributed capital|capital contributed|capital contribution|called|called capital|capital called|drawn|drawn capital|capital drawn|drawdown|funded|funded amount|funded commitment|capital funded|funded capital|invested|invested capital|capital invested|amount invested|invested amount|equity invested|invested equity|investment amount|total investment|initial investment|cash invested|pic|eingezahltes kapital|capital appele|capital investi|capital call|call|deployed|capital deployed|deployed capital|amount deployed|equity deployed|equity funded|capital paid';
const DISTRIBUTED =
  'distribution|distributed|distributed capital|capital distributed|distribution received|proceeds|proceeds received|realized|realized value|realized proceeds|realization|cash distribution|cash received|capital returned|returned capital|gross proceeds|net proceeds|exit proceeds|ausschuettung|ausschuttung|distribution recue|cash returned|returned|amount returned|money returned';
const RECALLABLE =
  'recallable|recallable distribution|recallable capital|recallable amount|recallable return of capital|recallable roc|recallable proceeds|callable distribution|of which recallable';
const UNFUNDED =
  'unfunded|unfunded commitment|unfunded capital|unfunded balance|remaining commitment|remaining capital commitment|commitment remaining|uncalled|uncalled capital|uncalled commitment|undrawn|undrawn capital|undrawn commitment|open commitment|outstanding commitment|available commitment|remaining unfunded|remaining unfunded commitment|remaining to fund|unpaid commitment|offene zusage|engagement non appele|available for drawdown|remaining to be called|to be called|left to call|left to fund|callable capital|remaining uncalled|outstanding unfunded';
const VALUE =
  'fair value|value|nav|fmv|fv|market value|mv|carrying value|holding value|investment value|unrealized value|unrealized fair value|unrealized nav|remaining value|residual value|adjusted nav|valuation|mark|statement nav|statement value|stated nav|pcap nav|last reported nav|last reported value|last statement nav|last statement value|capital account|capital account balance|capital account value|capital balance|partner capital|closing balance|end balance|end nav|end value|end capital|end capital balance|end capital account|closing nav|closing value|nav balance|zeitwert|marktwert|verkehrswert|nettoinventarwert|juste valeur|valeur|valeur liquidative|valor razonable|valued at|carried at|carried value|value carried|amount carried|' +
  each(
    'final|approved|agreed|confirmed|audited|adopted|new|revised|updated',
    'value|fair value|nav|valuation|mark|fmv',
  );
/** What an account holds at one end of its period, by any of its names. */
const ACCOUNT =
  'nav|value|fair value|fmv|market value|mv|balance|capital|partner capital|capital account|capital balance|capital account balance|partner capital balance';
/** Twelve months in words, which stand over the days they end on: "LTM to". */
export const OF_TWELVE_MONTHS =
  'ltm to|last twelve months to|last 12 months to|trailing twelve months to|trailing 12 months to|twelve months to|12 months to|twelve months ended|12 months ended|12m to|12m ended';

/**
 * When money moved, as a list of payments has it over its days without the word "date". Over
 * amounts the same words say how much, so there they are matched elsewhere (`paydays.ts`).
 */
export const MONEY_MOVED =
  'paid|paid out|paid by us|day paid|payment|payment day|day of payment|payment made|payment sent|payment received|pay date|settled|settlement|day settled|date settled|settlement day|wired|wired out|day wired|date wired|wire|wire sent|wire received|wire day|date of wire transfer|bank|bank date|bank day|bank value date|date at bank|value day|money moved|money received|money sent|money in|money out|cash moved|cash received|cash paid|cash sent|funded|funding|funding day|day funded|transferred|date transferred|transfer date|date of transfer|credited|credit date|date credited|debited|debit date|date debited|cleared|clearing date|date cleared|remitted|remittance date|date remitted|disbursed|disbursement date|date of disbursement|date disbursed|received by us|valuta|valutadatum|wertstellung|zahlungsdatum|zahltag|bezahlt|date de valeur|date de paiement|date de reglement|fecha de pago|fecha valor';
/** A gain by what it came from, and what an account adds to say of what: "on investments". */
const REALIZED =
  'realized|net realized|unrealized|net unrealized|realized and unrealized|net realized and unrealized';
const OF_WHAT =
  'investment|portfolio investment|investment in portfolio company|investment transaction|portfolio company|foreign currency|foreign currency transaction|foreign exchange|fx';
const EITHER_WAY =
  `${each(REALIZED, 'gain|gain loss|loss')}|` +
  each(
    'unrealized|net unrealized|change in unrealized|net change in unrealized',
    'appreciation|appreciation depreciation|gain|gain loss',
  );
/** What an account earned before its gains, each way it is written. */
const INCOME =
  'interest income|dividend income|interest and dividend income|dividend and interest income|interest and other income|fee income|other income|other income expense|other income loss|miscellaneous income|income from investment|investment income|total investment income|total income|net investment income|net investment income loss|net investment loss|operating income|net operating income|net operating income loss|net operating income expense|net operating loss|total operating income|total net operating income|total net operating income expense|total net operating income loss';
/** All that an account made: "Net increase in partners' capital resulting from operations". */
const FROM_OPERATIONS = each(
  'net increase|net decrease|net increase decrease|increase|decrease|increase decrease|net change|change',
  each(
    'net asset|partner capital|member capital|partner equity|capital|net asset value',
    'from operation|resulting from operation',
  ),
);
/** What is taken off the fees: the manager gives it up, or the companies paid it already. */
const TAKEN_OFF_FEES =
  `${each('management fee|fee|expense|fee and expense|partnership expense', 'offset|waiver|waived|rebate|reduction|credit|reimbursement')}|` +
  `${each('advisory fee|monitoring fee|transaction fee|director fee|broken deal fee|break up fee|consulting fee|capital market fee', 'offset')}|` +
  'offset|total offset|total fee offset|total management fee offset|offset to management fee|offset to fee and expense|total offset to fee and expense|total offset to management fee';
/** What is invested in a company at cost, by us or by a fund. */
const COST =
  'cost|cost basis|investment cost|cost of investment|book cost|remaining cost|remaining cost basis|current cost|current cost basis|unrealized cost|unrealized cost basis|invested cost|net cost|net invested|net invested capital|remaining invested capital|amortized cost|adjusted cost|adjusted cost basis|outstanding cost|carrying cost|at cost|cost value|total cost|total cost basis|original cost|original cost basis|acquisition cost|historical cost|gross cost|net investment|current invested capital|current invested|cost base|anschaffungskosten|kosten|cout|prix de revient|coste';
/** A share of a company, whoever holds it. */
const OWNERSHIP =
  'ownership|percent ownership|ownership stake|ownership interest|stake|equity stake|percent owned|percent held|equity ownership|percent equity|percent interest|percent of company|share of equity|fully diluted ownership|percent fully diluted|fd ownership|diluted ownership|economic ownership|economic interest|equity interest|shareholding|percent stake|fd percent|percent fd';
const MULTIPLE =
  'multiple|stated multiple|moic|net moic|gross moic|tvpi|net tvpi|gross tvpi|mom|net mom|gross mom|multiple of invested capital|multiple on invested capital|multiple of cost|multiple of money|money multiple|net multiple|gross multiple|investment multiple|equity multiple|total value multiple|total value to paid in|reported multiple|reported moic|reported tvpi|gp moic|tvm';
const IRR =
  'irr|stated irr|net irr|gross irr|internal rate of return|net internal rate of return|gross internal rate of return|reported irr|investment irr|gp irr|lp irr|net lp irr|irr since inception|net irr since inception|gross irr since inception|xirr|net xirr|gross xirr';
const DEAL_TYPE =
  'deal type|investment type|transaction type|type of investment|type of deal|deal structure|transaction structure|investment structure';
const ENTRY_DATE =
  'investment date|invest date|entry date|date of investment|date invested|date of entry|initial investment date|original investment date|acquisition date|date acquired|date of acquisition|purchase date|closing date|deal closing|deal closing date|date closed|initial closing|initial closing date|inception date|funding date|initial funding date|first funding|first funding date|deal date|transaction date|start date|investitionsdatum|einstieg|einstiegsdatum|erwerbsdatum|date d investissement|date d acquisition|investment closing date|investment closing|date of initial investment|first investment date';
const VINTAGE = 'vintage|vintage year|fund vintage|year of vintage|vy|fund year|jahrgang|millesime';

/** What a case is called in front of what it says: "Base case IRR", "Underwritten MOIC". */
const CASE =
  'base case|case|underwritten|underwriting|underwrite|sponsor case|sponsor base case|ic case|planned|plan|target';
const CASE_DATE = `${each('base case|case|underwriting|model|ic|ic memo|investment committee|plan', 'date|as of|as of date')}|date of case|date of base case|date of the case|case dated`;
const SHARE_CLASS =
  'class|class name|name of class|share class|class of share|stock class|class of stock|unit class|class of unit|security class|class of security|series|series name|class series|share class name|instrument|instrument name|tranche|tranche name|security|security name|name of security|security description';

/** The parties a record is of or with, each known by its name. */
export type NamedParty = Exclude<BookParty, 'investment' | 'commitment'>;
/** Headings over the IDs that stand for the names of others, by whose they are. */
export const ID_OF: Readonly<Record<NamedParty, string>> = {
  vehicle:
    'vehicle id|vehicle code|vehicle number|vehicle ref|vehicle identifier|entity id|entity code',
  sponsor: 'sponsor id|sponsor code|gp id|gp code|manager id|manager code|gp number|sponsor number',
  fund: 'sponsor fund id|sponsor fund code|fund id|fund code|fund number|underlying fund id|partnership id',
  company: 'portfolio company id|portfolio company code|company id|company code',
  client: 'client id|client code|client number|investor id|investor code|lp id|lp code',
};

/** Fields that go by the same words wherever they stand. */
export const SHARED: Readonly<Record<string, Words>> = {
  investmentNumber: [NUMBER, 'id|ref|reference|code|number|identifier|unique id'],
  company: [COMPANY, 'name'],
  vehicle: [VEHICLE, OUR_VEHICLE],
  sponsor: [SPONSOR, 'firm|firm name|partner'],
  fund: [SPONSOR_FUND, 'fund|fund name'],
  client: [CLIENT, 'account|plan|plan name'],
  currency: [CURRENCY],
  note: [NOTE, `description|detail|status note|purpose|use of proceed|summary|outlook|${WHY}`],
  asOf: [`${AS_OF}|value date|date of value`, AS_OF_LOOSE],
  sector: [SECTOR, 'sub sector|subsector|sub industry|subindustry|end market'],
  geography: [
    GEOGRAPHY,
    'market|city|office|state|domicile|country of domicile|country of incorporation|headquarters state|headquarters city|jurisdiction',
  ],
  committed: [COMMITTED],
  paidIn: [PAID_IN],
  distributions: [DISTRIBUTED],
  unfunded: [UNFUNDED, 'dry powder|remaining|remaining balance|open|available|callable'],
  value: [VALUE, 'unrealized|book value|net book value'],
  statedMultiple: [MULTIPLE],
  statedIrr: [IRR],
  dealType: [
    DEAL_TYPE,
    'type|structure|strategy|investment strategy|category|asset class|instrument|program|programme|co invest cv|classification|investment category|deal category',
  ],
  vintage: [VINTAGE, 'year'],
  recallable: [RECALLABLE, 'recycled|recyclable|recycled capital|recyclable capital'],
  investmentPeriodEnd: [
    `${each('investment period|commitment period|investing period', 'end|end date|expiry|expiry date|expiration|expiration date|until|termination')}|last investment date|ip end|ip end date|end of ip|ip expiry|ip until|ip ends`,
    'investment period|commitment period|reinvestment period end',
  ],
  termEnd: [
    `${each('term|fund term|vehicle term|fund', 'end|end date|expiry|expiry date|expiration|expiration date|maturity|maturity date|termination|termination date')}|final maturity|final maturity date|legal term end`,
    'term|maturity|maturity date|expiry|expiry date|expiration|expiration date|termination date|end date|fund life',
  ],
};

/** What we ask for of a deal, or would hold of it. Over words these are a request or an answer. */
export const ASKED_FOR =
  'ask|our ask|current ask|revised ask|final ask|ask amount|ask size|ic ask|hold|our hold|final hold|proposed hold|bite|our bite|bite size|our bite size|target bite size|our interest|our participation|our portion|our part';

/** What a kind says differently, or only it says. */
export const BY_KIND: Readonly<Record<BookKind, Readonly<Record<string, Words>>>> = {
  holding: {
    company: [
      COMPANY,
      'name|deal|deal name|project|project name|business|opportunity|platform|platform company|dba|transaction|transaction name',
    ],
    value: [
      `${VALUE}|unrealized equity value|remaining equity value|residual equity value`,
      'balance|unrealized|book value|net book value',
    ],
    cost: [COST, 'basis|cost invested capital|cost invested|cost amount invested|cost paid in'],
    // The whole cost since the start, when another column holds what remains of it.
    paidIn: [
      PAID_IN,
      'total cost|original cost|original cost basis|acquisition cost|historical cost|gross cost|investment|equity|check size|cheque size|investment size|equity check|equity cheque|equity investment|initial equity|original investment',
    ],
    ownership: [
      `${OWNERSHIP}|own|our percent|our share percent`,
      'interest|pro rata|pro rata share|pro rata percent|our share',
    ],
    entryDate: [
      ENTRY_DATE,
      'closing|entry|date|invested|acquired|initial investment|original investment|inception|initial date|first investment|purchased|first invested|date first invested|bought|date bought|first funded|first funding|first purchase|completed|completion|completion date|date completed',
    ],
    exitDate: [
      'exit date|date of exit|date exited|exited|exit|realization date|date realized|realized date|disposition date|sale date|date sold|date of sale|liquidation date|exit closing date|exit closing|sale closing|sale closing date|closing date of sale|sale completed|sale completion date|exit completed|ausstieg|ausstiegsdatum|date de sortie',
      'sold|realized|disposed|divested',
    ],
    committed: [
      `${COMMITTED}|${ALLOCATED}`,
      'approved amount|amount approved|approved investment|allocation',
    ],
    note: [
      `${NOTE}|${NEWS}`,
      `description|detail|status note|purpose|summary|outlook|next step|business description|company description|thesis|investment thesis|${WHY}`,
    ],
  },
  commitment: {
    fund: [
      `${SPONSOR_FUND}|fund|fund name|commitment name|name of fund|limited partnership|primary fund|fonds|nom du fonds`,
      'investment|investment name|name|holding|asset|asset name|commitment|fund commitment|lp interest|legal name|fund legal name|underlying investment|deal|deal name',
    ],
    value: [VALUE, 'balance|unrealized|book value|net book value'],
    note: [`${NOTE}|${NEWS}`, `description|detail|status note|purpose|summary|outlook|${WHY}`],
    // "Fund commitment" is what is committed to it, or over names the commitment itself.
    committed: [`${COMMITTED}|${ALLOCATED}`, 'amount|size|fund commitment|allocation'],
    // What was bought from another investor is stated on the day the price was fixed on.
    asOf: [
      `${AS_OF}|value date|date of value`,
      `${AS_OF_LOOSE}|cut off|cut off date|cut off day|reference date`,
    ],
    commitmentDate: [
      'commitment date|date of commitment|date committed|subscription date|date of subscription|signing date|date signed|admission date|closing date|initial closing|initial closing date|first closing|first closing date|date closed|closing|commitment closing date|commitment closing|our closing|our closing date',
      `date|inception|inception date|effective date|start date|investment date|${SIGNED_ON}`,
    ],
    strategy: [
      'strategy|fund strategy|investment strategy|sub strategy|substrategy|fund type|fund style|style|primary strategy|strategy type|strategie',
      'asset class|sub asset class|type|category|investment type|sector|segment|focus|investment focus|strategy focus',
    ],
  },
  cash_flow: {
    date: [
      'date|flow date|cash flow date|date of cash flow|transaction date|effective date|value date|settlement date|payment date|date paid|paid date|funding date|posting date|trade date|activity date|wire date|cf date|process date|cash date|booking date|book date|accounting date|gl date|date funded|funded date|date of payment|datum|buchungsdatum|fecha',
      `due date|call date|distribution date|notice date|period|quarter end|month end|as of date|entry date|due|payable|payable date|received|received date|date received|receipt date|date of receipt|sent|sent date|date sent|day|when|${MONEY_MOVED}`,
    ],
    company: [COMPANY, 'name|deal|deal name|project|project name'],
    fund: [
      `${SPONSOR_FUND}|fund|fund name|fonds`,
      'investment|investment name|name|holding|asset|deal|deal name',
    ],
    vehicle: [VEHICLE, OUR_VEHICLE],
    // "Account" in a ledger is the bank's, or a line of the books.
    client: [CLIENT, 'plan|plan name'],
    flowType: [
      'type|flow type|cash flow type|transaction type|transaction|activity|activity type|category|transaction category|cash flow category|flow category|movement type|type of transaction|type of cash flow|transaction description|event|event type|cf type|nature|entry type|transaction code|direction|classification|call distribution|call or distribution|contribution distribution|contribution or distribution|in out|c d|art|type de flux',
      'description|detail|sub type|movement|item|comment|note|memo|flow|call|what|what happened|what for',
    ],
    amount: [
      'amount|cash flow|net cash flow|cash flow amount|net amount|transaction amount|flow|flow amount|net flow|cash amount|cf|total cash flow|net cash|cash|total amount|wire amount|settlement amount|cash movement|movement amount|payment|payment amount|principal amount|base amount|betrag|montant|importe',
      'value|total|gross amount|net|principal|call distribution|contribution distribution|in out|transaction',
    ],
    contribution: [
      'contribution|capital contribution|capital call|call|called|capital called|drawdown|drawn|paid in|paid in capital|cash out|outflow|cash outflow|funding|funded|amount called|amount invested|invested|contributed|contributed capital|capital contributed|amount contributed|capital drawn|drawn capital|capital in|paid to fund|paid to the fund|paid to manager|paid by us|paid in by us|we paid|we put in|put in|money put in|einzahlung|appel de fonds',
      'investment|investment amount|purchase|paid|cost',
    ],
    distribution: [
      'distribution|capital distribution|distributed|proceeds|distribution received|cash in|inflow|cash inflow|cash distribution|realization|realized proceeds|amount distributed|distributed capital|capital distributed|cash received|capital returned|returned capital|capital out|exit proceeds|sale proceeds|back to us|paid back|paid back to us|money back|cash back|came back|returned to us|repaid to us|paid to us|sent back|money returned|we received|we got back|received back|received from fund|received from the fund|received from manager|auszahlung|ausschuettung|ausschuttung',
      'return|receipt|sale|received|return of capital|dividend|dividend income|interest|interest income|income|gain|realized gain|capital gain',
    ],
    fee: ['fee|management fee|fee paid|fee and expense|management fee and expense'],
    expense: [
      'expense|partnership expense|fund expense|organizational expense|other expense|expense paid|cost and expense',
    ],
  },
  quarter: {
    periodEnd: [
      `${AS_OF}|test date|testing date|covenant date|covenant test date|calculation date|quarter|quarter ended|period|period ended|period ending|fiscal quarter|fiscal period|financial period|financial date|financials as of|ltm as of|ltm period|ltm date|ltm end|ltm period end|quartal|trimestre`,
      `date|month|month end|end|${YEARS}`,
    ],
    revenueLtm: [
      'ltm revenue|ltm net revenue|ltm sales|ltm net sales|ltm total revenue|ltm turnover',
      'revenue|net revenue|total revenue|sales|net sales|turnover|umsatz|chiffre d affaires|ventes|ingresos',
    ],
    ebitdaLtm: [
      'ltm ebitda|ltm adjusted ebitda|ltm pro forma ebitda|ltm pf ebitda|ltm pf adjusted ebitda|ltm pro forma adjusted ebitda|ltm run rate ebitda',
      'ebitda|adjusted ebitda|pro forma ebitda|pf ebitda|pf adjusted ebitda|pro forma adjusted ebitda',
    ],
    ev: [
      'enterprise value|ev|tev|total enterprise value|firm value|implied ev|implied enterprise value|unternehmenswert|valeur d entreprise',
    ],
    netDebt: [
      'net debt|total net debt|net financial debt|net indebtedness|debt net of cash|total debt net of cash|less net debt|minus net debt|nettoverschuldung|nettofinanzverbindlichkeiten|dette nette|deuda neta',
    ],
    cash: [
      'cash|cash balance|cash and cash equivalent|cash and equivalent|cash on hand|end cash|cash position|balance sheet cash|cash on balance sheet|liquide mittel|tresorerie',
    ],
    totalEquity: [
      'total equity value|total equity|equity value|implied equity value|equity value 100 percent|100 percent equity value',
      'equity|equity fair value|equity fmv|fair value of equity|total equity fair value|total equity fmv',
    ],
    commentary: [
      `${NOTE}|${NEWS}|gp commentary|gp comment|gp update|sponsor commentary|sponsor comment|sponsor update|manager commentary|manager comment|company commentary`,
      'summary|discussion|description|detail|performance|financial performance|outlook',
    ],
    // Beside its label: "At entry" over a group of figures says when they are of, and is no field.
    atEntry: ['is entry|entry flag|entry snapshot'],
  },
  mark: {
    asOf: [`${AS_OF}|value date|date of value`, `${AS_OF_LOOSE}|${YEARS}`],
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name'],
    vehicle: [VEHICLE, OUR_VEHICLE],
    method: [
      'method|valuation method|methodology|valuation methodology|valuation approach|valuation technique|valuation basis|basis of valuation|mark source|source of value|value source|source of mark|mark type|approach',
      'basis|source|type',
    ],
  },
  statement: {
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name'],
    company: [COMPANY],
    vehicle: [VEHICLE, OUR_VEHICLE],
    asOf: [
      `${AS_OF}|end date|period ended|period ending|quarter ended|statement period`,
      'date|to|through|quarter|period|end|last statement|last valuation|year end|fiscal year end|financial year end',
    ],
    periodStart: [
      'period start|period start date|start of period|period begin|start date|begin date',
      'from|start|begin',
    ],
    opening: [
      `${each('opening|begin|start|starting', ACCOUNT)}|balance begin period|nav begin period|prior balance|prior nav|prior quarter nav|prior quarter balance|prior period balance|brought forward|balance brought forward|b f|balance b f`,
      'opening|begin|start',
    ],
    contributionsInPeriod: [
      'contribution|capital contribution|contribution in the period|period contribution|capital call|capital called|capital called in the period|call|quarterly contribution|contribution this period',
      'called|drawdown',
    ],
    distributionsInPeriod: [
      'distribution|capital distribution|distribution in the period|period distribution|quarterly distribution|distribution this period|proceeds',
      'distributed',
    ],
    feesInPeriod: [
      'fee and expense|total fee and expense|net fee and expense|fee expense|fee and expense in the period',
      undefined,
      'fee|expense|total fee|total expense|management fee|management fee in the period|management fee and expense|management fee and exp|fee in the period|partnership expense|fund expense|other expense|other fee|other fee and expense|operating expense|professional fee|admin fee|administrative fee|administration fee|admin expense|administrative expense|organizational cost|organizational expense|audit fee|legal fee|incentive fee|performance fee|' +
        'total management fee|total partnership expense|total fund expense|total operating expense|total other expense|total net expense|net expense|interest expense|placement fee|custody fee|bank fee|tax expense|audit and tax fee|legal and professional fee|legal expense|broken deal expense|general and administrative expense|' +
        TAKEN_OFF_FEES,
    ],
    gainInPeriod: [
      `net gain|net gain loss|gain loss|net income|net income loss|income loss|net increase|net investment gain|net investment gain loss|investment gain loss|net profit loss|profit loss|net operating result|total gain loss|total gain|net loss|net increase decrease|${FROM_OPERATIONS}`,
      'gain|profit|income',
      `net appreciation|appreciation|change in value|valuation change|change in fair value|net appreciation depreciation|change in unrealized|net change in unrealized|investment income loss|${EITHER_WAY}|${each(EITHER_WAY, OF_WHAT)}|${INCOME}`,
    ],
    committed: [`${COMMITTED}|total commitment`],
    value: [
      `${VALUE}|${each('end|closing', ACCOUNT)}|balance end period|nav end period|balance|end balance period|balance carried forward|c f|balance c f`,
      'end|unrealized|book value',
    ],
    paidIn: [
      'paid in|paid in capital|contribution to date|capital contribution to date|total contribution|cumulative contribution|cumulative capital contribution|contributed capital|capital called to date|cumulative capital called|called to date|total capital called|total paid in|total paid in capital|contributed to date|invested to date',
    ],
    distributions: [
      'distribution to date|total distribution|cumulative distribution|cumulative capital distribution|distributed to date|total distributed|capital distribution to date',
    ],
    recallable: [
      `${RECALLABLE}|recallable distribution to date|cumulative recallable distribution|total recallable`,
      'recycled|recyclable|recycled capital|recyclable capital',
    ],
  },
  notice: {
    noticeType: [
      'type|notice type|type of notice|call type|call distribution|call or distribution|transaction type|notice category|event type|event|activity',
      'notice|description|category',
    ],
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name'],
    vehicle: [VEHICLE, OUR_VEHICLE],
    issueDate: [
      'notice date|issue date|date issued|issued|date of notice|notice issued|notice received|letter date|announcement date|date received|date of letter',
      'date|received|sent|call date',
    ],
    dueDate: [
      'due date|date due|due|payment date|payment due|payment due date|funding date|funding due date|funding due|pay date|payable date|date payable|value date|settlement date|wire date',
      'effective date',
    ],
    amount: [
      'amount|call amount|amount called|notice amount|amount due|total due|our share|our amount|our portion|net amount|net amount due|total amount|payment amount|amount payable|amount requested|capital call|capital call amount|distribution amount|total call|pro rata amount',
      'call|distribution|net|total|contribution',
    ],
  },
  vehicle: {
    vehicle: [
      `name|${VEHICLE}|fund|fund name|legal name|account name|name of fund|name of vehicle`,
      'account|portfolio|programme|program',
    ],
    vehicleType: [
      'type|vehicle type|fund type|entity type|account type|type of vehicle|structure',
      'strategy|category|kind',
    ],
    finalCloseDate: [
      'final closing|final closing date|date of final closing|final closed',
      'closing date|closing|date closed',
    ],
  },
  sponsor: {
    sponsor: [
      `name|${SPONSOR}|firm|firm name|sponsor firm`,
      'company|company name|organization|organization name|partner',
    ],
    tier: [
      'tier|sponsor tier|relationship tier|coverage tier|relationship|relationship status',
      'status|rating|priority|ranking|category',
    ],
    geography: [`${GEOGRAPHY}|headquarters geography`, 'office|city|market'],
    description: [
      'description|about|overview|background|profile|business description|investment focus',
      `focus|summary|strategy|${NOTE}`,
    ],
  },
  fund: {
    fund: [
      `name|${SPONSOR_FUND}|fund|fund name|legal name|fund legal name|name of fund`,
      'product|vehicle|vehicle name',
    ],
    strategy: [
      'strategy|fund strategy|investment strategy|sub strategy|substrategy|fund type|fund style|style|primary strategy',
      'asset class|type|category|segment',
    ],
    sizeTarget: [
      'target size|target|fund target|target fund size|target amount|target raise|fund size target|size target',
    ],
    sizeHardCap: ['hard cap|fund hard cap|hard cap size|hard cap amount|maximum size', 'cap'],
    sizeFinal: [
      'final size|fund size|size|final fund size|size final|fund size final|final closing size|final closing amount|raised|amount raised|capital raised|total commitment|fund commitment|total fund size',
      'final closing',
    ],
    managementFee: ['management fee|management fee rate|annual management fee|fee rate', 'fee'],
    carriedInterest: [
      'carried interest|carry|carried interest rate|carry rate|performance fee|incentive fee|performance allocation',
      'carried|promote',
    ],
    preferredReturn: [
      'preferred return|pref|preferred return rate|preferred rate of return|hurdle|hurdle rate|preferred',
    ],
    nextRaise: [
      'next raise|next fundraise|next fundraising|next fund date|next fund expected|expected next fund|expected next raise|expected raise|back in market|back in the market|back to market|coming back to market|return to market|next in market|raising next',
      'next fund',
    ],
    investedShare: [
      'percent invested|percent of fund invested|invested percent|share of fund invested|percent deployed|percent of fund deployed',
      'invested|deployed|deployment|fund invested',
    ],
    investedAsOf: ['invested as of|invested at|deployed as of|date of percent invested'],
    decidedBy: ['decided by|who decided|decision maker|decision makers|approved by|ic lead'],
    wantedToSee: [
      'wanted to see|what we wanted to see|what we want to see|want to see|conditions for next fund|conditions for the next fund|open points|watch points|what must happen',
      'conditions|condition',
    ],
  },
  company: {
    company: [`name|${COMPANY}|legal name`, 'target name'],
    // Its country is kept, and says the region where no column does (`read-table.ts`).
    geography: [
      'geography|region|geographic region|geographic focus|headquarters region|geografie|geographie|region geographique|primary geography|primary region',
      `${GEOGRAPHY}|market|jurisdiction`,
    ],
    headOfficeCity: [
      'city|town|headquarters city|headquarters town|city of headquarters|head office town|city of head office|office city|ort|stadt|ville|ciudad',
      'headquarters|head office|location|headquarters location|head office location|principal office|main office|office|office location|based in|sitz|siege',
    ],
    headOfficeCountry: [
      'country|headquarters country|country headquarters|country of headquarters|country of head office|home country|land|pays|headquarters|head office|location|headquarters location|head office location|based in',
      'domicile|country of domicile|country of incorporation|country of operation|jurisdiction|principal office|main office|office|office location|sitz|siege',
    ],
    description: [
      'description|business description|company description|about|overview|business|profile|what it does',
      `summary|activity|${NOTE}`,
    ],
    alsoKnownAs: [
      'aka|alias|former name|formerly|formerly known as|fka|other name|trade name|trading name|dba|short name|alternative name|alternate name|known as|name in files|previous name',
    ],
  },
  client: { client: [`name|${CLIENT}|account name`, 'account|plan|plan name'] },
  client_commitment: {
    vehicle: [`${VEHICLE}|fund|fund name`, 'product|portfolio|account'],
    committed: [`${COMMITTED}|${ALLOCATED}`, 'amount|allocation'],
    commitmentDate: [
      'commitment date|date of commitment|closing date|date closed|subscription date|admission date|date signed|signing date|date committed',
      `date|effective date|${SIGNED_ON}`,
    ],
    closingNumber: ['closing|closing number|closing round|which closing', 'tranche|round'],
    ownership: [
      'share of the vehicle|share|ownership|percent ownership|ownership percent|percent of fund|percent of vehicle|pro rata|pro rata share|percent interest|lp percent|percent of commitment|percent of total commitment|percent commitment|fund ownership|lp share|percent share',
      'percent|interest|allocation|percent allocation',
    ],
  },
  contact: {
    fullName: [
      `name|full name|contact|contact name|contact person|person|person name|individual|name of contact|contact 1|contact name 1|name 1|${each('main|key|primary|lead|principal|our|day to day', 'contact|contact name|contact person')}`,
    ],
    sponsor: [
      `${SPONSOR}|firm|firm name|organization|organization name|company|company name|employer|institution|affiliation`,
      'account|account name|business|partner',
    ],
    email: [
      `email|email address|work email|business email|primary email|email 1|${each('contact|contact person|main contact|key contact|primary contact|lead contact', 'email|email address')}`,
      'mail|address',
    ],
    title: [
      `title|job title|role|position|job|designation|job function|position title|${each('contact|contact person|main contact|key contact|primary contact|lead contact', 'title|role|position')}`,
      'function|seniority',
    ],
  },
  deal: {
    name: [
      'deal name|deal|opportunity|opportunity name|project|project name|code name|project code name|transaction|transaction name|name of deal|investment opportunity|deal title|deal project|pipeline deal|pipeline opportunity',
      'name|investment|investment name|prospect|deal company',
    ],
    company: [
      'company|company name|target|target company|target name|portfolio company|underlying company|underlying asset|issuer|asset',
      'business',
    ],
    fund: [SPONSOR_FUND, 'fund|fund name'],
    receivedDate: [
      `${each('date received|received|received date', 'gp|sponsor|manager|bank|banker|adviser|advisor|intermediary')}|date received|received|received date|date added|date sourced|sourced date|sourcing date|intro date|date introduced|inbound date|date of receipt|intake date|date in|date logged|log date|first contact|first contact date|first seen|created date|date created|date of introduction|date reviewed|date opened|open date|opened|initial contact|initial contact date|date of first contact|teaser date|teaser received|cim date|cim received|seen|date seen|first look|date of first look|came in|came in on|in since|with us since|in pipeline since|in the pipeline since|arrived|date arrived`,
      'date|created|added|entry date|initial date|sourced|date shown|date presented|reviewed',
    ],
    // What is ours says so. The size of a deal, and of the co-investment in it, is everybody's.
    targetCommitment: [
      `${each(
        'target|proposed|expected|potential|anticipated|indicative|indicated|requested|estimated|max|maximum|planned|initial|our|our target|approved|ic approved|ic|recommended',
        'commitment|check|cheque|check size|cheque size|investment|equity|equity check|equity cheque|equity commitment|amount|allocation|ticket|ticket size|hold',
      )}|${each(
        'our|our target|proposed|requested|planned|approved|ic approved|recommended',
        'size|coinvest|coinvest amount|coinvest size|coinvest commitment',
      )}|equity check|equity cheque|check size|cheque size|ticket|ticket size|commitment|commitment amount|our share|our target|hold size|${ASKED_FOR}|approval amount|ic approval amount|soft circle|soft circled|soft circled amount`,
      'amount|size|investment amount|allocation|equity amount|coinvest amount|coinvest',
    ],
    source: [
      'source|deal source|source of deal|lead source|sourced by|sourced from|introduced by|referral|referred by|intermediary|origination|originator|channel|adviser|advisor|placement agent|broker|sourcing|origination source|source type|sourcing channel|how sourced|contact source|source referral|sell side adviser|sell side advisor|sell side|deal sourcing|sourced through',
      'banker|bank|investment bank|agent|finder',
    ],
    // "Status" says "Hot" or "Active" as often as it names a stage, so its cells decide.
    stage: [
      'stage|deal stage|deal status|pipeline stage|pipeline status|current stage|stage of deal|deal phase|process stage',
      'status|current status|phase|decision|ic decision|committee decision|our decision|final decision|outcome|ic outcome|result',
    ],
    // Why a deal was passed is a reason of the list or a sentence: its cells decide (`recognize.ts`).
    note: [`${NOTE}|${WHY_PASSED}`, 'reason|feedback|detail|summary|status note|why|rationale'],
    answerBy: [
      `${each('answer|reply|response|respond|bid|ioi|loi|indication|decision|feedback', 'due|due date|due by|by|deadline|needed by|required by')}|deadline|bid date|final bid date|due to sponsor|due to gp`,
      'due|due date|due by|next deadline',
    ],
    expectedClose: [
      `${each('expected|exp|target|targeted|estimated|est|anticipated|projected|planned', 'closing|closing date|date of closing|transaction close')}`,
      'closing|closing date',
    ],
    nextStep: [
      'next step|status next step|next action|next step status|next thing to do|follow up',
      'action|action item',
    ],
    owner: [
      'deal lead|lead|deal owner|deal captain|captain|deal team lead|team lead|owner|responsible|person responsible|led by|lead person|coverage',
      'deal team|team|assigned to|assigned|analyst|who',
    ],
    parkedUntil: [
      'parked until|parked to|on hold until|hold until|revisit|revisit on|revisit date|revisit in|look again on|check back|check back on|paused until',
    ],
    strategy: [
      'strategy|deal strategy|investment strategy|fund strategy',
      'style|investment style',
    ],
    roundSize: [
      'round size|size of round|total round|total round size|raise size|total raise|amount raising|offering size|fund size|target fund size|size of the raise',
      'round|raise',
    ],
    offeredAmount: [
      'amount offered|offered amount|size offered|offered size|allocation offered|offered allocation|amount offered to us|size offered to us|on offer to us|available to us',
      'offered|offer',
    ],
    offeredFee: [
      each('management|mgmt|annual|annual management|offered|coinvest', 'fee|fee rate|fee offered'),
      'fee|fee terms',
    ],
    offeredCarry: [
      'carry|carried interest|carried interest offered|carry rate|carried interest rate|promote|performance fee|incentive fee|carry terms',
    ],
    offeredCostShare: [
      'share of costs|share of cost|share of deal costs|our share of deal costs|cost share|costs share|percent of costs|share of expenses|our share of expenses|broken deal cost share|share of broken deal costs|our share of broken deal costs',
    ],
    termsFrom: [
      'terms from|terms per|source of terms|terms source|terms according to|terms document',
    ],
    previousFund: [
      'fund before it|fund before|previous fund|prior fund|predecessor|predecessor fund|last fund|earlier fund',
    ],
    // A committee that approved a deal has not closed it, so its decision is no outcome for certain.
    outcome: [
      'outcome|deal outcome|final outcome|taken or passed',
      'result|decision|final decision|our decision|ic decision|committee decision|answer|our answer',
    ],
    decidedOn: [
      'date decided|decided on|decided|date of decision|date passed|passed on|date declined|ic date|date of ic|committee date|answered on|answer date|date of outcome|outcome date',
      'decision|final decision|our decision|ic decision|committee decision',
    ],
    passReason: [WHY_PASSED, 'reason'],
    askedAmount: [
      'amount asked|asked amount|our ask|amount we asked for|our bid',
      'asked for|we asked for|asked|bid amount',
    ],
    receivedAmount: [
      'amount allocated|allocated amount|allocation received|received allocation|final allocation|amount given|amount awarded|we received|amount taken|taken amount|amount closed',
      'allocated|awarded',
    ],
  },
  // Its figures are the whole fund's: our part of them is left out below.
  fund_holding: {
    fund: [`${SPONSOR_FUND}|fund|fund name|held by|holding fund|held by fund`, 'investment'],
    company: [`${COMPANY}|underlying holding|look through company`, 'name'],
    cost: [
      `${COST}|${each('fund', 'cost|cost basis|invested|invested capital|investment')}|invested|invested capital|capital invested|amount invested|invested amount|equity invested|invested equity|investment amount|total investment|initial investment`,
      'basis|investment cost basis',
    ],
    value: [
      `${VALUE}|${each('fund', 'value|fair value|fv|nav|fmv|market value|mv|stake value')}|unrealized equity value|remaining equity value`,
      'balance|unrealized|book value|net book value',
    ],
    ownership: [
      `${OWNERSHIP}|${each('fund', 'ownership|percent ownership|stake|interest|share|percent owned')}`,
      'interest|share|percent',
    ],
  },
  // What a case planned is a figure on record here, and a forecast to be left out everywhere else.
  base_case: {
    caseDate: [CASE_DATE, 'as of|date|dated|entry date|investment date|closing date'],
    plannedExit: [
      `${each(`${CASE}|expected|projected|anticipated|assumed`, 'exit|exit date|date of exit')}`,
      'exit|exit date|date of exit|maturity|maturity date',
    ],
    exitMultiple: [
      `exit multiple|exit ev multiple|exit ebitda multiple|exit ev ebitda|exit multiple ev ebitda|exit ev ebitda multiple|ev ebitda at exit|ev ebitda multiple at exit|multiple at exit|${each(CASE, 'exit multiple')}`,
      'ev ebitda|ebitda multiple',
    ],
    moic: [
      `gross multiple|gross moic|gross mom|${each(CASE, 'moic|gross moic|multiple|gross multiple|mom|gross mom|return multiple')}`,
      'moic|multiple|mom|multiple of money|money multiple',
    ],
    irr: [`gross irr|${each(CASE, 'irr|gross irr')}`, 'irr'],
    note: [`${NOTE}|source|source document|memo reference|ic memo`, 'description|detail|reference'],
  },
  base_case_year: {
    caseDate: [CASE_DATE],
    periodEnd: [
      `${AS_OF}|plan date|period|period ended|period ending|${YEARS}`,
      'date|month end|end',
    ],
    revenueLtm: [
      `ltm revenue|ltm net revenue|ltm sales|ltm net sales|${each(CASE, 'revenue|sales|net revenue')}`,
      'revenue|net revenue|total revenue|sales|net sales|turnover',
    ],
    ebitdaLtm: [
      `ltm ebitda|ltm adjusted ebitda|${each(CASE, 'ebitda|adjusted ebitda')}`,
      'ebitda|adjusted ebitda|pro forma ebitda',
    ],
    netDebt: [
      `net debt|total net debt|net financial debt|net indebtedness|debt net of cash|${each(CASE, 'net debt')}`,
    ],
  },
  commitment_plan: {
    // A commitment is not planned because a year stands beside it: its heading has to say so.
    year: [
      `year|calendar year|commitment year|plan year|planning year|${VINTAGE}`,
      'period|fiscal year|fy',
    ],
    planned: [
      `${each('planned|plan|budgeted|budget|forecast|projected|expected|target|targeted|annual|pacing', 'commitment|new commitment|commitment amount|annual commitment|pacing|pace')}|new commitment|commitment plan|pacing plan|pacing|commitment pace|commitment budget|commitment per year|annual commitment`,
      'plan|planned|budget',
    ],
  },
  exchange_rate: {
    date: [
      `${AS_OF}|date|day|rate date|date of rate|fx date|fx rate date|exchange rate date|value date|pricing date|month end|year end`,
      'period|month|quarter|end',
    ],
    currency: [
      `${CURRENCY}|from currency|foreign currency|other currency|source currency|currency from`,
      'from|code|name',
    ],
    // Which way round "USD per unit" and "Units per USD" are is not in their words (rate-words.ts).
    dollars: [
      'exchange rate|exch rate|fx rate|fx|foreign exchange rate|currency rate|conversion rate|fx conversion rate|spot rate|fx spot rate|spot fx|closing rate|fx closing rate|rate of exchange|rate to usd|fx to usd|fx rate to usd|mid rate|end rate|quarter end rate|month end rate|period end rate',
      'rate|mid|spot|close|closing',
    ],
    note: [`${NOTE}|source|rate source|source of rate|provider`, 'description|detail'],
  },
  security: {
    securityClass: [SHARE_CLASS, 'name'],
    securityType: [
      'security type|type of security|class type|share type|type of share|stock type|instrument type|type of instrument|equity type|type of equity',
      'kind|category',
    ],
    termsFrom: [
      'terms from|terms as of|terms effective|terms effective from|terms date|date of terms|effective date|effective from|in effect from',
      'issue date|date issued|date of issue|issuance date|original issue date|purchase date|date purchased|investment date|closing date|date',
    ],
    sharesHeld: [
      'share|share held|number of share|share owned|our share|share held by us|share owned by us|held by us|unit|unit held|number of unit|unit owned|our unit|unit held by us|quantity|quantity held|share count|share quantity|security held|number held|holding of share|face amount|face value|principal|principal amount|par amount|nominal amount|notional|notional amount',
      'share purchased|share acquired|held|nominal',
    ],
    cost: [
      'cost basis|total cost|investment cost|cost of investment|original cost|acquisition cost|aggregate cost|amount paid|total paid|invested|invested capital|amount invested|total purchase price|aggregate purchase price',
      'purchase price|consideration|investment|investment amount|book cost',
    ],
    costPerShare: [
      'cost share|cost each share|cost unit|unit cost|average cost|average cost share|average cost unit|avg cost|avg cost share|price paid share|price paid unit|purchase price share|purchase price unit|entry price|entry price share|acquisition price share|our price share|our cost share',
      'price paid|price share|share price|price unit|pps',
    ],
    sharesOutstanding: [
      'share outstanding|share o s|unit o s|outstanding share|total share outstanding|total outstanding share|share issue|issued share|share issued|issued and outstanding|issued and outstanding share|share issued and outstanding|unit outstanding|outstanding unit|total unit outstanding|unit issued|total share|total unit|total share of class|size of class|class size|total outstanding|outstanding',
    ],
    issuePrice: [
      'issue price|original issue price|issue price share|original issue price share|oip|issuance price|original issuance price|subscription price|subscription price share|original purchase price|original purchase price share|price at issue',
      'price share|share price|price unit|pps|price',
    ],
    votesPerShare: ['vote share|vote each share|vote|voting right|vote unit|number of vote'],
    seniorityRank: [
      'rank|ranking|seniority|seniority rank|rank in liquidation|liquidation rank|liquidation seniority|liquidation priority|priority|payment priority|order of payment|payment rank|preference rank|waterfall rank',
      'order|level',
    ],
    preferenceMultiple: [
      'liquidation preference|liquidation multiple|liquidation preference multiple|liquidation pref|liquidation pref multiple|liq pref|liq pref multiple|liq preference|preference|preference multiple|pref multiple',
      'pref',
    ],
    preferenceBase: [
      'preference base|preference basis|liquidation preference on|liquidation preference base|liquidation preference basis|base of preference|basis of preference|preference calculated on',
    ],
    statedAmount: [
      'stated value|stated value share|stated amount share|liquidation value share|liquidation amount share|liquidation preference share|preference share amount|preference amount share|liquidation preference amount share',
      'stated liquidation preference|liquidation value|liquidation amount|liquidation preference amount|preference amount',
    ],
    accruedInPreference: [
      'accrued in preference|accrued dividend in preference|unpaid dividend in preference|preference include accrued|preference include accrued dividend|include accrued dividend',
    ],
    participation: [
      'participating|participation right|participation type|participation feature|liquidation participation|participating preferred|participating non participating',
    ],
    participationCap: [
      'cap|participation cap multiple|cap multiple|participation limit|cap on participation|capped at',
    ],
    capCounts: ['cap basis|cap base|cap applies to|cap on what'],
    dividendRate: [
      'dividend rate|interest rate|coupon|coupon rate|annual dividend|annual dividend rate|dividend percent|dividend percentage|interest percent|preferred dividend|preferred dividend rate|preferred return|preferred return rate|pref return|pik rate|pik interest|pik interest rate|pik dividend|pik dividend rate|accrual rate|accretion rate',
      'rate|interest|dividend|pik|yield',
    ],
    cumulative: ['cumulative dividend|dividend cumulative|cumulative non cumulative|is cumulative'],
    dividendForm: [
      'form of dividend|dividend type|type of dividend|interest form|form of interest|interest type|type of interest|coupon type|cash pik|cash or pik|pik cash|pik or cash|payment form|form of payment|dividend payment|dividend paid in',
      'pik|payment type|payment',
    ],
    formUnlessChosen: ['default form|default dividend form|default form of dividend'],
    compounding: [
      'compounding frequency|frequency of compounding|compounding period|compounded|compound|compounding basis',
      'frequency',
    ],
    dayCount: [
      'day count convention|day count basis|day count fraction|daycount|daycount convention|day convention',
    ],
    accruesFrom: [
      'accrual start|accrual start date|start of accrual|accrual date|accrual from|accrual begin|accrual commencement date|dividend accrue from|dividend start|dividend start date|interest accrue from|interest start|interest start date|accretion start|accretion start date|pik start date|dividend commencement date',
      'original issue date|issue date|date issued|date of issue|issuance date',
    ],
    firstCompounding: [
      'first compounding|first compounding day|first dividend date|first dividend payment date|first interest date|first interest payment date|first coupon date',
    ],
    convertible: [
      'is convertible|convertible into common|convertible to common|conversion right|optional conversion|right to convert',
    ],
    conversionPrice: [
      'conversion price share|current conversion price|initial conversion price|conversion price common share',
    ],
    conversionRatio: [
      'conversion rate|conversion|conversion factor|common share each share|common share for one share|common share upon conversion|exchange ratio|exchange rate for common|conversion ratio to common|current conversion ratio|conversion ratio common share',
    ],
    convertsInto: [
      'convertible into|conversion class|conversion into|converts to|underlying class|underlying share|underlying security|underlying|exercisable into|exercisable for|exercises into',
    ],
    accruedOnConversion: [
      'accrued dividend on conversion|accrued interest on conversion|unpaid dividend on conversion|dividend on conversion|treatment of accrued on conversion|accrual on conversion',
    ],
    antiDilution: [
      'antidilution|anti dilution protection|antidilution protection|anti dilution type|anti dilution provision|dilution protection|price protection|anti dilution adjustment',
    ],
    exercisePrice: [
      'exercise price share|strike|strike price|strike price share|warrant price|warrant exercise price|option price|option exercise price|warrant strike',
    ],
    expiryDate: [
      'expiry date|expiration|expiration date|expires|expires on|exercise deadline|warrant expiry|warrant expiration|option expiry|option expiration|exercisable until',
      'term',
    ],
    maturityDate: [
      'maturity date|final maturity|final maturity date|matures|matures on|note maturity|repayment date|redemption date',
      'due date|term',
    ],
    note: [`${NOTE}|source|source document|document|reference to document`, 'description|detail'],
  },
  security_right: {
    securityClass: [SHARE_CLASS, 'name'],
    rightType: [
      'right|right type|type of right|right name|name of right|kind of right|right category|provision type|type of provision',
      'provision|type|clause|category|term',
    ],
    summary: [
      'right summary|summary of right|provision summary|summary of provision|wording|what it says|text of right|terms of right|right description|description of right|description|detail',
      'terms|text|explanation|provision',
    ],
    affectsWaterfall: [
      'affect waterfall|waterfall impact|waterfall effect|change waterfall|affect proceed|change proceed|economic right|affect payout|change payout|affect who is paid',
      'economic|waterfall',
    ],
    note: [`${NOTE}|source|source document|document|reference to document`],
  },
  // Of investor relations: its sheets are known by their own headings alone (READ_KINDS).
  client_person: {},
  client_meeting: {},
  client_request: {},
  client_report: {},
  client_term: {},
  client_interest: {},
  client_date: {},
  client_answer: {},
  restricted_name: {
    name: [
      'restricted name|restricted party|restricted company|restricted issuer|restricted entity|restricted security|name restricted|name on restricted list',
      'name|company|company name|issuer|entity|party|manager',
    ],
    reason: [
      'reason|reason restricted|reason for restriction|why restricted|restriction reason|nature of restriction|basis of restriction',
      'restriction|why|note|comment',
    ],
    startsOn: [
      'from|restricted from|restricted since|since|start|start date|starts on|starting|effective from|effective date|restriction start|date restricted',
      'date|date added|added|added on',
    ],
    endsOn: [
      'to|until|restricted until|restricted to|end|end date|ends on|ending|expires|expiry|expiry date|expiration date|lifted|lifted on|date lifted|restriction end|date removed',
      'removed|released',
    ],
  },
};

/* ---- What is known and left out ---- */

export const WORKED_OUT = 'it is worked out from other figures';
export const COUNTS_ROWS = 'it only counts the rows';
/** "Number of deals" says how many there are; "Deal number" says which one it is. */
export const COUNTS_THEM =
  /^(?:(?:total|current|active)\s+)?(?:(?:number|no\.?|nr\.?|count|#)\s+of|#)\s+(?:(?:total|portfolio|active|current|unrealized|realized|exited|underlying)\s+)*(?:investments?|companies|company|deals?|positions?|holdings?|assets?|funds?|commitments?|vehicles?|clients?|investors?|partners|lps|exits)\b/i;
export const HOW_MANY = 'it says how many there are, which the portal counts itself';
export const EXCHANGE_RATE =
  'it is an exchange rate, and amounts are kept in the currency they are given in';
export const FORECAST = 'it is a forecast, not a figure on record';
const ESTIMATE = 'it is an estimate, not a figure on record';

/** What a spreadsheet writes over the rows of a pivot table, and over its figures. */
export const PIVOT_ROWS = /^(?:row labels|zeilenbeschriftungen|\u00e9tiquettes de lignes)$/i;
export const PIVOT_FIGURES =
  /^(?:sum|count|average|max|min) of |^(?:summe|anzahl) von |^somme de /i;
/** What stands beside a filter over a pivot that leaves nothing out, or does not say what. */
export const PIVOT_FILTER = /^\((?:all|multiple items|blank|alle|mehrere elemente|tous)\)$/i;
/** A total that grows down a ledger, whose lines are each recorded. */
export const RUNNING = 'it adds up the lines so far, and each line is recorded';
export const OF_ONE_PERIOD =
  'it is what moved in one period, and the record keeps the total to date';
const CALCULATED =
  'unrealized moic|realized moic|unrealized irr|realized irr|unrealized tvpi|realized tvpi|dpi|rvpi|total value|gain|gain loss|unrealized gain|unrealized gain loss|realized gain|realized gain loss|total gain|total gain loss|net gain|net gain loss|profit|percent of portfolio|percent of nav|percent of total|percent of total nav|percent of fund|percent of net assets|percent of cost|percent of total cost|percent of fair value|percent called|percent of commitment|percent of commitment called|percent funded|percent drawn|percent invested|percent contributed|percent unfunded|portfolio weight|weight|weighting|percent weight|holding period|hold period|years held|holding period years|age|realized multiple|unrealized multiple|value creation|appreciation|unrealized appreciation|unrealized appreciation depreciation|ebitda margin|margin|ev ebitda|ev ltm ebitda|net debt ebitda|net debt ltm ebitda|debt ebitda|total debt ebitda|leverage|net leverage|total leverage|leverage ratio|leverage multiple|valuation multiple|revenue growth|ebitda growth|growth|ev revenue|ev sales|interest coverage|loan to value|ltv|pme|percent gain|percent change|total return|cash yield|yield|running balance|running total|cumulative cash flow|cumulative net cash flow|net position|distributed to paid in|residual value to paid in|fv cost|fair value cost|fmv cost|nav cost|market value cost|total';
/** What an investment was, or is, meant to return. */
const PLANNED = each(
  'target|base case|downside case|upside case|underwritten|underwriting|expected|hurdle|projected',
  'irr|net irr|gross irr|moic|net moic|gross moic|multiple|exit value|proceeds|distributions',
);
export const LEFT_OUT_EVERYWHERE: readonly (readonly [string, string])[] = [
  [CALCULATED, WORKED_OUT],
  [PLANNED, FORECAST],
  [
    'fx|fx rate|exchange rate|exch rate|foreign exchange rate|currency rate|conversion rate|fx conversion rate|spot rate|fx spot rate|spot fx|closing rate|fx closing rate|average rate|average fx rate|rate of exchange|rate to usd|fx to usd|fx rate to usd|fx rate used|historical fx rate|current fx rate|entry fx rate|fx rate at entry',
    EXCHANGE_RATE,
  ],
  [
    'row|row number|line|line number|item number|serial number|sequence|rank|sr number|s number',
    COUNTS_ROWS,
  ],
  [
    'canonical name|normalized name|search name|sort name|lookup name',
    'it is the name again, in the form a computer compares names by',
  ],
];
/**
 * Figures people follow over time that no record keeps, with what each of them is: of a company's
 * business, of its accounts beyond the lines on record, of a market, of our own work. Beside a name
 * in a table they are a column with no place. Under dates alone only the words around the table tell
 * them from a value, so they are known by name (decision 0041, D51).
 */
export const KEPT_NOWHERE: readonly (readonly [string, string])[] = [
  [
    'headcount|head count|employee|number of employees|employee count|total employees|average employees|full time employees|employees and contractors|fte|ftes|full time equivalent|number of staff|staff number|staff count|workforce|people employed|number of people',
    'the number of employees',
  ],
  [
    'capex|capital expenditure|maintenance capex|maintenance capital expenditure|growth capex|growth capital expenditure|expansion capex|net capex|gross capex|total capex|capex spend|capital spending',
    'the capital expenditure',
  ],
  [
    'arr|mrr|cmrr|acv|tcv|annual recurring revenue|annualized recurring revenue|monthly recurring revenue|quarterly recurring revenue|contracted recurring revenue|recurring revenue|contracted arr|committed arr|live arr|new arr|net new arr|gross new arr|expansion arr|new logo arr|new mrr|net new mrr|exit arr|annual contract value|annualized contract value|total contract value|run rate revenue|revenue run rate|subscription revenue',
    'the recurring revenue',
  ],
  [
    'new booking|net booking|gross booking|net new booking|total booking|billings to date|calculated billing|deferred revenue|remaining performance obligation|rpo|backlog|order backlog|orderbook|order book|order intake|order inflow|orders received|orders on hand|new order intake|book to bill|book to bill ratio',
    'the orders or the bookings',
  ],
  [
    'churn|gross churn|net churn|logo churn|customer churn|revenue churn|dollar churn|monthly churn|quarterly churn|annual churn|churn rate|attrition|attrition rate|staff turnover|employee turnover|retention|retention rate|customer retention|net retention|gross retention|net revenue retention|gross revenue retention|net dollar retention|gross dollar retention|logo retention|nrr|grr|ndr|gdr|renewal rate|net promoter score|nps',
    'how many customers or people stay',
  ],
  [
    'gmv|gross merchandise value|gross merchandise volume|tpv|total payment volume|payment volume|gross written premium|gwp|net written premium',
    'the volume a company handles',
  ],
  [
    'combined ratio|loss ratio|occupancy|occupancy rate|utilization|utilization rate|capacity utilization|load factor|same store sales|same store sales growth|like for like sales|like for like growth|lfl sales|lfl growth|organic growth|organic revenue growth|arpu|average revenue per user|average selling price|average order value|aov|basket size|average basket|cac|customer acquisition cost|cac payback|ltv cac|lifetime value|customer lifetime value|win rate',
    'a measure of how a company runs',
  ],
  [
    'gross profit|gross margin|contribution margin|cost of goods sold|cogs|cost of sales|operating expense|operating cost|opex|overhead|sg and a|sga|selling general and administrative|research and development|marketing spend|depreciation|amortization|depreciation and amortization|d and a|ebit|adjusted ebit|ebita|adjusted ebita|ebitdar|ebitda less capex|ebitda minus capex|operating income|operating profit|operating result|interest expense|interest cost|interest paid|taxes paid|net income|adjusted net income|net profit|net loss|net earnings|net result|profit after tax|profit before tax|earnings before tax|pbt|earnings per share|eps',
    'a line of the income statement other than revenue and EBITDA',
  ],
  [
    'free cash flow|fcf|levered free cash flow|unlevered free cash flow|operating cash flow|cash flow from operations|cash flow from operating activities|cash generation|cash generated|cash conversion|cash conversion rate|cash burn|burn rate|monthly burn|net burn|gross burn|cash runway|months of runway',
    'the cash a company makes or uses',
  ],
  [
    'working capital|net working capital|nwc|trade working capital|dso|dpo|dio|days sales outstanding|days payable outstanding|inventory days|accounts receivable|trade receivable|accounts payable|trade payable|total debt|gross debt|total borrowing|total assets|total liabilities|shareholder equity|shareholders equity|shareholders funds|book equity',
    'a line of the balance sheet other than cash and net debt',
  ],
  [
    'covenant headroom|headroom|covenant|covenant level|covenant limit|covenant leverage|covenant test|dscr|debt service coverage|debt service coverage ratio|fccr|fixed charge coverage|fixed charge coverage ratio|interest cover|icr',
    'how close a company is to the limits of its loans',
  ],
  [
    'sofr|euribor|libor|estr|base rate|bank rate|prime rate|policy rate|reference rate|interest rate|swap rate|risk free rate|discount rate|wacc|cost of equity|cost of debt|inflation|inflation rate|cpi|rpi|treasury yield|government bond yield|bond yield|credit spread|loan margin|rate used|rates used',
    'a rate',
  ],
  [
    'share price|stock price|unit price|index level|index value|index return|market index|benchmark return|public market index',
    'a price or an index of the market',
  ],
  [
    'shares outstanding|number of shares|share count|shares held|number of shares held|units outstanding|number of units|units held|number of units held|diluted shares|fully diluted shares',
    'a number of shares',
  ],
  [
    'credit rating|risk rating|internal rating|risk score|credit score|health score|esg score|esg rating|rag status|traffic light|performance rating',
    'a rating',
  ],
  [
    'co2|co2e|co2 emissions|carbon emissions|ghg|ghg emissions|carbon footprint|scope 1|scope 2|scope 3|scope 1 emissions|scope 2 emissions|energy use|energy consumption|electricity use|water use|water consumption|recordable incident|recordable incident rate|lost time injury|lost time injury rate|ltir|trir|accident rate|gender pay gap|women in management|women on the board',
    'a figure about the environment or the people',
  ],
  [
    'deals seen|deals shown|deals reviewed|deals screened|deals sourced|deals received|deals closed|deals done|deal count|deal volume|meetings held|meeting count|calls held',
    'a count of deals or meetings',
  ],
  [
    'dry powder|fundraising|funds raised|capital raised|assets under management|aum',
    'the money of a manager as a whole',
  ],
  [
    'workplan|work plan|timesheet|time sheet|man days|person days|working days|days spent|hours spent|hours worked|billable hours|time spent',
    'the time spent on some work',
  ],
];
/**
 * The same by words that stand in the names of companies, funds and loans too, as in "Trial
 * Stores". They say what the figures are only where they stand alone: "Stores by company".
 */
export const KEPT_NOWHERE_ALONE: readonly (readonly [string, string])[] = [
  [
    'staff|personnel|people|team size|team member|new hire|hire|joiner|leaver',
    'the number of employees',
  ],
  ['carr', 'the recurring revenue'],
  ['booking|billing|order|new order', 'the orders or the bookings'],
  [
    'customer|active customer|new customer|paying customer|active account|subscriber|paid subscriber|user|active user|monthly active user|daily active user|mau|dau|member|patient|patient seen|patient visit|visit|visitor|pupil|pupil enrolled|student|student enrolled|enrollment|guest|passenger|tenant|policyholder|merchant',
    'how many customers, or people it serves, a company has',
  ],
  [
    'store|shop|site|location|branch|outlet|clinic|practice|dental practice|school|center|centre|restaurant|hotel|warehouse|plant|bed|room|seat|home|aircraft|truck|fleet|fleet size|vehicle in service|installed base',
    'how many places or things a company runs',
  ],
  [
    'volume|sales volume|unit|unit sold|unit shipped|shipment|production|production volume|output|tonnage|capacity|delivery|transaction volume|transaction count|download|contract|contract signed|policy|policy in force|loan originated|origination',
    'how much a company makes or sells',
  ],
  [
    'inventory|receivable|payable|bank debt|borrowing|debt outstanding|drawn debt',
    'a line of the balance sheet other than cash and net debt',
  ],
  ['burn|runway', 'the cash a company makes or uses'],
  ['sonia|spread|rate|key rate', 'a rate'],
  [
    'index|price|market price|quote|benchmark|closing price|market multiple|trading multiple|peer multiple|entry multiple|exit multiple|purchase price multiple',
    'a price or an index of the market',
  ],
  ['rating|score|grade|rag|probability|likelihood', 'a rating'],
  ['emission|waste|diversity', 'a figure about the environment or the people'],
  ['spend|spending|saving|cost saving', 'what somebody spends or saves'],
  ['day|hour|effort', 'the time spent on some work'],
];
/**
 * Headings over what figures are added up by where no record has a field for it, with what one of
 * them is. Sectors, regions and the like have a field, and are known by it.
 */
export const OF_NO_INVESTMENT: readonly (readonly [string, string])[] = [
  ['asset class|asset type|type of asset', 'asset class'],
  ['style|investment style|sub strategy|substrategy|market segment', 'style'],
  [
    'size|size band|size bucket|size range|deal size band|ticket size|ev band|ev range|size of company|company size',
    'size',
  ],
  ['status|investment status|realization status', 'status'],
  ['state|province|continent', 'region'],
  [
    'year|calendar year|year of entry|entry year|year of investment|investment year|year invested',
    'year',
  ],
  ['role|our role', 'role'],
  ['account|account name|account number|bank account|bank account name|bank|iban', 'account'],
  [
    'customer|customer name|customer group|top customer|key customer|client of the company|channel|end customer',
    'customer',
  ],
  [
    'supplier|supplier name|vendor|vendor name|provider|service provider|payee|adviser|advisor',
    'supplier',
  ],
  ['product|product line|product group|product type|brand|service|service line', 'product'],
  ['segment|business line|business unit|division|site|store|clinic|plant', 'part of the business'],
  [
    'person|employee|employee name|staff|staff member|team member|colleague|member of staff|deal lead|deal team|deal owner|deal captain|analyst|associate|responsible',
    'person',
  ],
  [
    'department|cost center|cost centre|expense type|expense|type of cost|type of expense',
    'type of cost',
  ],
  ['client type|investor type|lp type|type of client|type of investor', 'type of client'],
];
/** Words of a tab or a title that say how figures are shown, and are no name: "Charts", "Trend". */
export const SAYS_HOW_SHOWN: ReadonlySet<string> = new Set(
  (
    'chart graph plot table data development evolution trend series movement change progress bridge ' +
    'walk backup support input output calc calculation page appendix slide deck pack board meeting ' +
    'exhibit comparison split mix breakdown exposure concentration allocation dashboard snapshot ' +
    'monitor monitoring programme program book size daily weekly monthly quarterly yearly annual ' +
    'historical history time since inception by over top largest biggest our we what how view charts'
  ).split(' '),
);
/** What all partners of a fund have promised it, beside what we have. */
const OF_THE_WHOLE_FUND: readonly [string, string] = [
  'total fund commitment|total commitment to the fund|total lp commitment|total partner commitment|total commitment all partner|aggregate commitment|aggregate fund commitment|total fund size|fund size|final fund size',
  'it is the size of the whole fund, not our part of it',
];
/** Why the amounts of a deal that are not ours, or may not be, are left out (`deal-amounts.ts`). */
export const OF_THE_WHOLE_DEAL = 'it is the size of the whole deal, not our part of it';
export const ON_OFFER = 'it is what is on offer in the deal, not our part of it';
export const OPEN_PART =
  'it does not say whether it is our part or that of all investors. If it is ours, choose the target commitment for the column';
/** Said of carry in an account, whose gain the record keeps after it. */
export const SPONSORS_SHARE =
  'it is the sponsor\u2019s share of the gains, which the record does not keep apart';
/** Said of what a fund has raised while it still does. */
export const STILL_RAISING =
  'it is what the fund has raised so far, and the record keeps the size it ends with';
/** Said of our own figures on a list of what the companies earn and owe. */
export const OF_OUR_HOLDING =
  'it is of our investment and not of the company: load the file once more with these rows read as holdings to have it';
/**
 * Words of a pipeline that head a column wherever they stand. Its other words for a lead, a step or
 * an answer stand in the cells of a list as well, so they make no row of headings.
 */
export const HEADS_A_COLUMN =
  'next step|status next step|next step status|round|raise|offered|offer|on offer';
export const LEFT_OUT: Partial<Record<BookKind, readonly (readonly [string, string])[]>> = {
  holding: [OF_THE_WHOLE_FUND],
  commitment: [OF_THE_WHOLE_FUND],
  client_commitment: [OF_THE_WHOLE_FUND],
  deal: [
    ['probability|likelihood', 'the pipeline keeps the stage a deal is at, not how likely it is'],
    [
      `deal size|size of deal|transaction size|transaction value|enterprise value|ev|total equity|${each(
        'target|expected|estimated|indicative|total',
        'size|deal size',
      )}|equity need|equity needed|equity required|equity requirement|equity raise|equity size|equity purchase price|capital need|capital needed|capital raise|raise|raise size|target raise|round|round size|ebitda|revenue`,
      OF_THE_WHOLE_DEAL,
    ],
    [
      `available|amount available|equity available|available equity|coinvest size|coinvest opportunity|${each(
        'available|target|expected|estimated|indicative|potential|total|max|maximum',
        'coinvest|coinvest amount|coinvest size',
      )}|available to us|offered to us|coinvest availability|coinvest capacity|coinvest on offer|coinvest offered|on offer|amount on offer|offered|amount offered`,
      ON_OFFER,
    ],
    ['equity', OPEN_PART],
  ],
  statement: [
    OF_THE_WHOLE_FUND,
    [
      each(
        'begin|opening|start|starting|prior|previous',
        'unfunded|unfunded commitment|unfunded balance|uncalled|uncalled capital|uncalled commitment|undrawn|undrawn commitment|remaining commitment',
      ),
      'it is of the start of the period',
    ],
    [
      'cash flow|total cash flow|net cash flow|capital activity|net capital activity|total capital activity|net capital transaction|total capital transaction|net contribution distribution|net contribution and distribution|contribution and distribution|contribution distribution|total contribution and distribution|contribution net of distribution|contribution less distribution',
      'it is worked out from the contributions and the distributions',
    ],
    [
      `carry|${each(
        'carried interest|incentive allocation|performance allocation|carry',
        'allocation|to gp|allocation to gp|allocated to gp|paid|paid in the period|accrued|accrued to gp|change|accrued change|change in accrual|accrued periodic change|accrued end period balance|accrued end balance|accrued begin balance|accrual|expense|reallocation|reallocation to gp|reversal',
      )}|carried interest|incentive allocation|performance allocation|special allocation|special allocation to gp`,
      SPONSORS_SHARE,
    ],
  ],
  fund_holding: [
    [
      `${each('our|our share of|look through|attributable|pro rata|pro rata share of|net to us', 'cost|cost basis|value|fair value|fv|nav|fmv|market value|mv|exposure|interest|ownership|equity value|invested|invested capital|ebitda|revenue|net debt')}|exposure|exposure at cost|exposure at nav|exposure at fair value|net exposure|our share|our percent|our share percent|our stake|pro rata|pro rata share|pro rata percent`,
      'it is our part of what the fund holds, and the record keeps the whole of it',
    ],
  ],
  fund: [
    [
      each(
        'raised|amount raised|capital raised|closed|closed on|signed|subscribed',
        'to date|so far',
      ),
      STILL_RAISING,
    ],
    [
      'commitment|our commitment|committed|committed capital|our ticket|our size',
      'it is our part of the fund, and the record of a fund keeps the size of the whole',
    ],
    [
      each('gp|sponsor|manager|general partner|gp team', 'commitment|commit|co invest|coinvest'),
      'it is what the sponsor puts in itself, and the record of a fund has no place for that',
    ],
  ],
  quarter: [
    [
      'our value|our fair value|our nav|our mark|our valuation|value of our stake|value of our share|value of our investment|carried at|carrying value|fair value|fmv|our share|our ownership|our stake|our percent|our cost|value to us|our equity value|our share of equity|our share of equity value',
      OF_OUR_HOLDING,
    ],
  ],
  contact: [
    [
      'phone|phone number|telephone|telephone number|tel|tel number|mobile|mobile phone|mobile number|cell|cell phone|cell number|office phone|work phone|direct|direct line|direct dial|switchboard|fax|street|street address|city|state|zip|zip code|postal code|country|linkedin|linkedin url|website',
      'the record keeps no phone numbers or addresses',
    ],
  ],
};

/** Why a column of a known figure is still not the figure on record, or what to ask of it. */
export type HeadingFlag =
  | 'earlier'
  | 'change'
  | 'entry'
  | 'forecast'
  | 'estimate'
  | 'part year'
  /** In the currency of the investment, which another column may name. */
  | 'local'
  /** In the currency the book or a report is kept in, which no column beside it names. */
  | 'base';
/** Why figures over a period that is no year are not a company's revenue or EBITDA on record. */
export const ONE_QUARTER = 'it covers one quarter, and the record keeps the last twelve months';
export const PART_OF_A_YEAR =
  'it covers part of a year, and the record keeps the last twelve months';
/** The same as a reason, to follow a colon. */
export const FLAG_REASONS: Readonly<Record<Exclude<HeadingFlag, 'local' | 'base'>, string>> = {
  earlier: 'it is of an earlier date',
  change: 'it is a change, worked out from other figures',
  entry: 'it is what it was at entry',
  forecast: FORECAST,
  estimate: ESTIMATE,
  'part year': PART_OF_A_YEAR,
};

/** Words that only fill a heading out. A statement's "total" and "to date" say something, so they stay there. */
export const IGNORABLE = new Set(
  'total amount name cumulative todate current latest inperiod reported figure curr actual now today'.split(
    ' ',
  ),
);
export const IGNORABLE_ON_STATEMENTS = new Set('amount name reported figure curr'.split(' '));

/**
 * Words that say which reading of a figure a column holds, by field. With one of the first list
 * the heading is as sure as without it; with one of the second it is one to check.
 */
export const NARROWED_BY: Readonly<Record<string, readonly [sure: string, check?: string]>> = {
  value: [
    'end closing inperiod quarter period year month unrealized remaining residual investment position holding latest current',
    'net gross gp sponsor manager internal book adjusted preliminary draft proposed provisional rolled roll forward implied asset carry lp',
  ],
  cost: [
    'end closing quarter period unrealized remaining residual investment position holding latest current',
    'net gross equity book gp sponsor',
  ],
  committed: ['lp capital original equity', 'net gross approved adjusted revised fund'],
  paidIn: [
    'todate cumulative asof end lp equity capital last recent quarter month period',
    'net gross cash',
  ],
  distributions: [
    'todate cumulative asof end lp capital last recent quarter month period',
    'net gross cash',
  ],
  recallable: ['todate cumulative lp last recent quarter month period', 'net gross'],
  unfunded: ['end closing quarter period lp capital latest current', 'net gross equity'],
  statedMultiple: [
    'investment position latest current reported todate si lp multiple',
    'deal fund company gp sponsor manager',
  ],
  statedIrr: [
    'investment position latest current reported todate si lp',
    'deal fund company gp sponsor manager unlevered levered',
  ],
  ownership: ['vehicle latest current', 'fund lp'],
  asOf: ['last latest current quarter period end'],
  // What moved, on a statement and in a ledger.
  contributionsInPeriod: ['lp capital inperiod period quarter current', 'net gross cash'],
  distributionsInPeriod: ['lp capital inperiod period quarter current', 'net gross cash'],
  feesInPeriod: [
    'lp inperiod period quarter current applied accounting administration it audit tax preparatory preparation legal other professional bank custody insurance organizational',
    'net gross',
  ],
  gainInPeriod: ['lp inperiod period quarter current', 'gross'],
  contribution: ['lp capital inperiod period', 'net gross cash'],
  distribution: ['lp capital inperiod period', 'net gross cash'],
  // A company's quarter.
  revenueLtm: ['pf adjusted reported company consolidated', 'management organic'],
  ebitdaLtm: [
    'pf adjusted reported normalized company consolidated',
    'management covenant credit agreement structuring bank marketed',
  ],
  ev: ['end quarter period latest current company', 'gp sponsor mark marked net gross adjusted'],
  netDebt: ['end quarter period latest current company consolidated balance ltm', 'adjusted'],
  cash: ['end quarter period latest current company consolidated', 'unrestricted'],
  totalEquity: ['end quarter period latest current company'],
};
/** The same beside a figure that is known and left out: "Net total value" is worked out like "Total value". */
export const NARROWED_ANYWAY =
  'net gross lp gp sponsor manager fund deal investment position latest current reported end quarter period total cumulative todate';

/* ---- Labels around a table ---- */

/** Labels of facts that are no field of any kind. */
export const UNIT_LABEL =
  /^(?:units?|scale|denominations?|(?:currency )?(?:units?|denominations?) of (?:currency|measure)|(?:all )?(?:amounts?|figures?|values?)(?: (?:are |shown |stated |expressed )?in)?)$/i;
/** Labels of when and by whom a file was made: true, and of no figure. */
export const MADE_LABEL =
  /^(?:printed|prepared|created|updated|last updated|generated|exported|run|report run|run date|print date|date (?:printed|prepared|created|updated|exported|run|generated)|(?:printed|prepared|created|updated|reviewed|approved|exported) (?:by|on|at)|author|version|draft|source|status|page|contact|file|file name)$/i;

/* ---- What a sheet is called ---- */

export const SHEET_NAMES: Readonly<Record<BookKind, string>> = {
  holding:
    'holding|schedule of investments|investment schedule|soi|portfolio|position|investment|co investment|portfolio holding|investment summary|active investment|direct investment|current investment|investment detail|portfolio detail|track record|portfolio summary|portfolio schedule|beteiligungen|bestand',
  commitment:
    'fund commitment|commitment|fund investment|primary|primary fund|primary investment|fund portfolio|commitment tracker|commitment schedule|partnership investment|fund schedule|fund position',
  cash_flow:
    'cash flow|cashflow|flow|transaction|ledger|cash ledger|cash flow ledger|capital activity|activity|contribution and distribution|transaction history|cf|transaction ledger|historical cash flow',
  quarter:
    'company quarter|financials|quarterly financials|company financials|portfolio company financials|operating metrics|operating data|kpi|company performance|quarterly performance|financial performance|company figures|quarterly figures|quarterly data|financial data',
  mark: 'value|valuation|mark|nav|nav history|valuation history|fair value|quarterly value|quarterly valuation|nav by quarter|fair value history',
  statement:
    'capital account statement|capital account|pcap|capital statement|roll forward|rollforward|nav roll forward|nav rollforward|partner capital|partners capital account|capital account roll forward',
  notice:
    'capital notice|notice|capital call|capital call and distribution|call notice|distribution notice|call and distribution|upcoming call|capital call notice',
  vehicle: 'vehicle|our fund|our vehicle|entity|our entity|investment vehicle|account',
  sponsor: 'sponsor|manager|gp|gp list|manager list|sponsor list|general partner',
  fund: 'sponsor fund|fund|fund list|manager fund|gp fund|fund universe',
  company: 'company|portfolio company|company list|portfolio company list|company detail',
  client: 'client|investor|lp|client list|investor list|limited partner',
  client_commitment:
    'client commitment|lp commitment|investor commitment|subscription|closing|commitment by client|commitment by investor|investor register',
  contact:
    'contact|contact list|people|gp contact|sponsor contact|manager contact|address book|directory',
  deal: 'deal|pipeline|deal pipeline|deal log|deal flow|dealflow|opportunity|active deal|screening|deal list|deal tracker|pipeline tracker',
  fund_holding:
    'fund holding|look through|underlying holding|underlying company|fund portfolio company|fund company|underlying investment',
  base_case:
    'base case|underwriting|underwriting case|underwritten case|sponsor case|investment case|sponsor base case|underwritten return|underwriting return',
  base_case_year:
    'base case year|base case by year|plan by year|base case plan|yearly plan|operating plan|sponsor plan|underwriting plan|base case projection|base case financials',
  commitment_plan:
    'commitment plan|pacing plan|pacing|commitment pacing|commitment budget|planned commitment|annual commitment plan',
  exchange_rate:
    'exchange rate|fx rate|fx|currency rate|foreign exchange|foreign exchange rate|conversion rate|fx table|currency table|rate of exchange|exch rate',
  security:
    'security|security held|share class|class of share|security class|class of security|security term|share class term|capital structure|capital stack|cap table|capitalization|capitalization table|share|shareholding|stock ledger',
  security_right:
    'security right|share right|class right|right|right of class|shareholder right|investor right|preferred right|right by class|share class right',
  client_person: '',
  client_meeting: '',
  client_request: '',
  client_report: '',
  client_term: '',
  client_interest: '',
  client_date: '',
  client_answer: '',
  restricted_name:
    'restricted name|restricted list|restricted|restricted party|restricted company|restricted issuer|restriction|restriction list|no trade list|do not trade list',
};
