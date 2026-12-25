import type {
  BookKind,
  BookRecord,
  DoubleCommandBody,
  DoubleField,
  DoubleItem,
  DoubleKind,
  DoublePair,
  DoubleRecord,
  DoubleRequest,
  DoubleWhat,
  Doubles,
} from '@pb/contracts';
import { BOOK_KIND_SPECS, bookField } from '@pb/validation';
import { joinList } from '../../lib/format.js';
import { dayOf } from '../intake/intake.js';
import { count, currencyOf, lowerFirst, valueText } from './book.js';

/*
 * What the pages say of two records that are one (decision 0041 D39). Pure: the API works out what
 * would move and what stands against it, and these are its words around it.
 */

/** Where the list of them stands, and one pair under it. */
export const DOUBLES_CRUMBS = [{ label: 'Records', to: '/data/records' }];
export const PAIR_CRUMBS = [...DOUBLES_CRUMBS, { label: 'Entered twice', to: '/data/doubles' }];

const byWords = (by: string | null): string => (by === null ? '' : ` by ${by}`);

/** One of the kind and several, in the middle of a sentence. */
const WORDS: Readonly<Record<DoubleKind, readonly [one: string, many: string]>> = {
  sponsor: ['sponsor', 'sponsors'],
  fund: ['sponsor fund', 'sponsor funds'],
  company: ['company', 'companies'],
  client: ['client', 'clients'],
  contact: ['person', 'people'],
};
export const oneOf = (kind: DoubleKind): string => WORDS[kind][0];
export const manyOf = (kind: DoubleKind): string => WORDS[kind][1];

/** The kinds of which two may be one, in the order the pages list kinds. */
export const DOUBLE_KINDS = Object.keys(WORDS) as DoubleKind[];
export const isDoubleKind = (kind: string): kind is DoubleKind => kind in WORDS;

/** What the address of the list says it was opened from: a record whose double is looked for. */
export function parseDoublesSearch(search: Record<string, unknown>): {
  kind?: DoubleKind;
  record?: string;
} {
  const { kind, record } = search;
  if (typeof kind !== 'string' || !isDoubleKind(kind)) return {};
  return { kind, ...(typeof record === 'string' && record !== '' ? { record } : {}) };
}

/** The page's own heading: what is asked, or what was done. */
export const pairTitle = ({ kind, isJoined }: Pick<DoublePair, 'kind' | 'isJoined'>): string =>
  isJoined ? `Two ${manyOf(kind)} that were joined` : `Are these one ${oneOf(kind)}?`;

/** What the two are called in a sentence: by their names, unless both have one name. */
export const namesOf = ({
  stays,
  leaves,
}: {
  stays: Pick<DoubleRecord, 'name'>;
  leaves: Pick<DoubleRecord, 'name'>;
}): { stays: string; leaves: string; isOneName: boolean } =>
  stays.name === leaves.name
    ? { stays: 'the one that stays', leaves: 'the one that closes', isOneName: true }
    : { stays: stays.name, leaves: leaves.name, isOneName: false };

/** "3 pairs of records may be one and the same." */
export const likelyWords = (n: number): string =>
  n === 1
    ? 'Two records may be one and the same.'
    : `${count(n)} pairs of records may be one and the same.`;

/** What was asked of two records, in the middle of a sentence. */
export function askedOfPair(what: DoubleWhat, pair: Pick<DoubleItem, 'stays' | 'leaves'>): string {
  const { stays } = pair;
  const { leaves, isOneName } = namesOf(pair);
  if (what === 'join')
    return isOneName
      ? `join the two records of ${stays.name}`
      : `join ${leaves} with ${stays.name}`;
  return `make ${isOneName ? `the two records of ${stays.name}` : `${stays.name} and ${leaves}`} two again`;
}

/** What waits for somebody to decide on it, in a line. */
export function waitingWords(item: Doubles['waiting'][number]): string {
  const { what, isOwn, askedBy, askedAt, reason } = item;
  const who = isOwn ? 'You' : (askedBy ?? 'Someone');
  return `${who} asked on ${dayOf(askedAt)} to ${askedOfPair(what, item)}: "${reason}"`;
}

export function joinedWords(item: Doubles['joined'][number]): string {
  const { stays, at, by } = item;
  const { leaves, isOneName } = namesOf(item);
  const what = isOneName
    ? `The two records of ${stays.name} are one`
    : `${leaves} is now ${stays.name}`;
  return `${what}, since ${dayOf(at)}${by === null ? '' : `, approved${byWords(by)}`}.`;
}

/* ---- What each says ---- */

const labelOf = (kind: DoubleKind, field: string): string =>
  bookField(kind, field)?.label ?? BOOK_KIND_SPECS[kind].label;

type Side = 'stays' | 'leaves';

/** The currency one of the two has, by what is asked of each field that names one. */
const currencyIn = (
  { fields }: Pick<DoublePair, 'fields'>,
  valueOf: (field: DoubleField) => string | null,
): string | null =>
  currencyOf({ values: Object.fromEntries(fields.map((one) => [one.field, valueOf(one)])) });

/** One value of one side as its form shows it, in the currency that side has. */
export function sideText(
  pair: Pick<DoublePair, 'kind' | 'fields'>,
  field: DoubleField,
  side: Side,
) {
  const currency = currencyIn(pair, (one) => one[side]);
  return valueText(bookField(pair.kind, field.field), field[side], currency);
}

export const fieldLabel = labelOf;

/** One thing to choose: the fields that go together, and what each of the two says of them. */
export interface Choice {
  choice: string;
  label: string;
  stays: string;
  leaves: string;
}

/** More than this is read in the table above, and chosen by which of the two says it. */
const SHORT = 60;

/** The choices a pair leaves open: what differs is chosen, and what only one of them says is kept. */
export function choicesOf(pair: Pick<DoublePair, 'kind' | 'fields'>): Choice[] {
  const groups = new Map<string, DoubleField[]>();
  for (const field of pair.fields)
    if (field.choice !== null)
      groups.set(field.choice, [...(groups.get(field.choice) ?? []), field]);
  return [...groups].map(([choice, fields]) => {
    const said = (side: Side): string =>
      fields.length === 1 && fields[0] !== undefined
        ? sideText(pair, fields[0], side)
        : fields
            .map((field) => `${labelOf(pair.kind, field.field)} ${sideText(pair, field, side)}`)
            .join(', ');
    const [first, ...rest] = fields.map(({ field }) => labelOf(pair.kind, field));
    const [stays, leaves] = [said('stays'), said('leaves')];
    const isLong = stays.length > SHORT || leaves.length > SHORT;
    return {
      choice,
      label: joinList([first ?? '', ...rest.map(lowerFirst)]),
      stays: isLong ? 'As the one that stays has it' : stays,
      leaves: isLong ? 'As the one that closes has it' : leaves,
    };
  });
}

/** What goes back when a join is undone: "Tier: Core relationship (now Active)". */
export const goesBackWords = (pair: Pick<DoublePair, 'kind' | 'fields'>): string[] =>
  pair.fields
    .filter(({ takes }) => takes)
    .map((field) => {
      const currency = currencyIn(pair, (one) => (one.takes ? one.before : one.stays));
      const before =
        field.before === null
          ? 'no value'
          : valueText(bookField(pair.kind, field.field), field.before, currency);
      return `${labelOf(pair.kind, field.field)}: ${before} (now ${sideText(pair, field, 'stays')})`;
    });

/* ---- What was asked and done ---- */

/** Who asked for what, when and why. */
export const askedWords = ({ what, isOwn, askedBy, askedAt, reason }: DoubleRequest): string =>
  `${isOwn ? 'You' : (askedBy ?? 'Someone')} asked on ${dayOf(askedAt)} to ${
    what === 'join' ? 'join the two' : 'make them two again'
  }: "${reason}"`;

/** What became of a request, or that the two were said to be two. */
export function decidedWords(request: DoubleRequest): string {
  const { what, state, apart, askedBy, askedAt, decidedAt, decidedBy, decisionReason } = request;
  const when = ` on ${dayOf(decidedAt ?? askedAt)}`;
  const why = decisionReason === null ? '' : `: "${decisionReason}"`;
  if (apart && state === 'Withdrawn' && decisionReason === null)
    return `Said to be two${when}${byWords(askedBy)}: "${request.reason}"`;
  if (apart) return `Said to be two${when}${byWords(decidedBy)}${why}`;
  if (state === 'Refused') return `Refused${when}${byWords(decidedBy)}${why}`;
  if (state === 'Withdrawn') return `Withdrawn${when}${why}`;
  return `${what === 'join' ? 'Joined' : 'Made two again'}${when}, approved${byWords(decidedBy)}.`;
}

/** Whether what was asked is said over what became of it: that they are two was asked of nobody. */
export const wasAsked = ({ apart, state, decisionReason }: DoubleRequest): boolean =>
  !(apart && state === 'Withdrawn' && decisionReason === null);

/** What a command did, from the answer. */
export function doneWords({ command }: DoubleCommandBody, after: DoublePair): string {
  const { stays, leaves, isOneName } = namesOf(after);
  const both = isOneName ? 'The two' : `${stays} and ${leaves}`;
  switch (command) {
    case 'ask':
      return `You asked to ${after.isJoined ? 'make them two again' : 'join them'}. The book stays as it is until somebody else decides.`;
    case 'approve':
      if (!after.isJoined) return `${both} are two again.`;
      return isOneName
        ? 'The two are one now.'
        : `${leaves} is ${stays} now: a file or a paper with either name finds it.`;
    case 'refuse':
      return 'The request was refused. The book stays as it is.';
    case 'withdraw':
      return 'The request was withdrawn. The book stays as it is.';
    case 'apart':
      return `${both} are two: that is kept, and they are not shown as a likely pair again.`;
  }
}

/** How it stands when a command was not done. */
export const STANDS: Readonly<Record<DoubleCommandBody['command'], string>> = {
  ask: 'It was not asked for.',
  approve: 'Nothing was done.',
  refuse: 'The request was not refused.',
  withdraw: 'The request was not withdrawn.',
  apart: 'That they are two was not kept.',
};

/** How many names are written out where a record is told in a line. */
const NAMES_TOLD = 4;

/** What else a record goes by: a person by addresses, anything else by names. */
export function alsoCalled(kind: BookKind, names: readonly string[]): string {
  const rest = names.length - NAMES_TOLD;
  const told = [...names.slice(0, NAMES_TOLD), ...(rest > 0 ? [`${rest} more`] : [])];
  return `${kind === 'contact' ? 'Also reached at' : 'Also called'} ${joinList(told)}`;
}

/** The other names a search found a record by: none where what it is called now says every word. */
export function foundBy({ title, otherNames = [] }: BookRecord, sought: string): string[] {
  const words = sought.toLowerCase().split(/\s+/);
  const lacking = words.filter((word) => word !== '' && !title.toLowerCase().includes(word));
  return otherNames.filter((name) => lacking.some((word) => name.toLowerCase().includes(word)));
}
