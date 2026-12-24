import { useState } from 'react';
import type { ReactNode } from 'react';
import { Checkbox } from '@fluentui/react-components';
import { count } from './book.js';
import './book.css';

/** One of the things an answer holds for. */
export interface Pick {
  key: string;
  words: ReactNode;
  /** The answer does not hold for it. */
  isApart: boolean;
  onApart: (isApart: boolean) => void;
}

/** Lines shown at first: enough to know them by, and few enough to answer without scrolling. */
const FIRST_LINES = 5;

/** What an answer holds for, one by one. Those it does not hold for are unticked. */
export function PickList({
  hint,
  picks,
  isFixed,
}: {
  hint: string;
  picks: readonly Pick[];
  /** The answer is for none of them, so there is nothing to untick. */
  isFixed: boolean;
}): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? picks : picks.slice(0, FIRST_LINES);
  // With one there is nothing to pick from, unless it was left out and can be taken back in.
  const fixed = isFixed || (picks.length === 1 && !picks.some(({ isApart }) => isApart));
  return (
    <div className="pb-book-asked">
      {fixed || picks.length === 1 ? null : <span className="pb-meta">{hint}</span>}
      <ul aria-label="What it is asked about">
        {shown.map(({ key, words, isApart, onApart }) => (
          <li key={key}>
            {fixed ? (
              words
            ) : (
              <Checkbox
                label={<>{words}</>}
                checked={!isApart}
                onChange={(_e, { checked }) => onApart(checked !== true)}
              />
            )}
          </li>
        ))}
      </ul>
      {shown.length < picks.length ? (
        <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
          Show all {count(picks.length)}
        </button>
      ) : null}
    </div>
  );
}
