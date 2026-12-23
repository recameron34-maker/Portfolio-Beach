import { doubted } from './answers.js';
import type { Fact } from './facts.js';
import { PAPER_KINDS } from './figures.js';
import type { PaperKind } from './figures.js';
import { gap } from './reading.js';
import type { PaperCheck, PaperHolding, PaperTotal, ReadFigure } from './reading.js';

/** A reading while it is put together: every figure of its kind, all gaps at first. */
export interface Draft {
  figures: Record<string, ReadFigure>;
  checks: PaperCheck[];
  notes: string[];
  holdings: PaperHolding[];
  totals: PaperTotal[];
  /** The amounts of its sentences, which stand in no table. */
  said: Fact[];
}

export const draftOf = (kind: PaperKind): Draft => ({
  figures: Object.fromEntries(PAPER_KINDS[kind].figures.map(({ key }) => [key, gap()])),
  checks: [],
  notes: [],
  holdings: [],
  totals: [],
  said: [],
});

/** Says of some figures that a person should look, and why. A gap stays the gap it is. */
export function doubt(draft: Draft, keys: readonly string[], why: string): void {
  for (const key of keys) {
    const figure = draft.figures[key];
    if (figure !== undefined) draft.figures[key] = doubted(figure, why);
  }
}

/** What some figures come to beside another. Where it does not agree, those that are doubted say so. */
export function check(
  draft: Draft,
  found: Omit<PaperCheck, 'about'>,
  keys: readonly string[],
  why: string,
  doubted: readonly string[] = keys,
): void {
  draft.checks.push({ ...found, about: { keys, why } });
  if (!found.agrees) doubt(draft, doubted, why);
}

/** Adds a note once. */
export function note(draft: Draft, text: string): void {
  if (!draft.notes.includes(text)) draft.notes.push(text);
}

export const isGap = ({ figures }: Draft, key: string): boolean =>
  (figures[key]?.value ?? null) === null;
/** Nothing at all was found for it, not even a dash. */
export const isUnread = ({ figures }: Draft, key: string): boolean =>
  (figures[key]?.quote ?? null) === null;
