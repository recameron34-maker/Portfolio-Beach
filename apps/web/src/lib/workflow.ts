import { useCallback, useEffect, useRef, useState } from 'react';
import { previewMode } from '../app/env.js';
import { rolesLabel } from './states.js';

/**
 * Workflow action rules shared by the valuation board, the change request queue, the capital
 * notice pages, the wire register and the pipeline (docs/18). The API serves every command
 * since Phase 3; the static preview simulates them through the same transition tables, so the
 * rules are the same in every build and only the result wording differs.
 */

/** The words every success message ends with: nothing is saved or audited in the preview. */
export function resultSuffix(): string {
  return previewMode ? '(simulated in this preview, not audited)' : '(audited)';
}

/** What a command needs from the transition table, as commandOptions reports it. */
export interface ActionGate {
  allowed: boolean;
  roles: readonly string[];
}

/**
 * Why an action button is disabled, or null when it is live: a command the signed-in roles may
 * not issue names the roles it needs (or the page's own wording, such as "Service accounts
 * only"). Preconditions are the API's to judge, so an allowed command is offered and the
 * refusal, if any, is shown in the page's status region. The one exception is a precondition the
 * page already holds the whole answer to (a package's overrides since its latest generation): the
 * page marks the option not allowed and passes the sentence the API would refuse it with.
 */
export function blockedTitle(gate: ActionGate, notAllowed?: string): string | null {
  if (!gate.allowed) return notAllowed ?? `Needs ${rolesLabel(gate.roles)}`;
  return null;
}

/** The transition tables ask for a reason of at least three characters (packages/contracts controls.ts). */
export const MIN_REASON_LENGTH = 3;

export function isReason(text: string): boolean {
  return text.trim().length >= MIN_REASON_LENGTH;
}

export interface ActionEntry {
  id: number;
  tone: 'good' | 'bad';
  text: string;
}

export interface ActionLog {
  /** The latest result, shown in the page's one status region. */
  latest: ActionEntry | null;
  /** Every result this page session, newest first. */
  entries: ActionEntry[];
  record: (tone: ActionEntry['tone'], text: string) => void;
  /** Adds a result that a part of the page has said itself: to the list alone. */
  list: (tone: ActionEntry['tone'], text: string) => void;
}

/** Empties the log of each page on screen. */
const onScreen = new Set<() => void>();
/** Something that was done was not kept after all: no page goes on saying it was. */
export function clearActionLogs(): void {
  for (const clear of onScreen) clear();
}

/** Results of the actions taken on a page, kept in memory only: they clear when the page reloads. */
export function useActionLog(): ActionLog {
  const [entries, setEntries] = useState<(ActionEntry & { isSaid: boolean })[]>([]);
  const next = useRef(1);
  useEffect(() => {
    const clear = (): void => setEntries([]);
    onScreen.add(clear);
    return () => {
      onScreen.delete(clear);
    };
  }, []);
  const add = useCallback((tone: ActionEntry['tone'], text: string, isSaid: boolean) => {
    const id = next.current;
    next.current += 1;
    setEntries((prev) => [{ id, tone, text, isSaid }, ...prev]);
  }, []);
  const record = useCallback<ActionLog['record']>((tone, text) => add(tone, text, false), [add]);
  const list = useCallback<ActionLog['list']>((tone, text) => add(tone, text, true), [add]);
  return { latest: entries.find(({ isSaid }) => !isSaid) ?? null, entries, record, list };
}

/**
 * A command takes its own button with it when nothing is left for it: the focus then goes to what
 * it did, the status with this id. A person who opened something else while it was on its way stays
 * there. The answer is to be called when the command was carried out; `shown` is what it changes.
 */
export function useFocusOnDone(statusId: string, shown: unknown): () => void {
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    // A moment later: what keeps the focus inside a dialog while it is open has to see that the
    // button lost it, or the helpers it put at both ends of the page stay in the way of Tab.
    const led = setTimeout(() => {
      acted.current = false;
      if (document.activeElement === document.body) document.getElementById(statusId)?.focus();
    });
    return () => clearTimeout(led);
  }, [shown, statusId]);
  return useCallback(() => {
    acted.current = true;
  }, []);
}

/**
 * Does one thing at a time. A button is seen to wait a moment after it was pressed: a press that
 * comes before that is the same one, and what it asks for is asked for once.
 */
export function useOneAtATime(): (step: () => Promise<void>) => void {
  const isRunning = useRef(false);
  return useCallback((step) => {
    if (isRunning.current) return;
    isRunning.current = true;
    void step().finally(() => {
      isRunning.current = false;
    });
  }, []);
}
