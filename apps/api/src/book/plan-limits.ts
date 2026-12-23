import { D } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { fmtDate } from '../common/dates.js';
import { finding, labelOf } from './model.js';
import type { DraftRow, Facts, LimitOnRecord, Party } from './model.js';
import type { KindPlanner, Plan } from './plan.js';
import { keptAsOne } from './stated.js';

/*
 * The limits of a vehicle or of a client (docs/08 rule 27.5, decision 0041 D27): at most a share of
 * what was committed in one company, sponsor, sector, region or fund, from a day until a later one
 * is recorded, with the document that says so. One that differs takes the place of the one of its
 * day, which is kept as it was. The form of one may move it to another day.
 */

export const LIMIT_PLANNERS = {
  limit: { link: linkLimit, compare: compareLimit },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/** Whose a limit can be. */
const HOLDERS = ['vehicle', 'client'] as const;
/** What stands beside the share, each in a column of the same name. */
const TEXTS = ['document', 'page', 'note'] as const;

/** The one its form is about. */
const heldBy = (plan: Plan, row: DraftRow): LimitOnRecord | null =>
  plan.input.record.limits.find(({ id }) => id === row.recordId) ?? null;

function linkLimit(plan: Plan, row: DraftRow): void {
  const held = heldBy(plan, row);
  const own = held === null ? null : (plan.parties.find(held.holderId) ?? null);
  const [vehicle, client] = HOLDERS.map((kind) =>
    plan.party(row, kind, kind, own?.kind === kind ? own : null),
  );
  if (HOLDERS.every((kind) => (row.values[kind] ?? null) !== null)) {
    const message =
      'A limit is of a vehicle or of a client, and this names both. Leave one of them out.';
    return finding(row, 'error', 'of_one', message, 'client');
  }
  row.subject = vehicle ?? client ?? null;
}

/** The figures of the row, by the name of their column. A gap in a file says nothing of what is on record. */
function sharesAndTexts(plan: Plan, row: DraftRow): Facts {
  const said = TEXTS.filter((field) => plan.speaks(row, field));
  return {
    share: row.values.limit ?? null,
    ...Object.fromEntries(said.map((field) => [field, row.values[field] ?? null])),
  };
}

function compareLimit(plan: Plan, row: DraftRow): void {
  const holder = row.subject;
  const { measure = null, limit = null, asOf = null } = row.values;
  if (holder?.kind !== 'vehicle' && holder?.kind !== 'client') return;
  if (measure === null || limit === null || asOf === null) return;
  if (D(limit).lte(0) || D(limit).gt(1)) {
    const message =
      'A limit is above 0% and at most 100%, and 100% says that it no longer holds. Correct it.';
    return finding(row, 'error', 'share', message, 'limit');
  }
  const on = plan.term('limit_measure', measure);
  const held = heldBy(plan, row);
  if (held !== null && (held.holderId !== holder.id || held.measure !== measure))
    return notThisForm(plan, row, held);
  const there =
    plan.input.record.limits.find(
      (one) => one.holderId === holder.id && one.measure === measure && one.asOf === asOf,
    ) ?? null;
  const day = fmtDate(asOf);
  if (held !== null && there !== null && there.id !== held.id) {
    const message = `${holder.name} has another limit on ${on} from ${day}. Change that one, or give this one its own day.`;
    return finding(row, 'error', 'other_record', message, 'asOf');
  }

  const key = `limit|${holder.id}|${measure}|${asOf}`;
  const about = `${on} of ${holder.name} from ${day}`;
  if (!plan.agrees(row, key, limit, { field: 'limit', label: labelOf(row, 'limit'), about }))
    return;
  const after = sharesAndTexts(plan, row);
  // Of two rows with the same limit the first says where it is written.
  for (const field of TEXTS) {
    const text = after[field] ?? null;
    const say = { field, label: labelOf(row, field), about, isText: true };
    if (text !== null && !plan.agrees(row, `${key}|${field}`, text, say))
      Reflect.deleteProperty(after, field);
  }
  const replaces = held ?? there;
  row.figureIsNew = replaces === null;
  row.figure = replaces?.id ?? null;
  const twin = plan.twinOf(row, key);
  if (twin !== null) keptAsOne(row, twin, 'limit');
  write(row, { holder, measure, asOf, after, replaces });
}

function notThisForm(plan: Plan, row: DraftRow, held: LimitOnRecord): void {
  const name = plan.parties.find(held.holderId)?.name ?? 'somebody else';
  const on = plan.term('limit_measure', held.measure);
  const message = `This form is about the limit of ${name} on ${on}. Add another one as a new one.`;
  const isOther = held.holderId !== row.subject?.id;
  const field = isOther ? (row.subject?.kind === 'client' ? 'client' : 'vehicle') : 'measure';
  finding(row, 'error', 'other_record', message, field);
}

/** The fields of the form with the columns they are kept in. */
const COLUMNS = [
  ['asOf', 'asOf'],
  ['limit', 'share'],
  ...TEXTS.map((field) => [field, field] as const),
] as const;

function write(
  row: DraftRow,
  {
    holder,
    measure,
    asOf,
    after,
    replaces,
  }: {
    holder: Party;
    measure: string;
    asOf: string;
    after: Facts;
    replaces: LimitOnRecord | null;
  },
): void {
  const before = replaces?.figures ?? {};
  const figures: Facts = {};
  const now: Facts = replaces === null ? after : { ...after, asOf };
  for (const [field, column] of COLUMNS) {
    if (!(column in now)) continue;
    const was = before[column] ?? null;
    const is = now[column] ?? null;
    if (was === is) continue;
    figures[column] = is;
    if (replaces !== null)
      row.changes.push({ label: labelOf(row, field), field, before: was, after: is });
  }
  if (Object.keys(figures).length === 0) return;
  row.writes.push({ what: 'limit', holder, measure, asOf, figures, replaces });
}
