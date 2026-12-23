import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { filtersOf, listAddress } from '@pb/contracts';
import type { ListAddress, ListName } from '@pb/contracts';
import { namesHold } from '@pb/workflows';

/*
 * What a list is narrowed by, read from the address and written to it (decision 0041, D31), so a
 * link, the back button, a kept view and a file of the rows mean the same rows.
 */

/** How long the words of a search stand still before the list is asked for them. */
const TYPING_MS = 250;

/** Whether a row that is here in full is one of a search, by the rule of every search of the portal. */
export const foundBy = (
  words: string | undefined,
  names: readonly (string | null | undefined)[],
): boolean => words === undefined || namesHold(names, words);

/** Some filters, each with its new value: an empty text for one that goes. */
export type NarrowBy<L extends ListName> = (
  change: Partial<Record<keyof ListAddress<L>, string>>,
) => void;

/** Every filter of a list taken away. */
export const noFilters = <L extends ListName>(
  list: L,
): Partial<Record<keyof ListAddress<L>, string>> =>
  Object.fromEntries(Object.keys(filtersOf(list)).map((key) => [key, ''])) as Partial<
    Record<keyof ListAddress<L>, string>
  >;

const NOTHING: readonly string[] = [];

/**
 * The filters in the address of a list and the way to change some of them: one given as an empty
 * text goes, the others stay, and so does whatever else the address says, but for what `goes` names:
 * the place in a list that is read in parts means nothing under other filters. A change takes the
 * place of the address it changes, so the back button leaves the page.
 */
export function useListAddress<L extends ListName>(
  list: L,
  goes: readonly string[] = NOTHING,
): [ListAddress<L>, NarrowBy<L>] {
  const search: Record<string, unknown> = useSearch({ strict: false });
  const navigate = useNavigate();
  const address = useMemo(() => listAddress(list, search), [list, search]);
  const narrowBy = useCallback<NarrowBy<L>>(
    (change) => {
      const next = (was: Record<string, unknown>): Record<string, unknown> => {
        const now: Record<string, unknown> = { ...was, ...change };
        for (const key of goes) delete now[key];
        for (const [key, value] of Object.entries(change))
          if (value === '') delete now[key];
          // A year as a number, so the address reads vintage=2021 and not "2021" in quotes.
          else if (filtersOf(list)[key]?.kind === 'year') now[key] = Number(value);
        return now;
      };
      // One hook for every list, so the page it is on is not known to the types.
      void navigate({ to: '.', search: next as never, replace: true });
    },
    [goes, list, navigate],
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
