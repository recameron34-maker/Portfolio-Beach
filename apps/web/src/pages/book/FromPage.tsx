import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { BookChoices, BookSheet } from '@pb/contracts';
import { fieldsFromPage } from '@pb/validation';
import { saidPointed, sayOfEach, takePointedBack } from './choices.js';
import { givenWords, wayToPage } from './pointing.js';
import { usePointing } from './pointing-at-hand.js';
import './book.css';

/** The way from a question about a paper to its page, and what was given it from there. */
export function FromPage({
  sheet,
  others,
  field,
  choices,
  onSay,
}: {
  sheet: BookSheet;
  /** The accounts of the paper that the answer is said of too. */
  others: readonly BookSheet[];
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
            onClick={() =>
              onSay((c) =>
                sayOfEach(c, [sheet, ...others], (now, one) => takePointedBack(now, one, field)),
              )
            }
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
