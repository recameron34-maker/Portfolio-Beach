import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { fieldNote, wordingParts } from './disclosures.js';

/**
 * A version's wording in full, each fill-in field drawn in words in a quiet box ("mark date"), not
 * as it is typed, with one line under it that says a report fills the field in when it prints.
 */
export function DisclosureText({ text }: { text: string }): ReactNode {
  const note = fieldNote(text);
  return (
    <>
      <blockquote className="pb-disclosure-text">
        {wordingParts(text).map((part, i) => (
          <Fragment key={i}>
            {part.field ? <span className="pb-disclosure-field">{part.text}</span> : part.text}
          </Fragment>
        ))}
      </blockquote>
      {note === null ? null : <p className="pb-meta pb-disclosure-field-note">{note}</p>}
    </>
  );
}
