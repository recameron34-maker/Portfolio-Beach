import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { NoteAdd16Regular } from '@fluentui/react-icons';
import type { SponsorInteractionPage } from '@pb/contracts';
import type { ActionLog } from '../../lib/workflow.js';
import { useWriter } from './api.js';
import type { NoteAbout } from './api.js';
import { NotePanel } from './NotePanel.js';

/**
 * "Add a note" about a sponsor, a contact, a deal or a position: for those who may write there,
 * once the list it goes on is known, and not in the demo.
 */
export function AddNote({
  about,
  page,
  contact,
  onSaid,
}: {
  about: NoteAbout;
  /** The list the note goes on. */
  page: SponsorInteractionPage | undefined;
  /** In the row of a contact, who was there then: without a frame, and said by its name. */
  contact?: { id: string; fullName: string } | undefined;
  onSaid: ActionLog['record'];
}): ReactNode {
  const writer = useWriter(page?.people);
  const [isOpen, setIsOpen] = useState(false);
  if (writer === null || page === undefined) return null;
  return (
    <>
      <Button
        {...(contact === undefined
          ? { icon: <NoteAdd16Regular /> }
          : {
              appearance: 'subtle' as const,
              size: 'small' as const,
              'aria-label': `Add a note, ${contact.fullName}`,
            })}
        onClick={() => setIsOpen(true)}
      >
        Add a note
      </Button>
      {isOpen ? (
        <NotePanel
          about={about}
          contactId={contact?.id}
          asOf={page.asOf}
          people={page.people}
          writer={writer}
          onSaid={onSaid}
          onClosed={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
}
