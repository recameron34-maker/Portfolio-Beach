import { figureUnder } from './dated.js';
import type { DayOrder } from './dates.js';
import type { PaperKind } from './figures.js';
import { isSetOver, scopeOf, wordsOver } from './headings.js';
import type { Place } from './headings.js';
import type { ReadLine } from './lines.js';
import { isBareTitle } from './kind.js';
import type { Title } from './kind.js';
import { labelKey } from './labels.js';
import { paragraphsOf, printed } from './prose.js';
import { quoteOf, shortened } from './quotes.js';
import { gap } from './reading.js';
import type { Found, ReadFigure } from './reading.js';
import { ended, listed } from './say.js';
import type { Sheet } from './sheet.js';
import { nameOver } from './strips.js';
import type { Strip } from './strips.js';
import { besideTimes, BREAKS, cutEnd, cutStart } from './title-times.js';
import type { Concept } from './vocabulary.js';
import { plainWords, together } from './words.js';

/*
 * Whose paper it is: the fund, the investor it is made for, the manager and the company, each as
 * written. A label says it ("Limited Partner: Sample Beach Co-Invest I"), or a sentence that gives
 * the name a word of its own (`(the "Fund")`), or the title. A name that only stands at the head
 * of the page is answered too, and not as sure. No name is taken from the lines that say where to
 * pay: the name on that account is not ours to repeat.
 */

export interface PaperNames {
  fund: ReadFigure;
  investor: ReadFigure;
  manager: ReadFigure;
  company: ReadFigure;
}
type Role = keyof PaperNames;

const LABELS: Readonly<Record<Role, readonly string[]>> = {
  fund: [
    'fund',
    'fund name',
    'name of fund',
    'partnership',
    'partnership name',
    'name of partnership',
    'fund / partnership',
    'vehicle',
    'investment vehicle',
    'entity',
    'entity name',
    'fund entity',
    'underlying fund',
    'investee fund',
    'investment fund',
  ],
  investor: [
    'investor',
    'investor name',
    'name of investor',
    'investor legal name',
    'investing entity',
    'investor entity',
    'investor account',
    'investor / account',
    'limited partner',
    'limited partner name',
    'name of limited partner',
    'lp',
    'lp name',
    'name of lp',
    'partner',
    'partner name',
    'name of partner',
    'member',
    'member name',
    'shareholder',
    'shareholder name',
    'unitholder',
    'holder',
    'registered holder',
    'subscriber',
    'client',
    'client name',
    'account name',
    'name of account',
    'legal name',
    'to',
    'prepared for',
    'statement prepared for',
    'account',
    'addressed to',
  ],
  manager: [
    'general partner',
    'general partner name',
    'name of general partner',
    'gp',
    'gp name',
    'manager',
    'fund manager',
    'investment manager',
    'investment adviser',
    'investment advisor',
    'management company',
    'managing member',
    'managed by',
    'aifm',
    'sponsor',
    'gp sponsor',
    'lead sponsor',
    'sponsor name',
  ],
  company: [
    'company',
    'company name',
    'name of company',
    'portfolio company',
    'portfolio company name',
    'investee',
    'investee company',
    'issuer',
    'target',
    'target company',
    'borrower',
    'business',
  ],
};
const keyOf = (text: string): string => plainWords(text).join(' ');
const ROLES: ReadonlyMap<string, Role> = new Map(
  (Object.entries(LABELS) as [Role, readonly string[]][]).flatMap(([role, labels]) =>
    labels.map((label): [string, Role] => [keyOf(label), role]),
  ),
);
/** The plain words of a label, or those of the label that this manager's stands for. */
const meantBy = (text: string, { manner: { order, called } }: Sheet): string =>
  keyOf((called.size === 0 ? undefined : called.get(labelKey(text, order))) ?? text);
/** "Investment" is the company on a notice and on a company's report, and the fund on a statement. */
const INVESTMENT = new Set(['investment', 'investment name', 'name of investment'].map(keyOf));

type Piece = ReadLine['pieces'][number];

export interface NamesInput {
  sheet: Sheet;
  strips: readonly Strip[];
  title: Title | null;
  kind: PaperKind;
  /** The lines that say where to pay. */
  bank: ReadonlySet<number>;
}

const isNotice = ({ kind }: NamesInput): boolean =>
  kind === 'capital_call' || kind === 'distribution';

export function namesOf(input: NamesInput): PaperNames {
  const { strips, title } = input;
  const lines = input.sheet.lines.filter(({ at }) => !input.bank.has(at));
  const names = new Map<Role, ReadFigure>();
  const put = (role: Role, figure: ReadFigure): void => {
    if (!names.has(role)) names.set(role, figure);
  };
  const labels = labelled(lines, input);
  const several = severalInvestors(labels);
  if (several !== null) put('investor', several);
  const titled = inTitle(input);
  for (const { role, name, found, open } of [
    ...labels,
    ...inSentences(lines),
    ...atTheEnd(lines, input),
    ...titled,
  ])
    if (open !== true) put(role, named(name, found, null));
  // The rows of a fund's report are its companies or its manager's funds, and nobody it is made for.
  const about =
    input.kind === 'fund_report'
      ? strips.filter(
          ({ owner, facts }) =>
            owner === 'ours' && facts.some(({ across, scope }) => !across || scope === 'ours'),
        )
      : strips;
  const account = accountOf(about, input.sheet);
  if (account !== null) put('investor', account);
  const company = isNotice(input) ? movedBy(lines, input) : null;
  if (company !== null) put('company', company);
  const heads = atTheHead(lines, title, names, input);
  const open = titled.find((one) => one.open === true);
  if (open !== undefined) {
    const isOther = (role: Role): boolean =>
      ![undefined, null, open.name].includes(names.get(role)?.value);
    // With another name for one of the two, it is the other.
    const known = isOther('investor') ? 'fund' : isOther('fund') ? 'investor' : null;
    const guess = heads.some(({ role }) => role === 'fund') ? 'investor' : 'fund';
    put(known ?? guess, named(open.name, open.found, known === null ? IN_THE_TITLE : null));
  }
  for (const { role, name, found } of heads) {
    // A numbered fund over the title of a paper made for somebody else, or alone over a fund's own
    // report, is the fund it is about.
    const investor = names.get('investor');
    const other = investor !== undefined && (investor.sure || investor.value === null);
    const lone = input.kind === 'fund_report' && !heads.some((head) => head.role === 'investor');
    const known = role === 'fund' && (other || lone) && NUMBERED.test(name);
    put(role, named(name, found, known ? null : AT_THE_HEAD));
  }
  const of = (role: Role): ReadFigure => names.get(role) ?? gap();
  return {
    fund: of('fund'),
    investor: of('investor'),
    manager: of('manager'),
    // A fund's report is on the fund, and on none of the companies it lists.
    company: input.kind === 'fund_report' ? gap() : of('company'),
  };
}

/** Why a name is doubted that no label gives. One that is on record is known all the same. */
export const AT_THE_HEAD = 'It stands at the head of the paper, and nothing says whose name it is.';
export const IN_THE_TITLE =
  'It stands in the title, which does not say whether it is the fund or the investor.';
const NUMBERED =
  /\bfund\b|\b(?:[ivx]{1,5}|\d{1,2})\b(?=,? (?:l\.?p\.?|llc|ltd|limited|s\.?c\.?sp|slp|plc)|$)/i;

interface NameFound {
  role: Role;
  name: string;
  found: Found;
  /** The line of the paper it stands on, where a label gives it. */
  at?: number;
  /** The plain words of the label that gives it. */
  label?: string;
  /** Of the fund or of the investor, as nothing beside it says which. */
  open?: boolean;
}

const named = (name: string, { page, quote }: Found, why: string | null): ReadFigure => ({
  value: name,
  unit: null,
  page,
  quote,
  sure: why === null,
  why,
  amount: null,
});

// What is a name.

/** A stop that belongs to a name and ends no sentence. */
const SHORTENED = /\b(?:l\.?p|l\.?l\.?[cp]|inc|ltd|co|corp|cos|s\.a|n\.v|b\.v|s\.p\.a|plc)\.$/i;
/** Words behind a name that are none of it: a defined term, a reference, an account number, an address. */
const TAIL =
  / ?\((?:the|each|together|collectively|"|\u201c|'|\u2018|investor|account|id|ref)|,? (?:reference|ref\.?|investor (?:id|no|number|ref)|account (?:no|number|#|id)|c\/o|attn|attention|including|incl\.?|excluding|net of)\b| ?[|;]/i;
/** "(net of bridge financing)": words in brackets that start small are said about it. */
const ASIDE = / ?\((?=\p{Ll})/u;
/** "The Limited Partners", "Our Investors", "All Members": everybody, and so nobody by name. */
const EVERYBODY =
  /^(?:(?:the|our|all|dear|each|to|of) )*(?:limited partners?|general partners?|investors?|partners?|members?|shareholders?|unitholders?|clients?|(?:whom|who) .*|valued .*|sir.*|madam.*|colleagues?|friends?)\b[^,]{0,3}$/i;
/** Words the other fields of a form are named with: a "name" of nothing else is the next field's label. */
const FIELD_WORDS = new Set(
  (
    'statement notice date number no id type class series currency base period reporting report ' +
    'due issue issued payment settlement effective closing commitment amount status reference ' +
    'account code tax fund investor partner company name legal entity general limited vintage ' +
    'year quarter term purpose description address contact details information summary overview ' +
    'percent ownership interest inception final initial strategy sector industry location ' +
    'country region geography currency domicile stage security instrument cost value fair invested'
  ).split(' '),
);
/** Words the headings inside a report are made of: "Financial highlights", "Trading update". */
const HEADING_WORDS = new Set([
  ...FIELD_WORDS,
  ...(
    'financial result operating operation operational performance highlight key metric kpi ' +
    'capitalization capitalisation capital structure leverage valuation commentary update review ' +
    'outlook trading business executive management discussion and analysis income balance sheet ' +
    'cash flow selected consolidated unaudited audited portfolio market data figure statistic ' +
    'dashboard snapshot glance return covenant liquidity debt strategy table content introduction ' +
    'appendix disclaimer confidential strictly private presentation quarterly monthly annual ' +
    'letter month asset liability profit loss revenue sale earning margin ebitda bridge financing ' +
    'recent event development activity note other additional supplemental schedule comparison ' +
    'budget actual plan variance historical condensed main our your to profile fact tear'
  ).split(' '),
]);
/** "Please wire $500,000 for Sample Beach Co-Invest I, L.P.": a sentence, and no name of anybody. */
const HAS_AMOUNT = /[$\u20ac\u00a3] ?\d|\b\d{1,3}(?:,\d{3})+\b/;
/** "For Capital Calls to Finance Purchases": what money is for, in capitals or not. */
const PURPOSE = /^(?:for|to|by|from|with|used|per|see|pursuant|due|under) /i;
const ADDRESS =
  /\b(?:street|avenue|road|boulevard|suite|floor|p\.?o\.? box|plaza|tel|phone|fax|email|www)\b|@|\b[A-Z]{2} \d{5}\b/i;

/**
 * "Sample Beach Co-Invest I, L.P. as of September 30, 2026" without its time, where what is left
 * ends as a name does: "Exchange rates at September 30, 2026" is a heading.
 */
function besideItsTime(text: string, order: DayOrder | null): string {
  const [own = ''] = besideTimes(text, order);
  return endsName(wordsOf(own).at(-1) ?? '') ? own : text;
}

function nameIn(whole: string, { label, manner }: Sheet): string | null {
  const text = besideItsTime(whole, manner.order);
  const cuts = [TAIL.exec(text)?.index, ASIDE.exec(text)?.index, text.length];
  const name = cutEnd(text.slice(0, Math.min(...cuts.filter((at) => at !== undefined))), BREAKS);
  if (name.length < 2 || name.length > 100 || name.split(' ').length > 14) return null;
  if (!/^["\u201c(]?[\p{Lu}\d]/u.test(name) || !/\p{Lu}/u.test(name)) return null;
  if (EVERYBODY.test(name) || ADDRESS.test(name) || isBareTitle(name)) return null;
  if (HAS_AMOUNT.test(name)) return null;
  if (PURPOSE.test(name) && !FORMS.has(wordsOf(name).at(-1) ?? '')) return null;
  if (plainWords(name).every((word) => HEADING_WORDS.has(word))) return null;
  const said = label(name);
  // A date, a period, a unit and the name of a figure are no names of anybody.
  if (said.name !== null || said.asOf !== null || said.note !== null) return null;
  const isOwner = said.scope !== null || scopeOf(name) !== null;
  return said.when !== null || isOwner || said.total ? null : name;
}

/** Words a name may end on, and so the only ones of a line that is no more than its end. */
export const FORMS: ReadonlySet<string> = new Set(
  'lp llp llc ltd limited inc corp plc gmbh sa sarl scsp sca scs sicav raif bv nv ag kg'.split(' '),
);
const LAST_WORDS = new Set([
  ...FORMS,
  ...(
    'trust fund funds partners partnership holdings holding company vehicle feeder parallel ' +
    'program programme co-invest coinvest series i ii iii iv v vi vii viii ix x xi xii'
  ).split(' '),
]);
/** The words of a name in small letters, without the stops and brackets in them. */
export const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[ ,]+/)
    .map((word) => word.replace(/[.()]/g, ''))
    .filter((word) => word !== '');
/** "Sample Beach Co-Invest I", "... L.P.": whether a name may end on this word. */
export const endsName = (word: string): boolean => LAST_WORDS.has(word) || /^\d{1,4}$/.test(word);
/** "Sample Beach Private Equity Fund of": more of the name is to come. */
const OPEN_END = /(?:[&-]| (?:of|and|for|the))$/i;

/** Where the first words of a name stand, on `lines[index]`. */
interface NameStart {
  index: number;
  /** The piece they stand in. */
  piece: Place;
  /** Whether other words stand before them in that piece: "Investor: Sample Beach Co-Invest I". */
  behind?: boolean;
}

/** Whether words stand under others: set left or centered with them, or under a name behind its label. */
function isUnder({ left, right }: Place, { piece, behind = false }: NameStart): boolean {
  if (Math.abs(left - piece.left) <= 3) return true;
  if (Math.abs(left + right - piece.left - piece.right) <= 12) return true;
  return behind && left > piece.left && left < piece.right;
}

/**
 * A name with the words of the next lines that belong to it: "Sample Beach Fund of" over "Funds
 * II, L.P.". They stand under it with nothing before them, and either the name asks for them or
 * they are no more than what a name ends on.
 */
function wholeName(
  text: string,
  lines: readonly ReadLine[],
  start: NameStart,
  sheet: Sheet,
): { name: string; more: number } | null {
  const first = lines[start.index];
  let whole = text.trim();
  let more = 0;
  while (more < 2) {
    const line = lines[start.index + more + 1];
    const next = line?.pieces[0];
    if (first === undefined || line === undefined || next === undefined || line.prose) break;
    if (line.line.page !== first.line.page || line.at !== first.at + more + 1) break;
    if (next.amount !== null || next.text.includes(':') || !isUnder(next, start)) break;
    if (line.pieces.length > 1 && ROLES.has(meantBy(next.text, sheet))) break;
    const words = wordsOf(next.text);
    const asked = OPEN_END.test(whole) && /^[\p{Lu}\d]/u.test(next.text);
    // "Example Growth Partners III," over "L.P.", and "Example Growth" over "Partners III, L.P."
    const formed = whole.endsWith(',') && FORMS.has(words[0] ?? '');
    const ends = !FORMS.has(wordsOf(whole).at(-1) ?? '') && words.every(endsName);
    if (!asked && !formed && !ends) break;
    whole = together([whole, next.text]);
    more += 1;
  }
  const name = more === 0 ? null : nameIn(whole, sheet);
  if (name !== null) return { name, more };
  const alone = nameIn(text, sheet);
  return alone === null ? null : { name: alone, more: 0 };
}

/** Where words stand in a line, found one after another. */
function placeOf(text: string, words: string, from: number): { from: number; end: number } {
  let cursor = from;
  let start = -1;
  for (const word of words.split(' ')) {
    const found = text.indexOf(word, cursor);
    if (found === -1) continue;
    if (start === -1) start = found;
    cursor = found + word.length;
  }
  return { from: start === -1 ? from : start, end: cursor };
}

// Said by a label.

/** One label with a name for each of several investors, in one account or on pages nothing parts. */
function severalInvestors(labels: readonly NameFound[]): ReadFigure | null {
  const [first, ...others] = labels.filter(({ role }) => role === 'investor');
  const plain = (name: string): string => plainWords(name).join(' ');
  const same = others.filter(({ label }) => label === first?.label);
  const names = new Map(
    [...(first === undefined ? [] : [first]), ...same].map(({ name }) => [plain(name), name]),
  );
  return names.size > 1 ? severalNames([...names.values()]) : null;
}

/** "Prepared for Sample Beach Co-Invest I", with no colon and no gap between the two. */
const RUN_ON =
  /^((?:statement )?prepared for|(?:capital account )?statement for|for the account of|to|investor|limited partner|general partner|portfolio company)\s+(?=[\p{Lu}\d])/iu;

function labelled(lines: readonly ReadLine[], { sheet, kind }: NamesInput): NameFound[] {
  return lines.flatMap((line, index) => {
    const { pieces } = line;
    // "Limited Partner: Sample Beach Co-Invest I, L.P. as of September 30, 2026": long, no sentence.
    const isTimed = pieces.some(
      ({ text }) => text.includes(':') && besideItsTime(text, sheet.manner.order) !== text,
    );
    if (line.prose && !isTimed) return [];
    return pieces.flatMap((piece, place): NameFound[] => {
      if (piece.amount !== null) return [];
      const colon = piece.text.indexOf(':');
      const whole = colon !== -1 || ROLES.has(meantBy(piece.text, sheet));
      const run = whole ? null : (RUN_ON.exec(piece.text)?.[1] ?? null);
      const head = run ?? (colon === -1 ? piece.text : piece.text.slice(0, colon));
      const key = meantBy(head, sheet);
      const role = INVESTMENT.has(key)
        ? kind === 'capital_account'
          ? 'fund'
          : 'company'
        : (ROLES.get(key) ?? (run === null ? undefined : 'investor'));
      if (role === undefined || endsNameAbove(lines[index - 1], piece)) return [];
      const rest = piece.text.slice(run === null ? colon + 1 : run.length).trim();
      const inside = (run !== null || colon !== -1) && rest !== '';
      if (!inside && areHeadings(lines, index, pieces.slice(place, place + 2))) return [];
      const next = pieces[place + 1];
      const beside = inside ? rest : next?.amount === null ? next.text : null;
      const start = { index, piece: inside ? piece : (next ?? piece), behind: inside };
      const name = beside === null ? null : wholeName(beside, lines, start, sheet)?.name;
      if (beside !== null && name !== null && name !== undefined) {
        if (run !== null && !ENTITY.test(name)) return [];
        const { end } = placeOf(
          line.line.text,
          nameIn(beside, sheet) ?? beside,
          inside ? piece.from + head.length : (next?.from ?? 0),
        );
        const found = quoteOf(sheet.paper.lines, [], line.at, { from: piece.from, end });
        const place = { page: line.line.page, quote: found };
        return [{ role, name, found: place, label: key, at: line.at }];
      }
      return inside ? [] : under(lines, index, piece, role, sheet);
    });
  });
}

/** "Fund" set over a column of figures and our own name over the next one: no field and its answer. */
const areHeadings = (
  lines: readonly ReadLine[],
  index: number,
  pieces: readonly Piece[],
): boolean =>
  pieces.every((piece) => {
    const figure = figureUnder(lines, index, piece);
    return figure !== null && isSetOver(piece, figure);
  });

/** "Example Growth Partners III," with its "L.P." on the next line, or "III, L.P.": it labels nothing. */
const endsNameAbove = (above: ReadLine | undefined, { left, right, text }: Piece): boolean =>
  (NUMBERED_END.test(text) && wordsOf(text).every(endsName)) ||
  (LEGAL.test(text) &&
    above?.pieces.some(
      (piece) => piece.left < right && piece.right > left && piece.text.endsWith(','),
    ) === true);
const LEGAL = /^l\.?p\.?$/i;
const NUMBERED_END = /\b(?:[ivx]{1,5}|\d{1,4}),? l\.?p\.?$/i;

/** A label over its name, as cards and rows of fields have them. */
function under(
  lines: readonly ReadLine[],
  index: number,
  label: Piece,
  role: Role,
  sheet: Sheet,
): NameFound[] {
  const above = lines[index];
  const line = lines[index + 1];
  if (above === undefined || line?.line.page !== above.line.page || line.prose) return [];
  const piece = line.pieces.find(({ left, right }) => left < label.right && right > label.left);
  if (piece?.amount !== null) return [];
  const { name, more } = wholeName(piece.text, lines, { index: index + 1, piece }, sheet) ?? {};
  if (name === undefined || more === undefined || !ENTITY.test(name)) return [];
  // Several names one under the other are a list, and the label over them is a heading.
  const further = lines[index + 2 + more]?.pieces.find(
    ({ left, right }) => left < piece.right && right > piece.left,
  );
  if (line.figures && further?.amount === null) return [];
  const place = placeOf(line.line.text, nameIn(piece.text, sheet) ?? piece.text, piece.from);
  const words = [{ at: above.at, text: label.text, from: label.from }];
  const quote = quoteOf(sheet.paper.lines, words, line.at, place);
  return [{ role, name, found: { page: line.line.page, quote }, at: above.at }];
}

/** A line that gives the name of an investor over what is said of its account. */
export interface InvestorMark {
  name: string;
  at: number;
  found: Found;
}

/**
 * Where a paper goes over from the account of one investor to that of the next: one label with a
 * name for each ("Investor: Sample Beach Co-Invest I, L.P."), or names that stand alone, each over
 * figures of its own. None where the paper names one.
 */
export function investorMarks(input: NamesInput): InvestorMark[] {
  const { sheet, title, bank } = input;
  const lines = sheet.lines.filter(({ at }) => !bank.has(at));
  const labels = labelled(lines, input).filter(({ role }) => role === 'investor');
  const said = labels
    .filter(({ label }) => label === labels[0]?.label)
    .flatMap(({ name, at, found }) => (at === undefined ? [] : [{ name, at, found }]));
  if (areSeveral(said)) return said;
  const alone = namesAlone(lines, title, sheet).filter(
    ({ name }) => ENTITY.test(name) && !SERVICE.test(name) && !FIRM.test(name),
  );
  const over = alone.filter(({ at }, index) => {
    const next = alone[index + 1]?.at ?? Infinity;
    return lines.some((line) => line.at > at && line.at < next && line.figures);
  });
  return areSeveral(over) ? over : [];
}
const areSeveral = (marks: readonly { name: string }[]): boolean =>
  new Set(marks.map(({ name }) => keyOf(name))).size > 1;

/** Whether what stands over a column or in front of a line is somebody's name. */
export const namesSomebody = (text: string, sheet: Sheet): boolean => nameIn(text, sheet) !== null;

// Said in a sentence.

const TERMS: readonly [Role, RegExp][] = [
  ['fund', /\((?:the |each,? a )?["\u201c](?:the )?(?:Fund|Partnership|Vehicle)["\u201d]/],
  [
    'manager',
    /\((?:the )?["\u201c](?:the )?(?:General Partner|Manager|Investment Manager|Sponsor|GP)["\u201d]/,
  ],
  ['investor', /\((?:the )?["\u201c](?:the )?(?:Investor|Limited Partner|Subscriber)["\u201d]/],
  ['company', /\((?:the )?["\u201c](?:the )?(?:Company|Portfolio Company|Issuer)["\u201d]/],
];
const SIGNED =
  /\bBy:? (.{3,90}?),? (?:its|as|acting as) (?:sole |managing )?(?:General Partner|Manager|Investment Manager)\b/i;

function inSentences(lines: readonly ReadLine[]): NameFound[] {
  return paragraphsOf(lines).flatMap((paragraph) => {
    const { text, page } = paragraph;
    const foundAt = (from: number, words: string): Found => ({
      page,
      quote: shortened(printed(paragraph, from, from + words.length)),
    });
    const terms = TERMS.flatMap(([role, term]): NameFound[] => {
      const { index } = term.exec(text) ?? { index: 0 };
      const name = nameBefore(text.slice(0, index));
      return name === null
        ? []
        : [{ role, name, found: foundAt(text.lastIndexOf(name, index), name) }];
    });
    const signed = SIGNED.exec(text);
    const name = signed?.[1] === undefined ? null : nameBefore(signed[1]);
    if (name !== null && signed !== null)
      terms.push({ role: 'manager', name, found: foundAt(signed.index, signed[0]) });
    return terms;
  });
}

const OFFICE =
  /^(?:(?:its|as|acting as) )?(?:the )?(?:sole |managing )?(?:general partner|manager|investment manager|managing member)(?: of .*)?$/i;

/** A name with "General Partner" under it, as a letter is signed. */
function atTheEnd(lines: readonly ReadLine[], { sheet }: NamesInput): NameFound[] {
  return lines.flatMap((line, index): NameFound[] => {
    const above = lines[index - 1];
    if (above?.at !== line.at - 1 || !OFFICE.test(line.line.text)) return [];
    const [only] = above.pieces;
    if (only === undefined || above.pieces.length > 1 || above.line.page !== line.line.page)
      return [];
    const name = nameIn(only.text.replace(/^by:? /i, ''), sheet);
    if (name === null || !ENTITY.test(name)) return [];
    const quote = shortened(`${only.text} ${line.line.text}`);
    return [{ role: 'manager', name, found: { page: line.line.page, quote } }];
  });
}

// Said by what the money is for.

const ROWS = {
  capital_call:
    /^(?:(?:new |follow[- ]on |add[- ]on |bridge )?investments? in(?:to)?|(?:acquisition|purchase) of) /i,
  distribution:
    /^(?:less:? )?(?:(?:cash )?distributions? (?:of (?:sale |exit )?proceeds )?from|(?:sale |exit )?proceeds from(?: the)?(?: sale of)?|(?:partial )?sale of|exit of|dividends? from|income from) /i,
};
const IN_WORDS =
  /\b(?:investments? in(?:to)?|acquisition of|sale of|exit (?:of|from)|disposition of|disposal of|recapitali[sz]ation of|refinancing of|proceeds (?:of|from)|dividend from) (?=[A-Z])/g;

/** Parts of a notice that are about a company, where fees and taxes are about something else. */
const OF_A_COMPANY: ReadonlySet<Concept> = new Set<Concept>([
  'investments',
  'return_of_capital',
  'realized_gain',
  'income',
]);
const DEAL =
  /^(?:(?:the )?(?:partial |full )?(?:sale|exit|purchase|acquisition|realization|disposal|recapitalization) (?:of|from) |(?:new |follow[- ]on )?(?:investments? )?in(?:to)? )/i;

/** "Acquisition of Portfolio Companies": companies, and none by name. */
const ANY_COMPANY =
  /^(?:(?:new|existing|additional|other|certain|the|our|portfolio) )*(?:compan(?:y|ies)|investments?|assets?|securities|interests?|properties|loans?|businesses)$/i;

/** The company a line of a notice is about, and whether the line says that it was bought or sold. */
function companyOn(
  text: string,
  leads: RegExp,
  { sheet, nameOf }: { sheet: Sheet; nameOf: (words: string) => string | null },
): { name: string; deal: boolean } | null {
  const lead = leads.exec(text)?.[0];
  const { about, name: part } = sheet.label(text);
  const deal = about === null ? null : (DEAL.exec(about)?.[0] ?? null);
  const words =
    lead !== undefined
      ? text.slice(lead.length)
      : about !== null && part !== null && OF_A_COMPANY.has(part.concept)
        ? about.slice(deal?.length ?? 0)
        : null;
  const name = words === null || ANY_COMPANY.test(words) ? null : nameOf(words);
  if (name === null || !/^[\p{Lu}\d]/u.test(name)) return null;
  if (lead !== undefined || deal !== null) return { name, deal: true };
  // "Return of capital - Cash" and "Income: Dividends" name nobody.
  return /^\p{Lu}\S* (?:\S+ )*\p{Lu}\S*$/u.test(name) ? { name, deal: false } : null;
}

/** The one company a notice calls for or pays out from. */
function movedBy(lines: readonly ReadLine[], { sheet, kind }: NamesInput): ReadFigure | null {
  const leads = kind === 'distribution' ? ROWS.distribution : ROWS.capital_call;
  const all = lines.flatMap(({ line, pieces, prose }, index) =>
    prose
      ? []
      : pieces.flatMap((piece) => {
          const start = { index, piece, behind: true };
          const nameOf = (words: string): string | null =>
            wholeName(words, lines, start, sheet)?.name ?? null;
          const found = companyOn(piece.text, leads, { sheet, nameOf });
          if (found === null) return [];
          return [{ ...found, found: { page: line.page, quote: shortened(piece.text) } }];
        }),
  );
  const deals = all.filter(({ deal }) => deal);
  const inRows = deals.length > 0 ? deals : all;
  const [row] = inRows;
  if (row !== undefined) {
    const names = [...new Set(inRows.map(({ name }) => name))];
    if (names.length === 1)
      return named(
        row.name,
        row.found,
        row.deal ? null : 'A line of the notice names it, and does not say that it is the company.',
      );
    return gap(
      ended(`The paper names ${String(names.length)} companies: ${listed(names)}`),
      row.found,
    );
  }
  const said = paragraphsOf(lines).flatMap((paragraph) =>
    [...paragraph.text.matchAll(IN_WORDS)].flatMap(({ index, 0: lead }): NameFound[] => {
      const name = nameAfter(paragraph.text.slice(index + lead.length));
      if (name === null || nameIn(name, sheet) === null) return [];
      const quote = printed(paragraph, index, index + lead.length + name.length);
      return [{ role: 'company', name, found: { page: paragraph.page, quote: shortened(quote) } }];
    }),
  );
  const [first] = said;
  if (first === undefined || said.some(({ name }) => name !== first.name)) return null;
  return named(first.name, first.found, 'A sentence names it, and no label says what it is.');
}

/** The capitalized words a text starts with. */
function nameAfter(text: string): string | null {
  const words = text.split(' ');
  let count = 0;
  while (count < words.length) {
    const word = words[count] ?? '';
    if (!/^[\p{Lu}\d&]/u.test(word) && !(count > 0 && JOINING.has(word))) break;
    count += 1;
    // "Trial Cedar Holdings, Inc. It is": a comma before the form of a company ends no name, and
    // the form does.
    const [own = '', next = ''] = [word, words[count] ?? ''].map((one) => wordsOf(one)[0] ?? '');
    if (FORMS.has(own) && !FORMS.has(next)) break;
    if (
      (/[,;:)]$/.test(word) && !FORMS.has(next)) ||
      (/[.]$/.test(word) && !/^(?:L\.P|S\.A|Inc|Ltd|Co|Corp)\.$/.test(word))
    )
      break;
  }
  while (count > 0 && JOINING.has(words[count - 1] ?? '')) count -= 1;
  const whole = cutEnd(words.slice(0, count).join(' '), ' ,;:)');
  const name = SHORTENED.test(whole) ? whole : cutEnd(whole, ' ,;:.)');
  return name.length > 3 && /[a-z]/.test(name) ? name : null;
}

const JOINING = new Set(['of', 'and', '&', 'de', 'la', 'le', 'for', 'the']);

/** What a name stands behind and is no part of it: the agreement it is in, the office held for it. */
const LEADING =
  /^(?:.*\b(?:agreement|section|article|clause|notice|behalf|statement|report|terms|interests?)|(?:(?:the|a|each|sole|managing) )*(?:limited partnership|(?:general|limited) partners?|(?:investment |managing )?(?:manager|member|adviser|advisor)|administrator))$/i;

/** "the Agreement of Limited Partnership of Example Birch Growth Fund II, L.P." without the agreement. */
function pastOffice(name: string): string {
  const parts = name.split(/ (?=(?:of|for|in|to) )/);
  const last = parts.findLastIndex((part) => LEADING.test(part.replace(/^(?:of|for|in|to) /, '')));
  return cutStart(parts.slice(last + 1).join(' '), ' ').replace(/^(?:of|for|in|to) (?:the )?/, '');
}

/** The capitalized words that end a text: "... of Example Growth Partners III, L.P." */
function nameBefore(text: string): string | null {
  const words = text.trim().split(' ');
  let from = words.length;
  while (from > 0) {
    const word = words[from - 1] ?? '';
    const ends = from < words.length && /[a-z]{3}[.;!?]$|:$|["\u201d]|\)[,;.]$/.test(word);
    if (ends || !(/^["\u201c(]?[\p{Lu}\d&]/u.test(word) || JOINING.has(word))) break;
    from -= 1;
  }
  while (from < words.length && JOINING.has((words[from] ?? '').toLowerCase())) from += 1;
  const name = pastOffice(cutEnd(words.slice(from).join(' '), ' ,;:'));
  return name.length > 3 && /[a-z]/i.test(name) ? name : null;
}

// Said by the title.

const SUBJECT = /^(?:re|ref|reference|subject) ?[:.] ?/i;
/** Words of a title before its phrase that are about its time and not its name. */
const TIME =
  /^(?:q[1-4]|[1-4]q|h[12]|quarter|draft|final|revised|net|individual|quarterly|annual|interim|(?:19|20)\d{2})[,']?$/i;
/** What a title says behind its kind before it names anybody: "Notice No. 7", "(Q2 2026)", "Activity Summary". */
const NUMBER =
  /^ ?(?:(?:(?:activity|balances?|details?|overview|report|summary) ){1,3}(?=(?:for|of) )|(?:(?:notice|letter|request|statement)\b ?)?(?:(?:no|number)\b\.? ?|# ?)?\d*(?: ?\([^()]{2,40}\))?)/i;
/** What a title goes on with on the line under it. */
const GOES_ON = /^(?:for|of|to) (?:the )?\p{Lu}/u;
const ALL_OF =
  /^(?:the|all|our) (?:limited )?(?:partners|investors|members|shareholders) (?:of|in) /i;

/**
 * Whose name stands in a title behind the kind of the paper, or null where nothing says whether it
 * is the fund or the investor: "Capital Call Notice No. 7 - Example Growth Partners III, L.P."
 */
function roleBehind(lead: string, { kind: paper }: NamesInput, title: Title): Role | null {
  if (lead === 'to') return 'investor';
  if (title.kind === 'capital_account' && (lead === 'for' || lead === 'of')) return 'investor';
  if (paper === 'company_report') return 'company';
  return paper === 'fund_report' || (lead !== 'for' && lead !== '') ? 'fund' : null;
}

function inTitle(input: NamesInput): NameFound[] {
  const { sheet, title, kind: paper } = input;
  if (title === null) return [];
  const { text, phrase, page, kind } = title;
  const subject = SUBJECT.exec(text)?.[0].length ?? 0;
  // "Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I": the time is no part of it.
  const partsOf = (from: number, end: number): string[] =>
    besideTimes(text.slice(from, end), sheet.manner.order);
  const over = partsOf(subject, phrase.from).findLast((part) => part.trim() !== '') ?? '';
  const before = cutEnd(over, BREAKS).split(' ');
  while (TIME.test(before[before.length - 1] ?? '')) before.pop();
  const [next = '', ...later] = partsOf(phrase.end, text.length);
  const same = [next.replace(NUMBER, ''), ...later].map((part) => cutStart(part, BREAKS));
  // "Capital Account Statement" over "for Sample Beach Co-Invest I, L.P.": the title goes on.
  const under = sheet.lines.find(({ at }) => at === title.at + 1)?.line;
  const goesOn =
    under?.page === page && GOES_ON.test(under.text) && same.every((part) => part === '');
  const behind = goesOn ? besideTimes(under.text, sheet.manner.order) : same;
  const main: Role = paper === 'company_report' ? 'company' : 'fund';
  // "Distribution of proceeds from Trial Cedar Holdings" names what was sold, and not who pays.
  const sold = kind === 'distribution' && behind.some((part) => /\bfrom\b/i.test(part));
  const nameOf = (part: string, whose: Role | null, printedIn = text): NameFound[] => {
    const name = part === '' ? null : nameIn(part, sheet);
    if (name === null || (whose !== 'company' && !ENTITY.test(name))) return [];
    const found = { page, quote: shortened(printedIn) };
    return [{ role: whose ?? main, name, found, open: whose === null }];
  };
  const behindIt = (part: string): NameFound[] => {
    const [, lead = '', after = part] = /^(for|of|on|to|from|in|by|under) (.*)$/i.exec(part) ?? [];
    const role = ALL_OF.test(after) ? main : roleBehind(lead.toLowerCase(), input, title);
    return nameOf(after.replace(ALL_OF, ''), role, goesOn ? under.text : text);
  };
  return [...nameOf(before.join(' '), main), ...(sold ? [] : behind.flatMap(behindIt))];
}

// Said by a column or a group of rows.

/** The one name over our own column, or over the only account the paper lists; of several, none. */
function accountOf(strips: readonly Strip[], sheet: Sheet): ReadFigure | null {
  const named = strips.flatMap(({ owner, account, facts, total }) => {
    const [first] = facts;
    if (first === undefined || total || (owner !== 'ours' && owner !== 'unknown')) return [];
    const over = first.heading.owner ?? nameOver(first);
    const name = owner === 'ours' ? (over ?? account) : account;
    if (name === null) return [];
    return [{ name, page: first.found.page, owner }];
  });
  const ours = named.filter(({ owner }) => owner === 'ours');
  const names = [...new Set((ours.length > 0 ? ours : named).map(({ name }) => name))];
  const [only] = ours.length > 0 ? ours : named;
  if (only === undefined || names.some((name) => nameIn(name, sheet) === null)) return null;
  const { name, page } = only;
  return names.length === 1
    ? nameFigure(name, { page, quote: shortened(name) })
    : severalNames(names);
}
/** Why a paper that lists several accounts is for none of them by itself. */
export function severalNames(names: readonly string[]): ReadFigure {
  const all = names.length > 4 ? [...names.slice(0, 3), 'others'] : names;
  return gap(ended(`The paper lists ${String(names.length)} accounts: ${listed(all)}`));
}
/** A name that is known for the one it is. */
export const nameFigure = (name: string, found: Found): ReadFigure => named(name, found, null);

// Standing at the head of the paper.

/** Words that make a name the name of a fund, a vehicle or a firm. */
const ENTITY =
  /\b(?:funds?|partners|partnership|l\.?p\.?|llc|l\.l\.c\.?|llp|ltd|limited|inc|corp|plc|gmbh|s\.?a\.?r\.?l|s\.?c\.?sp|s\.?c\.?a|sicav|sicar|capital|holdings?|co-invest(?:ment)?|ventures?|equity|opportunit(?:y|ies)|trust|vehicle|program(?:me)?|feeder|parallel|investors?|growth|buyout|credit|infrastructure|company|group|pension|foundation|endowment|[ivx]{1,5})\b/i;
const FIRM = /\b(?:management|advis[oe]rs?|gp)\b/i;
const SERVICE = /\b(?:services|administrat\w*|trust company|bank|solutions)\b/i;
const HEAD_LINES = 10;

/** The names that stand by themselves on some lines, each with the end of it on the line below. */
function namesAlone(
  lines: readonly ReadLine[],
  title: Title | null,
  sheet: Sheet,
): { name: string; at: number; found: Found }[] {
  let covered = -1;
  return lines.flatMap(({ line, pieces, at }, index) => {
    if (at === title?.at || pieces.length > 2 || index <= covered) return [];
    return pieces.flatMap((piece) => {
      const { text } = piece;
      const whole = text.includes(':') ? null : wholeName(text, lines, { index, piece }, sheet);
      if (whole === null) return [];
      covered = Math.max(covered, index + whole.more);
      // A text that ends on a mark is a sentence or a part of an address, unless a name goes on.
      if (whole.more === 0 && /[.,:;]$/.test(text.replace(SHORTENED, ''))) return [];
      const quote = shortened(whole.more === 0 ? whole.name : text);
      return [{ name: whole.name, at, found: { page: line.page, quote } }];
    });
  });
}

function atTheHead(
  all: readonly ReadLine[],
  title: Title | null,
  known: ReadonlyMap<Role, ReadFigure>,
  { sheet, kind }: NamesInput,
): NameFound[] {
  const first = title?.page ?? all[0]?.line.page;
  const lines = all.filter(({ line }) => line.page === first).slice(0, HEAD_LINES);
  // The title is no sentence, however long, and nor is a line of nothing but times.
  const isHead = ({ at, line }: ReadLine): boolean =>
    at === title?.at ||
    besideTimes(line.text, sheet.manner.order).every((part) => part.trim() === '');
  const stop = lines.findIndex((line) => line.figures || (line.prose && !isHead(line)));
  const taken = new Set([...known.values()].map(({ value }) => value));
  const alone = namesAlone(stop === -1 ? lines : lines.slice(0, stop), title, sheet).filter(
    ({ name }) => !taken.has(name) && !SERVICE.test(name),
  );
  const placesOf = (one: string): number[] =>
    alone.flatMap(({ name }, index) => (name === one ? [index] : []));
  // A name set over the title and again under it is one name.
  const single = alone.filter(({ name }, index) => placesOf(name)[0] === index);
  // "Retail | Wholesale" over figures stands by itself as well, and is what those are of.
  const over = new Set(sheet.tables.flatMap(({ headings }) => headings.map(wordsOver)));
  const free = single.filter(({ name }) => !over.has(name) || placesOf(name).length > 1);
  const heads = free.length > 0 ? free : single;
  const firms = heads.filter(({ name }) => FIRM.test(name) && !/\bfund\b/i.test(name));
  const others = heads.filter((head) => !firms.includes(head));
  const out: NameFound[] = firms.slice(0, 1).map((head) => ({ role: 'manager', ...head }));
  const entities = others.filter(({ name }) => ENTITY.test(name));
  const below = others.filter(({ at }) => title !== null && at > title.at);
  if (kind === 'company_report') {
    const near = below.length > 0 ? below : others;
    const company = near.find((head) => !NUMBERED.test(head.name)) ?? near[0];
    if (company !== undefined && !known.has('company')) out.push({ role: 'company', ...company });
    const fund = entities.find((head) => head !== company);
    if (fund !== undefined) out.push({ role: 'fund', ...fund });
    return out;
  }
  const [one, two] = entities;
  if (one !== undefined) out.push({ role: known.has('fund') ? 'investor' : 'fund', ...one });
  if (two !== undefined && !known.has('fund')) out.push({ role: 'investor', ...two });
  return out;
}
