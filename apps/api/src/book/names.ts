import { editDistance, normalizeName } from '@pb/validation';

/*
 * Whether two names are one record (docs/03 section 5, decision 0041 D7). A name links only when it
 * is the name on record, or another name on record, without case, accents, spaces and punctuation,
 * or when nothing but the legal form at its end is different and no second record could be meant.
 * A name that is merely close is never linked: a person says which it is. What counts as close is
 * the shared rule (isNearMiss) with what private equity names need beside it: "Fund III" and "Fund
 * IV" are two funds however close they read, "Example Capital" may well be "Example Capital
 * Partners, LLC", and "Teak" is another word than "Oak" in however long a name.
 */

/** What a company is called in law, or in general. It never tells two names apart. */
const LEGAL = new Set(
  (
    'llc inc incorporated corp corporation ltd limited lp llp plc gmbh ag sa sas sarl spa srl nv bv ab asa oy ' +
    'co company companies holding holdings holdco group fund funds'
  ).split(' '),
);
/** What a manager or a company adds to its name in one file and leaves out in the next. */
const ADDED = new Set(
  (
    'partners partner capital management advisors advisers investment investments investors equity private asset ' +
    'ventures associates international global technologies technology tech solutions services systems industries'
  ).split(' '),
);

/**
 * The legal forms a name ends with, each under one word however it is written. Only these are
 * settled by rule: "Holdings", "Group" and "Fund" are words of a name, and a company and the one
 * that holds it may differ by nothing else.
 */
const FORMS: ReadonlyMap<string, string> = new Map(
  (
    [
      ['inc', 'inc incorporated'],
      ['corp', 'corp corporation'],
      ['llc', 'llc limitedliabilitycompany'],
      ['ltd', 'ltd limited ptyltd'],
      ['lp', 'lp limitedpartnership'],
      ['llp', 'llp limitedliabilitypartnership'],
      ['plc', 'plc publiclimitedcompany'],
      ['gmbh', 'gmbh'],
      ['scsp', 'scsp'],
      ...[
        'ab',
        'ag',
        'asa',
        'bv',
        'nv',
        'oy',
        'sa',
        'sarl',
        'sas',
        'sca',
        'scs',
        'slp',
        'spa',
        'srl',
      ].map((form) => [form, form] as const),
    ] as const
  ).flatMap(([form, written]) => written.split(' ').map((one) => [one, form] as const)),
);
/** Forms that are words or initials as well ("Spa"): read only in capitals, or with their points. */
const IN_CAPITALS = new Set('ab ag asa bv nv oy sa sas sca scs slp spa srl'.split(' '));
const LONGEST_FORM = 4;

/** A name as names are compared without the legal form at its end, and that form; null when it has none. */
export function inLaw(name: string): { base: string; form: string | null } {
  const written = name.split(/[^\p{L}\p{M}\p{Nd}]+/u).filter((word) => normalizeName(word) !== '');
  const shouted = name === name.toUpperCase();
  for (let taken = Math.min(LONGEST_FORM, written.length - 1); taken > 0; taken--) {
    const last = written.slice(-taken);
    const form = FORMS.get(last.map(normalizeName).join(''));
    if (form === undefined) continue;
    // "L.P." comes as two letters. One word has to be written the way the form is.
    const [only = ''] = last;
    const isWord = taken === 1 && IN_CAPITALS.has(form);
    if (isWord && only !== 'SpA' && (shouted || only !== only.toUpperCase())) continue;
    if (taken > 1 && form === 'ab') continue;
    return { base: written.slice(0, -taken).map(normalizeName).join(''), form };
  }
  return { base: normalizeName(name), form: null };
}

const ROMAN = /^x{0,3}(?:ix|iv|v?i{0,3})$/;
const ROMAN_VALUE: Readonly<Record<string, number>> = { i: 1, v: 5, x: 10 };

/** Whether a word in small letters is a Roman numeral, as the members of a series are counted. */
export const isRoman = (word: string): boolean => word !== '' && ROMAN.test(word);

/** The number a word stands for in a series (III and 3 are one number), or the letter ("Vehicle B"); null for a word. */
function markOf(word: string): string | null {
  if (/^\d+$/.test(word)) return word.replace(/^0+(?=\d)/, '');
  if (ROMAN.test(word)) {
    let total = 0;
    const values = [...word].map((letter) => ROMAN_VALUE[letter] ?? 0);
    values.forEach((value, i) => {
      total += value < (values[i + 1] ?? 0) ? -value : value;
    });
    return String(total);
  }
  return word.length === 1 ? word : null;
}

interface Shape {
  /** The name as names are compared. */
  key: string;
  /** Its words, without the legal form at the end and "the" in front. */
  words: readonly string[];
  core: string;
  /** Its numbers and single letters, in order: what tells the members of a series apart. */
  marks: readonly string[];
  /** How often each letter is in the core, for a quick answer about names that are far apart. */
  letters: Uint8Array;
}

function shapeOf(name: string): Shape {
  const all = name
    .split(/[^\p{L}\p{M}\p{Nd}]+/u)
    .map(normalizeName)
    .filter((word) => word !== '');
  const marks: string[] = [];
  const words: string[] = [];
  for (const word of all) {
    const mark = markOf(word);
    if (mark === null) words.push(word);
    else marks.push(mark);
  }
  if (words.length > 1 && words[0] === 'the') words.shift();
  while (words.length > 1 && LEGAL.has(words.at(-1) ?? '')) words.pop();
  const core = words.join('');
  const letters = new Uint8Array(27);
  for (let i = 0; i < core.length; i++) {
    const at = core.charCodeAt(i) - 97;
    const slot = at >= 0 && at < 26 ? at : 26;
    letters[slot] = (letters[slot] ?? 0) + 1;
  }
  return { key: normalizeName(name), words, core, marks, letters };
}

/** How many letters may differ. A name of two letters is not close to any other. */
function allowedEdits(length: number): number {
  if (length <= 2) return 0;
  return length <= 6 ? 1 : Math.max(2, Math.floor(length * 0.15));
}

/** True when two neighbouring letters, written the other way round, are all that differs. */
function areSwapped(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return (
    at + 1 < a.length &&
    a[at] === b[at + 1] &&
    a[at + 1] === b[at] &&
    a.slice(at + 2) === b.slice(at + 2)
  );
}

/** Whether one word is the other with a slip of the hand in it. */
function isSlip(a: string, b: string): boolean {
  if (a === b) return true;
  const allowed = allowedEdits(Math.max(a.length, b.length));
  return allowed > 0 && (areSwapped(a, b) || editDistance(a, b, allowed) <= allowed);
}

/**
 * Whether slips are all that tells two names apart, each measured by the word it is in. When one has
 * more words, what stands between the words both have is read as one: "Blue Water" and "Bluewater".
 */
function onlySlips(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === b.length) return a.every((word, i) => isSlip(word, b[i] ?? ''));
  const shorter = Math.min(a.length, b.length);
  let start = 0;
  while (start < shorter && a[start] === b[start]) start++;
  let end = 0;
  while (end < shorter - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const left = a.slice(start, a.length - end).join('');
  const right = b.slice(start, b.length - end).join('');
  return left === '' || right === '' || isSlip(left, right);
}

/** True when the letters alone show the two are further apart than allowed. */
function lettersFarApart(a: Uint8Array, b: Uint8Array, allowed: number): boolean {
  let more = 0;
  let fewer = 0;
  for (let i = 0; i < a.length; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference > 0) more += difference;
    else fewer -= difference;
  }
  return more > allowed || fewer > allowed;
}

const isStart = (short: readonly string[], long: readonly string[]): boolean =>
  short.length <= long.length && short.every((part, i) => part === long[i]);

/** One name is the other with words such as "Partners" or "Capital" added at its end. */
function onlyAdds(a: readonly string[], b: readonly string[]): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return (
    short.length > 0 &&
    isStart(short, long) &&
    long.slice(short.length).every((word) => ADDED.has(word) || LEGAL.has(word))
  );
}

/** How far apart two names are when they are close, 0 being the closest; null when they are not close. */
function closeness(a: Shape, b: Shape): number | null {
  if (a.key === b.key || a.core === '' || b.core === '') return null;
  const sameSeries = a.marks.length === b.marks.length && isStart(a.marks, b.marks);
  if (!sameSeries) {
    // "Fund III" against "Fund IV" is two funds. A name without its number may be either.
    const [short, long] = a.marks.length <= b.marks.length ? [a, b] : [b, a];
    if (!isStart(short.marks, long.marks)) return null;
    return a.core === b.core || onlyAdds(a.words, b.words) ? 1 : null;
  }
  if (a.core === b.core) return 0;
  if (onlyAdds(a.words, b.words)) return 1;
  const longest = Math.max(a.core.length, b.core.length);
  const allowed = allowedEdits(longest);
  if (
    Math.abs(a.core.length - b.core.length) > allowed ||
    lettersFarApart(a.letters, b.letters, allowed)
  )
    return null;
  const edits = editDistance(a.core, b.core, allowed);
  return edits <= allowed && onlySlips(a.words, b.words) ? edits : null;
}

/** Whether two names are close enough for a person to be asked. */
export function areNear(a: string, b: string): boolean {
  return closeness(shapeOf(a), shapeOf(b)) !== null;
}

export interface NameGuard {
  nameA: string;
  nameB: string;
  reason: string;
}

export interface NearName<T> {
  record: T;
  /** Why the two are never the same, when the pair is on the list of names that never match. */
  guard: string | null;
}

interface Entry<T> {
  record: T;
  shape: Shape;
}

/** The names of one kind of record, on record and in the file, with what each could be. */
export class NameBook<T extends { readonly id: string }> {
  private readonly byKey = new Map<string, T[]>();
  private readonly bySeries = new Map<string, Entry<T>[]>();
  /** The records by their names without a legal form, each with the form it goes by. */
  private readonly byBase = new Map<string, { record: T; form: string | null }[]>();
  /** The legal forms the names of the file have, by the rest of the name. */
  private readonly formsSeen = new Map<string, Set<string>>();
  private readonly guards = new Map<string, Map<string, string>>();

  constructor(guards: readonly NameGuard[] = []) {
    const keep = (from: string, to: string, reason: string): void => {
      const others = this.guards.get(from) ?? new Map<string, string>();
      others.set(to, reason);
      this.guards.set(from, others);
    };
    for (const guard of guards) {
      const a = normalizeName(guard.nameA);
      const b = normalizeName(guard.nameB);
      keep(a, b, guard.reason);
      keep(b, a, guard.reason);
    }
  }

  /** `near: false` keeps a record findable by its exact name and out of every question. */
  add(record: T, name: string, options: { near?: boolean } = {}): void {
    const shape = shapeOf(name);
    if (shape.key === '') return;
    const held = this.byKey.get(shape.key) ?? [];
    if (!held.includes(record)) this.byKey.set(shape.key, [...held, record]);
    if (options.near === false) return;
    const series = shape.marks.join(' ');
    const entries = this.bySeries.get(series) ?? [];
    entries.push({ record, shape });
    this.bySeries.set(series, entries);
    const { base, form } = inLaw(name);
    this.byBase.set(base, [...(this.byBase.get(base) ?? []), { record, form }]);
  }

  /** A name the file has somewhere: with two forms of one name in it, neither is settled by rule. */
  seen(name: string): void {
    const { base, form } = inLaw(name);
    if (form === null) return;
    this.formsSeen.set(base, (this.formsSeen.get(base) ?? new Set<string>()).add(form));
  }

  /**
   * The one record whose name is this one but for the legal form at the end: "Trial Cedar Holdings"
   * and "Trial Cedar Holdings, Inc.". Null when two could be meant, by the record or by the forms,
   * and for a pair that is never the same. Only records in `mayMean` count.
   */
  inOtherForm(name: string, mayMean: (record: T) => boolean): T | null {
    const { base, form } = inLaw(name);
    const known = (this.byBase.get(base) ?? []).filter(({ record }) => mayMean(record));
    const [first] = known;
    const forms = new Set([form, ...known.map((k) => k.form), ...(this.formsSeen.get(base) ?? [])]);
    forms.delete(null);
    if (first === undefined || forms.size > 1) return null;
    if (known.some(({ record }) => record !== first.record)) return null;
    const never = [...(this.guards.get(normalizeName(name)) ?? new Map<string, string>()).keys()];
    return never.some((other) => this.byKey.get(other)?.includes(first.record) === true)
      ? null
      : first.record;
  }

  /** The records that go by exactly this name. More than one is a question, like a near name. */
  exact(name: string): readonly T[] {
    return this.byKey.get(normalizeName(name)) ?? [];
  }

  /** The records whose name is close to this one, or is on the list of names never matched with it; nearest first. */
  near(name: string): NearName<T>[] {
    const shape = shapeOf(name);
    if (shape.key === '') return [];
    const found = new Map<T, { distance: number; guard: string | null }>();
    const consider = (record: T, distance: number, guard: string | null): void => {
      const before = found.get(record);
      if (before === undefined || guard !== null || distance < before.distance)
        found.set(record, { distance, guard: guard ?? before?.guard ?? null });
    };
    for (const [other, reason] of this.guards.get(shape.key) ?? [])
      for (const record of this.byKey.get(other) ?? []) consider(record, 0, reason);
    for (const [, entries] of this.seriesOf(shape))
      for (const entry of entries) {
        const distance = closeness(shape, entry.shape);
        if (distance !== null) consider(entry.record, distance, null);
      }
    return [...found]
      .sort(([, a], [, b]) => a.distance - b.distance)
      .map(([record, { guard }]) => ({ record, guard }));
  }

  /** Only names of the same series, or of one that begins or continues it, can be close. */
  private seriesOf(shape: Shape): Iterable<[string, Entry<T>[]]> {
    const own = shape.marks.join(' ');
    return [...this.bySeries].filter(
      ([series]) =>
        series === own ||
        series === '' ||
        own === '' ||
        series.startsWith(`${own} `) ||
        own.startsWith(`${series} `),
    );
  }
}
