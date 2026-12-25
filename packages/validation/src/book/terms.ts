import { foldAccents } from '../linking.js';
import { typeByWords } from './flow-words.js';
import { withoutItsNumber } from './numbered-types.js';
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
  // "Approved" and "Yes" are no closing yet, and "No" may only say that nothing is decided: all of
  // them are asked about.
  'deal_outcome.taken': 'took|closed|invested|done|completed|funded|won|participated',
  'deal_outcome.passed':
    'pass|declined|decline|dead|rejected|not approved|turned down|lost|withdrawn|dropped|did not proceed|out',
  'pass_reason.valuation':
    'price|pricing|too expensive|entry multiple|multiple|valuation too high|high valuation|price too high',
  'pass_reason.fund_fit':
    'fit|not a fit|mandate|out of mandate|size|too small|too large|portfolio fit',
  'pass_reason.sponsor': 'gp|manager|sponsor quality|sponsor concerns|team',
  'pass_reason.sector': 'industry|sector concerns|sector exposure|cyclicality|cyclical',
  'pass_reason.timing': 'timeline|time|no time|ran out of time|deadline|too fast',
  'pass_reason.lost_to_competitor':
    'lost|competition|competitor|outbid|allocation full|full|no allocation|oversubscribed',
  'pass_reason.diligence_findings':
    'diligence|dd|dd findings|business quality|commercial diligence|legal findings',
  'pass_reason.other': 'other reason|various|misc',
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
    'capital call|capital calls|cap call|cap calls|contributions|contrib|contribs|initial contribution|additional contribution|follow on contribution|drawdown|drawdowns|draw down|call|calls|called|called capital|capital called|capital contribution|capital contributions|investment|initial investment|additional investment|further investment|new investment|equity investment|follow on|follow ons|follow on investment|follow on investments|capital injection|equity injection|purchase|purchases|funding|paid in|paid in capital|equity contribution|invested|acquisition|buy|cash out|kapitalabruf|abruf|einzahlung|appel de fonds|appel de capital',
  'flow_type.distribution':
    'distributions|dist|dists|distr|distributed|proceeds|return of capital|roc|dividend|dividends|dividend recap|dividend recapitalization|realization|realisation|realized proceeds|exit|exit proceeds|sale|sale proceeds|cash distribution|capital distribution|return of cost|gain|realized gain|capital gain|income|income distribution|profit distribution|liquidation proceeds|recap proceeds|cash in|ausschuttung|ausschuttungen|auszahlung|ruckzahlung|dividende',
  'flow_type.fee':
    'fees|mgmt fee|mgmt fees|management fee|management fees|admin fee|administration fee|monitoring fee|transaction fee|closing fee|performance fee|service fee|structuring fee|gebuhr|gebuhren|verwaltungsgebuhr|frais de gestion',
  'flow_type.expense':
    'expenses|partnership expense|partnership expenses|fund expenses|organizational expenses|organisational expenses|organization costs|legal expenses|legal fees|deal expenses|transaction expenses|transaction costs|operating expenses|costs|audit fee|audit fees',
  'flow_type.interest': 'interest income|interest payment|interest received|cash interest|coupon',
  'flow_type.principal':
    'principal repayment|principal payment|repayment|loan repayment|amortization|amortisation|principal received|paydown|pay down',
  'flow_type.recallable':
    'recallable|recallable distributions|recallable capital|recallable return of capital|recycled|recycling|return of capital recallable|distribution recallable|dist recallable|recallable dist|return of unused capital|return of excess capital|temporary return of capital',
  'notice_type.capital_call':
    'call|call notice|capital call notice|drawdown|draw down|drawdown notice|contribution|capital contribution|funding notice|funding request',
  'notice_type.distribution':
    'distributions|dist|distribution notice|return of capital|dividend|proceeds|capital distribution|recallable distribution|distribution recallable|dist recallable|recallable return of capital|return of capital recallable',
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
  'security_type.common':
    'common stock|common share|common shares|common equity|common unit|common units|common strip|ordinary|ordinary share|ordinary shares|ordinary stock|class a common|class b common|class a ordinary|class b ordinary',
  'security_type.preferred':
    'pref|prefs|preferred stock|preferred share|preferred shares|preferred equity|preferred unit|preferred units|preference share|preference shares|preference stock|convertible preferred|convertible preferred stock|convertible preferred shares|participating preferred|participating preferred stock|redeemable preferred|cumulative preferred|senior preferred|junior preferred',
  'security_type.shareholder_loan_note':
    'loan note|loan notes|shareholder loan|shareholder loans|shareholder note|shareholder loan notes|shareholders loan|sponsor loan|sponsor loan note|investor loan note|investor loan notes|pik note|pik loan note|pik notes|loan stock|promissory note',
  'security_type.convertible_note':
    'convertible notes|convertible loan|convertible loan note|convertible loan notes|convertible promissory note|convertible debt|convertible bond|convertible bonds|convertible debenture|cln',
  'security_type.safe':
    'simple agreement for future equity|safe note|safes|post money safe|pre money safe',
  'security_type.warrant':
    'warrants|penny warrant|penny warrants|common warrant|common warrants|preferred warrant|preferred warrants|stock warrant|share warrant|share warrants',
  'security_type.option':
    'options|stock option|stock options|share option|share options|employee options|employee stock options|management options',
  'security_type.profits_interest':
    'profits interests|profit interest|profit interests|incentive units|incentive unit|profits interest units|mip units|management incentive units',
  'preference_base.issue_price':
    'original issue price|oip|original purchase price|purchase price|subscription price|issue price only|invested amount',
  'preference_base.issue_price_and_accrued':
    'issue price plus accrued|issue price plus accrued dividends|original issue price plus accrued|original issue price plus accrued dividends|original issue price plus accrued and unpaid dividends|issue price plus accrued and unpaid dividends|issue price and accrued|issue price and accrued and unpaid dividends|oip plus accrued|oip plus accrued dividends|accreted value|accreted amount|issue price plus unpaid dividends|principal and accrued interest|principal plus accrued interest',
  'preference_base.stated_amount': 'stated value|stated liquidation value|fixed amount',
  'participation.none':
    'no|non participating|nonparticipating|not participating|greater of preference and conversion|no participation',
  'participation.full':
    'participating|full|full participation|fully participating preferred|uncapped|uncapped participation|participating without a cap|double dip',
  'participation.capped':
    'capped|participating with a cap|participating capped|participating with cap|partial participation|limited participation',
  'cap_basis.total':
    'total|the total|in total|on total|on the total|cap on total|total return|total proceeds|including the preference|including preference|preference included',
  'cap_basis.participation_only':
    'participation only|participation|excluding the preference|excluding preference|beyond the preference|on top of the preference',
  'dividend_form.cash': 'cash|cash pay|paid cash|cash dividend|cash dividends|cash interest',
  'dividend_form.pik_accrete':
    'accretes|accreting|accruing|accrues|accrue|accrued|accrues to preference|accretes to the preference|accretes to preference|accretes to liquidation preference|added to the preference|added to preference|added to principal|added to the principal|capitalized|capitalised|compounds into the preference|rolled up',
  'dividend_form.pik_shares':
    'in shares|in kind shares|additional shares|paid in additional shares|paid in kind in shares|pik shares|payable in shares|stock dividend|share dividend|additional preferred shares',
  'dividend_form.election':
    'election|cash or pik|pik or cash|pik toggle|toggle|at the company s option|at the company s election|at election|cash or in kind|company s choice',
  'compounding.none':
    'simple interest|no|not compounded|no compounding|non compounding|does not compound',
  'compounding.monthly': 'month|every month|12 times a year|compounded monthly',
  'compounding.quarterly':
    'quarter|every quarter|4 times a year|compounded quarterly|quarterly compounding',
  'compounding.semiannual':
    'semi annual|semi annually|semiannually|half yearly|every six months|twice a year|biannual|compounded semi annually|compounded semiannually',
  'compounding.annual':
    'annually|yearly|year|every year|once a year|compounded annually|annual compounding',
  'day_count.actual_365': 'act 365|actual 365 fixed|act 365f|365|actual over 365|a 365',
  'day_count.actual_360': 'act 360|360|actual over 360|a 360',
  'day_count.thirty_360': '30 360 us|bond basis|30e 360|thirty 360|30 over 360',
  'accrued_on_conversion.forfeited':
    'forfeited|forfeit|lost|given up|not converted|cancelled|canceled|waived|not payable',
  'accrued_on_conversion.converts':
    'converts|convert|converted|converts too|converted into common|converts into common|converts at the conversion price|included in the conversion',
  'accrued_on_conversion.paid':
    'paid|paid in cash|cash|paid in cash on conversion|payable on conversion|settled in cash',
  'anti_dilution.none': 'no|no protection|no anti dilution|not protected',
  'anti_dilution.full_ratchet': 'ratchet|full|full ratchet protection',
  'anti_dilution.weighted_average':
    'broad based weighted average|broad based|narrow based weighted average|narrow based|bbwa|weighted average broad based|weighted average narrow based|broad based wa|weighted avg|wa',
  'right_type.redemption':
    'redemption right|redemption rights|put right|put option|put|redeemable|holder redemption|optional redemption|mandatory redemption|call right|call option',
  'right_type.mandatory_conversion':
    'automatic conversion|auto conversion|forced conversion|conversion on ipo|conversion on an ipo|mandatory conversion on ipo|qualified ipo conversion|qualified ipo',
  'right_type.pay_to_play': 'pay to play provision|pay or play',
  'right_type.protective_provision':
    'protective provisions|protective covenant|protective covenants|veto|veto right|veto rights|consent right|consent rights|reserved matters|reserved matter|approval right|approval rights|negative covenants',
  'right_type.board_seat':
    'board seats|board|board representation|board right|board rights|director|directors|board appointment|board designation|right to appoint a director',
  'right_type.pre_emptive':
    'preemptive|preemptive right|preemptive rights|pre emptive rights|pre emption|pre emption right|pre emption rights|preemption right|pro rata right|pro rata rights|pro rata participation right|right to participate in new issues',
  'right_type.first_refusal':
    'rofr|first refusal|right of first refusal rofr|rights of first refusal',
  'right_type.co_sale': 'co sale right|co sale rights|right of co sale|cosale',
  'right_type.tag_along':
    'tag|tag along right|tag along rights|tag right|tagalong|tag along provision',
  'right_type.drag_along':
    'drag|drag along right|drag along rights|drag right|dragalong|drag along provision',
  'right_type.registration':
    'registration right|demand registration|piggyback registration|demand registration rights|piggyback rights|demand rights',
  'right_type.information':
    'information right|information|reporting|reporting rights|inspection rights|information and inspection rights',
  'right_type.deemed_liquidation': 'deemed liquidation event|deemed liquidation events',
  'right_type.most_favored_nation': 'mfn|mfn right|most favoured nation|most favored nations',
  'right_type.management_ratchet':
    'management ratchets|sponsor ratchet|performance ratchet|exit ratchet|sweet equity ratchet',
  'right_type.catch_up': 'catch up provision|catchup',
};

/** The codes of a list that words are written for here. */
export const codesOf = (domain: string): string[] =>
  Object.keys(WORDS).filter((code) => code.startsWith(`${domain}.`));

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

/** The lists whose values are often counted: "Capital call no. 11". "Class 2" of another is no class. */
const COUNTED = /^(?:flow|notice)_type\./;
function numbered(key: string, words: TermWords): Term | undefined {
  const [any] = words.values();
  if (any === undefined || !COUNTED.test(any.code)) return undefined;
  const rest = withoutItsNumber(key);
  return rest === null ? undefined : words.get(rest);
}

const APART = /[/,;:|>()]| - |\n/;
/**
 * The value a cell names, or null. A cell of several words apart by a slash, a comma, a colon or
 * a dash ("Technology / Software") is read only when every part names the same value.
 */
export function termOf(text: string, words: TermWords, key = termKey(text)): Term | null {
  const whole = words.get(key) ?? numbered(key, words);
  if (whole !== undefined) return whole;
  if (!APART.test(text)) return null;
  const parts = text.split(APART).filter((part) => termKey(part) !== '');
  if (parts.length < 2) return null;
  const [first, ...others] = parts.map((part) => words.get(termKey(part)));
  if (first === undefined) return null;
  return others.every((term) => term?.code === first.code) ? first : null;
}

/**
 * The same for a cell that stands under a type: a payment is known by the words its name is put
 * together from too, as "Partial exit" is. Whether a column holds types is no guess of that sort.
 */
export function valueNamed(text: string, words: TermWords): Term | null {
  const term = termOf(text, words);
  const [any] = words.values();
  if (term !== null || any?.code.startsWith('flow_type.') !== true) return term;
  const key = termKey(text);
  const code = typeByWords(withoutItsNumber(key) ?? key);
  return [...words.values()].find((one) => one.code === code) ?? null;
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
