import type { Heading } from './headings.js';
import { saysHowFar } from './in-pipeline.js';
import { makingOf } from './not-made.js';
import type { Making } from './not-made.js';
import type { GridTable } from './table.js';

/*
 * Who is no client yet (decision 0041, D51): an investor that is only expected at the next closing,
 * a prospect among the clients. A list of clients is a list of names, so nothing else on it tells
 * the ones we have from the ones we hope for.
 */

/** Said of one by itself: "Prospect", "Potential client". */
const A_PROSPECT =
  /^(?:(?:hot|warm|cold|new|active) )?(?:prospect|(?:prospective|potential|possible|target) (?:client|investor|lp))s?$/i;
/** The same as a status, and any other word that says a commitment is not signed. */
const HAS_NOT_SIGNED = /^(?:(?:hot|warm|cold) )?(?:candidate|target|lead)$/i;
const isNone = (text: string): boolean =>
  HAS_NOT_SIGNED.test(text) ||
  ['not made', 'meant'].includes(makingOf(text, 'client_commitment') ?? '');

/**
 * Which cells of a column say that somebody is no client; null for a column that says it of nobody.
 * A word nobody can place is none against a name. Under a heading that is no status, only the plain
 * word counts: "Interested in co-investments" is a remark on a client.
 */
export function noClientBy(
  heading: Pick<Heading, 'key'>,
  texts: ReadonlySet<string>,
): ((text: string) => boolean) | null {
  const says = saysHowFar(heading)
    ? (text: string): boolean => A_PROSPECT.test(text) || isNone(text)
    : (text: string): boolean => A_PROSPECT.test(text);
  return [...texts].some(says) ? says : null;
}

/* ---- The words over all of them ---- */

const WHO = '(?:investors?|clients?|lps?|commitments?|names|circles?)';
const MEANT = '(?:expected|anticipated|targeted|target|likely|potential|possible)';
const BETWEEN = '(?: (?:for|at|in|by|to|the|our|new|next|first|second|third|final|last|come))*';
const EXPECTED_ONES = `${MEANT}${BETWEEN} (?:${WHO}|clos(?:e|ing|ings))`;
const ARE_EXPECTED = `${WHO} (?:expected|anticipated|targeted)`;
const IN_A_PIPELINE = '(?:fund ?raising|investors?|lps?|clients?) (?:pipeline|funnel|prospects)';
/** "Expected for the final closing", "Potential investors", "Fundraising pipeline". */
const TO_COME_IN = new RegExp(
  `\\b(?:${EXPECTED_ONES}|${ARE_EXPECTED}|${IN_A_PIPELINE})\\b|^(?:expected|anticipated|potential|likely)$`,
  'i',
);
/** What comes before anybody signs: "Teaser sent to", "LP outreach", "Fundraising tracker". */
const BEFORE_SIGNING =
  /\b(?:teasers?|decks?|ppms?|ndas?|data ?rooms?|roadshows?|outreach|approached|fund ?raising|leads|target list|interested parties|(?:investors?|lps?) (?:contacted|invited|targets?|in process)|invited investors)\b/i;
/** Who is called a client by it is one: "Client outreach 2026". */
const OF_OUR_CLIENTS = /\bclients?\b/i;
/** "Clients and prospects": the ones we have stand among them. */
const AMONG_CLIENTS =
  /\b(?:clients?|investors?|lps?)(?: ?[,&+/] ?| and )\w|\w(?: ?[,&+/] ?| and )(?:our )?(?:clients?|investors?|lps?)\b/i;
/** "Clients and their expected commitments": what is expected is something of the clients. */
const OF_CLIENTS =
  /\b(?:clients?|investors?|lps?)(?: list)?,? (?:and (?:their|its|the)|with|by|incl(?:uding|\.)?)\b/i;

/** Who commits again is a client already. */
const AGAIN = /\bre-?ups?\b/i;

/** What a title or a name says of a whole list of clients. */
export function makingOfClients(text: string): Making | null {
  if (OF_CLIENTS.test(text) || AGAIN.test(text)) return null;
  const isBefore = BEFORE_SIGNING.test(text) && !OF_OUR_CLIENTS.test(text);
  const isMeant = isBefore || TO_COME_IN.test(text);
  const making = makingOf(text, 'client_commitment') ?? (isMeant ? 'meant' : null);
  return making !== null && making !== 'made' && AMONG_CLIENTS.test(text) ? 'both' : making;
}

/* ---- A line over some of them ---- */

const PROSPECTS =
  /^(?:(?:our|hot|warm|cold|new|active|current) )?(?:prospects|(?:prospective|potential|possible|target) (?:clients|investors|lps)):?$/i;
const CLIENTS = /^(?:(?:our|new|active|current|existing|signed) )*(?:clients|investors|lps):?$/i;

const A_LINE = 'It is a heading over the rows under it';

/** What a row is that stands under a line of prospects, or is that line. */
export type NoClient =
  { is: 'skip'; reason: string } | { is: 'aside'; reason: string; isApart: true };

/** The rows of a list of clients from a line such as "Prospects" on, up to one that says "Clients". */
export function underProspects({ grid, header, end }: GridTable): ReadonlyMap<number, NoClient> {
  const found = new Map<number, NoClient>();
  let over: string | null = null;
  for (let row = header + 1; row < Math.min(end, grid.rows.length); row += 1) {
    const [{ text = '' } = {}, another] = (grid.rows[row] ?? []).filter(
      ({ kind }) => kind !== 'empty',
    );
    const line = another === undefined ? text.trim() : '';
    if (CLIENTS.test(line)) {
      over = null;
      // "Clients" alone repeats the heading of the column.
      if (line.includes(' ')) found.set(row, { is: 'skip', reason: `${A_LINE}, and is no name.` });
    } else if (PROSPECTS.test(line)) {
      over = line;
      found.set(row, { is: 'skip', reason: `${A_LINE}, and says that they are no clients yet.` });
    } else if (over !== null && text !== '') {
      const reason = `It stands under "${over}". Who has not signed yet is no client.`;
      found.set(row, { is: 'aside', reason, isApart: true });
    }
  }
  return found;
}
