import { areUnits, wayOf } from './way-words.js';
import type { Way } from './way-words.js';

/*
 * What the signs of a list mean, where the sheet says it itself (decision 0041, D51). Without a
 * type beside it an amount below zero is money out. "Contributions / (distributions)" over the
 * column says the opposite, and so does "Brackets are money back" in a title or under the list:
 * read against such words every payment goes on record the wrong way round. So they come first, and
 * each amount gets the type they give it.
 */

/** What an amount is that stands above zero, and one in brackets or with a minus. */
export interface Signs {
  above: Way;
  below: Way;
}
/** The same with where it is said. */
export interface SignsSaid extends Signs {
  value: string;
  from: string;
}

type Mark = keyof Signs;
/** Some words with one sign and what it stands for. */
interface Part {
  way: Way | null;
  mark: Mark | null;
  /** The mark is only the brackets the words themselves stand in: "(distributions)". */
  isBare?: true;
}

const MINUS = '[-\\u2212\\u2013]';
/** What stands for a sign, and for the words that go with it: "= ", "means", "are". */
const IS = '\\s*(?:[=:]|(?:means?|is|are)\\b)';
const BRACKETS = '(?:brackets?|parenthes[ei]s|parens)';
const BELOW = new RegExp(
  `^\\s*${MINUS}${IS}|\\s${MINUS}\\s*$|\\bbelowmark\\b|\\bless\\b|\\bminus(?:es)?\\b|\\bnegatives?\\b|\\bnet of\\b|\\bbelow (?:zero|nought|nil)\\b|\\b(?:in |the )?${BRACKETS}\\b|\\bbracketed\\b|\\bin red\\b`,
  'gi',
);
const ABOVE = new RegExp(
  `^\\s*\\+${IS}|\\s\\+\\s*$|\\babovemark\\b|\\bplus(?:es)?\\b|\\bpositives?\\b|\\babove (?:zero|nought|nil)\\b|\\bwithout(?: (?:${BRACKETS}|(?:a )?(?:sign|minus))\\b|\\s*$)|\\bin black\\b`,
  'gi',
);
/** A mark alone in brackets: "(-)", "(+)", "(negative)". */
const MARK_ALONE = new RegExp(
  `^(?:(${MINUS}|neg|negatives?|minus)|(\\+|pos|positives?|plus))$`,
  'i',
);
/** "Negative distributions are corrections" says what some distributions are, and not what a minus is. */
const SUCH_ONES =
  /\b(?:negative|positive|bracketed)\s+(?!(?:amount|figure|number|value|cash|flow|sign|entr|item|line)s?\b)[a-z]+/i;

/** Words that say whose the money becomes, whatever verb stands before them. */
const TO_US =
  /\b(?:to us|we (?:get|got|receive|received)|(?:money|cash|paid|comes?|came|coming|sent) back)\b/;
const FROM_US = /\b(?:from us|by us|we (?:pay|paid|send|sent|fund|funded|owe|wire|wired))\b/;
/** A direction is one only when it is all that is said: "in" is in half of all sentences. */
const THING = '(?:(?:net )?(?:money|cash|funds?|wires?|transfers?|payments?|flows?) )?';
const OUT = new RegExp(`^${THING}(?:out|outgoing|going out|goes out|to pay|pay|payable|paid in)$`);
const IN = new RegExp(`^${THING}(?:in|incoming|coming in|comes in|to receive|receive|receivable)$`);
/** What fills such a line without saying anything of the way. */
const FILLS = new Set(
  (
    'a an the is are be being as with mean means meaning shown show shows stated given written entered denote denotes ' +
    'indicate indicates number numbers figure figures amount amounts sign signs signed always all net and or while but whereas'
  ).split(' '),
);

/** Which way some words of a line say, when every one that says a way says the same. */
function wayIn(text: string): Way | null {
  const words = text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word !== '' && !FILLS.has(word))
    .join(' ');
  if (words === '') return null;
  if (TO_US.test(words)) return FROM_US.test(words) ? null : 'back';
  if (FROM_US.test(words)) return 'paid';
  if (OUT.test(words)) return 'paid';
  if (IN.test(words)) return 'back';
  const [way = null, against] = new Set(words.split(' ').flatMap((word) => wayOf(word) ?? []));
  return against === undefined ? way : null;
}

/** The mark that some words name, with what is left of them. */
function marked(text: string): { mark: Mark | null; rest: string } {
  const [below, above] = [text.replace(BELOW, ' '), text.replace(ABOVE, ' ')];
  if (above !== text) return { mark: 'above', rest: above.replace(BELOW, ' ') };
  return { mark: below === text ? null : 'below', rest: below };
}

/** Between two things said of the signs. "Less" and "net of" begin the one that is taken off. */
const APART = /[/;,.|&\n]|\b(?:and|or|while|but|whereas)\b|(?=\b(?:less|minus|net of)\s+[a-z])/i;

/** The parts of a line that say something of a way or a sign. */
function partsOf(text: string, isHeading: boolean): Part[] {
  const parts: Part[] = [];
  // Each pair of brackets is a mark, a unit, a line of its own, or words that stand as their amounts do.
  const outer = text.replace(/\(([^()]*)\)/g, (all: string, inside: string, at: number) => {
    const [, isBelow, isAbove] = MARK_ALONE.exec(inside.trim()) ?? [];
    if (isBelow !== undefined) return ' belowmark ';
    if (isAbove !== undefined) return ' abovemark ';
    if (areUnits(inside)) return ' ';
    const own = partsOf(inside, isHeading);
    if (own.some(({ mark }) => mark !== null)) parts.push(...own);
    else {
      const [before, after] = [text.slice(0, at), text.slice(at + all.length)];
      const isBeside = isHeading || /\/\s*$/.test(before) || /^\s*\//.test(after);
      const way = isBeside ? wayIn(inside) : null;
      if (way !== null) parts.push({ way, mark: 'below', isBare: true });
    }
    return ' ';
  });
  // "+ calls / - distributions" is a heading, and "- Distributions are paid in June" one of some points.
  const plain = isHeading
    ? outer.replace(
        /(^|[/:|])\s*(?:(\+)|[-\u2212\u2013])\s?(?=[a-z])/gi,
        (_, lead: string, plus?: string) =>
          plus === undefined ? `${lead} belowmark ` : `${lead} abovemark `,
      )
    : outer;
  for (const piece of plain.split(APART)) {
    if (SUCH_ONES.test(piece)) continue;
    const { mark, rest } = marked(piece);
    const way = wayIn(rest);
    if (way !== null || mark !== null) parts.push({ way, mark });
  }
  return parts;
}

const other = (way: Way): Way => (way === 'paid' ? 'back' : 'paid');

/** What the parts of a line come to; null when they say nothing of it, or not one thing. */
function signsOf(parts: readonly Part[]): Signs | null {
  const plain = new Set(parts.flatMap(({ way, isBare }) => (isBare === true ? [] : (way ?? []))));
  const said = new Set<Way>();
  for (const { way, mark, isBare } of parts) {
    if (way === null || mark === null) continue;
    // "(distributions)" says it only beside what stands without: "Contributions (distributions)".
    if (isBare === true && !plain.has(other(way))) continue;
    said.add(mark === 'above' ? way : other(way));
  }
  const [above, against] = said;
  return above === undefined || against !== undefined ? null : { above, below: other(above) };
}

/** What a heading says of the amounts under it: "Contributions / (distributions)", "(Out) / in". */
export function signsOfHeading(text: string): Signs | null {
  const parts = partsOf(text, true);
  const ways = new Set(parts.map(({ way }) => way));
  // "Contributions (negative)" is over one of two columns, and "Amount (calls negative)" over all.
  const isOfAll = wayIn(text.replace(/\([^()]*\)/g, ' ')) === null;
  return (ways.has('paid') && ways.has('back')) || isOfAll ? signsOf(parts) : null;
}

/** What a line of text says of the signs: "Money out in brackets, money in without". */
export function signsIn(text: string): Signs | null {
  const signs = signsOf(partsOf(text, false));
  // "Brackets: distributions" is one thing, and "Note: money out is negative" is two.
  return signs ?? (text.includes(':') ? signsOf(partsOf(text.replace(/:/g, '|'), false)) : null);
}

/** The first of some lines that says it. */
export function signsAround(
  lines: readonly { text: string; from: string }[],
): SignsSaid | undefined {
  for (const { text, from } of lines) {
    const signs = signsIn(text);
    if (signs !== null) return { ...signs, value: text.trim(), from };
  }
  return undefined;
}
