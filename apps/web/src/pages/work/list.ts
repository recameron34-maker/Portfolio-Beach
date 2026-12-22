import { rolesOfRoute, workKind } from '@pb/contracts';
import type { WorkGroup, WorkKind, WorkLine, WorkPage, WorkStep, WorkWho } from '@pb/contracts';
import { WORK_GROUPS } from '@pb/workflows';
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
  return {
    ...(search.who === 'everyone' ? { who: 'everyone' as const } : {}),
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
    const more = all - FIRST;
    if (more < LEAST_FOLDED) return [{ line }];
    const open = opened.has(kind);
    if (!open && at > FIRST) return [];
    return at === (open ? all : FIRST) ? [{ line }, { fold: kind, more, open }] : [{ line }];
  });
}

/** "12 items wait for you, 3 overdue": what the page says under its name, of the lines asked for. */
export function summaryOf({ lines, more }: Pick<WorkPage, 'lines' | 'more'>, who: WorkWho): string {
  const count = lines.length + more;
  if (count === 0) return who === 'mine' ? 'Nothing waits for you' : 'Nothing waits for anybody';
  const verb = count === 1 ? 'waits' : 'wait';
  const whom = who === 'mine' ? 'for you' : 'for somebody';
  const overdue = lines.filter((line) => line.when === 'overdue').length;
  return `${plural(count, 'item')} ${verb} ${whom}${overdue === 0 ? '' : `, ${String(overdue)} overdue`}`;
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

/** Who may add a task, finish one and write a comment. */
export const mayWriteTasks = (roles: readonly string[]): boolean =>
  rolesOfRoute('POST', '/tasks').some((role) => roles.includes(role));

/** What is shown in the list itself before a step that needs no more than a look (Looks.tsx). */
export type LookKind = 'value' | 'base_case' | 'wording' | 'statistic' | 'task';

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
 * A task given to somebody else can be finished or changed by whoever may write one.
 */
export function lookOf(line: WorkLine, roles: readonly string[]): LookKind | null {
  if (line.kind === 'task' || line.kind === 'question') return mayWriteTasks(roles) ? 'task' : null;
  return line.mine === null ? null : (LOOKS[line.step] ?? null);
}
