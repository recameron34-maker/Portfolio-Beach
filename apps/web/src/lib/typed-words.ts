import { useCallback, useEffect, useState } from 'react';

/** How long the words of a search stand still before the list is asked for them. */
const TYPING_MS = 250;

/**
 * The words in a search box, handed on once they stand still, or at once when the box is emptied.
 * When the address says others, the box shows those; the words it handed on itself never come back
 * over what was typed since.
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
