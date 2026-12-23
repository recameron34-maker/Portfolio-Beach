import type { Fact } from './facts.js';
import type { Label } from './labels.js';
import type { LabelReader } from './lines.js';
import type { Concept } from './vocabulary.js';
import { lastOf } from './words.js';

/*
 * What an amount in a sentence is. "Your share of the call of $40,000,000 is $1,000,000, of which
 * $900,000 is for investments, and $24,000,000 of your commitment remains unfunded": the words
 * before an amount, back to the amount or the sentence before it, or the ones right behind it say
 * what it is, whose, and whether this notice is in it. A letter names many other amounts as well,
 * a price, a next call, a fee for the wire, so what no form written here says is left alone.
 */

/** The words around an amount, in small letters. */
export interface Around {
  /** Back to the amount before it, or to the start of its sentence. */
  before: string;
  /** Of "5% of your commitment, or", all but what stands before it: whose it is, and not what. */
  share: string;
  /** On to the amount behind it, or to the end of its sentence. */
  behind: string;
  /** Another amount stands before it in its sentence. */
  goesOn: boolean;
  /** And another one behind it. */
  leads: boolean;
}

/** What an amount is. */
interface Said {
  /** Null for an amount that is none of the notice's: a price, a next call, a fee for the wire. */
  concept: Concept | null;
  /** Null where no word says whose it is. */
  scope: Fact['scope'];
  call: Label['call'];
  span: Fact['span'];
}

/** What an amount is, and how many of the letters behind it say so. */
export interface Meaning extends Said {
  /** What the next amount is where these words lead to it: "from $10,500,000" and then "to". */
  then: (Said & { words: RegExp }) | null;
  /** To be quoted with it. */
  quoted: number;
  /** Those that say nothing more of the next amount. */
  used: number;
}

export interface Reader {
  label: LabelReader;
  payment: boolean;
  /** The investor the letter is written to, in small letters: its name stands for "you". */
  investor: string | null;
}

/** What the amounts before it were. */
interface Told {
  /** The one right before it. */
  beside: Meaning | null;
  /** The last that is no part of another. */
  last: Meaning | null;
  /** The amount of the notice stands before it: what follows is a part of it, or something else. */
  given: boolean;
}

/** What an amount is by the words around it, and by what the ones before it were. */
export function meaningOf(
  around: Around,
  { beside, last, given }: Told,
  { label, payment, investor }: Reader,
): Meaning {
  const { goesOn } = around;
  const before = asYou(oneBreath(around.before), investor)
    .replaceAll('~', '')
    .replace(TELLING, ' ');
  const behind = asYou(oneBreath(around.behind), investor);
  const told: Around = { ...around, before, behind };
  const { words, isBase, ...whose } = whoseOf(told);
  const isRest = before.endsWith(' remaining ');
  const refers = isRest || REFERS.test(before) || REFERS.test(behind);
  const from = goesOn ? beside : refers ? last : null;
  const scope = whose.scope ?? from?.scope ?? null;
  const as = (concept: Concept | null, more: Partial<Meaning> = {}): Meaning => {
    const { used = 0 } = more;
    const share = { concept: concept ?? 'amount', scope: 'ours' as const, call: null, span: null };
    const next = scope === 'ours' ? null : { ...share, words: isBase ? IS_THEN : OWN_IS_THEN };
    const own: Meaning = { concept, scope, call: null, span: null, then: next, quoted: 0, used };
    return { ...own, ...more, quoted: Math.max(used, words) };
  };
  /** A sum that stands, as it is before this notice or after it. */
  const standing = (concept: Concept, used = 0): Meaning => {
    const said: Said = {
      concept,
      scope,
      span: concept === 'unfunded' ? null : 'to_date',
      call: stageOf(before) ?? stageOf(behind),
    };
    // "$620,000,000 has been called. Your part of this is $15,500,000".
    const own = { ...said, scope: 'ours' as const, words: OWN_IS_THEN };
    // "Reduced from $10,500,000 to $9,500,000", "falls to $9,500,000 from $10,500,000".
    if (/ (?:from|by) $/.test(before)) {
      const isStep = before.endsWith(' by ');
      const was: Said = { ...said, call: 'before', concept: isStep ? null : concept };
      return as(concept, { ...was, used, then: { ...said, call: 'after', words: TO_NOW } });
    }
    const was = { ...said, call: 'before' as const, words: /^,? ?from $/ };
    return as(concept, { ...said, used, then: scope === 'ours' ? was : own });
  };

  const then = from?.then;
  if (then?.words.test(before) === true) return as(then.concept, { ...then, then: null });
  if (UNDONE.test(behind) || A_RATE.test(behind) || TAKEN_OFF.test(before)) return as(null);
  if (isOfAnother(before)) return as(null);
  // "A refund of $400,000, together with interest of $12,000": no part of what is called.
  if (goesOn && beside?.concept === null && WITH_IT.test(before)) return as(null);
  const rest = isRest
    ? CALLABLE
    : LEAVES.test(before)
      ? TO_COME
      : isOfCommitment(last)
        ? REST
        : null;
  const left = (LEFT.exec(behind) ?? rest?.exec(behind))?.[0];
  if (left !== undefined || LEFT_IS.test(before)) return standing('unfunded', left?.length);
  const again = RECALLED.exec(behind)?.[0];
  if (again !== undefined || lastOf(before, RECALL) > lastOf(before, COMMITMENTS)) {
    const isThis = /^ of (?:this|such)\b/.test(again ?? '');
    const ofThis = isThis || (last?.concept === 'amount' && (goesOn || refers || before === ''));
    return as('recallable', { span: ofThis ? null : 'to_date', used: again?.length ?? 0 });
  }
  const called = CALLED_SO_FAR.exec(behind)?.[0];
  if (called !== undefined) return standing('contributions', called.length);
  if (PAST_BEHIND.test(behind)) return as(null);
  // "$400,000,000 distributed to its partners, of which $10,000,000 to you".
  if (goesOn && last !== null && OF_WHICH.test(before) && whose.scope === 'ours' && words > 0)
    return { ...last, scope: 'ours', then: null, quoted: words, used: words };
  const due = (payment ? PAID_BEHIND : DUE_BEHIND).exec(behind)?.[0];
  // Of what is asked for "for the acquisition of Trial Cedar Holdings" the amount comes first.
  const asks = !given && (ASKS.test(before) || (due !== undefined && !goesOn && scope === 'ours'));
  const part = asks ? null : partOf(told, label, payment);
  if (part !== null) return as(part.concept, { used: part.used });
  const committed = COMMITTED.exec(behind)?.[0].length ?? 0;
  const commitment = commitmentIn(told);
  if (commitment === 'unfunded') return standing('unfunded', committed);
  if (commitment !== null) return as(commitment, { used: committed });
  // "... and after the contribution is paid will be ...": still of what the figure before was.
  const stage = stageOf(before);
  if (goesOn && last?.concept === 'unfunded' && stage !== null && lastOf(before, OURS) < 0)
    return { ...last, call: stage };
  if (PAID_OUT.test(before)) return standing('distributions');
  if (PAID_IN.test(before)) return standing('contributions');
  if ((AFTER_THIS.test(before) && !ASKED.test(before)) || TO_TOTAL.test(before)) {
    if (/\bcontributions\b/.test(before)) return standing('contributions');
    if (/\bdistributions\b/.test(before)) return standing('distributions');
    if (TO_TOTAL.test(before)) return standing(payment ? 'distributions' : 'contributions');
  }
  if (payment && /\bgross (?:distribution|amount|proceeds|payment)s?\b/.test(before))
    return as('gross');
  if (!isAmount(told, last, payment)) return as(null);
  // "Your share is reduced from $1,350,000 to $1,305,750": the second is what is asked for now.
  if (CHANGED_FROM.test(before))
    return as(null, { then: { concept: 'amount', scope, call: null, span: null, words: TO_NOW } });
  // "A payment of $1,000,000 is due": it asks the reader, where no word says whose it is.
  const amount = as('amount', { used: due?.length ?? 0 });
  return scope === null ? { ...amount, quoted: due?.length ?? 0 } : { ...amount, quoted: words };
}
/** "Rises by $1,000,000 to $8,500,000", "... and now stands at $8,500,000". */
const TO_NOW =
  /^,? ?(?:to|(?:(?:and|which|it|they|so|that|will|would|now|then) )+(?:be|is|stands? at|amounts? to|reach(?:es)?)(?: now| then)?) $/;
const IS_THEN =
  /^,? ?(?:[a-z-]+ ){0,3}(?:is|will be|would be|equals|amounts to|comes to)(?: [a-z]+)? $/;
/** "Your management fee of $75,000 is waived": it does not move. */
const UNDONE =
  /^ (?:is|are|was|were|has been|have been|will be) (?:(?:hereby|now|therefore) )?(?:waived|reversed|cancel{1,2}ed|withdrawn|rescinded|forgiven)\b/;
/** "An offset of $6,250 for transaction fees": it is off the sum already. */
const TAKEN_OFF = /\b(?:offset|credit|discount|rebate|reduction|waiver)s? of $/;
const WITH_IT = /(?:^|, ?)(?:together with|plus|with|including|less) [^,;]*$/;
const CHANGED_FROM =
  /\b(?:reduc|lower|increas|rais|correct|chang|amend|revis|adjust|updat)(?:ed|es|e|s)(?: [a-z]+)? from $/;
/** "The original notice", which another one took the place of. */
const REPLACED_NOTICE =
  /\b(?:original|old|former|superseded|replaced|incorrect|erroneous) (?:[a-z]+ ){0,3}(?:notice|version|letter|request)\b/g;
/** "The notice dated October 2, 2026, which called": one that is spoken of in the past. */
const SOME_NOTICE =
  /\b(?:the|our|your|a|another|that) (?:[a-z]+ ){0,3}(?:notice|version|letter|request)\b/g;
const IN_THE_PAST =
  /(?<!\b(?:has|have|is|are|been|being|hereby|now) )\b(?:called|asked|requested|stated|showed|was|were|had)\b[^,;]*$/;
/** "This notice", and not "the first version of this notice". */
const THIS_NOTICE = /(?<!\bof )\bthis (?:[a-z]+ ){0,3}(?:notice|version|letter|request)\b/g;
/** Whether the words before an amount speak of another notice and not of this one. */
function isOfAnother(before: string): boolean {
  const spokenOf = IN_THE_PAST.test(before) ? lastOf(before, SOME_NOTICE) : -1;
  return Math.max(spokenOf, lastOf(before, REPLACED_NOTICE)) > lastOf(before, THIS_NOTICE);
}
/** "$500,000 was called from you in July": it has moved already. */
const PAST_BEHIND =
  /^ (?:was|were|had been) (?:[a-z]+ ){0,2}(?:called|drawn|contributed|funded|paid|distributed|received|returned|wired)\b/;
const OF_WHICH = /\bof (?:which|this|it|that)(?: (?:amount|sum|total))?,? $/;
const A_RATE = /^ (?:an?|per|each|every) (?:day|month|quarter|year|annum|unit|share|interest)\b/;
const OWN_IS_THEN =
  /\byour (?:[\w.%-]+ ){0,3}(?:share|portion|part|allocation)(?: (?:of|in) (?:it|this|that|which|these|the same))?(?: therefore)? (?:is|are|will be|being|equals|amounts to|comes to)(?: [a-z]+)? $/;
/** "Of this amount", "this includes", "the distribution consists of": it speaks of the amount before. */
const REFERS =
  /\bof (?:this|which|that|such|it|your (?:contribution|distribution|payment|share))\b|\bthis (?:amount|sum|includes|comprises|consists|represents|covers)\b|\b(?:this|the|your|our|such) (?:[a-z]+ )?(?:call|drawdown|contribution|distribution|payment|amount|proceeds)s? (?:(?:is|are|will be) )?(?:consists?|comprises?|comprised|includes?|made up|used|applied|represents?|covers?)\b/;

// Whose it is.

/** The comma inside "October 15, 2026" ends nothing. */
const oneBreath = (text: string): string => text.replace(/(\d), (?=\d{4}\b)/g, '$1  ');
/** The investor's own name stands for "you", and its letters keep their places. */
function asYou(text: string, name: string | null): string {
  if (name === null || name.length < 4) return text;
  // "Sample Beach Co-Invest I, L.P.", and the same without its form.
  return [name, name.replace(/,[^,]*$/, '')].reduce(
    (left, one) => left.replaceAll(one, 'you'.padEnd(one.length, '~')),
    text,
  );
}
/** "Please be advised that ...", "we give you notice of ...": what follows is not yet about you. */
const TELLING =
  /\b(?:please (?:be (?:advised|informed|aware|notified)|note|find)\b|(?:inform|advise|notify|tell|remind|assure|write to|writing to|give|giving|provide|providing|send|sending) you\b|you (?:are|is|should|will|may|can) (?:(?:hereby|now|also|be|asked to|to) )*(?:informed|notified|advised|reminded|aware|note|know|recall|see|remember)\b|as you (?:know|may know|are aware|may be aware|will recall|may recall)\b|thank you\b)(?: (?:hereby|with|formal|official|written|prior|advance|notice))*(?: (?:that|of)\b)?/g;
const OURS =
  /\b(?:you|your|yours|(?:please|kindly)|the (?:investor|limited partner|undersigned)(?:'s|\u2019s)?)\b/g;
const OWN_SHARE = /\byour (?:[\w.%-]+ ){0,3}(?:share|portion|part|allocation)\b/;
/** The fund at work: "the Partnership is calling", "the General Partner has determined to". */
const AT_WORK =
  /\b(?:the|your|our) ["\u201c]?(?:fund|partnership|general partner|manager|company|vehicle)["\u201d]?\)?(?: \([^)]*\))? (?:(?:hereby|now|therefore|also|accordingly|further|itself) )*(?:is|are|will|has|had|have|shall|intends?|proposes?|expects?|wishes|calls|requires|requests|distributes|receives?|received|makes|made|sold|plans|needs|would|draws|paid|generated|realized)\b/g;
const WHOLE =
  /\b(?:the (?:fund|partnership|general partner|company|vehicle)|aggregate|(?:all|its|each)(?: (?:of (?:its|the)|the))?(?: limited)? (?:partners?|investors?|members?)|commitments|in total|of (?:a|the|this) (?:total|entire|whole))\b/;
/** "$400,000 (4% of your commitment)", "$1,000,000 is due from you": the words right behind it. */
const OURS_BEHIND =
  /^[ ,(]*(?:(?:or|being|represents|representing|equals|equal to|equivalent to|which (?:is|equals|represents)) )?(?:[\d.]{1,8} ?% )?(?:(?:(?:is|are|will be|shall be|has been|being) (?:[a-z]+ ){0,4})|(?:due|payable|owed|required|requested|called|drawn|contributed|distributed|returned|paid) )?(?:(?:of|from|to|by|into) (?:you\b~*(?! and\b)|your [a-z]+(?: commitment)?)|(?:of (?:it|this|that|which) )?(?:is|represents|being) (?:yours|your [a-z -]{0,20}(?:share|portion|part|allocation))\b)/;
const WHOLE_BEHIND =
  /^[ ,(]*(?:in (?:the )?aggregate |in total )?(?:(?:is|are|will be) (?:[a-z]+ ){0,3})?(?:of|from|to|by|for) (?:all|its|the) (?:of (?:its|the) )?(?:limited )?(?:partners|investors|members)\b/;
/** "$1,000,000 from each Limited Partner": of every one of them, and so of one we do not know. */
const EACH_BEHIND = /^ (?:from|to|by|for|per) (?:each|every)\b/;
const IN_WORDS = /^ \((?![^)]*(?:\d|\byou))[^)]*\)/;

interface Whose {
  scope: Fact['scope'];
  /** A share is taken of it: "your share of the call of $40,000,000 is". */
  isBase: boolean;
  /** How many of the letters behind it say whose it is. */
  words: number;
}
function whoseOf({ before: words, share, behind: all }: Around): Whose {
  const before = words + share;
  // "USD 1,000,000 (one million US dollars) from you".
  const behind = all.replace(IN_WORDS, (aside) => ' '.repeat(aside.length));
  const of = (scope: Fact['scope'], quoted = 0, isBase = false): Whose => ({
    scope,
    isBase,
    words: quoted,
  });
  const isOwnShare = OWN_SHARE.test(before);
  if (isShared({ before: words, behind })) return of('fund', 0, isOwnShare);
  if (isOwnShare) return of('ours');
  const [ours, whole] = [OURS_BEHIND.exec(behind)?.[0], WHOLE_BEHIND.exec(behind)?.[0]];
  // The nearer of the two: "the General Partner asks that you wire", "you know that the Fund is calling".
  const [own, work] = [lastOf(before, OURS), lastOf(before, AT_WORK)];
  if (own > work) return of('ours');
  if (ours !== undefined) return of('ours', ours.length);
  if (EACH_BEHIND.test(behind)) return of(null);
  if (work >= 0 || WHOLE.test(before)) return of('fund');
  return whole === undefined ? of(null) : of('fund', whole.length);
}
/** What stands between "share of" and an amount: nothing, or what it is a share of. */
const SHARE_OF =
  /\b(?:share|portion|part|allocation|percentage|interest|%)(?: \([^)]*\))? (?:of|in) ([^,;]*)$/;
const IS =
  /\b(?:is|are|was|were|be|will|being|represents|totals|(?:equals?|amounts?|comes?) to|equals)\b|[:=]/;
const THING = /\b(?!this|that|such|these|those)[a-z]{4,}/;
const NAMED_BEHIND =
  /^ (?:[a-z-]+ ){0,2}(?:call|drawdown|draw|distribution|payment|total|aggregate|being|proceeds)\b/;
const IS_BEHIND =
  /^,? ?(?:(?:being |so )?(?:called|drawn|distributed|paid) )?(?:is|will be|would be|equals|amounts to|comes to)(?: [a-z]+)? $/;
/** Whether a share is taken of it: "your share of the call of $40,000,000", "your share of $40,000,000 is $1,000,000". */
function isShared({ before, behind }: Pick<Around, 'before' | 'behind'>): boolean {
  const thing = SHARE_OF.exec(before)?.[1];
  if (thing === undefined || IS.test(thing)) return false;
  return THING.test(thing) || NAMED_BEHIND.test(behind) || IS_BEHIND.test(behind);
}

// Where the commitment stands.

const OPEN = /\b(?:unfunded|undrawn|unpaid|uncalled|remaining)\b/;
/** "38.0% of your commitment", which may stand between an amount and what is said of it. */
const OF_IT =
  '^[ ,()]*(?:[\\d.]{1,8} ?%[ ,)]*)?(?:(?:of|out of) (?:your|the|its) (?:(?:total|capital|aggregate) )*commitments?[ ,]*)?';
/** "... of your commitment will remain unfunded", "... available to be called": what is left. */
const LEFT = new RegExp(
  `${OF_IT}(?:(?:that|which|will|would|shall|is|are|be|then|still|left|yet|to|as|remains?|remaining) )*(?:unfunded|undrawn|uncalled|unpaid|callable|available (?:to be called|for (?:future |further )?(?:capital )?(?:calls?|drawdowns?))|(?<=\\b(?:left|yet|still|remains?|remaining) to )(?:be (?:called|drawn|funded|contributed)|fund|call|contribute)|(?<=\\b(?:still|remains?) )(?:open|outstanding))\\b`,
);
/** "Left to be called: $9,500,000". */
const LEFT_IS =
  /\b(?:left|remaining|still|yet) to (?:be )?(?:call(?:ed)?|draw(?:n)?|contribute(?:d)?|fund(?:ed)?)(?: (?:is|are|will be))?[ :]*$/;
/** Said of a commitment or a part of it alone: "... has been called and $9,500,000 remains". */
const REST = /^[ ,)]*(?:(?:will|would) )?(?:(?:then|still) )?remains?(?= ?$|[,;.])/;
/** "That leaves $9,500,000 of your $25,000,000 commitment to be called". */
const LEAVES = /\b(?:leaves?|leaving)(?: you(?: with)?)? $/;
const TO_COME = new RegExp(`${OF_IT} ?to be (?:called|drawn|funded|contributed)\\b`);
/** "The remaining $10,720,000 may be called until December 31, 2028". */
const CALLABLE = /^ (?:may|can|could|might|will) (?:(?:still|then) )?be (?:called|drawn)\b/;
const isOfCommitment = (last: Meaning | null): boolean =>
  last?.concept === 'commitment' || last?.concept === 'contributions';
const CALLED_SO_FAR = new RegExp(
  `${OF_IT}(?:(?:will|would|shall) )?(?:have|has|had) (?:(?:now|then|already) )?been (?:called|drawn(?: down)?|funded|contributed|paid in)\\b(?! (?:as to|to the extent of|by|up to)\\b)`,
);
export const COMMITTED = /^ (?:(?:total|capital|aggregate|subscription) )*commitments?\b/;
const RECALL =
  /(?<!\bnot (?:be |subject to )?)\b(?:recall(?:able|ed)?|recycl(?:ed|able)|reinvest(?:ed|ment)?)\b/g;
const COMMITMENTS = /\bcommitments?\b/g;
const RECALLED =
  /^[ ,(]*(?:of (?:this|the|such) (?:distribution|amount|payment|total) )?(?:(?:that|which|is|are|may|might|will|can|could|shall|be|being|considered|deemed|treated|as|subject|to|also|of) )*(?:recall(?:able|ed)?|recycl(?:ed|able)|reinvest(?:ed|ment)?)\b/;
const SO_FAR = '(?:to date|so far|since inception)';
const IN = '(?:called|drawn(?: down)?|contributed|funded|paid in)';
const OUT = '(?:received|distributed|returned|paid out)';
/** "Contributions to date", "you have funded", "called from you so far", "drawn to the extent of". */
const PAID_IN = new RegExp(
  `\\b(?:(?:have|has|had) (?:(?:already|now|then|previously) )?(?:contributed|funded|paid in)|contributions?\\b[^,;]{0,24} ${SO_FAR}|(?:cumulative|aggregate|total) (?:capital )?contributions|cumulative (?:capital )?contribution|${IN}\\b[^,;]{0,24} ${SO_FAR}|${SO_FAR}\\b[^,;]*\\b${IN}|${IN} (?:to the extent of|as to)|together with (?:all |the )?(?:prior|previous|earlier) (?:capital )?(?:calls|contributions|drawdowns)|${IN} (?:before|prior to) this (?:call|drawdown|notice))\\b`,
);
const PAID_OUT = new RegExp(
  `\\b(?:have (?:(?:already|now|then|previously) )?(?:received|distributed|been distributed)|distributions?\\b[^,;]{0,24} ${SO_FAR}|(?:cumulative|aggregate|total) distributions|cumulative distribution|${OUT}\\b[^,;]{0,24} ${SO_FAR}|${SO_FAR}\\b[^,;]*\\b${OUT}|together with (?:all |the )?(?:prior|previous|earlier) distributions)\\b`,
);
/** "Brings the total to $15,500,000". */
const TO_TOTAL =
  /\b(?:brings?|bringing|takes?|taking|raises?|raising|increas(?:es?|ing)) (?:the|your) (?:(?:cumulative|aggregate|running) )?(?:total|sum)\b[^,;]* to $/;
const AFTER_THIS =
  /\b(?:after|following|including|giving effect to|upon) (?:(?:giving effect to|completion of|receipt of|payment of) )?(?:this|the|the current|the present) (?:capital |cash )?(?:call|drawdown|distribution|notice|payment|contribution|transaction)\b/;
const ASKED = /\b(?:due|payable|required?|remit|wire|pay)\b/;
const AFTER =
  /\b(?:after|following|including|will (?:be|have|then|remain)|would (?:be|have)|as a result|brings?|bringing|leaves?|leaving|falls?|rises?|thereafter|afterwards|reduc(?:e|es|ing)|increas(?:e|es|ing))\b/g;
const BEFORE = /\b(?:before|prior to|excluding|had)\b/g;

function stageOf(words: string): Label['call'] {
  const [after, earlier] = [lastOf(words, AFTER), lastOf(words, BEFORE)];
  if (after < 0 && earlier < 0) return null;
  return after > earlier ? 'after' : 'before';
}

/**
 * What the nearest "commitment" says: "your commitment of", "your $25,000,000 commitment". Behind
 * a word for what is called it is the thing the call is a share of.
 */
function commitmentIn({ before, behind }: Around): 'commitment' | 'unfunded' | null {
  if (COMMITTED.test(behind)) return OPEN.test(before.slice(-24)) ? 'unfunded' : 'commitment';
  if (/\bcommitted(?: (?:a total of|the sum of|approximately))? $/.test(before))
    return 'commitment';
  const nearest = lastOf(before, COMMITMENTS);
  if (nearest < 0) return null;
  const tail = before.slice(nearest).replace(/^commitments?/, '');
  const lead = before.slice(0, nearest).split(/[,;]/).at(-1) ?? '';
  if (ANOTHER.test(tail)) return null;
  if (OPEN.test(lead)) return 'unfunded';
  return lastOf(tail, CALLED) >= 0 ? null : 'commitment';
}
/** What begins something new behind a word: "commitment, for a total of". */
const ANOTHER = /\b(?:total|sum|leaving|plus|less)\b/;

// What it is for.

/** What an amount is made of, or what is taken off it. */
const PARTS: ReadonlySet<Concept> = new Set<Concept>([
  'investments',
  'management_fees',
  'partnership_expenses',
  'fees_and_expenses',
  'return_of_capital',
  'realized_gain',
  'income',
  'withheld',
  'carried_interest',
  'other',
]);
export const isPart = ({ concept }: Meaning): boolean => concept !== null && PARTS.has(concept);

/** What leads from an amount to what it is for: "is for", "will be used to pay", "of which represents". */
const LEADS =
  /^,? ?(?:(?:which|that|it|this|is|are|was|were|will|would|shall|be|being|goes?|going|to|for|of|as|a|an|the|its|our|your|their|certain|used|applied|allocated|attributable|represents?|representing|constitutes?|constituting|covers?|covering|funds?|funding|finances?|financing|pays?|paying|relates?|relating|related|towards?|in respect of|with respect to|on account of) )*/;
/** Where what an amount is for ends behind it. */
const PURPOSE_ENDS = /[^a-z' -]| (?:and|that|which|will|payable|due)\b/;
/** Words that may stand in the name of a part or behind it: "return of capital from the sale of". */
const NAME_ENDS =
  / (?:is|are|called|charged|due|payable|paid|for|from|of|in|on|to|during|outside|relating|attributable)\b/g;
/** What begins a new thing behind an amount. */
const BEGINS = /^(?:and|or|but|plus|less|with|while|after|before)\b/;
/** "The acquisition of Trial Cedar Holdings" is an investment, whatever its name. */
const BUYS =
  /^(?:(?:(?:new|follow-on|proposed|platform|add-on) )*(?:acquisition|purchase|investment)s? (?:of|in)|invested in)\b/;
const REPAID =
  /^ (?:(?:is|are|will be|to be|being) )?(?:(?:used|applied|needed) )?(?:to |for |towards )(?:the )?(?:repay(?:ing)?|pay(?:ing)? (?:down|off)|repayment of)\b[^,;.]*?(?= and\b|[,;.]| ?$)/;
/** "The Trial Cedar Holdings investment". */
const DEAL = /^(?:[a-z0-9.&'-]+ ){1,6}investment$/;
/** What stands between a name and its amount: "management fees of", "a return of capital (". */
const TO_AMOUNT =
  / ?(?:\bof|:|\(|\b(?:accounts? )?for|\bin the amount of|\btotall?ing|\bamounting to|\bequal to) ?$/;
const IS_AMOUNT = / (?:is|are|was|were|will be|amounts? to|comes? to|totals?) $/;
/** What an amount "is" stands at the start of its clause, or behind "your share of". */
const LEADS_SUBJECT =
  /^(?:and )?(?:(?:the|your|our) )?(?:(?:pro rata |proportionate )?(?:share|portion) of (?:the )?)?$/;
/** Words a name may stand behind. */
const LEADS_NAME =
  /(?:^|\b(?:and|plus|less|minus|for|after|before|including|of|comprises|comprising|pay|fund|cover|with|by|deducting|is|are|a|an|the|your|our|certain|its|any|additional) )$/;
/** "Has a cost of": what something was bought for, and no capital that comes back. */
const COST = /^(?:a|an|its|the) cost\b/;
/** A name right before its amount has at most this many words. */
const NAME_WORDS = 6;

/** The part an amount is, by the words behind it or by the name right before it. */
function partOf(
  { before, behind, leads }: Around,
  label: LabelReader,
  payment: boolean,
): { concept: Concept; used: number } | null {
  const known = (words: string): Concept | null => {
    if (BUYS.test(`${words} in`) || DEAL.test(words)) return 'investments';
    const name = label(words).name?.concept;
    return name === undefined || !PARTS.has(name) ? null : name;
  };
  // "To repay $1,700,000 drawn on the facility", "$280,000 will be used to pay down the facility".
  const repaid = payment ? undefined : REPAID.exec(behind)?.[0].length;
  if (
    repaid !== undefined ||
    (!payment && / (?:repay(?:ing)?|pay(?:ing)? (?:down|off)) $/.test(before))
  )
    return { concept: 'other', used: repaid ?? 0 };
  const lead = LEADS.exec(behind)?.[0].length ?? 0;
  const rest = behind.slice(lead);
  // "Return of capital $2,000,000, realized gain $1,000,000": the name behind the comma is the next one's.
  if (!/^, ?$/.test(behind.slice(0, lead)) && !BEGINS.test(rest)) {
    const purpose = rest.slice(0, PURPOSE_ENDS.exec(rest)?.index ?? rest.length);
    if (BUYS.test(`${purpose} in`)) return { concept: 'investments', used: lead + purpose.length };
    const one = nameAtStart(purpose, known);
    // "For fees and expenses", and not "for fees and expenses of $50,000".
    const stop = /[^a-z' -]/.exec(rest)?.index ?? (leads ? purpose.length : rest.length);
    const both = one?.length === purpose.length ? nameAtStart(rest.slice(0, stop), known) : null;
    const name = both !== null && both.length > purpose.length ? both : one;
    if (name !== null) return { concept: name.concept, used: lead + name.length };
  }
  const own = nameBefore(before, known);
  return own === null ? null : { concept: own, used: 0 };
}

/** The longest name of a part these words begin with. */
function nameAtStart(
  words: string,
  known: (words: string) => Concept | null,
): { concept: Concept; length: number } | null {
  const ends = [...words.matchAll(NAME_ENDS)].map(({ index }) => index);
  for (const length of [words.length, ...ends.reverse()]) {
    const concept = known(words.slice(0, length));
    if (concept !== null) return { concept, length };
  }
  return null;
}

/** The longest name of a part right before an amount: "management fees of", "your share of expenses is". */
function nameBefore(before: string, known: (words: string) => Concept | null): Concept | null {
  const isSubject = IS_AMOUNT.test(before);
  const clause = before.replace(isSubject ? IS_AMOUNT : TO_AMOUNT, '').trim();
  const words = (clause.split(/[,;:(]/).at(-1) ?? '').trim().split(' ');
  // "Return of capital $2,000,000" has nothing between the two, and nothing before the name either.
  const isBare = !isSubject && !TO_AMOUNT.test(before);
  const first = isSubject ? 0 : Math.max(words.length - NAME_WORDS, 0);
  for (let from = first; from < words.length; from += 1) {
    const lead = words
      .slice(0, from)
      .map((word) => `${word} `)
      .join('');
    const mayLead = isSubject ? LEADS_SUBJECT : isBare ? /^(?:and )?$/ : LEADS_NAME;
    const name = words.slice(from).join(' ');
    if (!mayLead.test(lead) || COST.test(`${words[from - 1] ?? ''} ${name}`)) continue;
    // "Management fees called from all partners are".
    const concept = isSubject ? nameAtStart(name, known)?.concept : known(name);
    if (concept !== undefined && concept !== null) return concept;
  }
  return null;
}

// The amount itself.

const CALLED =
  /\b(?:call(?:s|ed|ing)?|draw(?:s|n|ing|down)?|contribut(?:e|es|ion|ions|ing)|wire|remit|transfer|send|fund|pay|payment|payable|due|portion|share|allocation|owed?|require[sd]?|request(?:s|ed|ing)?|ask(?:s|ed|ing)?)\b/g;
const PAID =
  /\b(?:distribut(?:e|es|ed|ion|ions|ing)|receive|proceeds|payment|payable|pay|paid|wired?|remit|transfer|portion|share|allocation|entitles?|credited)\b/g;
/** Money asked for or on its way, whatever it is for: "contribute", "a call of", "your distribution is". */
const ASKS =
  /\b(?:(?:contribut|distribut|call|draw)(?:e|es|s|ed|n|ing)?|(?:pay|wire|remit|transfer|receive|request|require|ask)(?:s|d|ed|ing)?|(?:asked|required|requested|obliged|need) to fund|(?:call|drawdown|contribution|distribution|payment)s?(?: (?:from|to|by|of) (?:you|capital))?(?: (?:of|in|is|will be|equals|amounts to)))(?: (?:down|capital|cash|you|from you|to you|for|in|a|an|the|further|total|sum|amount|aggregate|contribution|payment|call|drawdown|distribution|of|approximately))* $/;
const IS_OURS =
  '(?:of (?:it|this|that|which) )?(?:is|represents|being) (?:yours|your (?:[a-z-]+ ){0,3}(?:share|portion|part|allocation))';
const DUE_BEHIND = new RegExp(
  `^[ ,]*(?:which )?(?:(?:(?:is|are|will be|shall be) )?(?:(?:now|hereby|therefore|being|to be) )*(?:due|payable|required|requested|owed)|(?:(?:is|are|will be|shall be|being) )(?:(?:now|hereby|therefore|being|to be) )*(?:called|drawn|contributed)|now called|to be (?:credited|transferred|paid|wired|remitted|sent)|from you|of your (?:[a-z]+ )?commitment|${IS_OURS})\\b`,
);
const PAID_BEHIND = new RegExp(
  `^[ ,]*(?:which )?(?:(?:(?:is|are|will be|shall be|has been|being|now) (?:(?:now|hereby|being|to be) )*)?(?:distributed|paid|wired|remitted|transferred|sent|credited|payable|due)|(?:(?:is|are|will be|shall be) (?:[a-z]+ ){0,4})?to you|${IS_OURS})\\b`,
);
/** Another call, or a limit: "your next contribution", "the previous call", "up to". */
const NOT_THIS =
  /\b(?:next|future|subsequent|another|later|upcoming|estimated?|previous(?:ly)?|prior(?! to)|earlier|last|minimum|maximum|up to|at least|(?:more|less) than|instead of|excess of|exceed(?:s|ing)?|would have been|(?:expects?|anticipates?|plans?|intends?|may|might)\b[^,;]*\bfurther)\b[^,;]*$/;
/** What else an amount may be of: a deal, a loan, a fee of the bank, what is held back. */
const OTHER =
  /\b(?:cost|basis|valued?|valuation|worth|revenues?|ebitda|debt|price|invest(?:ed)?|sold|credit|shortfall|loans?|facility|borrow(?:ed|ings)?|repay(?:ing|ment)?|penalty|wire fees?|bank (?:fees?|charges?)|retain(?:s|ed)?|h(?:o|e)ld back|reserve[sd]?|outstanding|overdue)\b/g;
/** What we paid in is none of a payment, and what we were paid none of a call. */
const GIVEN = /\bcontributions?\b/g;
const TAKEN = /\bdistributions?\b/g;
const EXPECTED =
  /^[^,;]{0,30}\bis (?:expected|anticipated|planned)\b(?! to be (?:paid|wired|distributed))/;
/** In a sentence that goes on, only words that name an amount anew: "and your contribution is". */
const ANEW =
  /\b(?:share|portion|allocation|contribution|receive|net (?:amount|payment|distribution)|due|payable|total|(?:will|shall|now) (?:pay|wire|remit|transfer|send))\b/;
const THIS_IS = /\b(?:this|that|which) (?:is|equals|amounts to|comes to|corresponds to) $/;

function isAmount(
  { before, behind, goesOn }: Around,
  last: Meaning | null,
  payment: boolean,
): boolean {
  const nearest = Math.max(lastOf(before, payment ? PAID : CALLED), lastOf(before, /\bamount\b/g));
  const other = Math.max(lastOf(before, OTHER), lastOf(before, payment ? GIVEN : TAKEN));
  if (NOT_THIS.test(before) || EXPECTED.test(behind) || other > nearest) return false;
  if ((payment ? PAID_BEHIND : DUE_BEHIND).test(behind)) return true;
  if (THIS_IS.test(before) && (lastOf(before, OURS) >= 0 || (goesOn && isOfCommitment(last))))
    return true;
  return nearest >= 0 && (!goesOn || ANEW.test(before) || lastOf(before, OURS) >= 0);
}
