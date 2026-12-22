import { useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { Notice, SectionHeader } from '../components/ui.js';
import type { Rescue } from './rescue.js';
import { SignedOutError } from './server.js';
import { Said, Unread, VersionTable } from './team-parts.js';
import type { Outcome } from './team-parts.js';
import { downloadVersion } from './version-file.js';
import { versionLine, wordsOf } from './words.js';
import './private.css';

/** The versions worth showing here: whoever needs one further back finds it on the team page. */
const FIRST_VERSIONS = 12;

/**
 * The page when the newest saved version does not open. The portal's own pages are not there to help,
 * so this one says what is kept, gives a copy of it, and lets the owner go back.
 */
export function NotOpened({
  rescue,
  onAgain,
}: {
  rescue: Rescue;
  /** Opens the portal again: after going back, or when the sign-in has ended. */
  onAgain: () => void;
}): ReactNode {
  const { book, role, server, why } = rescue;
  const isOwner = role === 'owner';
  const [said, say] = useState<Outcome | null>(null);
  const list = useQuery({
    queryKey: ['not opened', book.version],
    enabled: role !== 'reader',
    queryFn: () => server.versions(),
  });
  const failed = (error: unknown): void => {
    if (error instanceof SignedOutError) onAgain();
    else say({ tone: 'bad', text: wordsOf(error) });
  };
  const download = useMutation({
    mutationFn: (version: number) => downloadVersion(server, version),
    onMutate: () => {
      say(null);
    },
    onSuccess: (_done, version) => {
      say({ tone: 'good', text: `Version ${String(version)} is on its way to your downloads.` });
    },
    onError: failed,
  });
  const goBack = useMutation({
    mutationFn: (version: number) => rescue.goBack(version),
    onMutate: () => {
      say(null);
    },
    onSuccess: onAgain,
    onError: failed,
  });
  const versions = list.data?.versions.slice(0, FIRST_VERSIONS) ?? [];
  return (
    <>
      <Notice tone="bad" testId="start-failed">
        {why}
      </Notice>
      <p>{`${versionLine(book)}, did not open. It stays in the private store as it was saved.`}</p>
      <p>
        {isOwner
          ? 'Reload the page first: a fault in the portal itself may have been repaired since. If it happens again, go back to the version before it.'
          : 'Reload the page first: a fault in the portal itself may have been repaired since. If it happens again, tell the owner of this portal. Only the owner can go back to an earlier version.'}
      </p>
      <p className="pb-start-actions">
        <Button
          appearance="primary"
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload the page
        </Button>
      </p>
      {role === 'reader' ? null : (
        <section className="pb-start-versions">
          <SectionHeader>Saved versions</SectionHeader>
          <Unread query={list} what="the saved versions" />
          {versions.length === 0 ? null : (
            <VersionTable
              versions={versions}
              downloading={download.isPending}
              onDownload={download.mutate}
              goingBack={goBack.isPending}
              onGoBack={isOwner ? goBack.mutate : undefined}
              undone={`Version ${String(book.version)} stays in the list, so nothing in it is thrown away. The version you go back to is opened here first; when it does not open either, nothing is changed.`}
            />
          )}
          {goBack.isPending ? (
            <p className="pb-meta" aria-live="polite">
              Opening it here first, which takes a few seconds.
            </p>
          ) : null}
          <Said said={said} />
        </section>
      )}
    </>
  );
}
