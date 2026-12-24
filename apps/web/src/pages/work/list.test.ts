import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workLine } from './fixtures.js';
import {
  groupsOf,
  hiddenWords,
  lookOf,
  mayFinish,
  mayWriteTasks,
  offersStep,
  parseWorkSearch,
  rowsOf,
  secondPersonWords,
  summaryOf,
} from './list.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../../app/env.js', () => env);
beforeEach(() => {
  env.privateMode = false;
});

const id = (n: number): string => `0197a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const values = (n: number) =>
  Array.from({ length: n }, (_, i) => workLine({ kind: 'value_to_propose', id: id(i) }));

describe('the address of My work', () => {
  it('keeps what the page knows and drops the rest', () => {
    expect(parseWorkSearch({ who: 'everyone', kind: 'notice' })).toEqual({
      who: 'everyone',
      kind: 'notice',
    });
    expect(parseWorkSearch({ who: 'mine' })).toEqual({});
    expect(parseWorkSearch({ who: 'nobody' })).toEqual({ who: 'nobody' });
    expect(parseWorkSearch({ who: 'someone', kind: 'horse', on: '2020-01-01' })).toEqual({});
  });
});

describe('the groups', () => {
  it('are in the order of the day, and only those with something in them', () => {
    const lines = [
      workLine({ id: id(4), when: 'later' }),
      workLine({ id: id(1), when: 'no_date' }),
      workLine({ id: id(2), when: 'overdue' }),
      workLine({ id: id(3), when: 'overdue' }),
    ];
    expect(groupsOf(lines).map((group) => [group.when, group.lines.length])).toEqual([
      ['overdue', 2],
      // It waits already, and what comes later does not.
      ['no_date', 1],
      ['later', 1],
    ]);
    expect(groupsOf([])).toEqual([]);
  });

  it('show the first of a kind that fills one, and how many more there are', () => {
    const task = workLine({ kind: 'task', id: id(99) });
    const rows = rowsOf([...values(9), task], new Set());
    expect(rows).toHaveLength(7);
    expect(rows[5]).toEqual({ fold: 'value_to_propose', more: 4, open: false });
    // Another kind that follows is not folded away with it.
    expect(rows[6]).toEqual({ line: task });
    // Opened, they all stand there, and the way to fold them comes after the last.
    const opened = rowsOf([...values(9), task], new Set(['value_to_propose']));
    expect(opened).toHaveLength(11);
    expect(opened[9]).toEqual({ fold: 'value_to_propose', more: 4, open: true });
  });

  it('fold nothing away to save a line or two', () => {
    expect(rowsOf(values(7), new Set())).toHaveLength(7);
    expect(rowsOf(values(8), new Set())).toHaveLength(6);
  });

  it('say the late papers of many managers in one line: a book just filled lacks them all', () => {
    const late = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        workLine({ kind: 'late_documents', id: id(i), facts: { ...workLine().facts, count: 2 } }),
      );
    const task = workLine({ kind: 'task', id: id(99) });
    expect(rowsOf([...late(43), task], new Set())).toEqual([
      { fold: 'late_documents', more: 43, open: false },
      { line: task },
    ]);
    const opened = rowsOf([...late(43), task], new Set(['late_documents']));
    expect(opened).toHaveLength(45);
    expect(opened[43]).toEqual({ fold: 'late_documents', more: 43, open: true });
    // A few are lines like any other.
    expect(rowsOf(late(5), new Set())).toHaveLength(5);
  });
});

describe('the step taken from the list itself', () => {
  const look = (over: Parameters<typeof workLine>[0], roles = ['approver']) =>
    lookOf(workLine(over), roles);

  it("is one that needs no more than a look, and is the reader's own", () => {
    expect(look({ kind: 'valuation', step: 'lock_value', mine: 'role' })).toBe('value');
    expect(look({ kind: 'valuation', step: 'lock_value', mine: null })).toBeNull();
    // A draft is prepared on its own page: it needs its figures and its papers.
    expect(look({ kind: 'valuation', step: 'prepare_value', mine: 'role' })).toBeNull();
    expect(look({ kind: 'disclosure', step: 'approve_wording', mine: 'role' })).toBe('wording');
  });

  it('is there for a task whoever has it, for those who write tasks', () => {
    expect(look({ kind: 'task', step: 'finish_task', mine: null }, ['operations'])).toBe('task');
    expect(look({ kind: 'question', step: 'answer_client', mine: null }, ['viewer'])).toBeNull();
    // A diligence task is finished on its deal, which keeps what a tick there means.
    expect(look({ kind: 'diligence', step: 'finish_task', mine: 'owner' })).toBeNull();
  });

  it('is there for one’s own task whatever one’s role, where what a reader does is saved', () => {
    const own = { kind: 'task', step: 'finish_task', mine: 'owner' } as const;
    expect(look(own, ['viewer'])).toBe('task');
    expect(mayFinish(['viewer'], true)).toBe(true);
    expect(mayFinish(['viewer'], false)).toBe(false);
    env.privateMode = true;
    expect(look(own, ['viewer'])).toBeNull();
    expect(look(own, ['deal_team'])).toBe('task');
    expect(mayFinish(['viewer'], true)).toBe(false);
  });

  it('is there for the next step of a note, for the one it was given to', () => {
    const step = { kind: 'next_step', step: 'finish_step' } as const;
    expect(look({ ...step, mine: 'owner' }, ['deal_team'])).toBe('step');
    expect(look({ ...step, mine: null }, ['deal_team'])).toBeNull();
    // Whoever reads no note writes none, and finishes no step of one.
    expect(look({ ...step, mine: 'owner' }, ['viewer'])).toBeNull();
  });

  it('is what the line offers; where there is none, the record is there to be opened', () => {
    const offers = (over: Parameters<typeof workLine>[0], roles = ['viewer']) =>
      offersStep(workLine(over), roles);
    // A step on a page of its own is offered to whom it waits for, with no look here.
    expect(offers({ kind: 'valuation', step: 'prepare_value', mine: 'role' })).toBe(true);
    expect(offers({ kind: 'valuation', step: 'prepare_value', mine: null })).toBe(false);
    expect(offers({ kind: 'task', step: 'finish_task', mine: 'owner' })).toBe(true);
    // Somebody who may finish a colleague's task still is not told that it waits for them.
    expect(offers({ kind: 'task', step: 'finish_task', mine: null }, ['deal_team'])).toBe(false);
    env.privateMode = true;
    expect(offers({ kind: 'task', step: 'finish_task', mine: 'owner' })).toBe(false);
    expect(offers({ kind: 'question', step: 'answer_client', mine: 'owner' })).toBe(false);
  });
});

describe('what the page says of the list', () => {
  it('counts what waits and what is overdue', () => {
    const late = workLine({ when: 'overdue' });
    const other = workLine({ id: id(1), when: 'later' });
    expect(summaryOf({ lines: [late, other], more: 0 }, 'mine')).toBe(
      '2 items wait for you, 1 overdue',
    );
    expect(summaryOf({ lines: [late], more: 40 }, 'mine')).toBe('41 items wait for you, 1 overdue');
    expect(summaryOf({ lines: [other], more: 0 }, 'everyone')).toBe('1 item waits for somebody');
    expect(summaryOf({ lines: [other], more: 0 }, 'nobody')).toBe('1 item is with nobody');
    expect(summaryOf({ lines: [late, other], more: 0 }, 'nobody')).toBe(
      '2 items are with nobody, 1 overdue',
    );
    expect(summaryOf({ lines: [], more: 0 }, 'mine')).toBe('Nothing waits for you');
  });

  it('says what a second person has to look at, and how to take that look alone', () => {
    expect(secondPersonWords(0, true)).toBeNull();
    expect(secondPersonWords(1, false)).toBe('1 item you worked on waits for a second person.');
    expect(secondPersonWords(3, true)).toBe(
      '3 items you worked on wait for a second person. Ask a colleague, or choose "Take a second look" to approve them yourself.',
    );
  });

  it('names what the role does not open', () => {
    expect(hiddenWords([])).toBeNull();
    expect(hiddenWords(['file', 'exception'])).toBe(
      'Not listed, because your role does not open them: files and data exceptions.',
    );
  });

  it('knows who writes a task', () => {
    expect(mayWriteTasks(['deal_team'])).toBe(true);
    expect(mayWriteTasks(['viewer', 'auditor'])).toBe(false);
  });
});
