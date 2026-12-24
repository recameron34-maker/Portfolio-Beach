import type { BookKind } from '@pb/contracts';
import type { Heading } from './headings.js';
import { isShortOfCertain, saysHowLikely } from './how-likely.js';
import {
  IS_MADE,
  OF_ITS_EXIT,
  canBeProposed,
  isClosed,
  isPassed,
  isProposal,
  saysHowFar,
  stageOf,
} from './in-pipeline.js';
import { noClientBy } from './no-client.js';
import { OWED, isUnpaid, makingOf } from './not-made.js';
import { isHowItDoes } from './on-plan.js';
import { isPlanned } from './plan-words.js';
import { inSentence, listed } from './say.js';
import type { TableColumn } from './table.js';
import type { TermLists } from './terms.js';

/*
 * What a status says of its rows (decision 0041, D51): that a commitment was signed, that nothing
 * is yet, how something we have is doing, or words nobody can place. Some words say it by
 * themselves: "Closed", "First meeting". Others only beside them: "Approved" is short of "Closed",
 * and says nothing on a list where every row has it. Once a column tells how far some rows are, one
 * whose words have no place is not taken for a commitment without a question.
 */

/* ---- What comes before a signature ---- */

/** People still meet, read and ask: "Intro call", "DDQ sent", "Reviewing PPM", "NDA signed". */
const EARLY =
  /\b(?:introduced|introductory|introductions?|intro|contacted|approached|shortlisted|ppm|ddq|questionnaire|data ?room|vdr|teaser|cim|nda|cda|loi|ioi|term ?sheets?|heads of terms|exclusivity|funds? flow|reference calls?|not interested|no interest|likely|unlikely|probable|probably|maybe)\b|^(?:met|pitched|keen)\b/i;
const MEETS = /\bmeetings?\b/i;
/** The meetings of a fund we are in. */
const OF_A_FUND = /\b(?:annual|advisory|agm|lpac|general|shareholders?|valuation)\b/i;
/** The papers of a signature that are not signed: "Docs in review", "Waiting for side letter". */
const ITS_PAPERS =
  /^(?:(?:reviewing|negotiating|drafting|finali[sz]ing|completing|awaiting|waiting for|at|with|the|final|legal|draft|sub|subscription|fund) )*(?:sub ?docs?|docs?|documents?|documentation|side[- ]letters?|lpa)(?: (?:out|sent|issued|circulated|in(?! (?:order|place|hand|full))|under|with|being|open|outstanding|pending|to|due|draft|drafted|drafting|review|negotiation|ongoing|requested)\b.*)?$/i;
/** "Board in January", "IC 14 March", "Trustee meeting in Q1". What the committee did is said with another word. */
const AT_BOARD =
  /^(?:(?:at|to|in|for|with|goes to|going to|before|awaiting|next|final|first|second|their|client|gp|the) )*(?:ic|investment committee|committee|board|trustees?)(?: (?:meeting|paper|memo|date|vote|decision|review|slot|approval))*(?: (?:due|pending|outstanding|scheduled|planned|expected|to come|tb[acd]|next|this|early|mid|late|later|in|on|by|end|q[1-4]|h[12]|\d+|jan\w*|feb\w*|mar\w*|apr\w*|may|june?|july?|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\b.*)?$/i;
const BIDDING =
  /^(?:(?:first|second|third|final|initial|revised|non-binding|binding|indicative|1st|2nd|our) )*(?:round )?(?:bids?|offers?)\b/i;
/** "Closed, lost", "Closed: did not proceed", "Fell away". */
const LET_GO =
  /^closed\b.*\b(?:lost|no deal|did not proceed|not proceeding|not pursued|declined|dropped|withdrawn|passed|dead|cancell?ed|turned down)\b|^(?:fell (?:away|through)|withdrew|not (?:proceeding|participating|pursued|coming in)|said no|lapsed|aborted)\b/i;

/* ---- What says something only beside others ---- */

/** Said of anything we have as well: "On hold", "Under review", and how warm or likely one is. */
const WAITS =
  /^(?:(?:(?:under|in|initial|first|further) review|reviewing|on hold|paused|deferred|postponed|delayed|pending|tb[acd]|in (?:process|progress)|hot|warm|lukewarm|cold)|\d{1,2}(?:[.,]\d+)?\s?%(?: (?:likely|probability|chance))?|50\s?\/\s?50)$/i;
/** The committee's word comes before the signature. */
const APPROVED =
  /^(?:(?:ic|board|committee|investment committee|trustees?|client|internally|fully|now) )?(?:approved|approval (?:given|received|obtained))\b/i;
/** The commitment itself, or a word for it where nothing is signed yet. */
const PROMISED = /^(?:(?:fully|now|formally) )?(?:committed|subscribed|accepted)\b/i;

/* ---- What was made ---- */

const DONE =
  /^(?:(?:fully|partly|partially|now|legally|already|all|sub|subscription|docs?|documents?|agreements?|spa|lpa|commitment|deal|investment|papers) )*(?:signed|closed|executed|countersigned|completed|funded|invested|called|drawn|acquired|bought|purchased|admitted|paid)(?:$|[,;:(.]| (?:on|in|at|by|and|with|subject|q[1-4]|h[12]|\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|-))/i;
const A_CLOSE =
  /^(?:(?:first|second|third|fourth|interim|subsequent|final|initial|1st|2nd|3rd|4th) )clos(?:e|es|ing|ings)\b/i;

/** What is said of something we have: how it does, and where a fund is in its life. */
const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));
const HOW_IT_IS = words(
  'active inactive dormant held holding hold owned investing investment invested harvest harvesting ' +
    'period term terms life year years final last extension extended ended ending ' +
    'expired mature maturing evergreen ramping up ramp deploying deployed deployment recycling ' +
    'distributing calling called performing underperforming outperforming nonperforming non ' +
    'impaired written off down wound watch watchlist list monitor monitoring monitored closely ' +
    'stable improving deteriorating strong weak good fair poor ok fine normal satisfactory ' +
    'concern concerns default defaulted restructured restructuring turnaround merged listed public ' +
    'private quoted core noncore legacy green amber red yellow orange grey gray black track ' +
    'behind ahead tail end late early partial partially fully post pre raised value creation ' +
    'realising realizing unrealised unrealized',
);
const SMALL = words('a an the in on of at to for with and or is are now still its to q1 q2 q3 q4');
/** Said of one we have, and of one we look at as well. */
const COULD_BE_BOTH = words(
  'new open live current existing ongoing continuing running raising fundraising marketing market ' +
    'high medium low draft final active phase stage 1 2 3 4 5 6 7 8 9 i ii iii iv a b c d re up reup',
);
const consistsOf = (text: string, ...sets: readonly ReadonlySet<string>[]): boolean => {
  const all = text.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
  return (
    all.length > 0 &&
    all.every((word) => sets.some((set) => set.has(word)) || SMALL.has(word) || /^\d/.test(word)) &&
    all.some((word) => sets.some((set) => set.has(word)))
  );
};

/* ---- The words of a column ---- */

type Says = 'open' | 'gone' | 'made' | 'held' | 'approved' | 'waits' | 'promised' | 'either' | null;

/** What one text of a status says by itself. */
function sayingOf(
  text: string,
  heading: Pick<Heading, 'key'>,
  kind: BookKind,
  lists: TermLists,
): Says {
  if (LET_GO.test(text)) return 'gone';
  if (IS_MADE.test(text) || A_CLOSE.test(text)) return 'made';
  if (isPassed(text, lists)) {
    if (isProposal(text, heading, kind, lists)) return 'gone';
    // The committee passed it, or it is a company we hold that is lost.
    return kind === 'holding' ? 'held' : 'approved';
  }
  if (OF_ITS_EXIT.test(text) || isHowItDoes(kind, text)) return 'held';
  const isEarly =
    EARLY.test(text) ||
    (MEETS.test(text) && !OF_A_FUND.test(text)) ||
    [ITS_PAPERS, AT_BOARD, BIDDING].some((early) => early.test(text));
  if (isEarly || isProposal(text, heading, kind, lists)) return 'open';
  if (WAITS.test(text)) return 'waits';
  const making = makingOf(text, kind);
  if (making === 'not made' || making === 'meant' || isPlanned(text, true, kind)) return 'open';
  if (APPROVED.test(text)) return 'approved';
  if (making === 'made' || DONE.test(text) || isClosed(text, lists)) return 'made';
  if (PROMISED.test(text)) return 'promised';
  // An investor is active while we still talk, and an investment once we hold it.
  if (kind === 'client_commitment' && /^active$/i.test(text)) return 'either';
  if (consistsOf(text, HOW_IT_IS)) return 'held';
  return consistsOf(text, HOW_IT_IS, COULD_BE_BOTH) ? 'either' : null;
}

/** Whether a row is on record by its status, or none yet, or nobody can tell. */
export type Verdict = 'made' | 'open' | 'unknown';

/** What some words say of their rows, each weighed beside the others; null where none tells how far a row is. */
function weigh(said: ReadonlySet<Says>, kind: BookKind): ((says: Says) => Verdict) | null {
  const [isOpen, isMade, isGone] = [said.has('open'), said.has('made'), said.has('gone')];
  // What was declined does not say of the others that they are signed.
  const isScale = isOpen || isMade || said.has('promised');
  if (!isScale && !isGone) return null;
  return (says) => {
    switch (says) {
      case 'open':
      case 'gone':
        return 'open';
      case 'made':
      case 'held':
        return 'made';
      // Short of the ones that are closed. Where none is, it may be as far as the list goes.
      case 'approved':
        if (isOpen && kind === 'cash_flow') return 'open';
        return isMade ? 'open' : isOpen ? 'unknown' : 'made';
      case 'waits':
        return isOpen || isGone ? 'open' : 'unknown';
      case 'promised':
        return isMade && isOpen ? 'unknown' : 'made';
      case 'either':
        return isOpen ? 'unknown' : 'made';
      case null:
        return isScale ? 'unknown' : 'made';
    }
  };
}

/**
 * What a column says of each row of a list. Null for one that is none of a status, for rows that
 * are no proposals, and where no word of it tells how far a row is.
 */
export function howFarBy(
  heading: Pick<Heading, 'key' | 'text'>,
  texts: ReadonlySet<string>,
  kind: BookKind,
  lists: TermLists,
): ((text: string) => Verdict) | null {
  // Certain or still to come: what has a probability is not made.
  if (saysHowLikely(heading) && (canBeProposed(kind) || kind === 'client'))
    return [...texts].some(isShortOfCertain)
      ? (text) => (isShortOfCertain(text) ? 'open' : 'made')
      : null;
  if (kind === 'client') {
    const isNone = noClientBy(heading, texts);
    return isNone && ((text) => (isNone(text) ? 'open' : 'made'));
  }
  if (!canBeProposed(kind) || !saysHowFar(heading)) return null;
  const each = new Map(
    [...texts].flatMap((text) =>
      text === '' ? [] : [[text, sayingOf(text, heading, kind, lists)] as const],
    ),
  );
  const verdictOf = weigh(new Set(each.values()), kind);
  // A blank says nothing of its row.
  return verdictOf && ((text) => (each.has(text) ? verdictOf(each.get(text) ?? null) : 'made'));
}

/* ---- A line over some rows ---- */

/** Kinds whose rows are signed, held or paid. How far a deal is, is on record. */
const canBeMade = (kind: BookKind): boolean => canBeProposed(kind) || kind === 'cash_flow';

const STATUS = { key: 'status' };
/** Words beside the ones above that make no name of a line: "NDA signed", "Approved by the committee". */
const BESIDE = words(
  'a an the of in on at by for to with and or not yet is are was been our us their first second ' +
    'third next last final initial preliminary call calls meeting meetings stage stages sent signed ' +
    'received open opened done held out under review ic investment committee board client clients ' +
    'trustees internally fully formally approved approval given obtained committed subscribed ' +
    'accepted docs documents documentation early late mid q1 q2 q3 q4 h1 h2 this week month quarter ' +
    'year january february march april may june july august september october november december ' +
    'jan feb mar apr jun jul aug sep oct nov dec',
);
const isSaidWhole = (text: string, saying: RegExp): boolean =>
  (
    text
      .toLowerCase()
      .replace(saying, ' ')
      .match(/[a-z]+|\d+/g) ?? []
  ).every((word) => BESIDE.has(word) || /^\d/.test(word));
/** Said of rows by the line over them alone: "To come", "Withdrawn", "Lost". */
const TO_COME = /^(?:(?:still|yet) )?(?:to (?:come|follow)|coming(?: up)?)$/i;
const TAKEN_BACK = /^(?:withdrawn|cancell?ed|void(?:ed)?)$/i;
const LOST = /^(?:lost|dropped)$/i;

/** "Pipeline Partners", "Candidate Capital Group": who some rows are of, and not how far they are. */
const A_FIRM =
  /^(?!(?:prospective|potential|possible|proposed|interested|new|verbal|soft)\b).*[a-z] (?:partners|capital|group|holdings|advis[eo]rs|management|equity|systems|labs|foods|inc|llc|llp|lp|ltd|plc|gmbh|corp|co)\.?$/i;

/** A line that nobody would take for a name, and that a cell has as well where nothing is known yet. */
const PENDING = /^pending$/i;
const NOT_KNOWN = /^(?:tb[acd]|to be (?:confirmed|determined)|to follow|not (?:yet )?confirmed)$/i;
/** Whether such words alone are a line over the rows under them, on a list whose other lines are the ones given. */
export const isLineOfGap = (text: string, kind: BookKind, others: () => boolean): boolean =>
  canBeMade(kind) && (PENDING.test(text) || (NOT_KNOWN.test(text) && others()));

/** What a line over some rows says of them. It can be a name as well, so a word in it is not enough. */
function lineSays(text: string, kind: BookKind, lists: TermLists): Says {
  const making = makingOf(text, kind);
  if (making === 'both' || A_FIRM.test(text)) return null;
  // A company that is lost is one we had.
  if (TO_COME.test(text) || (kind !== 'holding' && LOST.test(text)) || TAKEN_BACK.test(text))
    return 'open';
  if (making === 'not made' || (making === 'meant' && !WAITS.test(text))) return 'open';
  if (kind === 'cash_flow')
    return isUnpaid(text) || OWED.test(text) || making === 'meant' ? 'approved' : making;
  const says = sayingOf(text, STATUS, kind, lists);
  const isWhole =
    making !== null ||
    WAITS.test(text) ||
    LET_GO.test(text) ||
    stageOf(text, lists) !== undefined ||
    [ITS_PAPERS, AT_BOARD].some((early) => early.test(text)) ||
    [EARLY, MEETS, APPROVED, PROMISED, A_CLOSE].some(
      (saying) => saying.test(text) && isSaidWhole(text, saying),
    );
  return isWhole ? says : null;
}

/**
 * How far the rows under some lines are, for each line that says so: "Signed", "Approved, not
 * signed", "Prospects". Each is weighed beside the others, as the words of a status are.
 */
export function howFarUnder(
  lines: readonly string[],
  kind: BookKind,
  lists: TermLists,
): ReadonlyMap<string, Verdict> {
  if (!canBeMade(kind)) return new Map();
  const each = new Map(lines.map((text) => [text, lineSays(text.trim(), kind, lists)] as const));
  const verdictOf = weigh(new Set(each.values()), kind);
  return new Map(
    [...each].flatMap(([text, says]) =>
      verdictOf === null || says === null || says === 'either' ? [] : [[text, verdictOf(says)]],
    ),
  );
}

/* ---- What is asked ---- */

/** A row whose status has no place, with the column it stands in; none for the line over the row. */
export interface Unplaced {
  column: Pick<TableColumn, 'heading'> | null;
  status: string;
}
const WORDS_SHOWN = 4;
const [SIGNED, HELD] = [
  { label: 'Commitments with these words are signed', one: 'such a commitment is', are: 'signed' },
  { label: 'Investments with these words are held', one: 'such an investment is', are: 'held' },
] as const;
const askedOf = (kind: BookKind): typeof SIGNED | typeof HELD =>
  kind === 'holding' ? HELD : SIGNED;

/** Why the column itself is not read, once it left rows out. */
export const leavesOut = (kind: BookKind): string =>
  kind === 'client'
    ? 'it says how far each row is, and who has not signed yet is left out'
    : `it says how far each row is, and what is not ${askedOf(kind).are} yet is left out`;

/** What to ask once for all rows whose status has no place. */
export function askHowFar(
  kind: BookKind,
  rows: readonly Unplaced[],
): { label: string; reason: string } {
  const { label, are } = askedOf(kind);
  const each = [...new Set(rows.map(({ status }) => status))];
  const shown = each.slice(0, WORDS_SHOWN).map((status) => `"${status}"`);
  const more = each.length - shown.length;
  const texts = listed([...shown, ...(more > 0 ? [`${String(more)} more`] : [])], 'or');
  const column = rows[0]?.column ?? null;
  const [where, what] =
    column === null
      ? ['The lines over the rows say how far they are', 'stands under']
      : [`The column "${column.heading.text}" says how far each row is`, 'says'];
  const others =
    each.length === 1 && rows.length === 1
      ? ''
      : ' If only some of them are, answer yes and leave the others out.';
  return {
    label,
    reason: `${where}, and nothing tells whether what ${what} ${texts} is ${are}.${others}`,
  };
}
/** What such a row says until it is answered. */
export const waitsForAnswer = (kind: BookKind, { column, status }: Unplaced): string => {
  const { one, are } = askedOf(kind);
  const says =
    column === null
      ? `It stands under "${status}"`
      : `Its ${inSentence(column.heading.text)} is "${status}"`;
  return `${says}. Say for the sheet whether ${one} ${are}.`;
};
