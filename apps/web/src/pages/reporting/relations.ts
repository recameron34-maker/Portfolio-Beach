import { addDays, addMonths } from '@pb/calc';
import type { BookRecord, ClientSummary, RelationKind } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';

/*
 * What investor relations keeps of its clients, put in order (decision 0041 D40): the records of a
 * client as its page has them, and what is due of all clients.
 */

/** What is kept of one client, in the order of its page. An answer is of no client. */
export const OF_A_CLIENT = [
  'client_person',
  'client_meeting',
  'client_request',
  'client_report',
  'client_term',
  'client_interest',
  'client_date',
] as const satisfies readonly RelationKind[];

const at = (record: BookRecord, key: string): string | null => record.values[key] ?? null;
const isOpen = (request: BookRecord): boolean =>
  at(request, 'status') === 'client_request_status.open';

/** Days in their order; what has none stands last. */
const byDay = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1;

const ORDER: Readonly<Partial<Record<RelationKind, (a: BookRecord, b: BookRecord) => number>>> = {
  client_person: (a, b) =>
    Number(at(a, 'stillThere') === 'false') - Number(at(b, 'stillThere') === 'false'),
  client_meeting: (a, b) => byDay(at(b, 'date'), at(a, 'date')),
  client_request: (a, b) =>
    Number(isOpen(b)) - Number(isOpen(a)) ||
    (isOpen(a) ? byDay(at(a, 'due'), at(b, 'due')) : 0) ||
    byDay(at(b, 'askedOn'), at(a, 'askedOn')),
  client_date: (a, b) => byDay(at(a, 'date'), at(b, 'date')),
};
/** The records of a client as its page shows them: what is open and what is new first. */
export const inOrder = (kind: RelationKind, records: readonly BookRecord[]): BookRecord[] =>
  records.toSorted(ORDER[kind] ?? (() => 0));

/** The field that says in its own words what a record is. */
const SAYS: Readonly<Partial<Record<RelationKind, string>>> = {
  client_person: 'fullName',
  client_report: 'reportKind',
  client_interest: 'about',
};
/** What a record is called where the page says beside it which client it is of, and of which day. */
export function nameBeside(kind: RelationKind, record: BookRecord): string {
  const said = at(record, SAYS[kind] ?? 'subject');
  if (said === null) return record.title;
  return kind === 'client_report' ? labelOf(said) : said;
}

/* ---- What is due ---- */

const MONTHS_BETWEEN: Readonly<Record<string, number>> = {
  'client_date_repeats.monthly': 1,
  'client_date_repeats.quarterly': 3,
  'client_date_repeats.yearly': 12,
};

/** The first day from today on that a date comes back; one that does not come back stays as it is. */
export function nextOn(date: string, repeats: string | null, today: string): string {
  const months = MONTHS_BETWEEN[repeats ?? ''];
  if (months === undefined || date >= today) return date;
  // Counted from the date itself each time: the 31st stays the 31st after a shorter month.
  let next = date;
  for (let times = 1; next < today; times += 1) next = addMonths(date, times * months);
  return next;
}

export interface Due {
  /** Null for a request nobody gave a day. */
  on: string | null;
  what: string;
  text: string;
  client: string | null;
  /** Who has it in hand, where somebody said. */
  who: string | null;
  kind: RelationKind;
  record: BookRecord;
}

/** How far ahead the list looks, and how long a step nobody marks as done stays on it, in days. */
export const DAYS_AHEAD = 90;
export const DAYS_AFTER = 30;

/**
 * What is due of all clients, the earliest first. A request stays until it is answered or
 * withdrawn. A next step has no such mark, so it leaves the list some time after its day.
 */
export function dueOf(
  records: Partial<Record<RelationKind, readonly BookRecord[]>>,
  today: string,
): Due[] {
  const [from, to] = [addDays(today, -DAYS_AFTER), addDays(today, DAYS_AHEAD)];
  const out: Due[] = [];
  const add = (
    kind: RelationKind,
    record: BookRecord,
    due: { on: string | null; what: string; text: string | null; who?: string | null },
  ): void => {
    const { on, what, text, who = null } = due;
    out.push({
      on,
      what,
      text: text ?? nameBeside(kind, record),
      who,
      client: at(record, 'client'),
      kind,
      record,
    });
  };
  const isNear = (day: string | null): day is string => day !== null && day >= from && day <= to;

  for (const one of records.client_request ?? [])
    if (isOpen(one))
      add('client_request', one, {
        on: at(one, 'due'),
        what: 'Request',
        text: at(one, 'subject'),
        who: at(one, 'handledBy'),
      });
  for (const one of records.client_meeting ?? []) {
    const on = at(one, 'nextStepDue');
    if (isNear(on))
      add('client_meeting', one, {
        on,
        what: 'Next step',
        text: at(one, 'nextStep'),
        who: at(one, 'nextStepBy'),
      });
  }
  for (const one of records.client_interest ?? []) {
    if (/\.(signed|declined)$/.test(at(one, 'stage') ?? '')) continue;
    const step = at(one, 'nextStepDue');
    if (isNear(step))
      add('client_interest', one, { on: step, what: 'Next step', text: at(one, 'nextStep') });
    const decision = at(one, 'decisionExpected');
    if (isNear(decision))
      add('client_interest', one, {
        on: decision,
        what: 'Decision expected',
        text: at(one, 'about'),
      });
  }
  for (const one of records.client_term ?? []) {
    const on = at(one, 'due');
    if (isNear(on))
      add('client_term', one, {
        on,
        what: 'Special term',
        text: at(one, 'toDo') ?? at(one, 'subject'),
      });
  }
  for (const one of records.client_date ?? []) {
    const date = at(one, 'date');
    const on = date === null ? null : nextOn(date, at(one, 'repeats'), today);
    if (isNear(on) && on >= today)
      add('client_date', one, { on, what: 'Key date', text: at(one, 'subject') });
  }
  for (const one of records.client_answer ?? []) {
    const on = at(one, 'lookAgainOn');
    if (on !== null && on <= to)
      add('client_answer', one, {
        on,
        what: 'Answer to look at again',
        text: at(one, 'question'),
      });
  }
  return out.sort((a, b) => byDay(a.on, b.on));
}

/** When somebody last spoke with each client, by the name of the client. */
export function lastContacts(meetings: readonly BookRecord[], today: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const one of meetings) {
    const [client, date] = [at(one, 'client'), at(one, 'date')];
    if (client === null || date === null || date > today) continue;
    const before = out.get(client);
    if (before === undefined || before < date) out.set(client, date);
  }
  return out;
}

/** How many requests of each client are open, by the name of the client. */
export function openRequests(requests: readonly BookRecord[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const one of requests) {
    const client = at(one, 'client');
    if (client !== null && isOpen(one)) out.set(client, (out.get(client) ?? 0) + 1);
  }
  return out;
}

/** A prospect or a former client that holds nothing with us: it is known, and has no figures. */
export const hasNoFigures = ({ status, vehicles, ownCommitments }: ClientSummary): boolean =>
  status !== null &&
  status !== 'client_status.client' &&
  vehicles.length + ownCommitments.length === 0;
