import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { DocumentDetail } from '@pb/contracts';
import { givesFigures } from '@pb/validation';
import { privateMode } from '../../app/env.js';
import { Card, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { bookFileQuery } from '../book/api.js';
import { canUse, fileSentence, isPaper } from '../book/book.js';
import { FILE_VIEWS } from '../book/row-views.js';
import { RowsSection } from '../book/Rows.js';
import { dayOf, isPdf } from './documents.js';

/*
 * What was read from a document (decision 0041, D24, SEC-9.4): the rows its content gave when it
 * was taken in, each with its figures, the page they stand on and what became of it. What is done
 * with a row is done on the page of the file, which this one leads to.
 */

const TITLE = 'What was read from it';

type TakenIn = NonNullable<DocumentDetail['takenInAs']>[number];

const fileLink = ({ fileId }: TakenIn, words: string): ReactNode => (
  <Link to="/data/files/$id" params={{ id: fileId }}>
    {words}
  </Link>
);

/** The other times the same content was taken in: read another way, it is a file of its own. */
function Before({ files }: { files: readonly TakenIn[] }): ReactNode {
  if (files.length === 0) return null;
  return (
    <>
      {' '}
      It was taken in before as well:{' '}
      {files.map((file, at) => (
        <Fragment key={file.fileId}>
          {at === 0 ? '' : ', '}
          {fileLink(file, dayOf(file.receivedAt))}
        </Fragment>
      ))}
      .
    </>
  );
}

/** The rows of the paper as it was taken in last. */
function RowsOfPaper({
  file: taken,
  before,
}: {
  file: TakenIn;
  before: readonly TakenIn[];
}): ReactNode {
  const file = useQuery(bookFileQuery(taken.fileId));
  const [view, setView] = useState('all');
  if (file.data === undefined)
    return (
      <Card testId="rows">
        <SectionHeader>{TITLE}</SectionHeader>
        {file.isPending ? (
          <RowsSkeleton rows={4} label="Loading what was read from it" />
        ) : (
          <UnavailableState
            inline
            error={file.error}
            subject="What was read from it"
            testId="read-unavailable"
          />
        )}
      </Card>
    );
  const { rows, sheets } = file.data;
  return (
    <RowsSection
      title={TITLE}
      titleOfOne={TITLE}
      about={
        <p className="pb-meta">
          {fileSentence(file.data)} {fileLink(taken, 'Open the file as it was taken in')}.
          <Before files={before} />
        </p>
      }
      rows={rows}
      sheets={sheets}
      paper={isPaper(file.data)}
      by="standing"
      views={FILE_VIEWS}
      view={view}
      onView={setView}
      empty={{}}
    />
  );
}

export function ReadFromIt({
  doc,
  roles,
}: {
  doc: DocumentDetail;
  roles: readonly string[];
}): ReactNode {
  const [last, ...before] = doc.takenInAs ?? [];
  if (last !== undefined && isPdf(doc)) return <RowsOfPaper file={last} before={before} />;
  // A paper of figures that nobody has taken in is said to whoever can.
  const waits = privateMode && givesFigures(doc.docType) && canUse(roles, 'take');
  if (last === undefined && (doc.takenInAs === undefined || !waits)) return null;
  return (
    <Card testId="read-from-it">
      <SectionHeader>{TITLE}</SectionHeader>
      <p className="pb-meta">
        {last === undefined ? (
          <>
            Nothing read from it is shown here yet. Its figures are read when the file is added on{' '}
            <Link to="/data/add">Add files</Link>.
          </>
        ) : (
          // A workbook can hold thousands of rows: they stand on the page of the file.
          <>
            It was taken in {dayOf(last.receivedAt)}. {fileLink(last, 'Open its rows')}.
            <Before files={before} />
          </>
        )}
      </p>
    </Card>
  );
}
