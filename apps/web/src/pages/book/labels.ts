import type {
  GivenByHand,
  LabelCommand,
  LabelState,
  LabelTrial,
  PapersOfManager,
  Principal,
  RememberedLabel,
} from '@pb/contracts';
import { LABEL_COMMANDS } from '@pb/contracts';
import { attempt, rememberedLabelMachine } from '@pb/workflows';
import type { Tone } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, plural } from '../../lib/format.js';
import type { CommandOption } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import type { TableFile } from '../../lib/table-file.js';
import { count } from './book.js';

/*
 * What the papers of a manager call a figure, in words (docs/18 section 29, decision 0041 D41).
 * Whether a label may be remembered, and what came of trying it, is the API's to say.
 */

export const STATE_WORDS: Readonly<Record<LabelState, string>> = {
  proposed: 'Waits for an approver',
  in_use: 'In use',
  off: 'Not in use',
};
export const STATE_TONES: Readonly<Record<LabelState, Tone>> = {
  proposed: 'watch',
  in_use: 'good',
  off: 'neutral',
};

/** What a label is, for whoever hears a button and does not see the line it stands on. */
export const labelName = ({ label, manager }: Pick<RememberedLabel, 'label' | 'manager'>): string =>
  `"${label}" for ${manager.name}`;

/** What came of trying it, in the counts of the papers it was tried on. */
export function trialWords({ tried, right, same, silent, unread, beyond }: LabelTrial): string {
  const parts = [
    right === 0
      ? null
      : `${count(right)} that needed a hand ${right === 1 ? 'reads' : 'read'} by itself now`,
    same === 0 ? null : `${count(same)} ${same === 1 ? 'reads' : 'read'} as before`,
    silent === 0 ? null : `${count(silent)} ${silent === 1 ? 'does' : 'do'} not have its words`,
  ].filter((part) => part !== null);
  return [
    `Tried on ${papers(tried)} of this manager: ${parts.join(', ')}.`,
    ...(unread === 0 ? [] : [`${papers(unread)} could not be read again.`]),
    ...(beyond === 0
      ? []
      : [`${count(beyond)} older ${beyond === 1 ? 'one was' : 'ones were'} not tried.`]),
  ].join(' ');
}
const papers = (n: number): string => `${count(n)} ${n === 1 ? 'paper' : 'papers'}`;

/** What a label would read that nobody has on record, on papers the reader may not open. */
export const hiddenWords = (n: number): string =>
  `It would also give a figure that is not on record on ${papers(n)} you may not open.`;

const on = (moment: string | null): string =>
  moment === null ? '' : `, ${formatDate(dayOf(moment))}`;

/** Who proposed it and who put it where it is. */
export function whoWords(label: RememberedLabel): string[] {
  const { state, proposedBy, proposedAt, decidedBy, decidedAt } = label;
  return [
    `Proposed by ${proposedBy.name}${on(proposedAt)}`,
    ...(decidedBy === null
      ? []
      : [
          `${state === 'in_use' ? 'Put in use' : 'Taken out of use'} by ${decidedBy.name}${on(decidedAt)}`,
        ]),
  ];
}

/* ---- What a person may do with it ---- */

export const STEP_WORDS: Readonly<Record<LabelCommand, string>> = {
  approve: 'Put it in use',
  turn_down: 'Turn it down',
  switch_off: 'Switch it off',
  switch_on: 'Use it again',
};

/** The steps the table of docs/18 section 29 has from here for this person, in its order. */
export function stepsOf(
  { state, proposedBy }: Pick<RememberedLabel, 'state' | 'proposedBy'>,
  { userId, roles }: Pick<Principal, 'userId' | 'roles'>,
): CommandOption<string, LabelCommand>[] {
  const taken = (command: LabelCommand, reason?: string) =>
    attempt(rememberedLabelMachine, state, command, {
      ...{ actorId: userId, actorRoles: roles },
      // It is tried again by the portal when the step is taken: here it is only offered.
      record: { readsWrong: false, people: [proposedBy.id] },
      ...(reason === undefined ? {} : { reason }),
    });
  return LABEL_COMMANDS.flatMap((command) => {
    const step = taken(command, 'why');
    if (!step.ok) return [];
    const needsReason = !taken(command).ok;
    return [{ command, to: step.to, roles, allowed: true, needsReason, note: undefined }];
  });
}

/** The steps before which it is tried again: papers were approved since it was proposed. */
export const IS_TRIED: ReadonlySet<LabelCommand> = new Set(['approve', 'switch_on']);
/** While a label is tried: each paper is read twice, and a long one takes its moment. */
export const TRYING = 'Trying it on the papers on record';

/** What is said once a step was taken. */
export const DONE_WORDS: Readonly<Record<LabelCommand, (label: RememberedLabel) => string>> = {
  approve: (label) => `${labelName(label)} is in use. The next paper is read by it.`,
  turn_down: (label) => `${labelName(label)} was turned down.`,
  switch_off: (label) => `${labelName(label)} is out of use. What was read by it stays.`,
  switch_on: (label) => `${labelName(label)} is in use again.`,
};

/** What stands over the reason for taking it out of use. */
export const whyWords = (label: RememberedLabel): string =>
  `${labelName(label)}. The next paper is read without it. Your reason stays with it, for whoever would use it again.`;

/* ---- What was given by hand of one file ---- */

/** One field that was given by hand, on one account of the paper or on several. */
export interface ToRemember {
  key: string;
  /** The first of the rows it was given on, by which it is asked for. */
  first: GivenByHand;
  times: number;
}

/** The fields given by hand, each once for a manager: a paper with several accounts calls it one thing. */
export function toRemember(items: readonly GivenByHand[]): ToRemember[] {
  const found = new Map<string, ToRemember>();
  for (const item of items) {
    const key = `${item.manager?.id ?? ''} ${item.field.key}`;
    const before = found.get(key);
    // The account whose label was proposed stands for the others.
    const isAhead = before?.first.remembered === null && item.remembered !== null;
    found.set(key, {
      key,
      first: before === undefined || isAhead ? item : before.first,
      times: (before?.times ?? 0) + 1,
    });
  }
  return [...found.values()];
}

/* ---- The papers by manager ---- */

/** "Closing balance (3), Unfunded": what a person had to give, the most frequent first. */
export const whichWords = ({ fields }: Pick<PapersOfManager, 'fields'>): string =>
  fields.map(({ label, times }) => (times === 1 ? label : `${label} (${count(times)})`)).join(', ');

export const papersFile = (rows: readonly PapersOfManager[]): TableFile =>
  tableFile(
    'papers_by_manager',
    [
      ['Manager', 'text', ({ manager }) => manager.name],
      ['Kind of paper', 'text', ({ paper }) => paper],
      ['Papers', 'count', ({ papers: n }) => n],
      ['Fields filled', 'count', ({ figures }) => figures],
      ['By hand', 'count', ({ byHand }) => byHand],
      ['Which', 'text', whichWords],
    ],
    rows,
  );

/** What the page says first: how much of what the papers filled needed a hand. */
export function leadOf(rows: readonly PapersOfManager[]): string {
  const sum = (of: (row: PapersOfManager) => number): number =>
    rows.reduce((total, row) => total + of(row), 0);
  const [figures, byHand] = [sum((row) => row.figures), sum((row) => row.byHand)];
  const managers = new Set(rows.map(({ manager }) => manager.id)).size;
  return `${papers(sum((row) => row.papers))} of ${plural(managers, 'manager')} filled ${count(figures)} ${figures === 1 ? 'field' : 'fields'}, ${byHand === 0 ? 'none' : count(byHand)} of them by hand.`;
}
