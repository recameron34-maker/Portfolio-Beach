import { NOTE_WRITE_ROLES, rolesOfRoute, workKind } from '@pb/contracts';
import type { WorkGroup, WorkKind, WorkLine, WorkPage, WorkStep, WorkWho } from '@pb/contracts';
import { WORK_GROUPS } from '@pb/workflows';
import { privateMode } from '../../app/env.js';
import { joinList, lowerFirst, plural } from '../../lib/format.js';
import { kindWords } from './words.js';

/* How My work shows its lines: the groups of the day, what is folded away, and its address. Pure. */

/** What the page reads from its address; what is left out is the usual: one's own, of every kind. */
export interface WorkSearch {
  who?: WorkWho;
  kind?: WorkKind;
}

/** A value the page does not know is dropped, never an error page. */
export function parseWorkSearch(search: Record<string, unknown>): WorkSearch {
  const kind = workKind.safeParse(search.kind);
  const { who } = search;
  return {
    ...(who === 'everyone' || who === 'nobody' ? { who } : {}),
    ...(kind.success ? { kind: kind.data } : {}),
  };
}

export const GROUP_WORDS: Readonly<Record<WorkGroup, string>> = {
  overdue: 'Overdue',
  this_week: 'This week',
  later: 'Later',
  no_date: 'No date',
};

export interface Group {
  when: WorkGroup;
  lines: WorkLine[];
}

/** The groups there is something in, the most urgent first; the lines keep the order they came in. */
export const groupsOf = (lines: readonly WorkLine[]): Group[] =>
  WORK_GROUPS.map((when) => ({ when, lines: lines.filter((line) => line.when === when) })).filter(
    (group) => group.lines.length > 0,
  );

/** One kind may fill a group (a quarter's values for every position): the first are shown. */
const FIRST = 5;
/** Folding away one or two lines saves nobody anything. */
const LEAST_FOLDED = 3;

/**
 * What says enough in one line where there is a lot of it: a book that was just filled lacks the
 * papers of every manager, and five of them in full would stand before all that can be done.
 */
const IN_ONE_LINE: ReadonlySet<WorkKind> = new Set(['late_documents']);
export const isInOneLine = (kind: WorkKind): boolean => IN_ONE_LINE.has(kind);

export type Row = { line: WorkLine } | { fold: WorkKind; more: number; open: boolean };

/**
 * The rows of a group. A kind with many lines shows the first, then how many more there are; once
 * opened they stand there too, and the same row after them folds them away again.
 */
export function rowsOf(lines: readonly WorkLine[], opened: ReadonlySet<WorkKind>): Row[] {
  const total = new Map<WorkKind, number>();
  for (const { kind } of lines) total.set(kind, (total.get(kind) ?? 0) + 1);
  const seen = new Map<WorkKind, number>();
  return lines.flatMap((line): Row[] => {
    const { kind } = line;
    const at = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, at);
    const all = total.get(kind) ?? 0;
    const first = isInOneLine(kind) && all > FIRST ? 0 : FIRST;
    const more = all - first;
    if (more < LEAST_FOLDED) return [{ line }];
    const open = opened.has(kind);
    const fold = { fold: kind, more, open };
    if (open) return at === all ? [{ line }, fold] : [{ line }];
    if (first === 0) return at === 1 ? [fold] : [];
    if (at > first) return [];
    return at === first ? [{ line }, fold] : [{ line }];
  });
}

/** Said when there is nothing to show, whosever it is. */
export const NOTHING: Readonly<Record<WorkWho, string>> = {
  mine: 'Nothing waits for you',
  everyone: 'Nothing waits for anybody',
  nobody: 'Everything that waits has somebody',
};
/** What is said of one line and of several. */
const WAITS: Readonly<Record<WorkWho, readonly [one: string, several: string]>> = {
  mine: ['waits for you', 'wait for you'],
  everyone: ['waits for somebody', 'wait for somebody'],
  nobody: ['is with nobody', 'are with nobody'],
};

/** "12 items wait for you, 3 overdue": what the page says under its name, of the lines asked for. */
export function summaryOf({ lines, more }: Pick<WorkPage, 'lines' | 'more'>, who: WorkWho): string {
  const count = lines.length + more;
  if (count === 0) return NOTHING[who];
  const [one, several] = WAITS[who];
  const overdue = lines.filter((line) => line.when === 'overdue').length;
  return `${plural(count, 'item')} ${count === 1 ? one : several}${overdue === 0 ? '' : `, ${String(overdue)} overdue`}`;
}

/** What the reader worked on and somebody else has to look at; null when there is none. */
export function secondPersonWords(count: number, takesSecondLook: boolean): string | null {
  if (count === 0) return null;
  const said = `${plural(count, 'item')} you worked on ${count === 1 ? 'waits' : 'wait'} for a second person.`;
  return takesSecondLook
    ? `${said} Ask a colleague, or choose "Take a second look" to approve ${count === 1 ? 'it' : 'them'} yourself.`
    : said;
}

/** The kinds the reader's role does not open, in one sentence; null when it opens them all. */
export const hiddenWords = (hidden: readonly WorkKind[]): string | null =>
  hidden.length === 0
    ? null
    : `Not listed, because your role does not open them: ${joinList(hidden.map((kind) => lowerFirst(kindWords(kind))))}.`;

/** Who may add a task, change or finish any of them, and write a comment. */
export const mayWriteTasks = (roles: readonly string[]): boolean =>
  rolesOfRoute('POST', '/tasks').some((role) => roles.includes(role));

/**
 * Who may finish a task and open it again: whoever may write one, and the person it was given to
 * whatever their role (docs/18 section 26). In the private portal a reader saves nothing, so there
 * it is not offered to one who only reads: a colleague says that it is done (decision 0041 D32).
 */
export const mayFinish = (roles: readonly string[], isTheirs: boolean): boolean =>
  mayWriteTasks(roles) || (isTheirs && !privateMode);

/** What is shown in the list itself before a step that needs no more than a look (Looks.tsx). */
export type LookKind = 'value' | 'base_case' | 'wording' | 'statistic' | 'task' | 'step';

const NOTE_WRITERS: readonly string[] = NOTE_WRITE_ROLES;

const LOOKS: Partial<Record<WorkStep, LookKind>> = {
  approve_value: 'value',
  lock_value: 'value',
  confirm_case: 'base_case',
  approve_wording: 'wording',
  approve_statistic: 'statistic',
  withdraw_statistic: 'statistic',
};

/**
 * The look a line's step is taken from, or null where the page of the record is needed: a step of
 * somebody else's, one that asks for more than a look, and a diligence task, which its deal keeps.
 * The next step of a note is finished by whom it was given to, or on the page of the note by who
 * wrote that (docs/18 section 27).
 */
export function lookOf(line: WorkLine, roles: readonly string[]): LookKind | null {
  if (line.kind === 'task' || line.kind === 'question')
    return mayFinish(roles, line.mine === 'owner') ? 'task' : null;
  if (line.kind === 'next_step')
    return line.mine === 'owner' && roles.some((role) => NOTE_WRITERS.includes(role))
      ? 'step'
      : null;
  return line.mine === null ? null : (LOOKS[line.step] ?? null);
}

/** The kinds that are finished in the list itself, and on no page of their own. */
const FINISHED_HERE: ReadonlySet<WorkKind> = new Set(['task', 'question', 'next_step']);

/**
 * Whether a line offers its step to the reader, or no more than its record: a step of somebody
 * else's is not theirs to take, and what is finished here needs its look.
 */
export const offersStep = (line: WorkLine, roles: readonly string[]): boolean =>
  line.mine !== null && (!FINISHED_HERE.has(line.kind) || lookOf(line, roles) !== null);
