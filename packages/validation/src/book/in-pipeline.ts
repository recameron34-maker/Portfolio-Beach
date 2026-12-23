import type { BookKind } from '@pb/contracts';
import { headingKey } from './headings.js';
import type { Heading } from './headings.js';
import { termOf, wordsOfList } from './terms.js';
import type { TermLists } from './terms.js';

/*
 * How far a deal is (decision 0041, D51). A deal we look at has the headings of an investment we
 * hold, and a fund we look at those of one we committed to. Nothing is held and nothing committed
 * before a deal is closed, so a list whose rows stand at "IC" or "Diligence" is one of deals, and
 * a list of commitments has a few beside the ones it is of, which are none yet.
 */

/** Stages that are said of a deal alone. A task is closed too, a paper signed and a request declined. */
export const OF_DEALS_ALONE: ReadonlySet<string> = new Set([
  'deal_stage.screening',
  'deal_stage.prescreen',
  'deal_stage.diligence',
  'deal_stage.ic',
]);
const CLOSED = 'deal_stage.closed';
const CLOSING = 'deal_stage.closing';
const PASSED = 'deal_stage.passed';

/** A signature is one stage of a closing, and what makes a commitment. */
const SIGNED = /^signed$/i;

/* ---- What a status says is not made ---- */

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
/** Headings of a column that says how far each row is. */
const HOW_FAR = keysOf(
  'status|state|stage|deal stage|deal status|pipeline stage|pipeline status|commitment status|' +
    'investment status|closing status|process status|current status|current stage',
);
/** The same of the committee and of an approval: what "passed" there went through. */
const OF_APPROVAL = keysOf('ic status|approval status|record status|row status');
export const saysHowFar = ({ key }: Pick<Heading, 'key'>): boolean =>
  HOW_FAR.has(key) || OF_APPROVAL.has(key);

/** Kinds whose rows can be proposals instead: what we would hold, and what would be committed. */
const PROPOSED: ReadonlySet<BookKind> = new Set(['holding', 'commitment', 'client_commitment']);
export const canBeProposed = (kind: BookKind): boolean => PROPOSED.has(kind);

/** "Closed, subject to adjustments", "Final close": it is made, whatever comes after. */
const IS_MADE = /^(?:closed|(?:first|second|interim|subsequent|final|initial) clos(?:e|ing))\b/i;
/** What is said of the end of an investment is said of one we hold. */
const OF_ITS_EXIT =
  /\b(?:exit\w*|sale|sell\w*|sold|reali[sz]\w*|divest\w*|dispos\w*|refinanc\w*|recap\w*|merger|ipo|liquidat\w*|wind\w*|exten\w*|transfer\w*|audit\w*|valuation|nav|report\w*)\b/i;
/** "Subject to IC", "Awaiting final IC approval", "Approved, pending documentation". */
const AWAITS =
  /\b(?:subject to|awaiting|waiting (?:for|on)|pending|before)\b[^,;]*\b(?:ic|committee|approvals?|consents?|signatures?|signing|sign[- ]?off|clos(?:e|ing)|documentation|docs?|documents|legal|diligence|dd|board|allocation)\b/i;
/** "IC pending", "Approval outstanding", "IC scheduled". */
const IS_AWAITED =
  /\b(?:ic|committee|approvals?|consents?|signatures?|signing|clos(?:e|ing)|documentation|docs?|documents|legal|diligence|dd|board|allocation)\b[^,;]*\b(?:pending|outstanding|scheduled|to come|tb[acd])\b/i;
/** "Approved, not signed", "Yet to be closed". */
const IS_NOT_DONE =
  /\b(?:not|not yet|not been|to be|yet to be) (?:signed|closed|committed|approved|made)\b|\bunsigned\b/i;
/** "To IC", "Preliminary IC", "IC 14 October". */
const AT_COMMITTEE =
  /^(?:(?:at|in|to|for|going to|pre|prelim|preliminary|first|second|final|next|upcoming)[- ])?(?:ic|investment committee)(?: (?:stage|review|paper|memo|date|next week|\d.*))?$/i;
/** What comes before there is anything to sign. */
const COMES_EARLY =
  /\b(?:term ?sheet|loi|ioi|letter of intent|indications? of interest|indicative|soft[- ]?circled?|exploring|considering|evaluating|prospects?|prospective|potential|possible|in discussions?|in negotiations?|negotiating|discussed|interested)\b/i;
/** Said alone, of what we were shown or asked for and have not signed. */
const NOT_SIGNED =
  /^(?:offered|requested|reserved|(?:in )?legal(?: (?:review|docs?|documentation))?)$/i;
/** "Closing Q1 2027", "Closes in March". */
const CLOSES_LATER = /^(?:closing|closes|to close|signing)\b/i;
/** Of a company we hold these say what became of it, and of a deal that we let it go. */
const IS_LOST = /^(?:dead|lost|killed|abandoned)\b/i;
/** Said of anything we hold as well, and of a proposal where others beside it are at some stage. */
const COULD_WAIT =
  /^(?:(?:under|in|initial|first|further) review|reviewing|on hold|paused|deferred|postponed|delayed|pending|tb[acd]|in (?:process|progress))$/i;

/** Whether a status by itself says that a row is not made yet, or never was. */
function isProposal(
  text: string,
  { key }: Pick<Heading, 'key'>,
  kind: BookKind,
  lists: TermLists,
): boolean {
  if (IS_MADE.test(text) || OF_ITS_EXIT.test(text)) return false;
  const code = termOf(text, wordsOfList(lists, 'deal_stage'))?.code;
  if (code === PASSED) return HOW_FAR.has(key) && !(kind === 'holding' && IS_LOST.test(text));
  if (code === CLOSING) return !SIGNED.test(text);
  if (code !== undefined) return OF_DEALS_ALONE.has(code);
  return [
    AWAITS,
    IS_AWAITED,
    IS_NOT_DONE,
    AT_COMMITTEE,
    COMES_EARLY,
    NOT_SIGNED,
    CLOSES_LATER,
  ].some((words) => words.test(text));
}

/**
 * What a column says of each row of a list: whether it is not made yet, or never was. Null for a
 * column that is none of a status, and for rows that are no proposals.
 */
export function notMadeBy(
  heading: Pick<Heading, 'key'>,
  texts: ReadonlySet<string>,
  kind: BookKind,
  lists: TermLists,
): ((text: string) => boolean) | null {
  if (!canBeProposed(kind) || !saysHowFar(heading)) return null;
  const open = new Set([...texts].filter((text) => isProposal(text, heading, kind, lists)));
  if (open.size === 0) return null;
  return (text) => open.has(text) || COULD_WAIT.test(text);
}

/* ---- A list of deals ---- */

/**
 * Whether the words of a column, one for each row, give the stage of each deal, with as many at
 * least not closed yet as there are others. Only a heading that says "Stage" is sure: under
 * "Status" an investment is "New" and "Signed" too.
 */
export function isInPipeline(texts: readonly string[], lists: TermLists, isSure: boolean): boolean {
  const words = wordsOfList(lists, 'deal_stage');
  const each = new Set(texts);
  const codes = new Map([...each].map((text) => [text, termOf(text, words)?.code] as const));
  const known = [...codes.values()].filter((code) => code !== undefined);
  const isOpen = (code: string): boolean => (isSure ? code !== CLOSED : OF_DEALS_ALONE.has(code));
  if (known.length * 2 < each.size || !known.some(isOpen)) return false;
  const open = texts.filter((text) => {
    const code = codes.get(text);
    if (code === undefined || code === CLOSED || SIGNED.test(text)) return false;
    return isSure || code === PASSED || code === CLOSING || OF_DEALS_ALONE.has(code);
  });
  return open.length * 2 >= texts.length;
}
