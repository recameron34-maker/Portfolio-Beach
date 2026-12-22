import { useCallback } from 'react';
import type { BookRow } from '@pb/contracts';
import { EFFECT_WORDS, STANDING_WORDS, standingOf } from './book.js';
import type { Standing } from './book.js';

/** One way to look at the rows: those whose state is this. */
export interface RowView {
  key: string;
  label: string;
  of: (row: BookRow) => boolean;
}

/** What taking each row in would do. */
export const EFFECT_VIEWS: readonly RowView[] = [
  { key: 'new', label: EFFECT_WORDS.new, of: (row) => row.effect === 'new' },
  { key: 'changed', label: EFFECT_WORDS.changed, of: (row) => row.effect === 'changed' },
  { key: 'problem', label: EFFECT_WORDS.problem, of: (row) => row.effect === 'problem' },
  { key: 'unchanged', label: EFFECT_WORDS.unchanged, of: (row) => row.effect === 'unchanged' },
];

const STANDINGS: readonly Standing[] = [
  'waiting',
  'to_settle',
  'added',
  'on_record',
  'turned_down',
];

/** What has become of each row of a file taken in. */
export const STANDING_VIEWS: readonly RowView[] = STANDINGS.map((standing) => ({
  key: standing,
  label: STANDING_WORDS[standing],
  of: (row) => standingOf(row) === standing,
}));

/** Brings the rows into view, for a command elsewhere on the page that chose which are shown. */
export function useShowRows(): () => void {
  return useCallback(() => {
    requestAnimationFrame(() => {
      const rows = document.querySelector<HTMLElement>('.pb-book-rows');
      rows?.scrollIntoView({ block: 'start' });
      rows?.focus({ preventScroll: true });
    });
  }, []);
}
