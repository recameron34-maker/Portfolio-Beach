import type { BookFinding } from '@pb/contracts';
import { columnWords } from './columns.js';
import { contentsOf } from './contents.js';
import { dayIn } from './days-under.js';
import { fieldsOfHeading } from './headings.js';
import { bookField } from './kinds.js';
import type { BookCell } from './reading.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { listed, say, upper } from './say.js';
import type { GridTable } from './table.js';
import { termIn, termOf, wordsOfList } from './terms.js';
import type { Term, TermLists } from './terms.js';
import { isGap, numberParts } from './values.js';

/*
 * What a list of securities says in the words of another column (decision 0041, D51). Several terms
 * can stand in one cell: "1.0x, non-participating", "8% cumulative, PIK", "Common, 1:1". Taken
 * whole such a cell is on no list, and the person was asked which of three things it is where it is
 * none of them. And a list without a column for the type has it in the name of each class.
 */

/* ---- Several terms in one cell ---- */

/** What a cell gives, by the field that takes it. */
type Pieces = ReadonlyMap<string, string>;

const MULTIPLE = /^\d+(?:\.\d+)?\s?x$/i;
const RATE = /^\d+(?:\.\d+)?\s?%$/;
/** One share for one. Any other ratio does not say which of the two it counts first. */
const ONE_FOR_ONE = /^1\s?:\s?1$|^(?:1|one)[- ]for[- ](?:1|one)$/i;
const CUMULATIVE = /^(?:(non|not)[- ]?)?cumulative$/i;
const PARTICIPATES = /particip|\bcap(?:ped)?\b/i;
/** Paid in kind: added to what is owed or paid in shares, which only the person can tell. */
const IN_KIND = /^(?:pik|(?:paid )?in kind)$/i;

const isOfList = (part: string, key: string, lists: TermLists): boolean =>
  termOf(part, wordsOfList(lists, bookField('security', key)?.domain ?? '')) !== null;

/** The term a part of a cell gives; null when it gives none. */
function termOfPart(part: string, lists: TermLists): readonly [field: string, text: string] | null {
  if (MULTIPLE.test(part)) return ['preferenceMultiple', part];
  if (RATE.test(part)) return ['dividendRate', part];
  const builds = CUMULATIVE.exec(part);
  if (builds !== null) return ['cumulative', builds[1] === undefined ? 'yes' : 'no'];
  if (PARTICIPATES.test(part) && isOfList(part, 'participation', lists))
    return ['participation', part];
  if (IN_KIND.test(part)) return ['dividendForm', part];
  const key = ['preferenceBase', 'dividendForm'].find((one) => isOfList(part, one, lists));
  return key === undefined ? null : [key, part];
}

/** The parts of a cell: what stands between commas, a number apart from the words behind it. */
const partsOf = (text: string): string[] =>
  text
    .split(/[,;/|+]/)
    .flatMap((part) => {
      const own = part.trim();
      const [number = ''] = /^\d+(?:\.\d+)?\s?[x%]/i.exec(own) ?? [];
      return [number, own.slice(number.length).trim()];
    })
    .filter((part) => part !== '');

/** What a cell with terms gives; null when a part of it is no term, or two are the same one. */
function termsIn(text: string, lists: TermLists): Pieces | null {
  const pieces = new Map<string, string>();
  for (const part of partsOf(text)) {
    const whole = termOfPart(part, lists);
    const terms =
      whole === null ? part.split(/\s+/).map((word) => termOfPart(word, lists)) : [whole];
    for (const term of terms) {
      if (term === null || pieces.has(term[0])) return null;
      pieces.set(term[0], term[1]);
    }
  }
  return pieces;
}

/** Two parts of a text around a word: "Common" and "8.00" of "Common at 8.00". */
function around(text: string, words: ReadonlySet<string>): readonly [string, string | null] | null {
  const all = text.split(/\s+/);
  const at = all.findIndex((word) => words.has(word.toLowerCase()));
  if (at < 0) return [text, null];
  const [before, after] = [all.slice(0, at).join(' '), all.slice(at + 1).join(' ')];
  return before === '' || after === '' ? null : [before, after];
}
const AT = new Set(['at', '@']);
const UNTIL = new Set(['until', 'till', 'expiring', 'expires']);

/** What a class turns into or buys, with how many for one, at what price and until when. */
function conversionIn(text: string): Pieces | null {
  const [first = '', ...others] = text.split(/[,;]/).map((part) => part.trim());
  const timed = around(first, UNTIL);
  const priced = timed === null ? null : around(timed[0], AT);
  if (timed === null || priced === null || priced[0] === '') return null;
  const [name, price] = priced;
  const [, day] = timed;
  if (price !== null && numberParts(price) === null) return null;
  if (day !== null && dayIn(day) === null) return null;
  if (others.length > 1 || others.some((part) => !ONE_FOR_ONE.test(part))) return null;
  return new Map([
    ['convertsInto', name],
    ...(others.length === 0 ? [] : [['conversionRatio', '1'] as const]),
    ...(price === null ? [] : [['exercisePrice', price] as const]),
    ...(day === null ? [] : [['expiryDate', day] as const]),
  ]);
}

/** Headings over several terms, by the field each names: what may stand under it. */
const GROUPS: readonly (readonly string[])[] = [
  ['preferenceMultiple', 'participation', 'preferenceBase'],
  ['dividendRate', 'cumulative', 'dividendForm'],
  ['convertsInto', 'conversionRatio', 'exercisePrice', 'expiryDate'],
];
const LAST = GROUPS.length - 1;

/** The columns of a list of securities whose cells hold several terms, each read for all of them. */
export function withTermsApart(
  found: Recognition,
  table: GridTable,
  lists: TermLists,
): Recognition {
  if (found.kind !== 'security') return found;
  const contents = contentsOf(table);
  const given = new Set(found.columns.map(({ field }) => field));
  const notes: BookFinding[] = [];
  const apart = (use: ColumnUse): ColumnUse[] => {
    const { column, strength } = use;
    if (strength === 'given') return [use];
    const ofHeading = [
      use.field,
      ...fieldsOfHeading('security', column.heading).map(({ field }) => field),
    ];
    const group = GROUPS.findIndex((fields) => fields.some((field) => ofHeading.includes(field)));
    const fields = GROUPS[group];
    if (fields === undefined) return [use];
    const read = new Map<string, Pieces>();
    for (const text of contents.get(column.index)?.texts ?? []) {
      if (isGap(text)) continue;
      const pieces = group === LAST ? conversionIn(text.trim()) : termsIn(text, lists);
      if (pieces === null || [...pieces.keys()].some((key) => !fields.includes(key))) return [use];
      read.set(text.trim(), pieces);
    }
    if (![...read.values()].some(({ size }) => size > 1)) return [use];
    const said = fields.filter((key) => [...read.values()].some((one) => one.has(key)));
    const held = said.filter((key) => key === use.field || !given.has(key));
    const named = (keys: readonly string[]): string =>
      listed(keys.map((key) => `"${bookField('security', key)?.label ?? key}"`));
    const other = said.filter((key) => !held.includes(key));
    const beside =
      other.length === 0
        ? ''
        : ` What it says for ${named(other)} is not: another column has that.`;
    const message = `${upper(columnWords(column))} says more than one thing in a cell, and each part is read for its own field: ${named(held)}.${beside}`;
    notes.push(say('several_terms', 'note', message, null, column.cell));
    return held.map((field) => ({
      column,
      field,
      strength: strength ?? 'strong',
      reason: null,
      piece: (cell: BookCell): BookCell | null => {
        const text = read.get(cell.text.trim())?.get(field);
        return text === undefined ? null : { text, kind: 'text', percent: false };
      },
    }));
  };
  const columns = found.columns.flatMap(apart);
  if (notes.length === 0) return found;
  const missing = found.missing.filter((key) => !columns.some(({ field }) => field === key));
  return { ...found, columns, missing, notes: [...(found.notes ?? []), ...notes] };
}

/* ---- The type in the name of a class ---- */

/** The type of each class whose name says it, and the names that do not. */
export interface TypesOfClasses {
  types: ReadonlyMap<string, Term>;
  /** What is said of them. */
  finding: BookFinding;
  /** What is asked about the others; null when there are none. */
  asked: string | null;
}

const EXAMPLES = 3;
const quoted = (names: readonly string[]): string =>
  listed([
    ...names.slice(0, EXAMPLES).map((name) => `"${name}"`),
    ...(names.length > EXAMPLES ? [`${String(names.length - EXAMPLES)} more`] : []),
  ]);

/** What the classes of a list are by their names: "Series C Preferred"; null when none says it. */
export function typesOfClasses(names: Iterable<string>, lists: TermLists): TypesOfClasses | null {
  const words = wordsOfList(lists, bookField('security', 'securityType')?.domain ?? '');
  const types = new Map<string, Term>();
  const open: string[] = [];
  for (const name of new Set(names)) {
    const term = termIn(name, words);
    if (term === null) open.push(name);
    else types.set(name, term);
  }
  if (types.size === 0) return null;
  const read = [...types].slice(0, EXAMPLES).map(([name, { label }]) => `"${name}" as ${label}`);
  const more =
    types.size > EXAMPLES ? [`${String(types.size - EXAMPLES)} more in the same way`] : [];
  const message = `No column gives the type, so it is taken from the name of each class: ${listed([...read, ...more])}.`;
  return {
    types,
    finding: say('type_by_name', 'note', message),
    asked:
      open.length === 0
        ? null
        : open.length === 1
          ? `No column gives it, and the name of ${quoted(open)} does not say it. Give it here for that class; the others are read by their names.`
          : `No column gives it, and the names of ${quoted(open)} do not say it. Give it here if it is the same for those; the others are read by their names.`,
  };
}
