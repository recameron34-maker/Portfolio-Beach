import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { listAddress } from '@pb/contracts';
import type { ListAddress, ListName } from '@pb/contracts';

/*
 * What a list is narrowed by, read from the address and written to it (decision 0041, D31), so a
 * link, the back button, a kept view and a file of the rows mean the same rows.
 */

/** How long the words of a search stand still before the list is asked for them. */
export const TYPING_MS = 250;

export type NarrowBy<L extends ListName> = (change: ListAddress<L>) => void;

/**
 * The filters in the address of a list and the way to change some of them: one given as an empty
 * text goes, the others stay, and so does whatever else the address says. A change takes the place
 * of the address it changes, so the back button leaves the page.
 */
export function useListAddress<L extends ListName>(list: L): [ListAddress<L>, NarrowBy<L>] {
  const search: Record<string, unknown> = useSearch({ strict: false });
  const navigate = useNavigate();
  const address = useMemo(() => listAddress(list, search), [list, search]);
  const narrowBy = useCallback<NarrowBy<L>>(
    (change) => {
      const next = (was: Record<string, unknown>): Record<string, unknown> => {
        const now: Record<string, unknown> = { ...was, ...change };
        for (const key of Object.keys(change)) if (now[key] === '') delete now[key];
        return now;
      };
      // One hook for every list, so the page it is on is not known to the types.
      void navigate({ to: '.', search: next as never, replace: true });
    },
    [navigate],
  );
  return [address, narrowBy];
}

/**
 * The words in a search box, handed on once they stand still, or at once when the box is emptied.
 * When the address says others (a view was opened, or a link followed), the box shows those; the
 * words it handed on itself never come back over what was typed since.
 */
export function useTypedWords(
  kept: string,
  handOn: (words: string) => void,
): [string, (words: string) => void] {
  const [box, setBox] = useState({ typed: kept, kept, handed: kept });
  if (box.kept !== kept)
    setBox({ kept, handed: kept, typed: kept === box.handed ? box.typed : kept });
  const words = box.typed.trim();
  const hand = useCallback(
    (now: string): void => {
      setBox((was) => ({ ...was, handed: now }));
      handOn(now);
    },
    [handOn],
  );
  useEffect(() => {
    if (words === kept || words === '') return undefined;
    const timer = setTimeout(() => hand(words), TYPING_MS);
    return () => clearTimeout(timer);
  }, [words, kept, hand]);
  const type = (typed: string): void => {
    setBox((was) => ({ ...was, typed }));
    if (typed.trim() === '' && kept !== '') hand('');
  };
  return [box.typed, type];
}
