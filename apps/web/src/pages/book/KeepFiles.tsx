import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import type { DocumentDetail } from '@pb/contracts';
import { hasPeriod } from '@pb/validation';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, Notice, SectionHeader } from '../../components/ui.js';
import { formatDate, MISSING, plural } from '../../lib/format.js';
import { addedLine, docTypeLabel, subjectOf } from '../documents/documents.js';
import { count, isPaper } from './book.js';
import { letGo, sayForAll, treatAsDocument, useReading } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { HomeField } from './HomeField.js';
import {
  factsOf,
  isOpenToAll,
  isUntold,
  keptAs,
  offerOf,
  saidOfAll,
  useKeepFiles,
  waitsToBeKept,
} from './keep-as.js';
import {
  AboutField,
  ITS_PERIOD,
  PeriodField,
  TypeChoice,
  TypeField,
  WHAT_IT_IS,
  WHAT_IT_IS_ABOUT,
} from './KeepFields.js';
import { isPictures, wayToFigures } from './pointing.js';
import './book.css';

/*
 * The files no figure was found in, to be kept as documents (decision 0041, D24): one table for
 * all of them on Add files, and the same three fields on the page of one file.
 */

const WHY_NOT_YET = 'Choose what it is first.';

/** The document a file is, or was before it was added again. */
function DocumentLink({ id, title }: { id: string; title: string }): ReactNode {
  return (
    <Link to="/documents/$id" params={{ id }}>
      {title}
    </Link>
  );
}

/** What a document says of itself, where its file was among those to keep. */
function KeptCells({ document }: { document: DocumentDetail | null }): ReactNode {
  return (
    <>
      <td data-label={WHAT_IT_IS}>{docTypeLabel(document?.docType ?? null)}</td>
      <td data-label={WHAT_IT_IS_ABOUT}>
        {document === null ? MISSING : subjectOf(document).text}
      </td>
      <td data-label={ITS_PERIOD}>{formatDate(document?.periodEnd ?? null)}</td>
    </>
  );
}

function KeepRow({
  file,
  onKeep,
  onGone,
}: {
  file: HeldFile;
  onKeep: (files: readonly HeldFile[]) => void;
  onGone: () => void;
}): ReactNode {
  const navigate = useNavigate();
  // Read again when a record is added meanwhile: the file may name it.
  const sheets = useReading(file).reading?.sheets ?? [];
  const way = wayToFigures(sheets);
  const as = keptAs(file);
  const before = offerOf(file)?.document ?? null;
  const isReady = factsOf(as) !== null;
  const { kept } = file;
  const keptAt = kept?.document?.id ?? null;
  // "Kept" says it all, but of a file that was there before.
  const isNews = kept !== null && (kept.alreadyHere || kept.document === null);
  return (
    <tr>
      <th scope="row" className="pb-keep-file">
        <span className="pb-book-file-name">{file.name}</span>
        {file.notKept === null ? null : <span className="pb-keep-refusal">{file.notKept}</span>}
        {isNews ? <span className="pb-meta">{addedLine(kept)}</span> : null}
        {before === null ? null : (
          <span className="pb-meta">
            It is kept already, as <DocumentLink {...before} />.
          </span>
        )}
        {file.status === 'kept' || file.isKeeping ? null : isPaper({ fileName: file.name }) ? (
          <>
            {sheets.some(isPictures) ? (
              <span className="pb-meta">It is a scan: no word on it can be read.</span>
            ) : null}
            <button
              type="button"
              className="pb-btn-quiet"
              aria-label={`${way}, ${file.name}`}
              onClick={() => void navigate({ to: '/data/add/$key', params: { key: file.key } })}
            >
              {way}
            </button>
          </>
        ) : file.asDocument ? (
          <button
            type="button"
            className="pb-btn-quiet"
            aria-label={`Put it back among the files to add, ${file.name}`}
            onClick={() => treatAsDocument(file.key, false)}
          >
            Put it back among the files to add
          </button>
        ) : null}
      </th>
      {kept !== null ? (
        <KeptCells document={kept.document} />
      ) : before !== null ? (
        <td colSpan={3} className="pb-keep-nothing" />
      ) : (
        <>
          <td data-label={WHAT_IT_IS}>
            <TypeField file={file} as={as} />
          </td>
          <td data-label={WHAT_IT_IS_ABOUT}>
            <AboutField file={file} as={as} />
          </td>
          <td data-label={ITS_PERIOD}>
            {hasPeriod(as.docType) ? (
              <PeriodField file={file} as={as} />
            ) : as.docType === null ? null : (
              <span className="pb-meta">Not needed</span>
            )}
          </td>
        </>
      )}
      <td className="pb-keep-do">
        <span aria-live="polite" aria-atomic="true">
          <span className="pb-visually-hidden">{file.name}: </span>
          {file.isKeeping ? (
            <Badge tone="neutral">Keeping</Badge>
          ) : kept !== null ? (
            <Badge tone={kept.alreadyHere ? 'neutral' : 'good'}>
              {kept.alreadyHere ? 'Kept already' : 'Kept'}
            </Badge>
          ) : before !== null ? (
            <Badge tone="neutral">Kept already</Badge>
          ) : file.notKept !== null ? (
            <Badge tone="bad">Not kept</Badge>
          ) : (
            <span className="pb-visually-hidden">No figures</span>
          )}
        </span>
        {keptAt === null ? null : <DocumentLink id={keptAt} title="Open it" />}
        {waitsToBeKept(file) ? (
          <Button
            size="small"
            appearance="outline"
            aria-label={`Keep, ${file.name}`}
            disabledFocusable={!isReady}
            {...(isReady ? {} : { title: WHY_NOT_YET })}
            onClick={() => onKeep([file])}
          >
            Keep
          </Button>
        ) : null}
        <Button
          size="small"
          appearance="subtle"
          aria-label={`Remove, ${file.name}`}
          disabledFocusable={file.isKeeping}
          onClick={() => {
            letGo(file.key);
            onGone();
          }}
        >
          Remove
        </Button>
      </td>
    </tr>
  );
}

/** What is the same of every file that waits, said once. What is said in a line of its own stands. */
function ForAll({ files }: { files: readonly HeldFile[] }): ReactNode {
  const keys = files.map(({ key }) => key);
  const untold = files.filter(isUntold);
  const said = saidOfAll(files);
  return (
    <div className="pb-keep-all">
      <HomeField
        label="All of them are about"
        hint="Fills every line you have not filled yourself."
        value={said.home}
        onChange={(home) => sayForAll(keys, { home })}
      />
      {untold.length === 0 ? null : (
        <TypeChoice
          label={
            untold.length === files.length
              ? 'All of them are'
              : `The ${count(untold.length)} without a type ${untold.length === 1 ? 'is' : 'are'}`
          }
          value={said.docType}
          onChange={(docType) => sayForAll(keys, { docType })}
        />
      )}
    </div>
  );
}

/** What stands beside the button that keeps them: what is still open, or where they will be found. */
function noteOf(waiting: readonly HeldFile[], ready: readonly HeldFile[]): string {
  const open = waiting.length - ready.length;
  if (ready.length === 0) return 'Choose what each one is first.';
  if (open > 0)
    return `${count(open)} ${open === 1 ? 'has' : 'have'} no type yet, and ${open === 1 ? 'waits' : 'wait'} here.`;
  const byName = ready.filter((file) => keptAs(file).toldBy === 'name').length;
  const alone = ready.filter((file) => isOpenToAll(keptAs(file))).length;
  const said = [
    byName === 0
      ? null
      : `${count(byName)} ${byName === 1 ? 'type was' : 'types were'} told from the name alone: check ${byName === 1 ? 'it' : 'those'} first.`,
    alone === 0
      ? null
      : `${count(alone)} ${alone === 1 ? 'is' : 'are'} about nothing on record: everyone who signs in can open ${alone === 1 ? 'it' : 'them'}.`,
  ].filter((words) => words !== null);
  return said.length === 0
    ? 'Each is then found under Documents, and with what it is about.'
    : said.join(' ');
}

/** Keeps every file that is ready, and says how far that is. */
function KeepAll({
  files,
  lead,
  onKeep,
}: {
  files: readonly HeldFile[];
  lead: boolean;
  onKeep: (files: readonly HeldFile[]) => void;
}): ReactNode {
  const noteId = useId();
  const after = useRef<HTMLParagraphElement>(null);
  /** The button was pressed here and is gone once all are kept: what stands in its place takes the focus. */
  const pressed = useRef(false);
  const waiting = files.filter(waitsToBeKept);
  const ready = waiting.filter((file) => factsOf(keptAs(file)) !== null);
  const underway = files.filter(({ isKeeping }) => isKeeping).length;
  const kept = files.filter(({ status }) => status === 'kept').length;
  const isDone = waiting.length + underway === 0 && kept > 0;
  useEffect(() => {
    if (!isDone || !pressed.current) return;
    pressed.current = false;
    after.current?.focus();
  }, [isDone]);
  if (isDone)
    return (
      <p ref={after} tabIndex={-1} className="pb-keep-done" role="status">
        {kept === 1 ? 'It is kept.' : `All ${count(kept)} are kept.`}{' '}
        <Link to="/documents">See the documents</Link>
      </p>
    );
  // One file has its own button in its line.
  if (waiting.length + underway < 2) return null;
  return (
    <div className="pb-keep-foot">
      <Button
        appearance={lead ? 'primary' : 'secondary'}
        aria-describedby={noteId}
        disabledFocusable={underway > 0 || ready.length === 0}
        onClick={() => {
          pressed.current = true;
          onKeep(ready);
        }}
      >
        {underway > 0
          ? `Keeping them, ${count(underway)} to go`
          : ready.length === 0 || ready.length === waiting.length
            ? `Keep all ${count(waiting.length)}`
            : `Keep the ${count(ready.length)} that ${ready.length === 1 ? 'is' : 'are'} ready`}
      </Button>
      <span id={noteId} className="pb-meta">
        {underway > 0 ? 'You can go on with something else meanwhile.' : noteOf(waiting, ready)}
      </span>
    </div>
  );
}

/** The files without figures, each with what it is kept as. */
export function FilesToKeep({
  files,
  lead,
  onGone,
}: {
  files: readonly HeldFile[];
  /** Nothing before it has to be done, so keeping them is what the page leads with. */
  lead: boolean;
  onGone: () => void;
}): ReactNode {
  const keep = useKeepFiles();
  const waiting = files.filter(waitsToBeKept);
  const one = files.length === 1;
  return (
    <Card testId="files-to-keep">
      <SectionHeader aside={plural(files.length, 'file')}>Files without figures</SectionHeader>
      {waiting.length === 0 ? null : (
        <p>
          No figures were found in {one ? 'it' : 'them'}. Keep {one ? 'it' : 'each'} as a document?
        </p>
      )}
      {waiting.length > 1 ? <ForAll files={waiting} /> : null}
      <TableWrap label="Files without figures" file={{ none: 'a form' }}>
        <table className="pb-table pb-keep" aria-label="Files without figures">
          <thead>
            <tr>
              <th>File</th>
              <th>{WHAT_IT_IS}</th>
              <th>{WHAT_IT_IS_ABOUT}</th>
              <th>{ITS_PERIOD}</th>
              <th>
                <span className="pb-visually-hidden">What became of it</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <KeepRow key={file.key} file={file} onKeep={keep.mutate} onGone={onGone} />
            ))}
          </tbody>
        </table>
      </TableWrap>
      <KeepAll files={files} lead={lead} onKeep={keep.mutate} />
    </Card>
  );
}

/** The same offer on the page of one file, beside what was read in it. */
export function KeepCard({ file }: { file: HeldFile }): ReactNode {
  const keep = useKeepFiles();
  const offer = offerOf(file);
  if (offer === null) return null;
  const as = keptAs(file);
  const isReady = factsOf(as) !== null;
  const { document: before } = offer;
  return (
    <Card testId="keep-as-document">
      <SectionHeader>Keep it as a document</SectionHeader>
      {before !== null ? (
        <p>
          It is kept already, as <DocumentLink {...before} />.
        </p>
      ) : (
        <>
          <p className="pb-meta">
            {file.reading?.rows.length === 0
              ? 'Its figures are not taken from it.'
              : 'Its figures are on record already.'}{' '}
            It is then found under Documents, and with what it is about.
          </p>
          <div className="pb-keep-form">
            <TypeField file={file} as={as} labelled />
            <AboutField file={file} as={as} labelled />
            <PeriodField file={file} as={as} labelled />
          </div>
          {file.notKept === null ? null : <Notice tone="bad">{file.notKept}</Notice>}
          <p className="pb-actions">
            <Button
              appearance="primary"
              disabledFocusable={!isReady || file.isKeeping}
              {...(isReady ? {} : { title: WHY_NOT_YET })}
              onClick={() => keep.mutate([file])}
            >
              {file.isKeeping ? 'Keeping it' : 'Keep as a document'}
            </Button>
          </p>
        </>
      )}
    </Card>
  );
}
