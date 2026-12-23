import type { BookKind } from '@pb/contracts';
import { linkFigure } from './holders.js';
import { finding, labelOf } from './model.js';
import type { DraftRow, Facts, RightOnRecord, SecurityClass, Text } from './model.js';
import { classesFor, isClassName, isOfCompany } from './plan-securities.js';
import type { KindPlanner, Plan } from './plan.js';
import type { ClassHere, PositionClasses } from './security-classes.js';
import { saidOf } from './security-days.js';
import { keptAsOne } from './stated.js';

/*
 * A right that comes with a class, in the words of the document (decision 0041, D21). The words are
 * what a right is known by: the same ones of the same type are the same right, and others are
 * another one. Whether it changes who is paid what in a sale is what the document says. Where the
 * row leaves that out, the meaning of its type settles it, and the row says so; where the type does
 * not say it either, somebody is asked, because until then no sale of the company is worked out.
 */

export const SECURITY_RIGHT_PLANNERS = {
  security_right: { link: linkRight, compare: compareRight },
} satisfies Partial<Record<BookKind, KindPlanner>>;

const RIGHT_FIELDS = ['rightType', 'summary', 'affectsWaterfall', 'note'] as const;
const EFFECT = 'affectsWaterfall';

/** The types that change nothing of who is paid what in a sale, by what they are (migration 0060). */
const CHANGES_NOTHING: ReadonlySet<string> = new Set([
  'right_type.protective_provision',
  'right_type.board_seat',
  'right_type.pre_emptive',
  'right_type.first_refusal',
  'right_type.co_sale',
  'right_type.tag_along',
  'right_type.drag_along',
  'right_type.registration',
  'right_type.information',
  'right_type.other',
]);
/** Those that are about nothing else. */
const CHANGES_WHO_IS_PAID: ReadonlySet<string> = new Set([
  'right_type.management_ratchet',
  'right_type.catch_up',
  'right_type.other_economic',
]);

function linkRight(plan: Plan, row: DraftRow): void {
  linkFigure(plan, row, null);
  isOfCompany(row);
}

function compareRight(plan: Plan, row: DraftRow): void {
  const classes = classesFor(plan, row, 'right');
  if (classes === null) return;
  const own = row.recordId === null ? null : ownRight(classes, row.recordId);
  const here = classOfRight(row, classes, own?.here ?? null);
  if (here === null) return;
  if (!here.cls.onRecord) row.needs.add(here.cls);
  const { rightType: type = null, summary = null } = row.values;
  if (type === null || summary === null) return;
  const same = sameRight(here, type, summary);
  const held = own?.right ?? same;
  if (own !== null && same !== null && same !== own.right)
    return finding(
      row,
      'error',
      'already_there',
      `${here.cls.name} has a right of this type with these words on record already.`,
      'summary',
    );
  row.figure = held?.id ?? null;
  row.figureIsNew = held === null;
  const key = rightKey(here.cls, type, summary);
  const twin = plan.twinOf(row, key);
  if (twin !== null) keptAsOne(row, twin, 'right');
  const isKnown = held !== null || twin !== null;
  const right: Facts = {};
  for (const field of RIGHT_FIELDS) {
    // The same words in other capitals are no change of them: only the form of the right rewrites it.
    if (field === 'summary' && isKnown && own === null) continue;
    const said = field === EFFECT ? effectOf(plan, row, type, isKnown) : saidOf(row, field);
    if (said === undefined) continue;
    const label = labelOf(row, field);
    const say = {
      field,
      label: field === EFFECT ? `answer to "${label}"` : label,
      about: `this right of ${here.cls.name}`,
      isText: field !== EFFECT,
    };
    if (!plan.agrees(row, `${key}|${field}`, said, say)) continue;
    const before = held?.right[field] ?? null;
    if (said === before) continue;
    right[field] = said;
    if (held !== null) row.changes.push({ label, field, before, after: said });
  }
  if (held === null && twin === null) besideOthers(plan, row, here, type, summary);
  if (held === null || Object.keys(right).length > 0)
    row.writes.push({ what: 'right', cls: here.cls, right, replaces: held });
}

function ownRight(
  classes: PositionClasses,
  id: string,
): { here: ClassHere; right: RightOnRecord } | null {
  for (const here of classes.all) {
    const right = here.on?.rights.find((held) => held.id === id);
    if (right !== undefined) return { here, right };
  }
  return null;
}

/** The class a right belongs to; a right is not moved from one class to another. */
function classOfRight(
  row: DraftRow,
  classes: PositionClasses,
  own: ClassHere | null,
): ClassHere | null {
  const name = row.values.securityClass ?? null;
  if (name === null || !isClassName(row, name)) return null;
  const named = classes.named(name);
  if (own !== null && named !== own) {
    finding(
      row,
      'error',
      'other_record',
      `This form is about a right of ${own.cls.name}. Add the one of ${name} as a new right.`,
      'securityClass',
    );
    return null;
  }
  if (named === null)
    finding(row, 'error', 'unknown_class', classes.hasNone(name), 'securityClass');
  return named;
}

/** A right as its words are compared: line breaks and capitals are the paper's. */
const wordsOf = (summary: Text): string =>
  (summary ?? '').trim().split(/\s+/).join(' ').toLowerCase();

/** What a right is known by among those of every class. */
export const rightKey = (cls: SecurityClass, type: Text, summary: Text): string =>
  ['right', cls.id, type, wordsOf(summary)].join('|');

const sameRight = (here: ClassHere, type: string, summary: string): RightOnRecord | null =>
  here.on?.rights.find(
    ({ right }) => right.rightType === type && wordsOf(right.summary ?? null) === wordsOf(summary),
  ) ?? null;

/**
 * Whether it changes who is paid what: as the row says, else as its type does. Undefined when the
 * row leaves out what the record, or a row before it, has.
 */
function effectOf(plan: Plan, row: DraftRow, type: string, isKnown: boolean): Text | undefined {
  const said = saidOf(row, EFFECT);
  const label = plan.term('right_type', type);
  const tell = (severity: 'note' | 'warning', code: string, message: string): void => {
    finding(row, severity, code, message, EFFECT);
  };
  if (said === 'false' && CHANGES_WHO_IS_PAID.has(type))
    tell(
      'warning',
      'against_its_type',
      `The type of this right, ${label}, is one that changes who is paid what in a sale, and this says it does not. What each class receives is worked out without it.`,
    );
  if (said === 'true' && CHANGES_NOTHING.has(type))
    tell(
      'warning',
      'against_its_type',
      `The type of this right, ${label}, is one that changes nothing of who is paid what in a sale, and this says it does. As it stands, what each class receives is not worked out.`,
    );
  if (said !== undefined && said !== null) return said;
  if (said === undefined && isKnown) return undefined;
  const settled = CHANGES_NOTHING.has(type)
    ? 'false'
    : CHANGES_WHO_IS_PAID.has(type)
      ? 'true'
      : null;
  row.values[EFFECT] = settled;
  if (settled === null)
    tell(
      'warning',
      'effect_not_said',
      'Nobody says whether this right changes who is paid what in a sale. Answer yes or no: until then it is read as if it did, and what each class receives is not worked out.',
    );
  else
    tell(
      'note',
      'effect_from_type',
      `Whether it changes who is paid what in a sale is not given, and is read from its type, ${label}: ${settled === 'true' ? 'it does' : 'it does not'}.`,
    );
  return settled;
}

/** A right that is new in its words may be one on record that was written otherwise: the person is told which. */
function besideOthers(
  plan: Plan,
  row: DraftRow,
  here: ClassHere,
  type: string,
  summary: string,
): void {
  const rights = here.on?.rights ?? [];
  const words = rights.find(({ right }) => wordsOf(right.summary ?? null) === wordsOf(summary));
  const alike = rights.find(({ right }) => right.rightType === type);
  if (words !== undefined)
    finding(
      row,
      'warning',
      'another_right',
      `The record has the same words for this class as another type, ${plan.term('right_type', words.right.rightType ?? '')}. This is added beside it. If the type was wrong, change it in the form of that right instead.`,
      'rightType',
    );
  else if (alike !== undefined)
    finding(
      row,
      'warning',
      'another_right',
      `The record has another right of this type for the class: "${shortened(alike.right.summary ?? '')}" This one is added beside it. If it is the same right in other words, change that one in its own form instead.`,
      'summary',
    );
}

const SHOWN = 160;
const shortened = (text: string): string =>
  text.length <= SHOWN ? text : `${text.slice(0, SHOWN).trimEnd()}...`;
