import { TAKE_BACK_NAMED } from '@pb/contracts';
import type { DoubleField, DoubleKind, DoublePair, DoubleSide } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { joinWords } from '@pb/workflows';
import type { Naming } from '../take-back/catalog.js';
import { keyOf, partsOfKey } from '../take-back/tables.js';
import type { RowKey } from '../take-back/tables.js';
import { idsNamed, labelOf, namesOf, titleOfRow } from '../take-back/titles.js';
import type { NamesById } from '../take-back/titles.js';
import { groupsOf } from '../take-back/view.js';
import type { PartPlan } from './part.js';
import type { JoinPlan, Stop } from './plan.js';
import { listOf, readableRows, said, textOf } from './read.js';
import type { NamedRow, Side } from './read.js';
import { FIELDS, NAMES_IN, calledIn } from './tables.js';
import { isTaken } from './write.js';

/*
 * What a person is told of two records that may be one (decision 0041 D39): what each says and
 * holds, what would move, and why it cannot be done where it cannot. It is worked out by the
 * system, which sees every row, and told as the person may read it: of a row they may not read
 * they learn that there is one, and nothing of it.
 */

export type Shown = Pick<
  DoublePair,
  'stays' | 'leaves' | 'fields' | 'doubled' | 'names' | 'notes' | 'stops' | 'digest'
>;

const POSITION = 'core.investment';
const CALL = 'rel.interaction';
const ON_A_CALL = 'rel.interaction_attendee';

export const ONE_OF_THEM: Readonly<Record<DoubleKind, readonly [one: string, many: string]>> = {
  sponsor: ['sponsor', 'sponsors'],
  fund: ['fund', 'funds'],
  company: ['company', 'companies'],
  client: ['client', 'clients'],
  contact: ['person', 'people'],
};

/** The rows a pair is shown with, as far as the person may read them, and the names in them. */
interface Read {
  rows: ReadonlyMap<RowKey, NamedRow>;
  names: NamesById;
}

async function readFor(
  tx: Tx,
  kind: DoubleKind,
  keys: Iterable<RowKey>,
  ids: readonly (string | null)[],
  zone: string,
): Promise<Read> {
  const rows = await readableRows(tx, [...new Set(keys)].map(partsOfKey));
  // That somebody was on a call is shown as the call.
  if (kind === 'contact') {
    const lines = [...rows.values()].filter(({ table }) => table === ON_A_CALL);
    const callOf = ({ image }: NamedRow): string => String(image.interaction_id);
    const calls = await readableRows(
      tx,
      lines.map((line) => ({ table: CALL, id: callOf(line) })),
    );
    for (const line of lines) {
      const call = calls.get(keyOf(CALL, callOf(line)));
      if (call !== undefined) rows.set(line.key, call);
    }
  }
  const named = idsNamed(
    [...rows.values()],
    ids.flatMap((id) => id ?? []),
  );
  return { rows, names: await namesOf(tx, named, zone) };
}

const keysOf = (rows: readonly { table: string; id: string }[]): RowKey[] =>
  rows.map(({ table, id }) => keyOf(table, id));
const keysIn = (naming: readonly Naming[]): RowKey[] => [...new Set(naming.map(({ key }) => key))];

/** The words for a row; null for a part of another record, which is not counted by itself. */
const wordsFor = (kind: DoubleKind, table: string): readonly [string, string] | null =>
  calledIn(kind === 'contact' && table === ON_A_CALL ? CALL : table);

function sideOf(
  kind: DoubleKind,
  side: Side,
  keys: readonly RowKey[],
  { rows, names }: Read,
): DoubleSide {
  const kept = NAMES_IN[kind]?.table;
  const [aliases, others] = [true, false].map((isName) =>
    keys.filter((key) => (partsOfKey(key).table === kept) === isName),
  );
  const shown = (others ?? []).flatMap((key) => rows.get(key) ?? []);
  return {
    id: side.id,
    name: side.name,
    sponsor: names.get(said(side, 'sponsor_id') ?? '') ?? null,
    otherNames:
      kind === 'contact'
        ? listOf(side, 'other_emails')
        : (aliases ?? [])
            .flatMap((key) => {
              const alias = rows.get(key)?.image.alias;
              return typeof alias === 'string' ? [alias] : [];
            })
            .sort(),
    holds: groupsOf(shown, names, calledIn),
    holdsUnseen: (others ?? []).some(
      (key) => !rows.has(key) && wordsFor(kind, partsOfKey(key).table) !== null,
    ),
  };
}

/** A value as its form holds it: the text it is, or the digits of a figure. */
const formValue = (json: string | null | undefined): string | null =>
  json === null || json === undefined ? null : (textOf(json) ?? json);

/** What each of the two says, field by field; one that neither has is left out. */
function fieldsOf(
  kind: DoubleKind,
  [stays, leaves]: readonly [Side, Side],
  sayOf: (
    field: string,
    columns: readonly string[],
  ) => Omit<DoubleField, 'field' | 'stays' | 'leaves'>,
): DoubleField[] {
  const fields = FIELDS[kind].flatMap((group) => Object.entries(group.fields));
  // An address is what a person is known by: both are shown, and both are kept.
  const all: [string, readonly string[]][] =
    kind === 'contact' ? [['email', ['email']], ...fields] : fields;
  return all.flatMap(([field, columns]) => {
    const [column = ''] = columns;
    const [here, there] = [stays, leaves].map((side) => formValue(side.values.get(column)));
    return here === null && there === null
      ? []
      : [{ field, stays: here ?? null, leaves: there ?? null, ...sayOf(field, columns) }];
  });
}

/** The titles of rows in a sentence, the first of them by name; the ones past them are counted. */
function titled(keys: Iterable<RowKey>, { rows, names }: Read): string {
  const all = [...keys];
  const seen = all.flatMap((key) => {
    const row = rows.get(key);
    const title = row === undefined ? null : titleOfRow(row, names);
    return title === null ? [] : [title];
  });
  const titles = [...new Set(seen)].sort();
  const more = all.length - seen.length + Math.max(0, titles.length - TAKE_BACK_NAMED);
  return joinWords([
    ...titles.slice(0, TAKE_BACK_NAMED),
    ...(more === 0 ? [] : [titles.length === 0 ? 'one you do not have access to' : `${more} more`]),
  ]);
}

const TAKE_ONE_BACK = 'Take back the one that was entered twice';
/** What two rows are that would say one thing twice, and what a person does about it first. */
const TWICE: Readonly<Record<string, readonly [both: string, first: string]>> = {
  'core.commitment': ['Both have a commitment to the same fund in the same place', TAKE_ONE_BACK],
  'core.lp_commitment': ['Both have a commitment to the same vehicle', TAKE_ONE_BACK],
  'deal.allocation': ['Both have a share of the same deal', TAKE_ONE_BACK],
  'deal.background_check': [
    'Both have an open background check for the same deal',
    'Cancel one of them on the page of the deal',
  ],
};
const NEVER_CHANGED: Readonly<Record<string, readonly [that: string, both: string]>> = {
  'rpt.package': [
    'A client package was made for',
    'Client packages were made for both, and none of them is ever changed: the two cannot be joined.',
  ],
  'mon.wire_instruction': [
    'Payment details are on record for',
    'Payment details are on record for both, and they are never given to another fund: the two cannot be joined.',
  ],
};

function stopInWords({ kind, stays, leaves }: JoinPlan, stop: Stop, read: Read): string {
  const { because, table } = stop;
  const [here, there] = [stop.stays, stop.leaves].map((ids) =>
    ids.map((id) => keyOf(table ?? '', id)),
  );
  const [one, many] = ONE_OF_THEM[kind];
  switch (because) {
    case 'walls':
      return 'They do not stand behind the same wall. Put both behind the same one, or neither, then join them.';
    case 'sponsors': {
      const names = [stays, leaves].map((side) => read.names.get(said(side, 'sponsor_id') ?? ''));
      const which = names.every((name) => name !== undefined) ? ` (${joinWords(names)})` : '';
      return `The two ${many} are with two sponsors${which}. If those are one, join the sponsors first.`;
    }
    case 'both': {
      const what = (there ?? []).some((key) => read.rows.has(key)) ? TWICE[table ?? ''] : undefined;
      const [both, first] = what ?? ['Both have the same thing', TAKE_ONE_BACK];
      return `${both} (${titled(there ?? [], read)}). ${first}, then join them.`;
    }
    case 'differ':
      return `They say two different things ${table === 'rel.client_person' ? 'of one person' : 'for one day'} (${titled(there ?? [], read)}). Correct the one that is wrong, then join them.`;
    case 'name':
      return `The name ${leaves.name} is another name of ${titled(here ?? [], read)} already. If that is the same ${one}, join those two first.`;
    case 'held': {
      const words = NEVER_CHANGED[table ?? ''];
      if (words === undefined)
        return `Something on record for ${leaves.name} cannot be given to ${stays.name} (${titled(there ?? [], read)}). Take that back first, or keep ${leaves.name} instead.`;
      const [that, both] = words;
      return (here ?? []).length > 0
        ? both
        : `${that} ${leaves.name}, and that is never changed. Keep ${leaves.name} instead.`;
    }
  }
}

/** What is good to know before two records are joined. */
function notesOf(plan: JoinPlan, { rows, names }: Read): string[] {
  const { kind, stays, leaves, addresses, leftBehind, heldTwice } = plan;
  const vehicles = new Set(
    heldTwice.flatMap(({ stays: a, leaves: b }) => {
      const [here, there] = [a, b].map((id) => rows.get(keyOf(POSITION, id)));
      const vehicle = names.get(String(here?.image.vehicle_id));
      return there === undefined || vehicle === undefined ? [] : [vehicle];
    }),
  );
  return [
    ...[...vehicles]
      .sort()
      .map(
        (vehicle) =>
          `${vehicle} has an investment in each of them. They stay two investments: if one was entered twice, take it back.`,
      ),
    ...addresses.map(
      (address) =>
        `${address} is kept as another address of ${stays.name}: a list or a mail with it finds the one that stays.`,
    ),
    ...(leftBehind.length === 0
      ? []
      : ['Some calls list both of them. Each of those keeps the one that stays.']),
    ...(kind === 'client'
      ? [
          `Who may read which client is set with each person's sign-in. Whoever may read only ${leaves.name} reads nothing of it here until that is changed.`,
        ]
      : []),
  ];
}

/** Both views give their days in the zone they are handed. */
export async function viewOfJoin(
  tx: Tx,
  plan: JoinPlan,
  takes: readonly string[],
  zone: string,
): Promise<Shown> {
  const { kind, stays, leaves, naming, moves, doubled, stops, heldTwice } = plan;
  const here = keysIn(naming.get(stays.id) ?? []);
  const there = keysOf(
    moves.flatMap(({ link, id, isOut }) => (isOut ? [] : [{ table: link.table, id }])),
  );
  const read = await readFor(
    tx,
    kind,
    [
      ...here,
      ...there,
      ...keysOf(doubled),
      ...stops.flatMap(({ table, stays: a, leaves: b }) =>
        table === null ? [] : [...a, ...b].map((id) => keyOf(table, id)),
      ),
      ...heldTwice.flatMap((one) => [keyOf(POSITION, one.stays), keyOf(POSITION, one.leaves)]),
    ],
    [stays, leaves].map((side) => said(side, 'sponsor_id')),
    zone,
  );
  const chosen = new Set(takes);
  const choiceOf = new Map(
    plan.choices.flatMap((choice) => Object.keys(choice.fields).map((field) => [field, choice])),
  );
  return {
    stays: sideOf(kind, stays, here, read),
    leaves: sideOf(kind, leaves, [...new Set(there)], read),
    fields: fieldsOf(kind, [stays, leaves], (field) => {
      const choice = choiceOf.get(field);
      return {
        takes: choice !== undefined && isTaken(choice, chosen),
        before: null,
        choice: choice?.what === 'differs' ? choice.choice : null,
      };
    }),
    doubled: groupsOf(
      keysOf(doubled).flatMap((key) => read.rows.get(key) ?? []),
      read.names,
      calledIn,
    ),
    names: [...plan.names],
    notes: notesOf(plan, read),
    stops: stops.map((stop) => stopInWords(plan, stop, read)),
    digest: plan.digest,
  };
}

/** What a field is called in a sentence, from the first of its columns. */
const fieldWords = (kind: DoubleKind, field: string): string => {
  const columns = FIELDS[kind].flatMap(({ fields }) => fields[field] ?? []);
  return labelOf(columns[0] ?? field);
};

export async function viewOfPart(tx: Tx, plan: PartPlan, zone: string): Promise<Shown> {
  const { kind, stays, leaves, naming, back, doubled, names: added, moved, stops } = plan;
  const goes = keysOf(
    back.flatMap(({ link, id, isOut }) => (isOut ? [] : [{ table: link.table, id }])),
  );
  const going = new Set([...goes, ...keysOf(added)]);
  const rest = keysIn(naming.get(stays.id) ?? []).filter((key) => !going.has(key));
  const read = await readFor(
    tx,
    kind,
    [...goes, ...rest, ...keysOf(doubled), ...stops.flatMap(({ rows }) => keysOf(rows))],
    [stays, leaves].map((side) => said(side, 'sponsor_id')),
    zone,
  );
  const movedThen = Object.values(moved.links).reduce((n, ids) => n + ids.length, 0);
  return {
    stays: sideOf(kind, stays, rest, read),
    leaves: sideOf(kind, leaves, [...new Set(goes)], read),
    fields: fieldsOf(kind, [stays, leaves], (_field, columns) => ({
      takes: columns.some((column) => plan.returns.has(column)),
      before: formValue(plan.returns.get(columns[0] ?? '')),
      choice: null,
    })),
    doubled: groupsOf(
      keysOf(doubled).flatMap((key) => read.rows.get(key) ?? []),
      read.names,
      calledIn,
    ),
    names: added.map(({ alias }) => alias),
    notes: [
      ...plan.changedSince.map(
        (field) => `${fieldWords(kind, field)} was given another value since, and that stays.`,
      ),
      ...(movedThen > back.length
        ? ['Some of what moved then is with another record by now, and stays there.']
        : []),
      ...(plan.addresses === null
        ? []
        : [`The address that came from ${leaves.name} goes back with that record.`]),
    ],
    stops: stops.map(({ because, rows }) => {
      switch (because) {
        case 'joined':
          return 'One of the two was joined with another record since. Undo that first.';
        case 'walls':
          return 'They do not stand behind the same wall any more. Put both behind the same one, or neither, then undo it.';
        case 'name':
          return `Another ${ONE_OF_THEM[kind][0]} goes by the name ${leaves.name} now. Give that one another name first, then undo it.`;
        case 'both':
          return kind === 'contact'
            ? 'The main address of the one that stays is one that came with the other. Make another of the addresses the main one first, then undo it.'
            : `${leaves.name} is the name of both now. Give the one that stays its own name back first, then undo it.`;
        case 'crosses':
          return `The term of ${stays.name} would end before its investment period does. Correct one of the two days first, then undo it.`;
        case 'newer':
          return `Something new is on record for ${stays.name} since they were joined (${titled(keysOf(rows), read)}). Nobody can say for which of the two, so take that back first, or leave them joined.`;
      }
    }),
    digest: plan.digest,
  };
}
