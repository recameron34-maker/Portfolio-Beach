import type { BookKind } from '@pb/contracts';
import { BOOK_KIND_ORDER } from './kinds.js';

/*
 * What the lists are about that hold no record of the book (decision 0041, D51), by the words such
 * lists usually have. A team keeps more of them than lists of its investments, and each has a date,
 * a company or a "Drawn" that a record has too. The words are looked for in a heading, a title or a
 * cell without case and accents. How they are weighed stands in other-lists.ts.
 */

/** Cells that no record has, and what they tell. */
export type CellSign =
  /** Averages under a list of companies to compare with. */
  | 'averages'
  /** A cross or a tick under each date. */
  | 'crosses'
  /** The kinds of loan, and margins over a base rate: "RCF", "S + 475". */
  | 'loans'
  /** Marks from 0 to 10 in most of the columns. */
  | 'marks'
  /** The rows are named by currencies. */
  | 'currencies'
  /** How many funds or vehicles a row adds up: "2 funds, 1 co-investment". */
  | 'holders'
  /** A day for each week. */
  | 'weeks'
  /** The companies between a sponsor and what it bought: "Topco", "Midco", "Borrower". */
  | 'layers'
  /** The accounts of our vehicles: "Sample Beach Primaries III, operating". */
  | 'accounts';

/** What a list is about, and how it shows. */
export interface Subject {
  /** What it is, to follow "this is". */
  is: string;
  /** What the portal has to do with it: a sentence without its end. */
  so: string;
  /** The same where the list has a column of each of these, as the record of it does. */
  ifEachRowHas?: { these: readonly ('dates' | 'currencies' | 'numbers')[]; so: string };
  /** A heading over the words that say what each row is, in the singular: "Task". It settles the subject. */
  rows?: RegExp;
  /** A heading that only such a list has, whatever stands under it: "Market cap". It settles it too. */
  tells?: RegExp;
  /** What the list is called: in a title, on its tab, in the name of a file that has no other. It settles it too. */
  called?: RegExp;
  /** Cells that settle it by themselves, and cells that are one more sign. */
  cells?: CellSign;
  cellsToo?: CellSign;
  /** The usual headings beside it, a sign each. */
  beside: readonly RegExp[];
  /** How many signs there must be, whatever settled it among them: three, when nothing else is said. */
  need?: number;
  /** The only kinds it rules out. When nothing is said it rules out every kind a list can be taken for. */
  rulesOut?: readonly BookKind[];
  /** Fields that such a list has as well, so they prove no record: the stage of an exit. */
  takes?: readonly string[];
  /** It has no amounts, so a list with one is about something else: "Call log" with what was called. */
  holdsNoAmounts?: true;
  /** Headings with which the list is a record of the book after all. */
  unless?: RegExp;
  /** An investment that a column names makes a record of it after all: what was lent to a company. */
  namesNone?: true;
  /** A column with the names of funds or companies makes a list of payments with them of it. */
  unlessNamed?: true;
  /** Where only its title settles it, names of the form of our own clients say that it is of those. */
  canBeOurClients?: true;
  /** Where an investment or a capital account is named over it, it can be our account with that one. */
  notUnderName?: true;
}

/* ---- Headings that go with many subjects ---- */

const WHO =
  /^(?:who|owner|lead|leads|responsib\w*|responsible (?:person|party)|assignee|assigned(?: to)?|by whom|by|person|pic|action by|raised by|asked by|verantwortlich\w*|zustandig\w*|wer|responsable|qui|charge de)$/;
const WHEN =
  /^(?:due|due (?:date|by|on)|by when|when|deadline|target|target date|needed by|eta|complete by|finish|start|raised|asked|opened|fallig\w*|termin|bis|bis wann|frist|echeance|date limite)$/;
const HOW_FAR =
  /^(?:status|done|complete|completed|% complete|progress|open|closed|state|rag|answered|answer|response|reply|resolution|resolved|outcome|erledigt|stand|statut|fait|fini)$/;
const WEIGHT =
  /^(?:priority|prio|urgency|importance|severity|impact|likelihood|mitigation|mitigant|prioritat|priorite)$/;
const DAY = /^(?:date|day|datum|held on|meeting date|call date|when)$/;
const REMARKS =
  /^(?:notes?|summary|discussed|discussion|key points|takeaways?|what was said|comments?|remarks?|notizen|bemerkung(?:en)?|remarques?)$/;
const NEXT = /\bnext steps?\b|\bfollow[ -]?ups?\b|^(?:actions?|to do|nachste schritte|suite)$/;
const EV_MULTIPLE =
  /^(?:ltm |ntm |fwd |forward )?(?:ev|tev) ?(?:\/|to) ?|\bev multiple\b|^multiple$/;

const GOES_OUT = /^(?:debits?|money out|paid out|out|withdrawals?|payments?|soll|ausgang)$/;
const COMES_IN = /^(?:credits?|money in|paid in|in|deposits?|receipts?|haben|eingang)$/;
const BALANCE = /\bbalance\b|^saldo$|^solde$/;

/** The lines of a bank account, however they are known. */
const BANK_LINES = {
  is: 'a list of what moved on a bank account',
  so: 'The book keeps what is paid to an investment and received from it, and not all that goes through a bank account',
  rulesOut: ['cash_flow', 'statement', 'mark', 'quarter', 'notice'],
  takes: [
    'date',
    'asOf',
    'amount',
    'value',
    'opening',
    'contribution',
    'distribution',
    'investmentNumber',
    'paidIn',
  ],
  // Payments that each name their investment are cash flows, whatever book they were taken from.
  unless:
    /^(?:portfolio )?(?:company|investment|position|fund|deal)(?: name)?$|^(?:(?:cash )?flow |transaction )?type$/,
} as const satisfies Partial<Subject>;

const DRAWN = /^(?:drawn|draws?|drawdowns?|borrowed|borrowings?|money in)$/;
const REPAID = /^(?:repaid|repayments?|paid down|pay ?downs?|money out)$/;
const OWED = /\bbalance\b|^outstanding$/;

/**
 * What is drawn from a credit line and paid back, however it is known. It looks like a call and a
 * distribution, and recorded a vehicle would have paid its lender as if it were a company it holds.
 */
const CREDIT_LINE = {
  is: 'a list of the loans of companies or vehicles',
  so: 'What is borrowed from a bank is no investment and no payment of one',
  rulesOut: ['cash_flow', 'statement'],
  takes: [
    'flowType',
    'contribution',
    'distribution',
    'recallable',
    'fee',
    'expense',
    'value',
    'opening',
    'contributionsInPeriod',
    'distributionsInPeriod',
    'paidIn',
    'distributions',
    'committed',
    'unfunded',
  ],
  namesNone: true,
} as const satisfies Partial<Subject>;

/* ---- The subjects ---- */

/** The subjects, the one that says more before the one that says less: of two that fit alike the first is taken. */
export const SUBJECTS: readonly Subject[] = [
  {
    is: 'a list of calls with experts',
    so: 'The book keeps no calls with experts and not what they cost',
    rows: /^experts?(?: name)?$/,
    called: /\bexpert (?:calls?|networks?|interviews?|sessions?)\b/,
    beside: [
      DAY,
      /^(?:topic|subject|expertise|background)$/,
      /\b(?:cost|fee|rate|price|hours?)\b/,
      /^(?:booked|arranged|requested|asked) by$|^network$|^provider$/,
      REMARKS,
      /^notes in$|^transcript$|^compliance$/,
    ],
    takes: ['fee', 'expense', 'amount'],
  },
  {
    is: 'a list of consents',
    so: 'The book keeps no consents and no votes',
    rows: /^(?:(?:consent|waiver|amendment|approval)s?(?: requests?| requested| sought)?|requests?|matters?|resolutions?|proposals?|zustimmung(?:en)?|consentements?)$/,
    called: /\bconsents?\b|\bamendments?\b|\bwaivers?\b|\bzustimmungen\b/,
    beside: [
      /\b(?:answer|response|reply|vote|voted|decision|our position)\b/,
      /^sign(?:ed|atory)(?: by| on)?$/,
      /^(?:effective|effective date|in force)$/,
      WHEN,
      DAY,
      /^status$/,
    ],
    rulesOut: ['holding', 'deal', 'vehicle', 'company', 'sponsor', 'mark', 'statement'],
    holdsNoAmounts: true,
  },
  {
    is: 'a list of covenants',
    so: 'The book keeps no covenants and no tests of them',
    rows: /^(?:(?:financial )?covenants?|covenant (?:name|type|test)|ratio tested|kreditauflagen?|(?:finanz)?kennzahl)$/,
    called: /\bcovenants?\b|\bcompliance certificates?\b|\bkovenanten?\b/,
    beside: [
      /^(?:test|tested|test date|testing date|tested on)$/,
      /^(?:level|threshold|limit|required|requirement|covenant level|min|max|minimum|maximum|schwelle|grenze)$/,
      /^(?:actual|actual level|reported|current|ist)$/,
      /\b(?:headroom|cushion|puffer)\b/,
      /^(?:status|result|pass|breach|in compliance|compliant|rag)$/,
      /^(?:facility|lender|agent|kreditgeber)$/,
    ],
    // The figures a covenant is tested on are figures of the company, and are read as those.
    rulesOut: ['holding', 'deal', 'vehicle', 'company', 'sponsor', 'mark', 'statement'],
  },
  {
    is: 'a list of boards and their meetings',
    so: 'The book keeps no seats and no meetings of boards',
    rows: /^(?:(?:board )?seats?|board (?:seat|role|member|rights?)s?|observer|our (?:director|observer|seat)|aufsichtsrat|beirat|mandat)$/,
    called: /\bboards?\b(?! packs?)|\badvisory (?:boards?|committees?)\b|\blpacs?\b|\bbeirate\b/,
    beside: [
      /^(?:who goes|who attends|attends|attendee|director|our person|representative|alternate)$/,
      /\bnext (?:board )?meeting\b|^(?:board )?meeting(?: date)?s?$/,
      /^(?:papers?|board papers?|pack|board pack)(?: due| in)?$/,
      /^observer$/,
      REMARKS,
      DAY,
    ],
    holdsNoAmounts: true,
  },
  {
    is: 'a list of changes to commitments',
    so: 'The book keeps a commitment as it stands, and not each change to it',
    rows: /^(?:(?:type|kind|nature) of )?change(?: type)?$|^(?:amendment|anderung|modification)$/,
    called:
      /\bchanges? (?:to|of|in) (?:\w+ ){0,3}commitments?\b|\bcommitments? (?:changes?|amendments?|adjustments?)\b|\b(?:increases?|reductions?|decreases?) (?:of|to|in) (?:\w+ ){0,3}commitments?\b/,
    beside: [
      /^(?:from|before|old|previous|prior|was|original|von|alt|avant)$/,
      /^(?:to|after|new|now|revised|bis|neu|apres)$/,
      /^(?:reason|why|note|notes|comment|comments|grund|motif)$/,
      DAY,
    ],
    rulesOut: ['vehicle', 'fund', 'sponsor', 'client', 'commitment', 'client_commitment'],
    takes: ['commitmentDate', 'committed', 'asOf', 'date'],
  },
  {
    is: 'a list of news',
    so: 'The book keeps no news',
    rows: /^(?:headline|news|news item|article|story|schlagzeile|meldung|titre|actualite)s?$/,
    called: /\bnews\b|\bpress (?:clippings?|review|cuttings?)\b|\bheadlines?\b|\bpressespiegel\b/,
    beside: [
      DAY,
      /^(?:source|publication|outlet|paper|quelle)$/,
      /^(?:link|url|web ?site)$/,
      /^(?:topic|theme|category|sentiment|impact)$/,
      REMARKS,
      /\bweekly\b|\breport\b/,
      /^(?:company|portfolio company|sponsor|manager|name)$/,
    ],
    holdsNoAmounts: true,
  },
  {
    is: 'a statement of accounts',
    so: 'The book keeps the figures of each investment, and no accounts of a whole vehicle or firm',
    called:
      /\bbalance sheets?\b|\bassets(?:,| and) liabilities\b|\bstatements? of (?:financial (?:position|condition)|operations|net assets|income|cash ?flows?)\b|\btrial balance\b|\bgeneral ledger\b|\bgl (?:detail|export|accounts?)\b|\bchart of accounts\b|\bincome statement\b|\bprofit (?:and|&) loss\b|\bp ?& ?l\b|\blevel (?:1|2|3|i{1,3})\b.*\b(?:investments?|assets|securities|inputs)\b|\bfair value hierarchy\b|\bbilanz\b|\bsaldenliste\b|\bgewinn- und verlust\w*|\bbilan\b|\bcompte de resultat\b/,
    beside: [],
    need: 1,
    // A company has an income statement too, and its revenue and EBITDA are on record.
    rulesOut: ['mark', 'statement', 'holding', 'commitment', 'company', 'sponsor', 'client'],
    takes: ['value', 'opening', 'cost', 'committed', 'paidIn', 'distributions', 'vehicle'],
    // With a column of names, or what each cost, it is the schedule that belongs to the statement.
    unless:
      /^(?:portfolio )?(?:compan(?:y|ies)|investments?|positions?|holdings?|issuers?|funds?|sponsors?|managers?|deals?|securit(?:y|ies)|beteiligung(?:en)?|fonds|societes?)(?: names?)?$|^names?$|^cost(?: basis)?$/,
  },
  {
    is: 'a list of bank accounts',
    so: 'The book keeps no bank accounts and not what is in them',
    tells:
      /^(?:bank|bank name|bank accounts?|account (?:name|no|number|holder)|beneficiary bank|iban|bic|swift|aba|sort code|routing|routing number|signator(?:y|ies)|kontonummer|konto|banque)$|\biban\b|\bswift\b|\baba\b/,
    called:
      /\bbank (?:accounts?|details?)\b|\b(?:wire|payment) instructions?\b|\b(?:authori[sz]ed )?sign(?:ers|atories)\b|\bcash by account\b|\b(?:bank|cash) balances?\b|\baccounts? (?:we|to close|list)\b|\bbankverbindung(?:en)?\b|\bbankkonten\b|\bcomptes bancaires\b/,
    beside: [
      /^accounts?$/,
      /^account name$|^account holder$/,
      /^account (?:no|number)$|\biban\b/,
      /\bswift\b|\baba\b|\bbic\b|^sort code$|^routing/,
      /^sign(?:ator(?:y|ies)|ers?)$|^limit$/,
      /^(?:purpose|use|reference)$/,
      /^(?:currency|ccy)$/,
      /\bbalance\b/,
      /^(?:last used|opened|closed|since)$/,
    ],
    rulesOut: ['holding', 'vehicle', 'fund', 'client', 'company', 'sponsor', 'mark', 'statement'],
    takes: ['value', 'opening', 'currency'],
  },
  {
    is: 'a list of bank accounts',
    so: 'The book keeps no bank accounts and not what is in them',
    // The names alone say it, whatever the sheet is called.
    cells: 'accounts',
    need: 1,
    beside: [
      /^accounts?$|^account name$/,
      /^(?:currency|ccy)$/,
      /\bbalance\b|^(?:amount|value|cash|total)$/,
    ],
    rulesOut: [
      'vehicle',
      'holding',
      'commitment',
      'client_commitment',
      'fund',
      'company',
      'sponsor',
      'client',
      'deal',
      'mark',
      'statement',
      'quarter',
    ],
    takes: ['value', 'opening', 'currency'],
  },
  {
    is: 'a list of bank accounts',
    so: 'The book keeps no bank accounts and not what is in them',
    called: /\bcash by account\b|\b(?:bank|cash) balances?\b/,
    beside: [
      /^accounts?$|^account name$/,
      /^banks?$|^bank name$/,
      /^(?:currency|ccy)$/,
      /\bbalance\b/,
    ],
    rulesOut: ['quarter'],
    // The cash of a company is on record with its quarter.
    unless: /^(?:portfolio )?compan(?:y|ies)(?: names?)?$/,
  },
  {
    is: 'a list of the entities of a group',
    so: 'The vehicles in the book are our own, and not the entities a deal is built from',
    // The entities of our own are a list of vehicles: what tells is who owns whom, and a "Midco".
    tells:
      /^(?:owned by|parent|parent (?:entity|company)|direct parent|sole member|gehalten von|detenue par)$/,
    cells: 'layers',
    beside: [
      /^(?:(?:legal )?entit(?:y|ies)(?: name)?|name of (?:the )?(?:legal )?entity|name|company|gesellschaft|societe|entite)$/,
      /^(?:owned by|parent|parent (?:entity|company)|direct parent|held by|owner|shareholder|sole member|gehalten von|detenue par)$/,
      /\bjurisdiction\b|^(?:domicile|state|place of (?:incorporation|formation)|sitz)$/,
      /^(?:type|entity type|legal form|form|rechtsform)$/,
      /^(?:formed|incorporated|formation date|date (?:formed|of formation|of incorporation)|registered)$/,
      /^(?:%|% (?:owned|held|ownership|interest)|ownership|interest|share|anteil)$/,
      /^(?:registered (?:office|agent|number|no)|ein|tax id|lei|company number|signatory|directors?|officers?|general partner)$/,
      /^(?:purpose|role|function|zweck)$/,
    ],
    need: 4,
    takes: ['vehicleType', 'finalCloseDate', 'ownership'],
  },
  {
    ...BANK_LINES,
    called:
      /\bcash ?books?\b|^bank statements?\b|\b(?:our|account|operating) bank statements?\b|\b(?:bank|cash) rec(?:s|on(?:ciliations?)?)?\b|\bkontoausz(?:ug|uge)\b|\bkassenbuch\b|\breleves? (?:de compte|bancaires?)\b/,
    beside: [
      /^(?:payees?|beneficiary|counterparty|paid to|received from|from|to|name)$|^paid to\b.*\breceived from$|^empfanger$|^beneficiaire$/,
      /^(?:description|details|narrative|for|purpose|memo|particulars|buchungstext|verwendungszweck|libelle)$/,
      /^(?:reference|ref|(?:bank|wire|check|cheque) (?:ref|reference|no|number))$/,
      GOES_OUT,
      COMES_IN,
      BALANCE,
      /^(?:cleared|cleared on|value date|booking date)$/,
    ],
  },
  {
    // Whoever sends the money lists all of it: the calls, the bills and what goes to our clients.
    ...BANK_LINES,
    tells: /^(?:bank|wire|cheque|check) (?:ref|reference|no|number)$/,
    called:
      /\b(?:outgoing|incoming|outbound|inbound) (?:wires?|payments?)\b|\bwires? (?:log|register|report|list|transfers?)\b/,
    beside: [
      /^(?:payees?|beneficiary|counterparty|paid to|received from|from|to|name)$/,
      /^(?:description|details|narrative|for|purpose|memo|particulars)$/,
      /^(?:reference|ref)$/,
      GOES_OUT,
      COMES_IN,
      BALANCE,
      /^(?:cleared|cleared on|value date|booking date)$/,
      /^(?:(?:from|to|our|debit|credit|bank) )?account$/,
      /^approv(?:ed|al|er)s?(?: (?:by|\d))?$|^(?:first|second) approv(?:al|er)$|^released(?: by)?$/,
    ],
    rulesOut: [...BANK_LINES.rulesOut, 'client_commitment'],
    unlessNamed: true,
  },
  {
    // A bank says what goes in and out where a fund says what was called and distributed.
    ...BANK_LINES,
    tells: /^(?:debits?|money (?:in|out)|withdrawals?|deposits?|soll|ausgang|eingang)$/,
    beside: [GOES_OUT, COMES_IN, BALANCE],
    notUnderName: true,
  },
  {
    is: 'a list of what is in a bank account',
    so: 'The book keeps no bank accounts and not what is in them',
    called: /\b(?:operating|escrow|current|deposit|checking|savings) accounts?\b/,
    beside: [BALANCE],
    need: 2,
    rulesOut: ['statement', 'mark'],
    takes: BANK_LINES.takes,
    unless: BANK_LINES.unless,
    notUnderName: true,
  },
  {
    is: 'a list of names to watch',
    so: 'The portal works out its own Watchlist from the figures on record',
    called: /\bwatch ?lists?\b|\bnames to watch\b|\bbeobachtungsliste\b/,
    beside: [
      /^(?:reasons?|why|concerns?|issues?|triggers?|risks?|grund)$/,
      /^(?:date added|added|added on|since|on (?:the )?(?:watch ?)?list since)$/,
      /^(?:rating|rag|status|colou?r|severity|level|flag|ampel)$/,
      /^plan$/,
      NEXT,
      WHO,
      /\breview(?:ed)?\b/,
    ],
    rulesOut: ['deal', 'holding', 'company'],
    takes: ['receivedDate', 'entryDate'],
  },
  {
    is: 'a list of payments still to come',
    so: 'What is planned or expected is not on record',
    tells:
      /^(?:expected (?:date|payment|payment date|funding|funding date|draw|draw date)|firm ?\/ ?est|firm or estimate)$/,
    called:
      /\b(?:expected|upcoming|future|planned|projected) (?:fundings?|payments?|calls?|capital calls?|draws?|drawdowns?|cash needs?)\b|\bpayments? (?:still )?to come\b|\bfunding (?:forecast|calendar|needs?)\b|\bcash (?:forecast|planning|needs?)\b|\bfor treasury\b|\bliquiditatsplan\w*\b/,
    beside: [
      /^(?:confidence|probability|likelihood|certainty|firm ?\/ ?est|firm)$/,
      /\bamount\b|^(?:betrag|montant)$/,
      /^(?:payee|for|purpose|what for)$/,
      /^expected (?:date|payment|funding|draw)(?: date)?$/,
      /^comments?$|^notes?$/,
      WHO,
    ],
    rulesOut: ['deal', 'cash_flow', 'holding', 'commitment', 'vehicle', 'mark', 'statement'],
    takes: ['date', 'amount'],
    unless: /^(?:stage|sponsor|gp|manager)$/,
  },
  {
    is: 'a list of bills and what they are for',
    so: 'The book keeps what is paid to an investment and received from it, and no bills of advisers and suppliers',
    tells:
      /^(?:invoice|invoice (?:no|number|date|ref|amount)|bill|bill (?:no|number|date)|suppliers?|vendors?|law firm|advis[eo]r|borne by|charged to|billed to|annual cost|rechnung|rechnungs(?:nummer|datum)|lieferant(?:en)?|fournisseurs?|factures?)$/,
    called:
      /\bbroken[ -]deal (?:costs?|expenses?|fees)\b|\bcosts? of (?:broken )?deals?\b|\b(?:deal|transaction|legal|advis[eo]r|advisory|professional|diligence) (?:costs?|expenses|fees)\b|\binvoices?\b|\bbills\b|\baccounts payable\b|\bap (?:log|aging|ledger)\b|\bexpense allocation\b|\bvendors?\b|\bsuppliers?\b|\brenewals\b|\brechnungen\b|\bkreditoren\b|\bfactures\b/,
    beside: [
      /^invoice$|^(?:invoice|bill) (?:no|number|ref)$/,
      /^(?:invoice|bill) date$/,
      /^(?:suppliers?|vendors?|payees?|advis[eo]r|law firm|firm)$/,
      /^(?:for|what it is|service|matter|description|work)$/,
      /\bamount\b|\btotal\b|\b\w+ costs?\b|^fees?$/,
      /^due(?: date)?$/,
      /^approved(?: by)?$/,
      /^paid(?: on)?$|^payment date$/,
      /^(?:borne by|charged to|billed to|allocated to|basis|paid by)$/,
      /^(?:legal|legal fees?|counsel)$/,
      /\bdiligence\b|^(?:accounting|tax|consult\w*|financing|insurance)$/,
      /^(?:renewal|renews|notice|notice period|contract|start|end)$/,
    ],
    // What an investment cost us stands on a list of investments, under "Cost" and nothing else.
    takes: ['amount', 'fee', 'expense', 'receivedDate'],
    unless: /^(?:fair value|value|nav|stage)$/,
  },
  {
    is: 'a list of which rights we have in each company',
    so: 'The book keeps a right with the class of security that has it and in words, and not as a yes or a no beside a company',
    tells:
      /^(?:tag(?: ?-?along)?(?: rights?)?|drag(?: ?-?along)?(?: rights?)?|tag ?[/&] ?drag|rofrs?|rofos?|rofr ?[/&] ?rofo|right of first (?:refusal|offer)|pre ?-?empti(?:on|ve)(?: rights?)?|veto(?:s| rights?| matters)?|reserved matters|consent rights?|registration rights?)$/,
    called:
      /^(?:(?:our|investor|governance|minority|shareholders?'?|control|protective) )?rights?(?: (?:matrix|overview|summary|grid|tracker|table|by company|we have\b.*))?$|\brights we have\b|\b(?:rights|governance) (?:matrix|grid)\b/,
    beside: [
      /^(?:board )?seats?$|^board(?: rights?| representation)?$/,
      /^(?:board )?observers?(?: seats?| rights?)?$/,
      /^info(?:rmation)?(?: rights?)?$/,
      /^pre ?-?empti(?:on|ve)(?: rights?)?$|^anti ?-?dilution$/,
      /\btag\b/,
      /\bdrag\b/,
      /^(?:rofrs?|rofos?)\b|^right of first\b/,
      /^(?:vetos?|consents?|reserved)\b/,
      /^(?:registration|exit|redemption|put|call)(?: rights?)?$/,
    ],
    // A right in words is a record of its own, and so is a position with a mark for a right beside it.
    rulesOut: ['fund_holding', 'holding', 'vehicle', 'fund', 'commitment', 'company', 'sponsor'],
    takes: ['fund', 'vehicle', 'sponsor'],
    unless:
      /^(?:(?:share |security )?class|class of (?:security|shares?)|securit(?:y|ies)|instrument|right|right type|type of right|terms|cost|value|nav|fair value|invested|committed|commitment|moic|irr|ownership)$/,
  },
  {
    is: 'a list of what fees come to',
    so: 'The book keeps a fee with the day it was paid or in the call it was part of, and not what it is counted on',
    tells:
      /^(?:(?:management |advisory |performance |monitoring |net )?fees?) (?:amount|due|payable|charged|billed|accrued|this quarter|for the (?:quarter|period|year)|q[1-4](?: ?\d+)?)$/,
    called:
      /^(?:\w+ )?fees$|\b(?:management|advisory|monitoring|partnership|performance|incentive|manager) fees?\b.*\b(?:charged|billed|accrued|by (?:quarter|period|year|month|vehicle|fund)|calculation|calc|q[1-4]|fy ?\d+|20\d\d)\b|\bfee (?:calc\w*|billing|accruals?|run)\b|\bfees? (?:charged|billed|by (?:quarter|period|year|month|vehicle|fund))\b/,
    beside: [
      /^(?:fee )?(?:basis|base)(?: amount)?$|^(?:charged|calculated|billed|counted) on$/,
      /^(?:(?:annual|yearly|fee) )?rate(?: p ?a)?$|^% (?:p ?a|per year|a year)$/,
      /^(?:billing )?(?:quarter|period|month|year)$/,
      /\bfees?\b/,
      /^(?:ltm|ytd|12 months|full year|year to date)$/,
    ],
    // What each client committed, or each fund charges by its terms, is on record all the same.
    rulesOut: [
      'holding',
      'vehicle',
      'commitment',
      'statement',
      'mark',
      'fund',
      'company',
      'sponsor',
      'cash_flow',
    ],
    takes: ['cost', 'committed', 'fee', 'expense', 'feesInPeriod', 'managementFee', 'value'],
    unless:
      /^(?:date|(?:value|due|notice|payment|closing) date|paid(?: on)?|due|vintage|carry|carried interest|hurdle|pref(?:erred return)?)$/,
  },
  {
    is: 'a list of the customers of a company',
    so: 'The clients in the book are our own, and not the customers of a company',
    rows: /^(?:customers?|customer name|end customers?|kunden?|kundenname)$/,
    tells: /^% of (?:revenues?|sales|turnover)$|^contract (?:end|expiry|term|until)$|\bchurn\b/,
    called:
      /\b(?:largest|biggest|top|key|main|major) (?:(?:\d+|five|ten|twenty) )?(?:customers?|clients?|accounts?)\b|\bcustomer (?:list|concentration|base|overview)\b|\b(?:grosste|top)[ -]?kunden\b|\bprincipaux clients\b/,
    beside: [
      /^clients?(?: name)?$/,
      /\b(?:revenues?|sales|turnover|arr|umsatz|chiffre d'affaires)\b/,
      /^(?:%|% of total|share|share of total)$/,
      /\bsince\b/,
      /^(?:contract|contract end|contract expiry|renewal|expires|term)$/,
      /^(?:products?|services?|products? bought|segment|industry|region)$/,
    ],
    rulesOut: ['client', 'client_commitment', 'company', 'quarter', 'holding', 'mark'],
    unless: /\baum\b|\bmandates?\b|\bcommit|\bvehicles?\b|\bmanagement fees?\b/,
    // "Largest clients" says it of the customers of a company and of the pension plans we work for.
    canBeOurClients: true,
  },
  {
    is: 'a list of the investors in a company or a deal',
    so: 'The clients in the book are those of our own vehicles, and not who else invests',
    tells:
      /^(?:% of (?:the )?(?:round|co-?invest\w*|company|class|series|deal)|fully diluted|% fully diluted|fd %|shares|number of shares|no of shares|pro rata|allocation)$/,
    called:
      /\bseries [a-h](?:-?\d)?\b|\bseed\b|\bfunding rounds?\b|\binvestors in the round\b|\bsyndicates?\b|\bcap(?:itali[sz]ation)? tables?\b|\b(?:share|stock)holders?\b|\bco-?investors\b|\bkonsortium\b|\bgesellschafterliste\b|\btour de table\b/,
    beside: [
      /^(?:investors?|(?:share|stock)holders?|holders?|co-?investors?|lead|aktionar\w*|gesellschafter|investisseurs?|actionnaires?)(?: name)?$/,
      /^(?:shares|number of shares|no of shares|units|stucke?)$/,
      /^(?:%|% of (?:the )?(?:round|co-?invest\w*|company|class|series|deal|total)|fully diluted|% fully diluted|fd %|ownership|% owned)$/,
      /\bamount\b|^(?:invested|investment|allocation)$/,
      /^(?:board|board seat|observer|seat)$/,
      /^(?:type|investor type|round|series|class)$/,
      /^(?:kyc|subscription docs?|sub docs?|signed)$/,
    ],
    rulesOut: ['client', 'client_commitment', 'company', 'holding', 'fund_holding', 'sponsor'],
    takes: ['ownership', 'committed', 'amount'],
    // Beside a company or a vehicle the shares are ours.
    unless: /^(?:vehicles?|commitments?|fund|company|portfolio company|issuer)\b/,
  },
  {
    is: 'a list of listed companies to compare with',
    so: 'The companies in the book are those we hold or look at, and not the ones they are compared with',
    tells:
      /\b(?:tickers?|share price|stock price|market cap(?:itali[sz]ation)?|mkt cap|equity market value|52[ -]?w(?:ee)?k|borsenkurs|marktkapitalisierung|capitalisation boursiere)\b/,
    called:
      /\btrading comp\w*|^comps?$|\b(?:public|listed|trading) (?:comps?|comparables?|peers?|companies)\b|\bcomparable compan\w+\b|\bpeer (?:group|set|comparison|multiples)\b|^(?:peers|comparables)\b|\bvergleichsunternehmen\b|\bcomparables boursiers\b/,
    cellsToo: 'averages',
    beside: [
      /\btickers?\b|\bsymbol\b/,
      /\b(?:share|stock) price\b|^price$|\b52[ -]?w(?:ee)?k\b/,
      /\b(?:market|mkt) cap/,
      /^(?:ev|tev|enterprise value)$/,
      EV_MULTIPLE,
      /^(?:ntm|fwd|forward|cy|fy)\b/,
      /^p ?\/ ?e$|^dividend yield$|^beta$|^growth$|\bmargin\b/,
      /^(?:country|exchange)$/,
    ],
    takes: ['geography', 'description'],
    // A listed company we hold has a price as well, beside what it cost us and what it is worth to us.
    unless:
      /^(?:cost|fair value|our (?:shares|stake|value)|shares held|vehicle|quarter|period(?: end)?)$/,
  },
  {
    is: 'a list of deals other people did',
    so: 'The deals in the book are our own, and not the ones they are compared with',
    tells:
      /^(?:acquir[eo]rs?|buyers?|purchasers?|bidders?|date announced|announced|announcement date|kaufer|acquereurs?)$/,
    called:
      /\bprecedents?\b|\b(?:transaction|deal|m&a) comp\w*|\bcomparable (?:transactions|deals)\b|\bm&a (?:transactions|deals|activity)\b|\bvergleichstransaktionen\b/,
    cellsToo: 'averages',
    beside: [
      /^(?:date announced|announced|announcement date|date|year)$/,
      /^(?:target|target company|company|asset)$/,
      /^(?:acquir[eo]rs?|buyers?|purchasers?|bidders?)$/,
      /^(?:seller|sellers|vendor)$/,
      /^(?:ev|tev|enterprise value|deal (?:value|size)|transaction value|purchase price)$/,
      EV_MULTIPLE,
      /^(?:stake|stake acquired|% acquired)$/,
      /^source$/,
    ],
    takes: ['receivedDate', 'source', 'ownership', 'geography', 'description'],
    unless:
      /^(?:cost|proceeds|moic|irr|vehicle|stage|our .*|exit date|exited|sold|sold on|date sold)$/,
  },
  {
    is: 'a list of companies that a company bought',
    so: 'What a company of ours bought is no investment of our own',
    rows: /^(?:add-? ?ons?|bolt-? ?ons?|tuck-? ?ins?|acquired (?:company|business)|acquisitions?|acquisition target|zukauf|zukaufe)$/,
    called:
      /\badd-? ?ons?\b|\bbolt-? ?ons?\b|\btuck-? ?ins?\b|\bacquisitions? (?:by|of|since|made|log|history)\b|\bbuy[ -]and[ -]build\b|\bzukaufe\b/,
    beside: [
      /^(?:platform|platform company|bought by|acquired by|parent)$/,
      /^(?:closed|closing|closing date|date|completed|acquired|signed|announced)$/,
      /^(?:ev|tev|enterprise value|purchase price|price|price paid|consideration)$/,
      /\bebitda\b/,
      /\brevenues?\b|\bsales\b/,
      EV_MULTIPLE,
      /^(?:paid with|funded by|financed by|funding|financing|source of funds)$/,
      /^our (?:money|share|part)$/,
    ],
    takes: ['receivedDate', 'entryDate'],
    unless:
      /^(?:cost|fair value|proceeds|moic|irr|total cost|follow-? ?ons?|initial(?: .*)?|vehicle)$/,
  },
  {
    is: 'a list of the loans of companies or vehicles',
    so: 'What is borrowed from a bank is no investment and no payment of one',
    tells:
      /^(?:facility|facility (?:name|type|size)|facilities|tranche|loan|loan type|debt instrument|instrument|kredit|darlehen|kreditlinie)$/,
    called:
      /\b(?:subscription|credit|capital call) (?:line|facility)\b|\bsub ?lines?\b|\bdebt (?:schedule|overview|list|maturit\w+|of)\b|^debt$|\bmaturit(?:y|ies)\b|\brefinanc\w+\b|\bloans? of\b|\bborrowings\b|\bcredit facilities\b|\bleverage\b|\bkredite\b/,
    cellsToo: 'loans',
    beside: [
      /^(?:drawn|draws?|drawdowns?|outstanding|amount drawn|principal|balance|drawn amount|gezogen)$/,
      /^(?:repaid|repayments?|paid down|pay ?downs?|tilgung|remboursement)$/,
      /^(?:undrawn|available|availability|undrawn amount|nicht gezogen)$/,
      /^(?:margin|spread|coupon|interest|interest rate|rate|pricing|all-in|marge|zins)$/,
      /^(?:maturity|matures|maturity date|expiry|falligkeit|laufzeit|echeance)$/,
      /^(?:lenders?|agent|lead bank|agent bank|kreditgeber|preteurs?)$/,
      /\bleverage\b|^ltv$|\binterest cover\b/,
      /^(?:hedged|hedging|% hedged|hedge)$/,
      /^(?:covenants?|amorti[sz]ation|call protection|security|ranking|seniority)$/,
    ],
    rulesOut: [
      'holding',
      'commitment',
      'deal',
      'company',
      'quarter',
      'mark',
      'statement',
      'sponsor',
    ],
    takes: ['paidIn', 'unfunded', 'value', 'exitDate'],
    // A loan of our own is known by what it cost us and what it is worth, or by what we promised.
    unless:
      /^(?:cost|amorti[sz]ed cost|fair value|market value|our .*|commitments?|par|par amount)$/,
  },
  {
    is: 'a list of the loans of companies or vehicles',
    so: 'What is borrowed from a bank is no investment and no payment of one',
    tells: /^(?:lenders?|agent|agent bank|lead bank|kreditgeber|preteurs?|banks?)$/,
    beside: [
      /^(?:facility|facility (?:name|type|size)|tranche|loan|instrument)$/,
      /^(?:commitments?|facility (?:amount|size)|limit|size)$/,
      /^(?:drawn|outstanding|principal|balance)$/,
      /^(?:undrawn|available|availability)$/,
      /^(?:margin|spread|coupon|interest|interest rate|rate|pricing)$/,
      /^(?:maturity|matures|maturity date|expiry)$/,
    ],
    need: 4,
    rulesOut: [
      'holding',
      'commitment',
      'deal',
      'company',
      'quarter',
      'mark',
      'statement',
      'sponsor',
    ],
    takes: ['paidIn', 'unfunded', 'value', 'exitDate', 'committed'],
    unless: /^(?:cost|amorti[sz]ed cost|fair value|market value|our .*|vehicle)$/,
  },
  {
    ...CREDIT_LINE,
    // A fund that lends has such words in its name.
    called:
      /\b(?:subscription|sub|capital[- ]call|credit|nav|revolving(?: credit)?|working capital|overdraft|bank)[- ](?:lines?|facilit(?:y|ies))\b(?! (?:fund|partners|capital|opportunities)\b)|\b(?:sub-?lines?|revolvers?|overdrafts?|borrowings?)\b/,
    beside: [DRAWN, REPAID, OWED, /^(?:purpose|use|for)$/, /\binterest\b|\brate\b|^margin$/],
    need: 1,
  },
  {
    // What was paid back with what is still owed beside it says as much where no title does.
    ...CREDIT_LINE,
    tells: REPAID,
    beside: [DRAWN, REPAID, OWED],
    notUnderName: true,
  },
  {
    is: 'a list of what moved the values',
    so: 'What moved a value is no record of the book',
    tells:
      /^(?:main driver|key driver|drivers?|share of (?:the )?change|% of (?:the )?change|total change|contribution to (?:return|change|nav|performance)|attribution|ebitda growth|multiple expansion|de-?leveraging|debt (?:paydown|reduction)|haupttreiber)$/,
    called:
      /\bdrivers?\b|\battributions?\b|\bwhat (?:drove|moved)\b|\b(?:value|nav|valuation|ebitda) bridges?\b|^bridges?$|\bvalue creation\b|\bcontributors\b|\bdetractors\b|\bmovers\b|\bwerttreiber\b/,
    beside: [
      /^(?:contributions?|contribution to .*)$/,
      /\bweight\b/,
      /^(?:return|returns|performance|quarterly return)$/,
      /^(?:change|total change|share of (?:the )?change|% of (?:the )?change|net change)$/,
      /^(?:ebitda|ebitda growth|earnings)$/,
      /^(?:multiple|multiple expansion|multiples)$/,
      /^(?:net debt|debt|debt paydown|de-?leveraging)$/,
      /^(?:fx|currency effect|foreign exchange)$/,
      /^opening(?: value)?$/,
      /\bdrivers?\b|^main reason$/,
    ],
    takes: ['currency', 'contribution', 'paidIn', 'opening', 'commentary'],
    unless: /^(?:date|cost|vehicle|distributions?|fair value)$/,
  },
  {
    is: 'a list of exits still to come',
    so: 'What is planned or expected is not on record, and the companies are held until they are sold',
    tells:
      /^(?:exit route|route|route to exit|expected proceeds|exit (?:plan|type|strategy|timing|year|window)|expected exit(?: date)?|expected sale|buyer universe|exit route \/ type)$/,
    called:
      /\bexit (?:pipelines?|plans?|planning|tracker|schedule|outlook|candidates?|process(?:es)?|timeline)\b|^exits$|\b(?:planned|upcoming|expected) (?:exits?|sales|realisations|realizations)\b|\brealis?z?ation pipeline\b|\bsale process(?:es)?\b/,
    beside: [
      /^(?:route|exit route|exit type)$/,
      /^(?:stage|status)$/,
      /^expected (?:close|closing|exit|date|exit date|timing)$|^timing$/,
      /^expected (?:proceeds|value|price)$/,
      /^(?:our value|value|nav|carrying value|holding value)$/,
      /^(?:advis[eo]r|bankers?|sell-?side)$/,
      /^comments?$|^notes?$/,
    ],
    rulesOut: ['deal', 'company', 'sponsor', 'holding', 'quarter'],
    takes: ['stage', 'value'],
    unless: /^(?:cost|exit date|date sold|proceeds|realized proceeds|moic|irr)$/,
  },
  {
    is: 'a list of companies to look at',
    so: 'A company comes into the book with a deal or an investment',
    tells: /^(?:owned since|current owners?|ownership today|last contact|approached|eigentumer)$/,
    called:
      /\btarget (?:list|companies|universe|screen(?:ing)?)\b|^targets$|\bcompanies (?:we would|we'd|to) \w+\b|\bwish ?list\b|\blong ?list\b|\bzielliste\b|\buniverse\b/,
    beside: [
      /^(?:owners?|current owners?|ownership)$/,
      /\bsince\b/,
      /\brevenues?\b|\bsales\b/,
      /\bebitda\b/,
      /^(?:hq|headquarters?|location|city|country|state)$/,
      /^(?:last contact|approached|contact|who knows them)$/,
      /^(?:sector|sub-?sector|industry)$/,
    ],
    takes: [
      'geography',
      'headOfficeCity',
      'headOfficeCountry',
      'sector',
      'vehicle',
      'description',
      'commentary',
    ],
    unless: /^(?:stage|cost|value|quarter|period(?: end)?|.*commitment.*|deal type|entry date)$/,
  },
  {
    is: 'a list of limits and how far they are used',
    so: 'The book keeps no limits and no tests of them',
    rows: /^(?:(?:investment )?(?:restrictions?|limits?|guidelines?)|limit name|counterpart(?:y|ies)|concentration (?:limit|test)|anlagegrenzen?)$/,
    called:
      /\blimits\b|\binvestment (?:restrictions?|guidelines?)\b|\brestrictions? tests?\b|\bconcentration (?:limits?|tests?)\b|\banlagegrenzen\b/,
    beside: [
      /^(?:limits?|max|maximum|cap)$/,
      /^(?:actual|used|current|today|usage|utili[sz]ation|exposure)$/,
      /\b(?:headroom|cushion)\b|^(?:room|available|left)$/,
      /^(?:result|pass|breach|status|compliant|in compliance|ok)$/,
      /^(?:largest name|largest)$/,
      /^rating$/,
    ],
    takes: ['value', 'committed'],
  },
  {
    // One whose rows are records is known for it. This is for the other shapes: a column for each day.
    is: 'a list of exchange rates',
    so: 'Exchange rates are read only from rows that each have a day, a currency and a rate',
    ifEachRowHas: {
      these: ['dates', 'currencies', 'numbers'],
      so: 'Rates of interest can look the same',
    },
    rulesOut: BOOK_KIND_ORDER.filter((kind) => kind !== 'exchange_rate'),
    called:
      /\b(?:exchange|fx|currency|conversion|foreign exchange) rates?\b|^(?:fx|rates|rates used)$|\bwechselkurse?\b|\bdevisenkurse?\b|\btaux de change\b/,
    tells:
      /^(?:(?:exchange|fx|spot|closing|average|conversion) rates?|rates?|wechselkurs|kurs|taux)$/,
    cellsToo: 'currencies',
    beside: [],
    need: 2,
    takes: ['currency', 'value', 'date', 'asOf', 'company', 'vehicle', 'fund'],
  },
  {
    is: 'a list that adds up what several funds hold',
    so: 'It has no line for each of them',
    cells: 'holders',
    beside: [],
    need: 1,
    rulesOut: ['vehicle', 'fund_holding', 'holding', 'company', 'mark', 'fund'],
    takes: ['value', 'cost', 'ownership', 'committed'],
  },
  {
    is: 'a list of scores',
    so: 'The book keeps no scores',
    tells:
      /^(?:(?:(?:total|overall|weighted|average|final) )?(?:scores?|grades?|points)|overall|bewertung|gesamtnote)$/,
    called:
      /\bscores?\b|\bscoring\b|\bscore ?cards?\b|\b(?:manager|sponsor|gp|fund) (?:ratings?|assessments?|evaluations?|rankings?)\b|\bbeurteilung\b|\bnotation\b/,
    cellsToo: 'marks',
    beside: [
      /^(?:team|people)$/,
      /^(?:performance|track record|returns?)$/,
      /^(?:terms|fees|alignment)$/,
      /^(?:reporting|transparency|communication)$/,
      /^(?:esg|sustainability)$/,
      /^(?:strategy|sourcing|value creation|value add)$/,
      /^(?:total|total score|weighted|overall)$/,
      /^(?:rating|grade|rank)$/,
      /^(?:trend|change)$/,
      /^weight(?:ing)?$/,
    ],
    takes: ['description', 'value', 'managementFee'],
  },
  {
    is: 'a calendar with a mark under each date',
    so: 'A mark under a date is no figure and no day of ours',
    cells: 'crosses',
    beside: [],
    need: 1,
    takes: ['value', 'strategy', 'description'],
  },
  {
    is: 'a list of currency forwards',
    so: 'The book keeps no currency forwards',
    tells:
      /^(?:we (?:buy|sell)|(?:buy|sell|bought|sold) (?:currency|ccy|amount)|forward rate|strike|value date|mtm(?: .*)?|mark to market)$/,
    called: /\bforwards?\b|\bhedg(?:es?|ing)\b|\bderivatives?\b|\bdevisentermin\w*\b|\bswaps?\b/,
    beside: [
      /^(?:trade date|value date|settlement date|maturity)$/,
      /^(?:counterparty|bank|dealer)$/,
      /^(?:we buy|buy|bought|buy ccy|buy currency)$/,
      /^(?:we sell|sell|sold|sell ccy|sell currency)$/,
      /^(?:rate|forward rate|spot|strike)$/,
      /^mtm\b|\bmark to market\b/,
      /^(?:notional|amount)$/,
    ],
    takes: ['amount', 'date', 'value', 'currency'],
    unless: /^(?:cost|proceeds|contributions?|distributions?)$/,
  },
  {
    is: 'a list of what lies in money market funds',
    so: 'Cash that waits in a money market fund is no investment of the book',
    tells: /\b(?:7|seven)[ -]?day yield\b|^sweep$/,
    called: /\bmoney market\b|\bsweeps?\b|\bovernight\b|\bgeldmarkt\w*\b/,
    beside: [
      /^(?:units|shares)$/,
      /^(?:nav|price) (?:per|\/) (?:unit|share)$/,
      /\byield\b/,
      /^(?:market value|value|balance|amount)$/,
      /^(?:fund|money market fund)$/,
    ],
    takes: ['value', 'fund', 'vehicle'],
  },
  {
    is: 'a list of side letter terms',
    so: 'The book keeps no side letters',
    tells: /^(?:mfn|mfn rights?|side letters?|most favou?red nation|excuse rights?)$/,
    called: /\bside letters?\b|\bmfn\b/,
    beside: [
      /^(?:clients?|investors?|lps?|limited partners?)$/,
      /^(?:fees?|management fee|fee discount)$/,
      /^(?:carry|carried interest)$/,
      /^reporting(?: .*)?$/,
      /^(?:provisions?|clauses?|terms?|topic)$/,
      /^(?:vehicles?|fund)$/,
    ],
    rulesOut: ['client', 'sponsor'],
  },
  {
    is: 'a list of share certificates',
    so: 'Who keeps the papers of a holding is no record of the book',
    tells:
      /^(?:certificates?|certificate (?:no|number)|custodian|kept (?:at|by)|location of certificate)$/,
    called: /\bshare register\b|\b(?:share|stock) certificates?\b|\bcustody\b/,
    beside: [
      /^(?:class|security|share class)$/,
      /^(?:number|number of shares|shares|units|quantity)$/,
      /^(?:%|% owned|ownership)$/,
      /^(?:held by|custodian|kept at)$/,
    ],
    rulesOut: ['fund_holding', 'fund', 'vehicle', 'company'],
    takes: ['ownership', 'fund'],
    unless: /^(?:cost|value|fair value)$/,
  },
  {
    is: 'a list of people at clients',
    so: 'The people in the book are those at sponsors',
    rows: /^(?:(?:clients?|investors?|lps?|limited partners?)(?: name)?|mandanten?|kunden?|anleger|investisseurs?)$/,
    beside: [
      /^(?:(?:main |primary |key )?contacts?(?: name| person)?|names?|full name|person|attention|attn|ansprechpartner\w*)$/,
      /^(?:contact )?e-?mails?(?: address(?:es)?)?$/,
      /^(?:contact )?(?:title|position|role|job title|function)$/,
      /^(?:phone|telephone|mobile|direct line|tel)(?: no| number)?$/,
      /^(?:reports? to receive|receives?|gets|notices?(?: sent| to)?|distribution list|copied on)$/,
    ],
    rulesOut: ['contact'],
    unless: /^(?:sponsor|gp|manager|fund manager|general partner|firm)$/,
  },
  {
    is: 'a list of people at firms that are no sponsors',
    so: 'The people in the book are those at sponsors',
    called:
      /\b(?:intermediaries|(?:service )?providers|counterparties|law firms|lawyers|auditors)\b|^(?:our )?(?:advis[eo]rs|brokers|banks|vendors|suppliers|lenders)\b|\bportfolio compan(?:y|ies) (?:contacts|people|management)\b|\bmanagement contacts\b/,
    beside: [
      /^(?:(?:main |primary |key )?contacts?(?: name| person)?|names?|full name|person)$/,
      /^(?:firm|company|organi[sz]ation|provider|adviser|advisor|bank)$/,
      /^(?:contact )?e-?mails?(?: address(?:es)?)?$/,
      /^(?:title|position|role|job title|function|what they do|service)$/,
      /^(?:phone|telephone|mobile|direct line|tel)(?: no| number)?$/,
    ],
    rulesOut: ['contact', 'sponsor', 'deal', 'company'],
    takes: ['sponsor'],
    unless: /^(?:sponsor|gp|manager|fund manager|general partner|stage)$/,
  },
  {
    is: 'a list of staff',
    so: 'The people in the book are those at sponsors, and neither our own nor those of a company',
    tells:
      /^(?:fte|ftes|start date|joined|hire date|hired|employees?|employee name|rolls over|rollover|salary|bonus|mitarbeiter|eintritt|salarie)$/,
    called:
      /\bstaff\b|\bheadcount\b|\bemployees\b|^(?!.*\b(?:partners|capital|equity|investors|ventures)\b).*\bmanagement team\b|\bour (?:own )?(?:team|people)\b|\borg(?:ani[sz]ation(?:al)?)? charts?\b|\bteam list\b|\bmitarbeiter\w*\b|\beffectifs\b/,
    beside: [
      /^(?:name|full name|person|employee)$/,
      /^(?:titles?|position|role|job title|function)$/,
      /^(?:team|department|group|desk)$/,
      /^e-?mails?(?: address)?$/,
      /^(?:start date|joined|since|hire date|years here)$/,
      /^(?:location|office|city)$/,
      /^(?:fte|ftes)$/,
      /^(?:company|employer)$/,
      /^(?:commitment|called|paid|open)$/,
      /^(?:rolls over|rollover|equity|options)$/,
    ],
    takes: ['committed', 'paidIn', 'unfunded', 'value', 'date', 'entryDate', 'description'],
    unless: /^(?:sponsor|gp|manager)$/,
  },
  {
    is: 'a list of what a meeting talked about',
    so: 'What was said about a deal, a position or a sponsor is written down there as a note',
    rows: /^(?:updates?|discussions?|discussed|decisions?|decided|agenda items?|agenda|points? raised|beschlusse?|besprochen|decision)$/,
    called:
      /\bminutes\b|\bmeeting notes\b|\bagenda\b|\b(?:monday|weekly|team|partners) meeting\b|\bprotokoll\b|\bcompte rendu\b|\bordre du jour\b/,
    beside: [
      NEXT,
      WHO,
      WHEN,
      /^(?:deal|deal \/ sponsor|sponsor \/ deal|company|topic|item|project)$/,
      /^(?:present|attendees?|participants?)$/,
    ],
    holdsNoAmounts: true,
  },
  {
    is: 'a list of meetings and calls',
    so: 'A meeting or a call is written down as a note with the sponsor, the deal or the position it was about',
    rows: /^(?:meetings?|meeting (?:type|with)|call with|with|spoke (?:to|with)|met with|attendees?|participants?|people met|who was there|gesprach mit|teilnehmer|avec)$/,
    called:
      /\bmeetings?\b|\bcalls? with\b|^calls$|\bcall (?:log|notes|reports?)\b|\binteractions?\b|\bcontact (?:log|reports?)\b|\bconversations?\b|\bvisits?\b|\bgesprache?\b|\bbesprechungen\b|\breunions?\b/,
    beside: [
      DAY,
      /^(?:type|format|channel|how|call or meeting)$/,
      /^(?:who|by|from us|our side|our team|team|led by|wer|qui)$/,
      REMARKS,
      NEXT,
      /^(?:topic|topics|subject|purpose|about|agenda)$/,
      /^(?:place|location|where)$/,
      WHEN,
      HOW_FAR,
    ],
    holdsNoAmounts: true,
  },
  {
    is: 'a list of documents',
    so: 'The papers themselves are added under Documents, and a list of them is no record of the book',
    rows: /^(?:(?:documents?|docs?|files?|papers?|agreements?|ndas?|certificates?|forms?|reports?|statements?|dokumente?|unterlagen?|pieces?)(?: (?:name|title|type|requested|needed))?|name of document|type of document|(?:information|info) (?:item|needed|requested|request)|items? (?:requested|needed))$/,
    called:
      /\b(?:documents?|docs?|papers|information|reporting|statements?|k-?1s?|tax forms?|data ?room) (?:tracker|tracking|index|log|list|status|requests?|request list|calendar|chasers?|checklist)\b|\bndas?\b|\bdokumentenliste\b|\bunterlagenliste\b/,
    beside: [
      WHEN,
      /\breceived\b|^(?:in|came in|sent|date sent|sent on|delivered|erhalten|recu)$/,
      /^(?:status|outstanding|late|days late|missing|complete)$/,
      /^(?:chased|reminder|reminded|last chased|asked again|follow-? ?up)$/,
      /^(?:link|location|folder|path|where|saved|saved in|url)$/,
      /^(?:version|draft)$/,
      /^(?:source|from|provider|sent by|provided by|portal)$/,
      /^(?:signed|signed (?:by|on)|executed|date signed)$/,
      /^(?:expires|expiry|expiry date|valid until|standstill|term)$/,
      /^(?:counterparty|other side)$/,
      DAY,
    ],
    takes: ['source', 'receivedDate'],
    holdsNoAmounts: true,
  },
  {
    is: 'a list of papers and when they came in',
    so: 'The portal keeps its own list of what is still to come, under Expected documents',
    tells:
      /^(?:(?:date )?received(?: on)?|statement received|report received|in|came in|chased|last chased|k-?1 received|erhalten(?: am)?|recu(?: le)?)$/,
    called:
      /\b(?:statements?|reports?|accounts|financials|k-?1s?|tax forms?|documents?|papers|letters?) (?:received|outstanding|due|missing|tracker|still to come)\b|\bwaiting for\b/,
    beside: [
      /^(?:due|due date|expected|deadline|fallig)$/,
      /^(?:status|late|days late|outstanding)$/,
      /^(?:opinion|auditors?|audited|preparer)$/,
      REMARKS,
      /^(?:q[1-4]|k-?1|statement|report|audited accounts|financials)\b/,
      /^(?:chased|reminder|last chased|who|by)$/,
    ],
    need: 2,
    rulesOut: ['vehicle', 'fund', 'client', 'company', 'sponsor'],
    holdsNoAmounts: true,
  },
  {
    is: 'a list of tasks',
    so: 'Tasks are added by hand in My work',
    rows: /^(?:actions?|action items?|tasks?|to-? ?dos?|items?|steps?|issues?|questions?|open (?:points?|items?|issues?|questions?)|work ?streams?|milestones?|deliverables?|topics?|what|requests?|risks?|conditions?|closing (?:items?|conditions?|deliverables?)|findings?|aufgaben?|massnahmen?|offene punkte|punkte?|thema|taches?|mesures?)$/,
    called:
      /\baction (?:items?|list|log|tracker|points?)\b|^actions$|\bto-? ?do(?:s| list)?\b|\btasks?\b|\bcheck ?lists?\b|\bopen (?:items?|points?|issues?|questions?)\b|\bissues? (?:list|log)\b|\bq ?& ?a\b|\bquestions? (?:list|log)\b|\bwork ?plans?\b|\btime ?tables?\b|\btime ?lines?\b|\bproject plan\b|\bgantt\b|\b(?:close|closing) (?:calendar|steps|agenda|plan)\b|\brisk (?:register|log)\b|\baufgabenliste\b|\boffene punkte\b|\bpendenzen\w*\b|\bzeitplan\b|\bliste de taches\b/,
    cellsToo: 'weeks',
    beside: [WHO, WHEN, HOW_FAR, WEIGHT, DAY, NEXT],
    takes: ['vehicle'],
    holdsNoAmounts: true,
  },
];
