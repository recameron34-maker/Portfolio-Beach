import { randomUUID } from 'node:crypto';
import { normalizeName } from '@pb/validation';
import { listNames } from './links.js';
import { factNow, holderName } from './model.js';
import type {
  ClassOnRecord,
  DraftRow,
  Position,
  SecuritiesOnRecord,
  SecurityClass,
  TermsOnRecord,
} from './model.js';
import type { Plan } from './plan.js';

/*
 * Which class of shares a row means (decision 0041, D21). A class belongs to one investment and is
 * known there by its name, without case, accents, spaces and punctuation. A name that is merely
 * close is another class, as it is everywhere in the book, and the row says so.
 */

/** A class of the file's positions: on record, or opened by the rows that name it. */
export interface ClassHere {
  readonly cls: SecurityClass;
  readonly on: ClassOnRecord | null;
  /** The rows that say something of it, in the order they are compared. */
  readonly rows: DraftRow[];
}

/** A name as classes are told apart: Series A+ is another class than Series A (migration 0060). */
export const classKey = (name: string): string => normalizeName(name.replaceAll('+', ' plus '));

const singular = (word: string): string =>
  word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
/** Words that one paper puts into the name of a class and the next one leaves out. */
const GENERAL: ReadonlySet<string> = new Set(
  'the class series stock share unit interest preferred preference pref common ordinary convertible'
    .split(' ')
    .map(singular),
);

/** What is left of a name without those words: "b" of Series B, Series B Preferred and Class B units. */
const coreOf = (name: string): string =>
  name
    .split(/[^\p{L}\p{M}\p{Nd}+]+/u)
    .map((word) => singular(classKey(word)))
    .filter((word) => !GENERAL.has(word))
    .join('');

/** The classes of one investment, those that rows of the file open among them. */
export class PositionClasses {
  readonly all: ClassHere[] = [];
  /** Somebody said that the classes on record are all the company has. */
  readonly saidToBeAll: boolean;

  constructor(
    readonly position: Position,
    record: SecuritiesOnRecord | undefined,
  ) {
    this.saidToBeAll = record?.saidToBeAll === true;
    for (const on of record?.classes ?? []) this.keep(on.name, on);
  }

  private keep(name: string, on: ClassOnRecord | null): ClassHere {
    const here: ClassHere = {
      cls: {
        kind: 'security_class',
        id: on?.id ?? randomUUID(),
        onRecord: on !== null,
        facts: on === null ? {} : { securityClass: on.name, securityType: on.securityType },
        said: new Map(),
        position: this.position,
        name,
      },
      on,
      rows: [],
    };
    this.all.push(here);
    return here;
  }

  /** A class that nobody has named before. */
  open(name: string): ClassHere {
    return this.keep(name, null);
  }

  named(name: string): ClassHere | null {
    const key = classKey(name);
    return this.all.find(({ cls }) => classKey(cls.name) === key) ?? null;
  }

  /** The classes a name may well stand for, though it is written otherwise. */
  closeTo(name: string): ClassHere[] {
    const [key, core] = [classKey(name), coreOf(name)];
    return this.all.filter(({ cls }) => coreOf(cls.name) === core && classKey(cls.name) !== key);
  }

  byId(id: string): ClassHere | null {
    return this.all.find(({ cls }) => cls.id === id) ?? null;
  }

  /** The class whose terms, from one day on, are this record. */
  ofTerms(id: string): { here: ClassHere; terms: TermsOnRecord } | null {
    for (const here of this.all) {
      const terms = here.on?.terms.find((version) => version.id === id);
      if (terms !== undefined) return { here, terms };
    }
    return null;
  }

  /** What a row is told that names a class there is none of; `own` is the class the row is about, when it is one. */
  hasNone(name: string, own?: ClassHere): string {
    const others = (classes: readonly ClassHere[]): string[] =>
      classes.filter((here) => here !== own).map(({ cls }) => cls.name);
    const none = `${holderName(this.position)} has no class called ${name}.`;
    const add = 'add that class first, or in the same file';
    const close = others(this.closeTo(name));
    if (close.length > 0)
      return `${none} If ${listNames(close)} is meant, write it like that. If not, ${add}.`;
    const names = others(this.all);
    if (names.length > 0)
      return `${none} It has ${listNames(names)}. Write one of those, or ${add}.`;
    return `${none} ${own === undefined ? 'None' : 'No other'} is on record yet: ${add}.`;
  }
}

/** The type of a class as the rows of the file leave it. */
export const typeOfClass = (cls: SecurityClass): string => factNow(cls, 'securityType') ?? '';

const looked = new WeakMap<Plan, Map<string, PositionClasses>>();

/** The classes of an investment, one lookup for every row of the plan. */
export function classesOf(plan: Plan, position: Position): PositionClasses {
  let byPosition = looked.get(plan);
  if (byPosition === undefined) {
    byPosition = new Map();
    looked.set(plan, byPosition);
  }
  let classes = byPosition.get(position.id);
  if (classes === undefined) {
    classes = new PositionClasses(position, plan.figures.securities.get(position.id));
    byPosition.set(position.id, classes);
  }
  return classes;
}

/** Every investment whose classes the rows of the file have asked for. */
export const everyClassLookup = (plan: Plan): readonly PositionClasses[] => [
  ...(looked.get(plan)?.values() ?? []),
];
