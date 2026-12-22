import { foldAccents } from '../linking.js';
import type { BookLists } from './reading.js';

/*
 * What people really write for a coded value (decision 0041, D7). A value is matched by its code,
 * its label, or one of the words written here, and by nothing else: a value with no home stays a
 * gap with a word about it, never the nearest guess. A list on record may lack a code named here;
 * then the word has no home either.
 */

/** Words by code, each separated by a bar. The code's own name and its label need no entry. */
const WORDS: Readonly<Record<string, string>> = {
  'deal_type.co_invest_equity':
    'co invest|coinvest|co investment|coinvestment|co investments|equity co investment|direct co investment|direct co invest|co invest equity|co investment equity|direct equity|direct',
  'deal_type.cv_single_asset':
    'continuation fund|continuation vehicle|cv|gp led|gp led secondary|single asset cv|single asset continuation fund|single asset continuation vehicle|single asset gp led|single asset',
  'deal_type.cv_multi_asset':
    'multi asset cv|multi asset continuation fund|multi asset continuation vehicle|multi asset gp led|multi asset',
  'deal_type.primary_fund':
    'fund investment|fund commitment|primary|primary fund|primary commitment|fund|lp commitment|fund interest|lp interest|primary fund investment',
  'deal_type.private_credit':
    'credit|private debt|direct lending|loan|debt|credit co investment|mezzanine|unitranche',
  'vehicle_type.co_invest':
    'co invest|coinvest|co investment|coinvestment|co investment fund|co investment vehicle|co invest vehicle',
  'vehicle_type.cv':
    'continuation fund|continuation vehicle|cv|single asset cv|single asset continuation fund',
  'vehicle_type.primary_program':
    'fund of funds|fof|primary program|primary programme|primaries|primary|multi manager',
  'vehicle_type.private_credit':
    'credit|credit fund|private debt|private credit fund|direct lending',
  'vehicle_type.client_sma':
    'sma|separately managed account|managed account|separate account|client sma|segregated account',
  'deal_stage.sourced':
    'sourcing|new|new deal|new opportunity|lead|inbound|identified|received|teaser|teaser received|origination',
  'deal_stage.screening':
    'screen|initial screen|initial screening|in screening|initial review|under initial review|preliminary review|first review|cim review',
  'deal_stage.prescreen': 'pre screen|pre screening|prescreening|in prescreen',
  'deal_stage.diligence':
    'due diligence|dd|in dd|in diligence|in due diligence|under diligence|active diligence|full diligence|confirmatory diligence|confirmatory due diligence|confirmatory dd',
  'deal_stage.ic':
    'investment committee|in ic|at ic|ic review|ic pending|pending ic|at investment committee|final ic|committee',
  'deal_stage.approved': 'ic approved|approved by ic|committee approved',
  'deal_stage.closing':
    'in closing|signing|signed|signed not closed|documentation|in documentation|legal documentation|pending close|pending closing|awaiting close|awaiting closing',
  'deal_stage.closed': 'completed|closed won|won|funded|invested|done|close',
  'deal_stage.passed':
    'pass|passed on|dead|declined|rejected|turned down|killed|lost|closed lost|dropped|not pursued|not pursuing|no go|abandoned',
  'sponsor_tier.core': 'core sponsor|core manager',
  'sponsor_tier.active': 'active relationship|active sponsor',
  'sponsor_tier.watch': 'watch list|watchlist|on watch',
  'sponsor_tier.new': 'new relationship|new sponsor|new manager',
  'strategy.buyout':
    'buyouts|buy out|lbo|leveraged buyout|large buyout|mega buyout|mid market buyout|middle market buyout|lower middle market buyout|small buyout|us buyout|european buyout|control buyout',
  'strategy.growth': 'growth equity|growth capital|expansion|growth buyout|minority growth',
  'strategy.credit': 'private debt|direct lending|debt|mezzanine|senior debt|distressed debt',
  'strategy.secondaries':
    'secondary|secondary fund|secondaries fund|gp led secondaries|lp secondaries',
  'sector.software':
    'tech|technology|software and services|software and technology|technology and software|information technology|it|saas|enterprise software|application software|vertical software|technologie|logiciels',
  'sector.healthcare':
    'health care|health|healthcare services|health care services|pharma|pharmaceuticals|life sciences|medical|medical devices|medtech|biotech|biotechnology|healthcare it|gesundheit|gesundheitswesen|sante',
  'sector.industrials':
    'industrial|industrial goods|industrial products|manufacturing|aerospace and defense|aerospace and defence|industrial manufacturing|industrial technology|industrial tech|building products|industrie|industrien',
  'sector.consumer':
    'consumer goods|consumer products|retail|consumer and retail|consumer discretionary|consumer staples|food and beverage|consumer services|konsum|konsumguter|biens de consommation',
  'sector.business_services':
    'professional services|commercial services|commercial and professional services|b2b services|tech enabled services|outsourced services',
  'sector.financials':
    'financial|finance|financial services|insurance|banking|insurance services|finanzdienstleistungen|services financiers',
  'sector.energy_transition':
    'renewables|renewable energy|clean energy|cleantech|clean tech|renewable power|decarbonization|decarbonisation',
  'geography.north_america':
    'us|usa|united states|united states of america|na|n america|canada|us and canada|u s|u s a|noram|us canada|nordamerika|vereinigte staaten|kanada|amerique du nord|etats unis',
  'geography.europe':
    'eu|european union|uk|united kingdom|great britain|western europe|northern europe|germany|france|italy|spain|netherlands|the netherlands|belgium|switzerland|austria|ireland|portugal|sweden|norway|denmark|finland|poland|luxembourg|nordics|dach|benelux|iberia|scandinavia|pan european|pan europe|europe uk|uk and europe|europa|deutschland|osterreich|schweiz|frankreich|italien|spanien|niederlande|belgien|luxemburg|grossbritannien|schweden|norwegen|danemark|finnland|polen|irland|allemagne|autriche|suisse|italie|espagne|pays bas|belgique|royaume uni',
  'geography.asia_pacific':
    'asia|apac|asia pac|china|india|japan|australia|new zealand|singapore|south korea|korea|hong kong|taiwan|southeast asia|asia pacific region',
  'geography.other':
    'rest of world|row|rest of the world|latin america|latam|south america|middle east|africa|mena|brazil|mexico|israel',
  'flow_type.contribution':
    'capital call|capital calls|contributions|drawdown|drawdowns|draw down|call|called|called capital|capital called|capital contribution|capital contributions|investment|initial investment|additional investment|follow on|follow on investment|purchase|funding|paid in|paid in capital|equity contribution|invested|acquisition|buy|cash out|kapitalabruf|abruf|einzahlung|appel de fonds|appel de capital',
  'flow_type.distribution':
    'distributions|distributed|proceeds|return of capital|roc|dividend|dividends|dividend recap|dividend recapitalization|realization|realisation|realized proceeds|exit|exit proceeds|sale|sale proceeds|cash distribution|capital distribution|return of cost|gain|realized gain|capital gain|income|income distribution|profit distribution|liquidation proceeds|recap proceeds|cash in|ausschuttung|ausschuttungen|auszahlung|ruckzahlung|dividende',
  'flow_type.fee':
    'fees|mgmt fee|mgmt fees|management fee|management fees|admin fee|administration fee|monitoring fee|transaction fee|closing fee|performance fee|service fee|structuring fee|gebuhr|gebuhren|verwaltungsgebuhr|frais de gestion',
  'flow_type.expense':
    'expenses|partnership expense|partnership expenses|fund expenses|organizational expenses|organisational expenses|organization costs|legal expenses|legal fees|deal expenses|transaction expenses|transaction costs|operating expenses|costs|audit fee|audit fees',
  'flow_type.interest': 'interest income|interest payment|interest received|cash interest|coupon',
  'flow_type.principal':
    'principal repayment|principal payment|repayment|loan repayment|amortization|amortisation|principal received|paydown|pay down',
  'flow_type.recallable':
    'recallable|recallable distributions|recallable capital|recallable return of capital|recycled|recycling|return of capital recallable|distribution recallable|return of unused capital|return of excess capital|temporary return of capital',
  'notice_type.capital_call':
    'call|call notice|capital call notice|drawdown|draw down|drawdown notice|contribution|capital contribution|funding notice|funding request',
  'notice_type.distribution':
    'distributions|distribution notice|return of capital|dividend|proceeds|capital distribution',
  'notice_type.equalization': 'equalisation|equalization payment|true up|rebalancing|rebalance',
  'notice_type.interest_payment': 'interest|interest notice|coupon',
  'notice_type.principal_repayment': 'principal|repayment|loan repayment|principal payment',
  'notice_type.fee_notice': 'fee|fees|management fee|management fees|mgmt fee|fee call',
  'valuation_method.sponsor_mark':
    'gp mark|sponsor|gp|gp nav|sponsor nav|manager mark|manager nav|per gp|gp reported|sponsor reported|reported nav|nav|manager|as reported',
  'valuation_method.market_multiple':
    'market multiples|multiple|multiples|comparable companies|comparable company analysis|comps|trading comps|trading multiples|public comps|public comparables|market comps|comparables|comparable transactions|precedent transactions|transaction comps|transaction multiples|ev ebitda|ebitda multiple|ebitda multiples|market approach',
  'valuation_method.dcf': 'discounted cash flows|discounted cash flow analysis|income approach',
  'valuation_method.cost':
    'at cost|held at cost|cost basis|original cost|transaction price|recent transaction price',
  'valuation_method.par_plus_accrued':
    'par plus accrued|par and accrued|par|par plus accrued interest',
  'valuation_method.weekly_report': 'weekly report',
  'valuation_method.report_indication':
    'indication|gp indication|sponsor indication|report indication',
};

/** The form two spellings of one value share: words apart by one space, no accents, "&" and "+" as "and". */
export function termKey(text: string): string {
  return foldAccents(text)
    .replace(/[&+]/g, ' and ')
    .replace(/[^\p{L}\p{Nd}]+/gu, ' ')
    .trim();
}

export interface Term {
  code: string;
  label: string;
}

/** Every way each value of one list may be written, the list's own words first. */
export type TermWords = ReadonlyMap<string, Term>;

/** The words of one list on record, for `termOf`. Built once for a file. */
export function termWords(lists: BookLists, domain: string): TermWords {
  const words = new Map<string, Term>();
  const terms = lists.get(domain) ?? [];
  const add = (text: string, term: Term): void => {
    const key = termKey(text);
    if (key !== '' && !words.has(key)) words.set(key, term);
  };
  // What the list itself says is never overruled by a word written here.
  for (const term of terms) {
    add(term.code, term);
    add(term.label, term);
    add(term.code.slice(term.code.indexOf('.') + 1), term);
  }
  for (const term of terms) for (const word of (WORDS[term.code] ?? '').split('|')) add(word, term);
  return words;
}

/** The lists a coded value comes from, with their words kept once for a file. */
export interface TermLists {
  lists: BookLists;
  terms: Map<string, TermWords>;
  /** What a person said of values the lists do not have, by question: null leaves them empty. */
  answers?: ReadonlyMap<string, Term | null>;
}

/** The words of one list, worked out on first use. */
export function wordsOfList({ lists, terms }: TermLists, domain: string): TermWords {
  let words = terms.get(domain);
  if (words === undefined) {
    words = termWords(lists, domain);
    terms.set(domain, words);
  }
  return words;
}

/**
 * The value a cell names, or null. A cell of several words apart by a slash, a comma, a colon or
 * a dash ("Technology / Software") is read only when every part names the same value.
 */
export function termOf(text: string, words: TermWords): Term | null {
  const whole = words.get(termKey(text));
  if (whole !== undefined) return whole;
  const parts = text.split(/[/,;:|>()]| - |\n/).filter((part) => termKey(part) !== '');
  if (parts.length < 2) return null;
  const [first, ...others] = parts.map((part) => words.get(termKey(part)));
  if (first === undefined) return null;
  return others.every((term) => term?.code === first.code) ? first : null;
}

/** The longest key an answer goes back under (`bookSheetChoice.fixed`). */
const LONGEST_KEY = 60;

/** The question that asks for every value of a list that is not asked by name. */
export const questionOfOthers = (domain: string): string => `${domain}:*`;

/**
 * The question a value that is not on its list is asked under: "sector:real estate". One for
 * every spelling of it; null when it says too much to be a value.
 */
export function listQuestion(domain: string, text: string): string | null {
  const question = `${domain}:${termKey(text)}`;
  return question.length > LONGEST_KEY ? null : question;
}

/** The list whose values answer a question, with what the file wrote (null: whatever else it has); null for any other question. */
export function askedOfList(question: string): { domain: string; written: string | null } | null {
  const at = question.indexOf(':');
  if (at < 1) return null;
  const domain = question.slice(0, at);
  const isOthers = question === questionOfOthers(domain);
  return { domain, written: isOthers ? null : question.slice(at + 1) };
}

const MOST_WORDS = 3;
/**
 * The one value of a list that some of the words of a title name: "Capital calls 2026" names a
 * capital call. Null when none does, or when they name more than one ("Calls and distributions").
 */
export function termIn(text: string, words: TermWords): Term | null {
  const parts = termKey(text).split(' ');
  const found = new Map<string, Term>();
  for (let at = 0; at < parts.length; at += 1) {
    for (let length = Math.min(MOST_WORDS, parts.length - at); length > 0; length -= 1) {
      const some = parts.slice(at, at + length).join(' ');
      const term =
        words.get(some) ?? (some.endsWith('s') ? words.get(some.slice(0, -1)) : undefined);
      if (term === undefined) continue;
      found.set(term.code, term);
      // What is inside "capital call notice" is not read again as something of its own.
      at += length - 1;
      break;
    }
  }
  const [only] = found.values();
  return found.size === 1 && only !== undefined ? only : null;
}
