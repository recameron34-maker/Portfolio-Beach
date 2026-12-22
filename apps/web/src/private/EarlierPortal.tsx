import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import { Card, SectionHeader } from '../components/ui.js';
import { joinList } from '../lib/format.js';
import { takenInQuery } from '../pages/book/api.js';
import { canUse, count, rowsText } from '../pages/book/book.js';
import { CouldNotLoad } from '../pages/book/CouldNotLoad.js';
import { holdFiles, useHeldFiles } from '../pages/book/held-files.js';
import { dayOf } from '../pages/intake/intake.js';
import { useDesk } from './desk-context.js';
import { earlierFileName, earlierWorkbook, handover } from './earlier-portal.js';
import type { Handover } from './earlier-portal.js';
import type { EarlierBook } from './server.js';
import { useStore } from './use-store.js';
import { momentOf } from './words.js';
import './private.css';

const TITLE = 'Rows from the earlier portal';

/** Which copy the rows are: that portal has a working one, and one approved for its readers. */
function copyWords({ version, phase, approved, savedAt }: EarlierBook): string {
  const saved = savedAt === null ? '' : `, saved on ${momentOf(savedAt)}`;
  const named = `Version ${String(version)}`;
  switch (phase) {
    case 'draft':
      return `${named}${saved}. ${
        approved === 0
          ? 'No version is approved there yet.'
          : `Version ${String(approved)} is the one approved there.`
      }`;
    case 'submitted':
      return `${named} waits for approval there${saved}.`;
    case 'returned':
      return `${named} was sent back there for changes${saved}.`;
    case 'approved':
      return `${named} is the one approved there${saved}.`;
  }
}

/** How many of its rows are read here. The reading counts records, so the difference is said. */
function rowsWords({ held, read, details }: Handover): string {
  if (read === 0) return `It holds ${rowsText(held)}, and none of them can be read here.`;
  const joined =
    details === 0
      ? ''
      : `, the ${count(details)} under Investment details as part of the positions they describe`;
  return `It holds ${rowsText(held)}. ${count(read)} can be read here${joined}.`;
}

const sheetsWords = (sheets: Handover['notRead']): string =>
  `These sheets, which lack what this portal needs or have no place in it yet: ${joinList(
    sheets.map(({ sheet, rows }) => `${sheet} (${rowsText(rows)})`),
  )}.`;

function Rows({ earlier, given }: { earlier: EarlierBook; given: Handover }): ReactNode {
  const desk = useDesk();
  const name = earlierFileName(earlier);
  const waits = useHeldFiles().some((file) => file.name === name && file.status !== 'taken');
  const taken = useQuery(takenInQuery).data?.items.find(({ fileName }) => fileName === name);
  const stays = [
    ...given.heldBack,
    ...(given.notRead.length === 0 ? [] : [sheetsWords(given.notRead)]),
  ];
  const read = (): void => {
    const bytes = earlierWorkbook(given);
    // The bytes are handed over as they are; the cast is for the typed-array generics alone.
    holdFiles([new File([bytes as BlobPart], name, { type: WORKBOOK_MEDIA_TYPE })]);
  };
  return (
    <Card testId="earlier-portal">
      <SectionHeader>{TITLE}</SectionHeader>
      <p className="pb-meta">{copyWords(earlier)}</p>
      <p>
        {rowsWords(given)}
        {given.read === 0
          ? ''
          : ' They come as a file that you check before anything is added.'}{' '}
        Nothing is deleted there.
      </p>
      <div role="status">
        {waits ? (
          <p>They wait as {name} under Files to add.</p>
        ) : taken === undefined ? null : (
          <p>
            Version {earlier.version} was taken in here on {dayOf(taken.receivedAt)}.{' '}
            <Link to="/data/files/$id" params={{ id: taken.id }}>
              See what became of it
            </Link>
          </p>
        )}
      </div>
      <div className="pb-actions">
        {waits || given.read === 0 ? null : (
          <Button appearance={taken === undefined ? 'secondary' : 'subtle'} onClick={read}>
            {taken === undefined ? 'Read these rows' : 'Read them again'}
          </Button>
        )}
        <a href={desk.server.earlierUrl} target="_blank" rel="noopener">
          Open the earlier portal
        </a>
      </div>
      {stays.length === 0 ? null : (
        <>
          <p className="pb-earlier-stays">
            {given.held === given.read
              ? 'What stays there:'
              : `What stays there, ${rowsText(given.held - given.read)} in all:`}
          </p>
          <ul className="pb-item-list" aria-label="What stays in the earlier portal">
            {stays.map((words) => (
              <li key={words}>{words}</li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/**
 * On Add files, for a team that kept its rows in the portal before this one (decision 0041, D25):
 * they become a file in this tab, which is read, settled and approved like any other. Nothing is
 * written there, and with nothing saved there this says nothing.
 */
export function EarlierPortal({ roles }: { roles: readonly string[] }): ReactNode {
  const mayAdd = canUse(roles, 'take');
  const earlier = useStore(['earlier'], (server) => server.earlier(), mayAdd);
  const given = useMemo(
    () => (earlier.data === undefined ? null : handover(earlier.data)),
    [earlier.data],
  );
  if (!mayAdd) return null;
  if (earlier.isLoadingError)
    return (
      <Card testId="earlier-portal">
        <SectionHeader>{TITLE}</SectionHeader>
        <CouldNotLoad query={earlier} subject={TITLE} inline />
      </Card>
    );
  if (earlier.data === undefined || given === null || given.held === 0) return null;
  return <Rows earlier={earlier.data} given={given} />;
}
