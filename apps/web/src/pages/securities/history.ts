import type { SecurityClassRead, SecurityHolding } from '@pb/contracts';
import { bookField, bookFieldsOf, SECURITY_TERM_OF } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { dayOf as dayOfMoment } from '../../lib/day.js';
import { formatDate, labelOf } from '../../lib/format.js';
import { isTerm, termText } from './terms.js';

/*
 * What was recorded of a class and of its rights, latest first (docs/04, decision 0041 D21): who
 * said what and when, why, and what it changed. A version states only what its paper said, so what
 * it changed is told against the terms that stood before it, never as a term taken away.
 */

type Version = SecurityClassRead['versions'][number];
type Right = SecurityClassRead['rights'][number];
type Named = readonly Pick<SecurityHolding, 'classId' | 'shortName'>[];

/** One thing a version said that was not so before; a null is a gap, then or now. */
export interface Change {
  label: string;
  was: string | null;
  is: string | null;
}

/** One version of a class's terms or of a right, as its history tells it. */
export interface Told {
  key: string;
  what: string;
  version: number;
  state: string;
  who: string;
  why: string | null;
  source: Version['source'];
  changes: Change[];
}

const STATE_WORDS = {
  Current: 'Current',
  Superseded: 'Replaced',
  Withdrawn: 'Taken out',
} as const satisfies Record<Version['state'], string>;

/** "Entered by A, approved by B on Jan 5, 2026", or one name when both are the same person. */
function whoWords({ enteredBy, changedBy, approvedBy, approvedAt }: Version | Right): string {
  const on = `on ${formatDate(dayOfMoment(approvedAt))}`;
  const others = changedBy.filter(({ id }) => id !== enteredBy.id && id !== approvedBy.id);
  const changed =
    others.length === 0 ? '' : `, changed by ${others.map(({ name }) => name).join(', ')}`;
  return enteredBy.id === approvedBy.id && changed === ''
    ? `Entered and approved by ${approvedBy.name} ${on}.`
    : `Entered by ${enteredBy.name}${changed}, approved by ${approvedBy.name} ${on}.`;
}

const lineOf = (
  row: Version | Right,
): Pick<Told, 'key' | 'version' | 'state' | 'who' | 'why' | 'source'> => ({
  key: row.id,
  version: row.version,
  state: STATE_WORDS[row.state],
  who: whoWords(row),
  // A row of a file is its own reason: where it came from is said beside it already.
  why: row.withdrawnReason ?? (row.revisionReason === row.source.note ? null : row.revisionReason),
  source: row.source,
});

const change = (label: string, was: string | null, is: string | null): Change[] =>
  was === is ? [] : [{ label, was, is }];

const dayOf = ({ terms }: Version): string => terms.effectiveFrom;
const latest = <T extends { version: number }>(rows: readonly T[]): T | undefined =>
  rows.reduce<T | undefined>(
    (best, row) => (best === undefined || row.version > best.version ? row : best),
    undefined,
  );

/**
 * The version another one took the place of: the last one of the same day, else one of another day
 * that was replaced and never followed on its own day, which is how terms are moved to their right
 * date. None for terms from a new day, which stand beside those before them.
 */
function replacedBy(version: Version, all: readonly Version[]): Version | undefined {
  const earlier = all.filter((one) => one.version < version.version);
  const ofTheDay = earlier.filter((one) => dayOf(one) === dayOf(version));
  if (ofTheDay.length > 0) return latest(ofTheDay);
  return latest(
    earlier.filter(
      (one) =>
        one.state === 'Superseded' &&
        !all.some((other) => other.version > one.version && dayOf(other) === dayOf(one)),
    ),
  );
}

/**
 * What a version says that was not so before it. A price is written in the currency of the
 * position by `inWords`; what a person typed stays as it was typed.
 */
function changesOf(
  version: Version,
  all: readonly Version[],
  classes: Named,
  inWords: (text: string) => string,
): Change[] {
  const textOf = (field: BookField, value: Parameters<typeof termText>[1]): string | null => {
    const text = termText(field, value, classes);
    return text === null ? null : inWords(text);
  };
  const replaced = replacedBy(version, all);
  // Terms from a new day change what the ones before them said, term by term: the latest day first.
  const before = all
    .filter((one) => one.version < version.version && dayOf(one) <= dayOf(version))
    .sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || b.version - a.version);
  const terms = bookFieldsOf('security').flatMap((field) => {
    if (!isTerm(field.key)) return [];
    const term = SECURITY_TERM_OF[field.key];
    const is = textOf(field, version.terms[term]);
    // A term this version does not speak of is as it was, unless it took one out of what it replaced.
    if (is === null && replaced === undefined) return [];
    const said = replaced ?? before.find((one) => one.terms[term] !== null);
    return change(field.label, said ? textOf(field, said.terms[term]) : null, is);
  });
  const day =
    replaced === undefined
      ? []
      : change('Terms from', formatDate(dayOf(replaced)), formatDate(dayOf(version)));
  return [
    ...day,
    ...terms,
    ...change(bookField('security', 'note')?.label ?? 'Note', replaced?.note ?? null, version.note),
  ];
}

/** What the form of a right calls its fields. */
const rightLabel = (key: string): string => bookField('security_right', key)?.label ?? key;

const effectWords = (right: Right): string | null =>
  right.affectsWaterfall === null ? null : right.affectsWaterfall ? 'Yes' : 'No';

function rightChanges(right: Right, all: readonly Right[]): Change[] {
  const was = latest(
    all.filter((one) => one.recordKey === right.recordKey && one.version < right.version),
  );
  return [
    ...(was === undefined
      ? []
      : change(rightLabel('rightType'), labelOf(was.rightType), labelOf(right.rightType))),
    ...change(rightLabel('summary'), was?.summary ?? null, right.summary),
    ...(was === undefined
      ? []
      : change(rightLabel('affectsWaterfall'), effectWords(was), effectWords(right))),
    ...change(rightLabel('note'), was?.note ?? null, right.note),
  ];
}

/** Every version of a class's terms and of its rights, the latest first, with what each changed. */
export function classHistory(
  read: SecurityClassRead,
  classes: Named,
  inWords: (text: string) => string = (text) => text,
): Told[] {
  const told = [
    ...read.versions.map((version) => ({
      at: version.approvedAt,
      one: {
        ...lineOf(version),
        what: `Terms from ${formatDate(dayOf(version))}`,
        changes: changesOf(version, read.versions, classes, inWords),
      },
    })),
    ...read.rights.map((right) => ({
      at: right.approvedAt,
      one: {
        ...lineOf(right),
        what: labelOf(right.rightType),
        changes: rightChanges(right, read.rights),
      },
    })),
  ];
  // A stable order: of one approval the later version comes first, and terms before rights.
  return told
    .map((entry, order) => ({ ...entry, order }))
    .sort((a, b) => b.at.localeCompare(a.at) || b.one.version - a.one.version || a.order - b.order)
    .map(({ one }) => one);
}
