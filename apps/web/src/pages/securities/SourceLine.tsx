import type { ReactNode } from 'react';
import type { SecurityRight } from '@pb/contracts';
import { HubLink } from '../deal/parts.js';
import { documentHref } from '../deal/data.js';

/**
 * Where a record of a class stands: what the person noted of its paper, the document and page when
 * it was read from one, and the file and row or the form it was entered with (CLAUDE.md rule 6).
 */
export function SourceLine({
  source: { documentId, page, locator, note: from },
  note = null,
}: {
  source: SecurityRight['source'];
  note?: string | null;
}): ReactNode {
  return (
    <p className="pb-meta pb-sec-source">
      {note === null ? null : <span>Note: {note}</span>}
      {documentId === null ? null : (
        <span>
          Source:{' '}
          <HubLink href={documentHref(documentId)}>
            {page === null ? 'its document' : `page ${page} of its document`}
          </HubLink>
          {locator === null ? null : `, ${locator}`}
        </span>
      )}
      {from === null ? null : <span>From: {from}</span>}
    </p>
  );
}
