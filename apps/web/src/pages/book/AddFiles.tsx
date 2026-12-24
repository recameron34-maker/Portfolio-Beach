import { lazy, Suspense, useCallback, useRef } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { previewMode, privateMode } from '../../app/env.js';
import { LIST_LIMIT, meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyLine,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import type { Tone } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { LARGEST_FILE_BYTES, sizeWords } from '../../lib/file-size.js';
import { MISSING } from '../../lib/format.js';
import { useNarrowScreen } from '../../lib/media.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { dayOf } from '../intake/intake.js';
import { takenInFiles, takenInQuery } from './api.js';
import type { TakenInFile } from './api.js';
import {
  addable,
  canUse,
  count,
  leftWords,
  notInBook,
  readingSentence,
  readyRows,
  whyNoRows,
} from './book.js';
import { CouldNotLoad, MayBeBehind, UntilKnown } from './CouldNotLoad.js';
import { ENTRY_DOWNLOADS, EntryDownloads } from './EntryDownloads.js';
import { useFileDrop } from './file-drop.js';
import {
  holdFiles,
  letGo,
  TAKING_WORDS,
  treatAsDocument,
  useHeldFiles,
  useReading,
} from './held-files.js';
import type { HeldFile, ReadingNow } from './held-files.js';
import { isToKeep, offerOf, waitsToBeKept } from './keep-as.js';
import { FilesToKeep } from './KeepFiles.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { thingsToSettle } from './settle.js';
import { whatStayed } from './take-back.js';
import { TakeBacksWaiting } from './TakeBacksWaiting.js';
import './book.css';

/** The rows of the portal before this one (decision 0041); no other build has them. */
const EarlierPortal = privateMode
  ? lazy(async () => ({ default: (await import('../../private/EarlierPortal.js')).EarlierPortal }))
  : null;

/** What the file window offers. The older Office files are among them so that they are told what to do. */
const ACCEPT = '.xlsx,.xlsm,.xls,.xlsb,.csv,.tsv,.txt,.pdf,.docx,.pptx,.doc,.ppt';

/** Where files are dropped or chosen, several at once. */
function DropZone({
  first,
  chooseRef,
}: {
  /** No file is on the page yet, so choosing one is what the page leads with. */
  first: boolean;
  /** Hands over the button, which takes the focus when a file is removed. */
  chooseRef: (el: HTMLButtonElement | null) => void;
}): ReactNode {
  const over = useFileDrop(holdFiles);
  // There is nothing to drop on a phone.
  const title = useNarrowScreen() ? 'Your files' : 'Drop your files here';
  const input = useRef<HTMLInputElement>(null);
  const choose = (event: ChangeEvent<HTMLInputElement>): void => {
    holdFiles([...(event.target.files ?? [])]);
    // Cleared, so that a file removed from the page can be chosen again.
    event.target.value = '';
  };
  return (
    <div className="pb-book-drop" data-over={over ? '' : undefined}>
      <p className="pb-book-drop-title">{over ? 'Let go to add them' : title}</p>
      <p className="pb-meta">
        Excel, CSV, PDF, Word and PowerPoint, up to {sizeWords(LARGEST_FILE_BYTES)} each. Add them
        as they are: the tables are found and the columns read for you. From a PDF, the figures of a
        capital account statement, a capital call or distribution notice or a quarterly report are
        read. A memo, a letter or an agreement can be kept as a document.
      </p>
      <div className="pb-actions">
        <Button
          ref={chooseRef}
          appearance={first ? 'primary' : 'secondary'}
          onClick={() => input.current?.click()}
        >
          {first ? 'Choose files' : 'Choose more files'}
        </Button>
        <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={choose} />
      </div>
    </div>
  );
}

interface Line {
  tone: Tone;
  state: string;
  words: string;
  /** The label of the button that opens it, when there is something to look at. */
  open: string | null;
  /** The file taken in with the same content. */
  fileId: string | null;
  canRetry: boolean;
}

const READING_WORDS = 'Reading it and comparing it with what is on record.';

/** The file taken in with the same content, from here or before. */
const fileIdOf = ({ taken, reading }: HeldFile): string | null =>
  taken?.fileId ?? reading?.fileId ?? null;

/** What a file is and what it needs, from where its reading stands. */
function lineOf(
  file: HeldFile,
  { reading, problem, isAgain }: ReadingNow,
  listed: TakenInFile | undefined,
  roles: readonly string[],
): Line {
  const fileId = fileIdOf(file);
  const line = (tone: Tone, state: string, words: string, more: Partial<Line> = {}): Line => ({
    tone,
    state,
    words,
    open: null,
    fileId,
    canRetry: false,
    ...more,
  });
  switch (file.status) {
    case 'opening':
      return line('neutral', 'Reading', READING_WORDS);
    case 'same':
      return line('neutral', 'Already here', file.problem ?? '');
    case 'refused':
      return line('bad', 'Cannot be read', file.problem ?? '');
    case 'taken': {
      if (file.taken === null) break;
      // As the list of files has it: someone else may have added its rows since it was taken in.
      const now = listed ?? file.taken;
      const { tone, words } = leftWords(now.counts, listed?.outcome);
      if (listed?.outcome === 'taken_back' || listed?.outcome === 'partly_taken_back')
        return line(tone, words, whatStayed(listed.outcome === 'partly_taken_back'));
      const then = notInBook(file.taken) === null ? `${file.taken.words}.` : '';
      return line(tone, words, notInBook(now) ?? then);
    }
    case 'kept':
      return line('good', 'Kept', 'It is kept as a document.');
    case 'held':
      break;
  }
  if (file.taking !== null)
    return line('neutral', file.taking === 'add' ? 'Adding' : 'Sending', TAKING_WORDS[file.taking]);
  const look = canUse(roles, 'take') ? 'Check and add' : 'See what was read';
  if (file.notTaken !== null) return line('bad', 'Not added', file.notTaken, { open: look });
  if (problem !== null && !isAgain) {
    const again = problem.help === 'again';
    const state = !again ? 'Cannot be read' : reading === null ? 'Not read yet' : 'Not read again';
    return line(again ? 'watch' : 'bad', state, problem.words, {
      canRetry: again,
      open: reading === null ? null : 'See what was read',
    });
  }
  if (reading === null) return line('neutral', 'Reading', READING_WORDS);
  const waits = listed === undefined ? null : notInBook(listed);
  const words = `${readingSentence(reading)}${waits === null ? '' : ` ${waits}`}`;
  const things = thingsToSettle(reading, file.choices);
  if (reading.rows.length === 0 && things === 0)
    return whyNoRows(reading)?.code === 'rows_not_shown'
      ? line('neutral', 'Not yours to see', words, { open: 'See how it was read' })
      : line('bad', 'No rows read', words, { open: 'See how it was read' });
  const ready = readyRows(addable(reading.rows, roles));
  const open = things + ready === 0 ? 'See the rows' : look;
  if (things > 0)
    return line('watch', things === 1 ? '1 thing to settle' : `${things} things to settle`, words, {
      open,
    });
  if (fileId !== null) return line('neutral', 'Already taken in', words, { open });
  if (ready === 0) return line('neutral', 'On record already', words, { open });
  return line('good', 'Ready', words, { open });
}

/** A button on a file's line, named with the file for whoever does not see the line. */
function LineButton({
  words,
  file,
  ...button
}: {
  words: string;
  file: HeldFile;
  appearance?: 'primary' | 'outline' | 'subtle';
  disabledFocusable?: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <Button size="small" appearance="outline" aria-label={`${words}, ${file.name}`} {...button}>
      {words}
    </Button>
  );
}

function FileLine({
  file,
  listed,
  roles,
  lead,
  onGone,
}: {
  file: HeldFile;
  /** The same content on the list of files taken in, once that has it. */
  listed: TakenInFile | undefined;
  roles: readonly string[];
  /** The one file the page leads with: its button is the page's own. */
  lead: boolean;
  onGone: () => void;
}): ReactNode {
  const navigate = useNavigate();
  const now = useReading(file);
  const line = lineOf(file, now, listed, roles);
  const open = (): void => void navigate({ to: '/data/add/$key', params: { key: file.key } });
  return (
    <li className="pb-book-file">
      <div className="pb-book-file-what">
        <span className="pb-book-file-name">{file.name}</span>
        <span className="pb-meta">
          {line.words}{' '}
          {line.fileId === null || !canUse(roles, 'open') ? null : (
            <Link to="/data/files/$id" params={{ id: line.fileId }}>
              See what became of it
            </Link>
          )}
        </span>
      </div>
      {/* Said as each reading lands, with the file it is about. */}
      <span className="pb-book-file-state" aria-live="polite" aria-atomic="true">
        <span className="pb-visually-hidden">{file.name}: </span>
        <Badge tone={line.tone}>{line.state}</Badge>
      </span>
      <span className="pb-actions">
        {/* What reads the file again is the button that then opens it: another would not have the
            focus. Buttons and no links: the file is held here, and a new tab would not have it. */}
        {line.canRetry || now.isAgain ? (
          <LineButton
            words="Read again"
            file={file}
            disabledFocusable={now.isAgain}
            onClick={now.again}
          />
        ) : line.open === null ? null : (
          <LineButton
            words={line.open}
            file={file}
            appearance={lead ? 'primary' : 'outline'}
            onClick={open}
          />
        )}
        {line.canRetry && line.open !== null ? (
          <LineButton words={line.open} file={file} onClick={open} />
        ) : null}
        {/* A workbook without rows: what its sheets hold can still be said, or it is kept as it is. */}
        {offerOf(file) === null ? null : (
          <LineButton
            words="Keep as a document"
            file={file}
            onClick={() => treatAsDocument(file.key, true)}
          />
        )}
        <LineButton
          words="Remove"
          file={file}
          appearance="subtle"
          disabledFocusable={file.taking !== null}
          onClick={() => {
            letGo(file.key);
            onGone();
          }}
        />
      </span>
    </li>
  );
}

/** Whether a file has something to settle or to add: the first that does is what the page leads with. */
function hasWork(
  { status, taking, reading, choices }: HeldFile,
  roles: readonly string[],
): boolean {
  if (status !== 'held' || taking !== null || reading === null) return false;
  return readyRows(addable(reading.rows, roles)) + thingsToSettle(reading, choices) > 0;
}

/** The files added on this page, each with what it is and what it needs. */
function FilesToAdd({
  files,
  roles,
  lead,
  onGone,
}: {
  files: readonly HeldFile[];
  roles: readonly string[];
  /** The one file the page leads with. */
  lead: string | undefined;
  onGone: () => void;
}): ReactNode {
  const listed = useQuery({ ...takenInQuery, enabled: canUse(roles, 'list') }).data?.items;
  return (
    <Card testId="files-to-add">
      <SectionHeader>Files to add</SectionHeader>
      <ul className="pb-item-list" aria-label="Files to add">
        {files.map((file) => (
          <FileLine
            key={file.key}
            file={file}
            listed={listed?.find(({ id }) => id === fileIdOf(file))}
            roles={roles}
            lead={file.key === lead}
            onGone={onGone}
          />
        ))}
      </ul>
    </Card>
  );
}

/** Whether closing the tab would lose a file. */
const isHeldHere = (file: HeldFile): boolean =>
  file.status === 'opening' ||
  (file.status === 'held' && (!isToKeep(file) || file.isKeeping || waitsToBeKept(file)));

/** The files taken in before, newest first, with who took them in and when. */
function TakenInBefore({ roles }: { roles: readonly string[] }): ReactNode {
  const files = useQuery(takenInQuery);
  const items = files.data?.items ?? [];
  const mayOpen = canUse(roles, 'open');
  return (
    <Card testId="taken-in">
      <SectionHeader>Taken in before</SectionHeader>
      {files.isRefetchError ? (
        <MayBeBehind onAgain={() => void files.refetch()}>
          The portal did not answer when this list was looked at again. What was taken in last may
          be missing from it.
        </MayBeBehind>
      ) : null}
      {files.isPending ? (
        <RowsSkeleton rows={3} label="Loading the files taken in" />
      ) : files.isLoadingError ? (
        <CouldNotLoad query={files} subject="The files taken in" inline />
      ) : items.length === 0 ? (
        <EmptyLine title="No file has been taken in yet" />
      ) : (
        <TableWrap
          label="Taken in before"
          file={tableFile(
            'files_taken_in',
            [
              ['File', 'text', (file) => file.fileName],
              ['State', 'text', (file) => leftWords(file.counts, file.outcome).words],
              ['Taken in', 'moment', (file) => file.receivedAt],
              ['By', 'text', (file) => file.receivedBy],
              ['Rows', 'count', (file) => file.rowCount],
            ],
            () => everyRow(files.data === undefined ? [] : [files.data], takenInFiles),
          )}
        >
          <table className="pb-table" aria-label="Taken in before">
            <thead>
              <tr>
                <th>File</th>
                <th>State</th>
                <th>Taken in</th>
                <th>By</th>
                <th className="num">Rows</th>
              </tr>
            </thead>
            <tbody>
              {items.map((file) => {
                const left = leftWords(file.counts, file.outcome);
                return (
                  <tr key={file.id}>
                    <td className="pb-book-taken-name">
                      {mayOpen ? (
                        <Link to="/data/files/$id" params={{ id: file.id }}>
                          {file.fileName}
                        </Link>
                      ) : (
                        file.fileName
                      )}
                    </td>
                    <td>
                      <Badge tone={left.tone}>{left.words}</Badge>
                    </td>
                    <td className="pb-nowrap">{dayOf(file.receivedAt)}</td>
                    <td>{file.receivedBy ?? MISSING}</td>
                    <td className="num">{count(file.rowCount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {typeof files.data?.nextCursor === 'string' ? (
        <p className="pb-note">The newest {LIST_LIMIT} are shown.</p>
      ) : null}
    </Card>
  );
}

/** For what nobody keeps in a file. It steps aside once a file is on the page. */
function NotInAFile(): ReactNode {
  const log = useActionLog();
  return (
    <Card testId="not-in-a-file">
      <SectionHeader>Not kept in a file?</SectionHeader>
      <p className="pb-note">{ENTRY_DOWNLOADS}</p>
      <div className="pb-actions">
        <EntryDownloads onSaid={log.record} />
      </div>
      <ActionStatus latest={log.latest} testId="entry-status" />
    </Card>
  );
}

function AddFiles(): ReactNode {
  const me = useQuery(meQuery);
  const files = useHeldFiles();
  const choose = useRef<HTMLButtonElement | null>(null);
  const captureChoose = useCallback((el: HTMLButtonElement | null): void => {
    choose.current = el;
  }, []);
  if (me.data === undefined) return <UntilKnown me={me} rows={4} />;
  const { roles } = me.data;
  const mayRead = canUse(roles, 'read');
  const toKeep = files.filter(isToKeep);
  const toAdd = files.filter((file) => !isToKeep(file));
  const lead = toAdd.find((file) => hasWork(file, roles))?.key;
  const onGone = (): void => choose.current?.focus();
  return (
    <>
      <PageHeader
        title="Add files"
        meta="Each file is read and compared with what is on record. Nothing is added until you say so."
      />
      {mayRead ? (
        <DropZone first={files.length === 0} chooseRef={captureChoose} />
      ) : (
        <EmptyLine
          title="Files are added by operations"
          detail="The deal team can read a file here and compare it with what is on record."
        />
      )}
      {mayRead && toAdd.length > 0 ? (
        <FilesToAdd files={toAdd} roles={roles} lead={lead} onGone={onGone} />
      ) : null}
      {mayRead && toKeep.length > 0 ? (
        <FilesToKeep files={toKeep} lead={lead === undefined} onGone={onGone} />
      ) : null}
      {mayRead && files.some(isHeldHere) ? (
        <p className="pb-note pb-book-waits">
          A file waits here until you add, keep or remove it. Closing this tab lets it go.
        </p>
      ) : null}
      {EarlierPortal === null ? null : (
        <Suspense fallback={null}>
          <EarlierPortal roles={roles} />
        </Suspense>
      )}
      <TakeBacksWaiting />
      {canUse(roles, 'list') ? <TakenInBefore roles={roles} /> : null}
      {mayRead && files.length === 0 ? <NotInAFile /> : null}
    </>
  );
}

/**
 * Add files (decision 0041, D7): one place for the workbooks, text files and documents a team
 * already keeps. Every file is a line that says what it is and what it needs; its own page shows
 * how it was read, and only from there is anything added. One without figures is kept as a
 * document from a table of its own (D24).
 */
export function AddFilesPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="Add files" /> : <AddFiles />;
}
