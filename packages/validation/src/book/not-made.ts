import type { BookKind } from '@pb/contracts';

/*
 * What some words say was never made (decision 0041, D51). A team lists what it means to do in the
 * same columns as what it did: calls announced and not paid, commitments given by word, deals the
 * committee approved. The words over such a list, or in its status, say so with what is missing
 * ("not funded yet", "to be signed", "awaiting closing") or with a name for what is only meant
 * ("Soft circles", "Prospects", "Payments to come"). A deed by itself says the opposite: "Signed
 * commitments".
 *
 * The same words are said of other things beside the list, "Audit pending", "Next call: to be
 * announced", "Exit candidates", so what they are said of has to be the rows, or nothing.
 */

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));
/** Phrases of one word or more, the longest first. */
const phrases = (text: string): readonly (readonly string[])[] =>
  text
    .split('|')
    .map((phrase) => phrase.split(' '))
    .sort((one, other) => other.length - one.length);

interface Deed {
  /** What says that it was done: "paid". */
  made: ReadonlySet<string>;
  /** What comes before it, and says nothing by itself: "approved". Taken back, it was not done either. */
  early: ReadonlySet<string>;
  /** The same as a thing somebody waits for: "awaiting signature". */
  awaited: ReadonlySet<string>;
  /** What only comes after it, and tells that a row is no further than approved: "Approved, not funded". */
  later: ReadonlySet<string>;
  /** What is only meant is called so by itself: "prospects". */
  nouns: readonly (readonly string[])[];
  /** Said of the rows, before or behind their name or alone: "verbal", "in due diligence". */
  states: readonly (readonly string[])[];
  /** Said of the list itself as well, so that the rows have to be named: "Re-ups under review". */
  statesOfRows: readonly (readonly string[])[];
  /** What the rows are called. */
  rows: ReadonlySet<string>;
}

const TURNED_DOWN =
  'passed on|turned down|declined|rejected|said no to|did not do|did not make|did not invest|' +
  'did not invest in|did not commit|did not commit to|decided against|walked away from';
const LET_GO = 'lost|dropped|fell away|withdrawn|withdrew|cancelled|canceled';
const PLEDGE = {
  nouns:
    'soft circles|soft circle|soft commitments|soft commits|prospects|candidates|proposals|' +
    'indications of interest|indications|expressions of interest|pipeline|shortlist|short list|' +
    'longlist|long list|wish list|wishlist|draft allocation|draft allocations|' +
    'target allocation|target allocations|target commitments|target portfolio|model portfolio',
  states:
    'verbal|verbally|soft circled|prospective|proposed|potential|possible|indicative|indicated|' +
    'tentative|pending|interested|upcoming|in due diligence|under due diligence|in diligence|' +
    'talking to|speaking to|speaking with|in contact with|in conversation with|in dialogue with|' +
    'under consideration|under discussion|under negotiation|under evaluation|in discussion|' +
    'in discussions|in negotiation|in negotiations|in talks|in documentation|in docs|in legal|' +
    'under exclusivity|in exclusivity|in the pipeline|in the works',
  statesOfRows: `under review|to come|${LET_GO}`,
};

const COMMITTED: Omit<Deed, 'rows'> = {
  made: setOf('signed closed executed countersigned'),
  early: setOf('committed confirmed approved accepted made agreed'),
  awaited: setOf(
    'signature signatures signing signoff closing confirmation approval approvals acceptance ' +
      'documentation docs documents committee ic',
  ),
  later: setOf('funded paid invested called drawn'),
  nouns: phrases(PLEDGE.nouns),
  states: phrases(`${PLEDGE.states}|${TURNED_DOWN}`),
  statesOfRows: phrases(PLEDGE.statesOfRows),
};
const DEEDS: Partial<Record<BookKind, Deed>> = {
  cash_flow: {
    made: setOf('paid settled received wired funded collected'),
    early: setOf('called drawn sent made transferred confirmed approved due'),
    awaited: setOf('payment settlement receipt funding funds confirmation approval'),
    later: new Set(),
    nouns: phrases('pipeline|payables|receivables'),
    states: phrases(
      'announced|pending|upcoming|scheduled|proposed|prospective|tentative|indicative|' +
        'outstanding|open|payable|receivable|in the pipeline',
    ),
    statesOfRows: phrases(`to come|coming|${LET_GO}|void|voided`),
    rows: setOf(
      'calls contributions distributions payments drawdowns flows cashflows transactions ' +
        'proceeds fundings transfers wires amounts receipts fees expenses invoices items',
    ),
  },
  commitment: {
    ...COMMITTED,
    rows: setOf(
      'commitments funds managers gps sponsors primaries ups ons allocations allocation tickets ' +
        'names',
    ),
  },
  client_commitment: {
    ...COMMITTED,
    rows: setOf(
      'commitments investors clients lps partners members subscriptions allocations allocation ' +
        'tickets circles ups names',
    ),
  },
  holding: {
    made: setOf('invested funded closed completed acquired bought purchased paid'),
    early: setOf('signed approved agreed made'),
    awaited: setOf(
      'closing completion funding funds payment signing signature approval approvals ' +
        'documentation docs documents committee ic',
    ),
    later: new Set(),
    nouns: phrases(PLEDGE.nouns),
    states: phrases(`${PLEDGE.states}|announced|${TURNED_DOWN}`),
    statesOfRows: phrases(PLEDGE.statesOfRows),
    rows: setOf(
      'investments coinvestments deals transactions acquisitions opportunities companies ' +
        'positions holdings allocations allocation tickets names ons ups',
    ),
  },
};

/* ---- The words of a text ---- */

interface Word {
  word: string;
  /** It begins a part of its own, behind a comma, a bracket or a dash. */
  opens: boolean;
  /** The part before it is its label: "Status: not funded". */
  labelled: boolean;
}
const PARTS = /[a-z]+(?:'[a-z]+)?|\d[\d.,]*|[,;:()[\]/]|\s[-\u2013\u2014]+\s/g;
function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  let [opens, labelled] = [true, false];
  for (const [part] of text.toLowerCase().matchAll(PARTS)) {
    if (/^[a-z\d]/.test(part)) {
      words.push({ word: part, opens, labelled });
      [opens, labelled] = [false, false];
    } else [opens, labelled] = [true, part === ':'];
  }
  return words;
}

/** Words between a name and what is said of it, or before a name, that name nothing themselves. */
const SMALL = setOf(
  'a an the our we us i it they them their its is are was were be been being has have had will ' +
    'would can could may might that which who what where when how much many as so far yet still ' +
    'only now already just both each all any some other more than and or but also do did',
);
/** Said of the rows before their name: "capital calls", "new fund commitments", "follow-on investments". */
const BESIDE_ROWS = setOf(
  'capital fund client investor lp gp manager sponsor deal commitment call payment distribution ' +
    'contribution new further additional follow on co coinvest invest investment equity debt cash ' +
    'large small primary secondary direct first second third next last total re up current recent ' +
    'latest future remaining ic committee board q1 q2 q3 q4 q h1 h2 h fy january february march ' +
    'april may june july august september october november december jan feb mar apr jun jul aug ' +
    'sep sept oct nov dec quarter month year week',
);
/** Where one of these stands, what follows is no name of what is said before it. */
const LEADS_ON = setOf(
  'for by in at of to on from with after before until through via since during within if as',
);
/** One of them is no list: "Next call: to be announced", "Final closing to come". */
const ONE_THING = setOf(
  'call payment distribution contribution drawdown closing close audit report meeting statement ' +
    'letter valuation notice review version draft',
);
/** What can be open or missing for the figures, where the rows are as they are. */
const OF_THE_FIGURES = setOf(
  'value values valuation valuations mark marks nav navs figure figures number numbers audit ' +
    'audits report reports statement statements account accounts review reviews',
);
const isDay = (word: string): boolean => /^\d/.test(word);

interface Said {
  words: readonly Word[];
  deed: Deed;
}
const isDone = ({ made, early }: Deed, word: string): boolean => made.has(word) || early.has(word);
const isUndoneAlone = (deed: Deed, word: string): boolean =>
  word.startsWith('un') && isDone(deed, word.slice(2));
/** Whether a word says how far something is, as others beside it can: "signed and verbal commitments". */
const isOfDeed = (deed: Deed, word: string): boolean =>
  isDone(deed, word) ||
  isUndoneAlone(deed, word) ||
  [deed.states, deed.statesOfRows].some((all) =>
    all.some(([one, more]) => one === word && more === undefined),
  );

/** What the words before a phrase are said of: the rows, something else, or nothing. */
function before({ words, deed }: Said, from: number): 'rows' | 'other' | null {
  let isOther = false;
  let at = from;
  while (at > 0 && words[at]?.opens === false) {
    at -= 1;
    const { word = '' } = words[at] ?? {};
    if (OF_THE_FIGURES.has(word)) return 'other';
    if (deed.rows.has(word)) return 'rows';
    isOther ||= !(
      SMALL.has(word) ||
      LEADS_ON.has(word) ||
      isDay(word) ||
      isOfDeed(deed, word) ||
      (BESIDE_ROWS.has(word) && !ONE_THING.has(word))
    );
  }
  // "Next call: to be announced".
  const isOfLabel = words[at]?.labelled === true && ONE_THING.has(words[at - 1]?.word ?? '');
  return isOther || isOfLabel ? 'other' : null;
}

/** What the words behind a phrase name: "Unsigned commitments", "Proposed fees". */
function behind({ words, deed }: Said, to: number): 'rows' | 'other' | null {
  for (const { word, opens } of words.slice(to)) {
    if (opens || LEADS_ON.has(word)) return null;
    if (deed.rows.has(word)) return 'rows';
    if (!SMALL.has(word) && !BESIDE_ROWS.has(word) && !isDay(word) && !isOfDeed(deed, word))
      return 'other';
  }
  return null;
}

/** Words that take back what follows: "excluding proposals", "no longer pending". */
const WITHOUT = setOf('no not without excluding excludes exclude excl ex except than never');
const NEAR = 3;

/** Whether a phrase is there, and is said of the rows. */
function isOfRows(said: Said, from: number, to: number, mustName = false): boolean {
  const { words } = said;
  const near = words.slice(Math.max(0, from - NEAR), from);
  if (near.some(({ word }, i) => WITHOUT.has(word) && !near.slice(i + 1).some((one) => one.opens)))
    return false;
  const [left, right] = [before(said, from), behind(said, to)];
  if (left === 'rows' || right === 'rows') return true;
  return !mustName && left === null && right === null;
}

const has = (words: readonly Word[], at: number, phrase: readonly string[]): boolean =>
  phrase.every((word, i) => words[at + i]?.word === word && (i === 0 || !words[at + i]?.opens));

/** How long what takes the deed behind it back is: "not", "not yet been", "yet to be"; 0 for none. */
function takesBack(words: readonly Word[], at: number): number {
  const word = words[at]?.word ?? '';
  const isTo = word === 'to' && words[at + 1]?.word === 'be';
  if (!isTo && !['not', 'never', 'nothing', 'none'].includes(word)) return 0;
  let to = at + 1;
  while (['yet', 'been', 'be', 'formally'].includes(words[to]?.word ?? '')) to += 1;
  return to - at;
}
/** "Awaiting signature", "subject to approval", "before closing". */
const AWAITS = phrases(
  'awaiting|pending|before|until|subject to|waiting for|waiting on|conditional on',
);
/** "Signed off" and "closed-end" are not of the deed. */
const IS_ELSE = setOf('off out end ended');
/** How the book would stand with a deal that is still to close, whatever it is worth by then. */
const AS_IF = phrases('pro forma portfolio|pro forma book|pro forma|proforma');
export const isProForma = (text: string): boolean => /\bpro[- ]?forma\b/i.test(text);
/** What the committee says before anything is signed or paid. */
const APPROVED = setOf('approved agreed');
/** "Unfunded" is what is open of an amount, where nothing says that the deal is approved and no more. */
const OPEN_PART = 'unfunded';

/**
 * Whether a word names no deed where it stands, because it is taken back: "Not funded", "yet to be
 * invested", "approved but unfunded".
 */
export function isTakenBack(words: readonly string[], at: number): boolean {
  const all = words.map((word) => ({ word: word.toLowerCase(), opens: false, labelled: false }));
  if (all[at]?.word === OPEN_PART) return all.some(({ word }) => APPROVED.has(word));
  return all.slice(0, at).some((_, from) => {
    const length = takesBack(all, from);
    return length > 0 && from + length === at;
  });
}

/* ---- What they say ---- */

/** A long line, or one that ends as a sentence does, is a remark and no title. */
const isRemark = (text: string, count: number): boolean =>
  count > 24 ||
  (count > 5 && /[a-z\d)][.!?]$/i.test(text) && !/\b[a-z]\.?[a-z]\.$/i.test(text)) ||
  /^(?:\*|note\b|nb\b|source\b|\d{1,2}[.)] )/i.test(text);

/** What the words at one place say of the rows, and how many they are. */
interface Saying {
  length: number;
  says: 'done' | 'undone' | 'approved' | 'no further' | 'meant' | 'awaited' | null;
  word: string;
}
function sayingAt(said: Said, at: number): Saying {
  const { words, deed } = said;
  const { word = '' } = words[at] ?? {};
  const found = (length: number, says: Saying['says'], isOfThem: boolean): Saying => ({
    length,
    says: isOfThem ? says : null,
    word: words[at + length - 1]?.word ?? '',
  });
  const back = takesBack(words, at);
  const taken = back === 0 ? '' : (words[at + back]?.word ?? '');
  if (isDone(deed, taken) || deed.later.has(taken)) {
    const to = at + back + 1;
    const isOfThem = !IS_ELSE.has(words[to]?.word ?? '') && isOfRows(said, at, to);
    return found(back + 1, isDone(deed, taken) ? 'undone' : 'no further', isOfThem);
  }
  const waits = AWAITS.find((phrase) => has(words, at, phrase));
  if (waits !== undefined) {
    let to = at + waits.length;
    const awaited = (): boolean => deed.awaited.has(words[to]?.word ?? '');
    while (!awaited() && BESIDE_ROWS.has(words[to]?.word ?? '')) to += 1;
    if (awaited()) {
      while (awaited()) to += 1;
      return found(to - at, 'awaited', isOfRows(said, at, to));
    }
  }
  if (word.startsWith('un') && deed.later.has(word.slice(2)))
    return found(1, 'no further', isOfRows(said, at, at + 1));
  if (isUndoneAlone(deed, word)) {
    const isOpen = word === OPEN_PART && !words.some((one) => APPROVED.has(one.word));
    return found(1, 'undone', !isOpen && isOfRows(said, at, at + 1));
  }
  const asIf = AS_IF.find((phrase) => has(words, at, phrase));
  if (asIf !== undefined) return found(asIf.length, 'undone', isOfRows(said, at, at + asIf.length));
  const noun = deed.nouns.find((phrase) => has(words, at, phrase));
  if (noun !== undefined) return found(noun.length, 'meant', isOfRows(said, at, words.length));
  const state = deed.states.find((phrase) => has(words, at, phrase));
  const ofRows = state ?? deed.statesOfRows.find((phrase) => has(words, at, phrase));
  if (ofRows !== undefined)
    return found(
      ofRows.length,
      'meant',
      isOfRows(said, at, at + ofRows.length, state === undefined),
    );
  if (IS_ELSE.has(words[at + 1]?.word ?? '')) return found(1, null, false);
  const says = deed.made.has(word) ? 'done' : APPROVED.has(word) ? 'approved' : null;
  return found(1, says, says !== null && isOfRows(said, at, at + 1));
}

/**
 * Whether the rows of a kind were made. 'not made' says so of them, and 'meant' only has a name for
 * what is ahead, that something else on the sheet can have too: "Proposals", of new values.
 */
export type Making = 'made' | 'not made' | 'meant' | 'both';

/** What some words over the rows of a kind say of whether they were made; null when they say nothing of it. */
export function makingOf(text: string, kind: BookKind): Making | null {
  const deed = DEEDS[kind];
  const plain = text.trim();
  const words = deed === undefined ? [] : wordsOf(plain);
  if (deed === undefined || words.length === 0 || isRemark(plain, words.length)) return null;
  const said = new Map<Saying['says'], Set<string>>();
  for (let at = 0; at < words.length;) {
    const { says, word, length } = sayingAt({ words, deed }, at);
    if (says !== null) said.set(says, (said.get(says) ?? new Set()).add(word));
    at += length;
  }
  const done = said.get('done') ?? new Set();
  const undone = [...(said.get('undone') ?? [])].map((one) => one.replace(/^un/, ''));
  const isMeant = said.has('meant');
  if ((isMeant && done.size > 0) || undone.some((word) => done.has(word))) return 'both';
  // A signature is what makes a commitment: "Signed, not closed" is one.
  const isSigned = !deed.early.has('signed') && done.has('signed');
  const isUndone = undone.some((word) => (deed.made.has(word) ? !isSigned : done.size === 0));
  const isOnlyApproved = said.has('approved') && said.has('no further');
  if (isUndone) return 'not made';
  if (isMeant) return 'meant';
  if (done.size > 0) return 'made';
  return said.has('awaited') || isOnlyApproved ? 'not made' : null;
}

/** Who approves before anything is signed. */
const COMMITTEE = setOf('ic committee board');
/**
 * Whether a title says that the rows of a kind were approved, and nothing of what came of it:
 * "Approved at IC on 15 December". A list can be approved as well, so the rows or the committee
 * have to be named. A heading over the amounts says it of them: "Approved ($m)".
 */
export function isOnlyApproved(text: string, kind: BookKind, isHeading = false): boolean {
  const deed = DEEDS[kind];
  const plain = text.trim();
  if (deed === undefined || kind === 'cash_flow' || makingOf(plain, kind) !== null) return false;
  const words = wordsOf(plain);
  if (isRemark(plain, words.length)) return false;
  const isByCommittee = words.some(({ word }) => COMMITTEE.has(word));
  return words.some(({ word }, at) => {
    if (word !== 'approvals' && !APPROVED.has(word)) return false;
    // "Exits approved at IC" and "Values approved by the committee" are of something else.
    const isAlone = word === 'approvals' && words.length === 1;
    return isHeading || isOfRows({ words, deed }, at, at + 1, !isByCommittee && !isAlone);
  });
}

/** What a row has once it was made: money that has moved, or a value. */
export const ONCE_MADE: ReadonlySet<string> = new Set(['paidIn', 'distributions', 'value']);

/* ---- Beside payments that were made ---- */

/** Said of a payment that is still to be made. By itself "Open" can be an investment. */
export const OWED = /^(?:open|due|outstanding|overdue|not due|owed|owing)$/i;
/** It is on its way: "Approved", "Notice in", "Instructed". */
const ON_ITS_WAY =
  /^(?:approved|called|instructed|queued|processing|in (?:process|progress)|(?:call )?(?:notice|invoice) (?:in|sent|received|issued|out)|draft|tb[acd]|on hold|to (?:pay|follow)|with (?:the )?bank)\b/i;
/** Whether some words say of a payment, beside others that were made, that it was not. */
export const isUnpaid = (text: string): boolean => {
  const making = makingOf(text, 'cash_flow');
  return making === 'not made' || making === 'meant' || ON_ITS_WAY.test(text);
};
