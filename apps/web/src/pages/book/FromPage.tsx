import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { BookChoices, BookSheet } from '@pb/contracts';
import { fieldsFromPage } from '@pb/validation';
import { saidPointed, takePointedBack } from './choices.js';
import { givenWords, wayToPage } from './pointing.js';
import { usePointing } from './pointing-at-hand.js';
import './book.css';

/** The way from a question about a paper to its page, and what was given it from there. */
export function FromPage({
  sheet,
  field,
  choices,
  onSay,
}: {
  sheet: BookSheet;
  field: string;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const pointing = usePointing();
  const said = saidPointed(choices, sheet.name, field);
  const isThere =
    pointing !== null &&
    sheet.kind !== null &&
    fieldsFromPage(sheet.kind).some(({ key }) => key === field);
  if (said === null && !isThere) return null;
  return (
    <span className="pb-from-page">
      {said === null ? null : (
        <span className="pb-meta">
          {givenWords(said)}{' '}
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => onSay((c) => takePointedBack(c, sheet, field))}
          >
            Take back
          </button>
        </span>
      )}
      {/* It stays once it is answered: the focus comes back to it from the page it opened. */}
      {isThere ? (
        <Button size="small" onClick={() => pointing.open({ sheet: sheet.name, field })}>
          {said === null ? wayToPage(sheet) : 'Show it on the page'}
        </Button>
      ) : null}
    </span>
  );
}
