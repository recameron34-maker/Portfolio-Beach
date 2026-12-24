import { redact } from '@pb/ai';
import type { PaperLine } from './paper.js';

/*
 * The words a figure came from, cut from the page itself. A quote runs from a figure's label to
 * the figure, on the figure's own line, and takes in the lines above only when the label starts
 * there and nothing stands between. It is what a person finds again on the page, so it is never
 * put together from words that do not follow one another there.
 */

/** The longest quote the review page takes, in characters. */
export const QUOTE_LIMIT = 150;

const lengthOf = (text: string): number => [...text].length;
const folded = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Words and where they start: `from` is a place in the text of the line `at`. */
export interface Words {
  at: number;
  text: string;
  from: number;
}

/** From a label to the end of its figure, `end` being a place in the text of the line `at`. */
export function quoteOf(
  lines: readonly PaperLine[],
  label: readonly Words[],
  at: number,
  figure: { from: number; end: number },
): string {
  const line = lines[at];
  if (line === undefined) return '';
  const here = label.find((words) => words.at === at);
  const start = Math.min(here?.from ?? figure.from, figure.from);
  const own = line.text.slice(start, figure.end);
  const above = label.filter((words) => words.at < at);
  const upTo = line.text.slice(0, start).trim() === '';
  const whole = upTo && above.length > 0 && follow(lines, above, at);
  const joined = whole
    ? [...above.map(({ at: up, from }) => lines[up]?.text.slice(from) ?? ''), own].join(' ')
    : own;
  return shortened(lengthOf(folded(joined)) > QUOTE_LIMIT ? own : joined);
}

/** The text of a page as a quote is found again on it: spaces folded and private marks hidden. */
export const pageOf = (lines: readonly PaperLine[]): string =>
  folded(redact(lines.map(({ text, printed = text }) => printed).join('\n')).text);

/** A quote as its page has it, so that a person finds it again there. */
export function asPrinted(quote: string, page: string): string {
  if (page.includes(quote)) return quote;
  // "CAPITAL", with its letters set apart for looks: "C A P I T A L".
  const letters = page.split('').flatMap((sign, at) => (sign === ' ' ? [] : [{ sign, at }]));
  const bare = quote.replaceAll(' ', '');
  const first = letters
    .map(({ sign }) => sign)
    .join('')
    .indexOf(bare);
  const [from, last] = [letters[first]?.at, letters[first + bare.length - 1]?.at];
  if (from !== undefined && last !== undefined) return shortened(page.slice(from, last + 1));
  // A name over two lines of its column, with other words between: what stands together of it.
  const words = quote.split(' ');
  const part = words.findIndex((_, at) => page.includes(words.slice(at).join(' ')));
  return part === -1 ? quote : words.slice(part).join(' ');
}

/** Whether lines of words run on without a break to the line of the figure. */
function follow(lines: readonly PaperLine[], above: readonly Words[], at: number): boolean {
  return above.every(({ at: up, text, from }, index) => {
    const line = lines[up];
    const next = lines[above[index + 1]?.at ?? at];
    if (line === undefined || next === undefined) return false;
    return (
      line.page === next.page &&
      line.line + 1 === next.line &&
      folded(line.text.slice(from)) === folded(text)
    );
  });
}

/** A piece of a page as a quote: spaces folded, private marks hidden, and its start dropped when it is too long. */
export function shortened(text: string): string {
  const whole = folded(redact(text).text);
  const chars = [...whole];
  if (chars.length <= QUOTE_LIMIT) return whole;
  const cut = chars.slice(chars.length - QUOTE_LIMIT).join('');
  return cut.slice(cut.indexOf(' ') + 1);
}
