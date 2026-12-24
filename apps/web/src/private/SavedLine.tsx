import type { ReactNode } from 'react';
import { useDeskView } from './desk-context.js';
import { savedLine } from './words.js';

/**
 * Whether what is on the page is saved, said where something was just added: the sign in the bar
 * is easily missed there, and a tab closed too soon loses what was added.
 */
export function SavedLine(): ReactNode {
  const said = savedLine(useDeskView());
  return said === null ? null : (
    <p
      className="pb-saved-line"
      data-saved={said.isSaved}
      data-testid="saved-line"
      aria-live="polite"
    >
      {said.words}
    </p>
  );
}
