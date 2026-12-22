import type { ReadLine } from './lines.js';
import type { Title } from './kind.js';
import { paragraphsOf } from './prose.js';
import { quoteOf, shortened } from './quotes.js';
import { gap } from './reading.js';
import type { Found, ReadFigure } from './reading.js';
import type { Sheet } from './sheet.js';
import { nameOver } from './strips.js';
import type { Strip } from './strips.js';
import { plainWords } from './words.js';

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
/** "Investment" is the company on a notice and on a company's report, and the fund on a statement. */
const INVESTMENT = new Set(['investment', 'investment name', 'name of investment'].map(keyOf));

interface NamesInput {
  sheet: Sheet;
  strips: readonly Strip[];
  title: Title | null;
  /** What "Investment:" names on this kind of paper. */
  investment: 'fund' | 'company';
  /** The paper is about one company, whose name may stand under its title. */
  ofCompany: boolean;
  /** The lines that say where to pay. */
  bank: ReadonlySet<number>;
}

export function namesOf(input: NamesInput): PaperNames {
  const { strips, title } = input;
  const lines = input.sheet.lines.filter(({ at }) => !input.bank.has(at));
  const names = new Map<Role, ReadFigure>();
  const put = (role: Role, figure: ReadFigure): void => {
    if (!names.has(role)) names.set(role, figure);
  };
  for (const { role, name, found } of [
    ...labelled(lines, input),
    ...inSentences(lines),
    ...inTitle(input),
  ])
    put(role, named(name, found, null));
  const account = accountOf(strips);
  if (account !== null) put('investor', account);
  for (const { role, name, found } of atTheHead(lines, title, names, input))
    put(
      role,
      named(name, found, 'It stands at the head of the paper, and nothing says whose name it is.'),
    );
  const of = (role: Role): ReadFigure => names.get(role) ?? gap();
  return {
    fund: of('fund'),
    investor: of('investor'),
    manager: of('manager'),
    company: of('company'),
  };
}

interface NameFound {
  role: Role;
  name: string;
  found: Found;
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

/** Words behind a name that are none of it: a defined term, a reference, an account number, an address. */
const TAIL =
  / ?\((?:the|each|together|collectively|"|\u201c|'|\u2018|investor|account|id|ref)|,? (?:reference|ref\.?|investor (?:id|no|number|ref)|account (?:no|number|#|id)|c\/o|attn|attention)\b| ?[|;]/i;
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
    'percent ownership interest inception final initial strategy sector industry location'
  ).split(' '),
);
const ADDRESS =
  /\b(?:street|avenue|road|boulevard|suite|floor|p\.?o\.? box|plaza|tel|phone|fax|email|www)\b|@|\b[A-Z]{2} \d{5}\b/i;

function nameIn(text: string, { label }: Pick<Sheet, 'label'>): string | null {
  const cut = TAIL.exec(text);
  const name = cutEnd(cut === null ? text : text.slice(0, cut.index), BREAKS);
  if (name.length < 2 || name.length > 100 || name.split(' ').length > 14) return null;
  if (!/^["\u201c(]?[\p{Lu}\d]/u.test(name) || !/\p{Lu}/u.test(name)) return null;
  if (EVERYBODY.test(name) || ADDRESS.test(name)) return null;
  if (plainWords(name).every((word) => FIELD_WORDS.has(word))) return null;
  const said = label(name);
  // A date, a period and the name of a figure are no names of anybody.
  if (said.name !== null || said.asOf !== null) return null;
  return said.when !== null || said.scope !== null || said.total ? null : name;
}

/** What parts a name from what stands beside it. */
const BREAKS = ' ,;:|-\u2013\u2014';
/** A text without some marks at its end, and without them at its start. */
function cutEnd(text: string, marks: string): string {
  let end = text.length;
  while (end > 0 && marks.includes(text[end - 1] ?? '')) end -= 1;
  return text.slice(0, end);
}
function cutStart(text: string, marks: string): string {
  let from = 0;
  while (from < text.length && marks.includes(text[from] ?? '')) from += 1;
  return text.slice(from);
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

/** "Prepared for Sample Beach Co-Invest I", with no colon and no gap between the two. */
const RUN_ON =
  /^((?:statement )?prepared for|(?:capital account )?statement for|for the account of|to|investor|limited partner|general partner|portfolio company)\s+(?=[\p{Lu}\d])/iu;

function labelled(lines: readonly ReadLine[], { sheet, investment }: NamesInput): NameFound[] {
  return lines.flatMap((line, index) => {
    if (line.prose) return [];
    const { pieces } = line;
    return pieces.flatMap((piece, place): NameFound[] => {
      if (piece.amount !== null) return [];
      const colon = piece.text.indexOf(':');
      const whole = colon !== -1 || ROLES.has(keyOf(piece.text));
      const run = whole ? null : (RUN_ON.exec(piece.text)?.[1] ?? null);
      const head = run ?? (colon === -1 ? piece.text : piece.text.slice(0, colon));
      const key = keyOf(head);
      const role = INVESTMENT.has(key)
        ? investment
        : (ROLES.get(key) ?? (run === null ? undefined : 'investor'));
      if (role === undefined) return [];
      const rest = piece.text.slice(run === null ? colon + 1 : run.length).trim();
      const inside = (run !== null || colon !== -1) && rest !== '';
      const next = pieces[place + 1];
      const beside = inside ? rest : next?.amount === null ? next.text : null;
      const name = beside === null ? null : nameIn(beside, sheet);
      if (name !== null) {
        if (run !== null && !ENTITY.test(name)) return [];
        const { end } = placeOf(
          line.line.text,
          name,
          inside ? piece.from + head.length : (next?.from ?? 0),
        );
        const found = quoteOf(sheet.paper.lines, [], line.at, { from: piece.from, end });
        return [{ role, name, found: { page: line.line.page, quote: found } }];
      }
      return inside ? [] : under(lines, index, piece, role, sheet);
    });
  });
}

/** A label over its name, as cards and rows of fields have them. */
function under(
  lines: readonly ReadLine[],
  index: number,
  label: ReadLine['pieces'][number],
  role: Role,
  sheet: Sheet,
): NameFound[] {
  const above = lines[index];
  const line = lines[index + 1];
  if (above === undefined || line?.line.page !== above.line.page || line.prose) return [];
  const piece = line.pieces.find(({ left, right }) => left < label.right && right > label.left);
  if (piece?.amount !== null) return [];
  const name = nameIn(piece.text, sheet);
  if (name === null || !ENTITY.test(name)) return [];
  const place = placeOf(line.line.text, name, piece.from);
  const words = [{ at: above.at, text: label.text, from: label.from }];
  const quote = quoteOf(sheet.paper.lines, words, line.at, place);
  return [{ role, name, found: { page: line.line.page, quote } }];
}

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
  return paragraphsOf(lines).flatMap(({ text, page }) => {
    const terms = TERMS.flatMap(([role, term]): NameFound[] => {
      const found = term.exec(text);
      const name = found === null ? null : nameBefore(text.slice(0, found.index));
      return name === null ? [] : [{ role, name, found: { page, quote: shortened(name) } }];
    });
    const signed = SIGNED.exec(text);
    const name = signed?.[1] === undefined ? null : nameBefore(signed[1]);
    if (name !== null && signed !== null)
      terms.push({ role: 'manager', name, found: { page, quote: shortened(signed[0]) } });
    return terms;
  });
}

const JOINING = new Set(['of', 'and', '&', 'de', 'la', 'le', 'for', 'the']);

/** The capitalized words that end a text: "... of Example Growth Partners III, L.P." */
function nameBefore(text: string): string | null {
  const words = text.trim().split(' ');
  let from = words.length;
  while (from > 0) {
    const word = words[from - 1] ?? '';
    const ends = from < words.length && /[a-z]{3}[.;:!?]$|["\u201d]|\)[,;.]$/.test(word);
    if (ends || !(/^["\u201c(]?[\p{Lu}\d&]/u.test(word) || JOINING.has(word))) break;
    from -= 1;
  }
  while (from < words.length && JOINING.has((words[from] ?? '').toLowerCase())) from += 1;
  const name = cutEnd(words.slice(from).join(' '), ' ,;:');
  return name.length > 3 && /[a-z]/i.test(name) ? name : null;
}

// Said by the title.

const SUBJECT = /^(?:re|ref|reference|subject) ?[:.] ?/i;
/** Words of a title before its phrase that are about its time and not its name. */
const TIME =
  /^(?:q[1-4]|[1-4]q|h[12]|quarter|draft|final|revised|net|individual|quarterly|annual|interim|(?:19|20)\d{2})[,']?$/i;
const NUMBER = /^ ?(?:(?:no|number)\b\.? ?|# ?)?\d*/i;

function inTitle({ sheet, title, ofCompany }: NamesInput): NameFound[] {
  if (title === null) return [];
  const { text, phrase, page, kind } = title;
  const subject = SUBJECT.exec(text)?.[0].length ?? 0;
  const before = cutEnd(text.slice(subject, phrase.from), BREAKS).split(' ');
  while (TIME.test(before[before.length - 1] ?? '')) before.pop();
  const behind = text.slice(phrase.end).replace(NUMBER, '');
  const main: Role = ofCompany ? 'company' : 'fund';
  const forWhom = kind === 'capital_account' && /^ ?(?:for|of) /i.test(behind);
  // "Distribution of proceeds from Trial Cedar Holdings" names what was sold, and not who pays.
  const sold = kind === 'distribution' && /\bfrom\b/i.test(behind);
  const second: Role | null = forWhom ? 'investor' : sold ? null : main;
  const after = cutStart(behind, BREAKS).replace(/^(?:for|of|to|from) /i, '');
  const parts: [Role | null, string][] = [
    [main, before.join(' ')],
    [second, after],
  ];
  return parts.flatMap(([role, part]): NameFound[] => {
    const name = role === null || part === '' ? null : nameIn(part, sheet);
    if (name === null || role === null || (role !== 'company' && !ENTITY.test(name))) return [];
    return [{ role, name, found: { page, quote: shortened(text) } }];
  });
}

// Said by a column or a group of rows.

/** The one name over our own column, or over the only account the paper lists. */
function accountOf(strips: readonly Strip[]): ReadFigure | null {
  const named = strips.flatMap(({ owner, account, facts, total }) => {
    const [first] = facts;
    if (first === undefined || total || (owner !== 'ours' && owner !== 'unknown')) return [];
    const over = nameOver(first);
    const name = owner === 'ours' ? (over ?? account) : account;
    if (name === null) return [];
    return [{ name, page: first.found.page, owner }];
  });
  const ours = named.filter(({ owner }) => owner === 'ours');
  const names = new Set((ours.length > 0 ? ours : named).map(({ name }) => name));
  const [only] = ours.length > 0 ? ours : named;
  if (only === undefined || names.size !== 1 || !/\p{Lu}/u.test(only.name)) return null;
  return nameFigure(only.name, only.page);
}
const nameFigure = (name: string, page: number): ReadFigure =>
  named(name, { page, quote: shortened(name) }, null);

// Standing at the head of the paper.

/** Words that make a name the name of a fund, a vehicle or a firm. */
const ENTITY =
  /\b(?:funds?|partners|partnership|l\.?p\.?|llc|l\.l\.c\.?|llp|ltd|limited|inc|corp|plc|gmbh|s\.?a\.?r\.?l|s\.?c\.?sp|s\.?c\.?a|sicav|sicar|capital|holdings?|co-invest(?:ment)?|ventures?|equity|opportunit(?:y|ies)|trust|vehicle|program(?:me)?|feeder|parallel|investors?|growth|buyout|credit|infrastructure|company|group|pension|foundation|endowment|[ivx]{1,5})\b/i;
const FIRM = /\b(?:management|advis[oe]rs?|gp)\b/i;
const SERVICE = /\b(?:services|administrat\w*|trust company|bank|solutions)\b/i;
const HEAD_LINES = 10;

function atTheHead(
  all: readonly ReadLine[],
  title: Title | null,
  known: ReadonlyMap<Role, ReadFigure>,
  { sheet, ofCompany }: NamesInput,
): NameFound[] {
  const first = title?.page ?? 1;
  const lines = all.filter(({ line }) => line.page === first).slice(0, HEAD_LINES);
  const stop = lines.findIndex(({ prose, figures }) => prose || figures);
  const taken = new Set([...known.values()].map(({ value }) => value));
  const heads = (stop === -1 ? lines : lines.slice(0, stop)).flatMap(({ line, pieces, at }) =>
    at === title?.at || pieces.length > 2
      ? []
      : pieces.flatMap(({ text }) => {
          const name =
            text.includes(':') || /[.,:;]$/.test(text.replace(/\bL\.P\.$/i, ''))
              ? null
              : nameIn(text, sheet);
          return name === null || taken.has(name) || SERVICE.test(name)
            ? []
            : [{ name, at, found: { page: line.page, quote: shortened(name) } }];
        }),
  );
  const firms = heads.filter(({ name }) => FIRM.test(name) && !/\bfund\b/i.test(name));
  const others = heads.filter((head) => !firms.includes(head));
  const out: NameFound[] = firms.slice(0, 1).map((head) => ({ role: 'manager', ...head }));
  const entities = others.filter(({ name }) => ENTITY.test(name));
  const below = others.filter(({ at }) => title !== null && at > title.at);
  if (ofCompany) {
    const [company] = below.length > 0 ? below : others;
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
