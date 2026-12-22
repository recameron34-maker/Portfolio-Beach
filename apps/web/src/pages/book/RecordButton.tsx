import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { Add16Regular, Edit16Regular } from '@fluentui/react-icons';
import { useQuery } from '@tanstack/react-query';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { canUse, lowerFirst } from './book.js';
import type { Facts } from './record-entry.js';
import { RecordPanel } from './RecordPanel.js';

/**
 * "Add holding" or "Edit" on any page: the one form for a record of the kind, in a side panel over
 * the page. It is there for the roles that enter records, and not in the demo, whose records are
 * its own. What came of it is said by the page, through `onSaid`.
 */
export function RecordButton({
  kind,
  record,
  fixed,
  about,
  label,
  primary = false,
  quiet = false,
  onSaid,
}: {
  kind: BookKind;
  /** The record to change; left out to add one. */
  record?: BookRecord | undefined;
  /** What the page has settled for a new record, by field: the form does not ask for it. */
  fixed?: Facts | undefined;
  about?: ReactNode;
  label?: string | undefined;
  primary?: boolean;
  /** Without a frame and in one word, for a button in a row of a table that says what it is for. */
  quiet?: boolean;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const me = useQuery(meQuery);
  const [isOpen, setIsOpen] = useState(false);
  if (previewMode || !canUse(me.data?.roles ?? [], 'enter')) return null;
  const isNew = record === undefined;
  const does = isNew ? 'Add' : 'Edit';
  const words = label ?? (isNew ? `Add ${lowerFirst(BOOK_KIND_SPECS[kind].label)}` : 'Edit');
  return (
    <>
      <Button
        appearance={primary ? 'primary' : quiet ? 'subtle' : 'secondary'}
        size={quiet ? 'small' : 'medium'}
        icon={isNew ? <Add16Regular /> : <Edit16Regular />}
        onClick={() => setIsOpen(true)}
        {...(quiet ? { 'aria-label': words } : {})}
      >
        {quiet ? does : words}
      </Button>
      {isOpen ? (
        <RecordPanel
          kind={kind}
          record={record}
          fixed={fixed}
          about={about}
          onSaid={onSaid}
          onClosed={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
}
