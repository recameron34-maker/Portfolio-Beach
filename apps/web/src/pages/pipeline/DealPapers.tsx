import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Textarea } from '@fluentui/react-components';
import { dealPaperKind } from '@pb/contracts';
import type {
  DealDossier,
  DealPapers,
  OpportunityDetail,
  DealPaperKind,
  PaperPart,
  PaperVersion,
} from '@pb/contracts';
import { isLiveStage } from '@pb/workflows';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, SectionHeader, Subhead } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, formatDateTime, joinList, lowerFirst, plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { ActionLog } from '../../lib/workflow.js';
import { DownloadButton } from '../book/DownloadButton.js';
import { hashShort } from '../documents/documents.js';
import { closedTo, dealCommand, paperDraft, sentPaper, useSay } from './deal-api.js';
import { PAPERS_SENT } from './deal-files.js';
import { isWritten, PAPER, paperWords } from './deal-words.js';

const PART_PATH = '/opportunities/{id}/paper-parts/{part}';
const PAPER_PATH = '/opportunities/{id}/papers';
const MAX_WORDS = 20_000;

/**
 * One part a person writes. What is typed is kept while the page reads the deal again; if somebody
 * else wrote the part meanwhile, the one typing sees both and says which stands.
 */
function PartEditor({
  id,
  part,
  log,
  onDone,
}: {
  id: string;
  part: PaperPart;
  log: ActionLog;
  onDone: () => void;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [words, setWords] = useState(part.words ?? '');
  // The version the person had before them when they began.
  const [begun, setBegun] = useState(part.rowVersion);
  const isOvertaken = part.rowVersion !== begun && !isBusy;
  const helpId = `paper-part-${part.part}-help`;
  return (
    <form
      noValidate
      data-testid={`paper-part-form-${part.part}`}
      aria-label={part.title}
      onSubmit={(e) => {
        e.preventDefault();
        if (isBusy || isOvertaken) return;
        say(
          dealCommand.writePart(id, part.part, { words: words.trim(), basedOn: begun }),
          `Saved: ${part.title}`,
          `Save ${part.title}`,
          onDone,
        );
      }}
    >
      <p className="pb-note" id={helpId}>
        {part.help}
      </p>
      <Textarea
        className="pb-pipe-paper-words"
        aria-label={part.title}
        aria-describedby={helpId}
        resize="vertical"
        rows={8}
        maxLength={MAX_WORDS}
        value={words}
        onChange={(_e, d) => setWords(d.value)}
      />
      {isOvertaken ? (
        <div
          role="status"
          className="pb-notice pb-notice-watch"
          data-testid={`paper-part-overtaken-${part.part}`}
        >
          <p>
            {part.writtenBy?.name ?? 'Somebody'} wrote this part while you were typing. It says now:
          </p>
          <p className="pb-pipe-paper-text">{part.words ?? 'Nothing'}</p>
          <span className="pb-command-buttons">
            <Button
              size="small"
              onClick={() => {
                setWords(part.words ?? '');
                setBegun(part.rowVersion);
              }}
            >
              Take what is there
            </Button>
            <Button size="small" appearance="subtle" onClick={() => setBegun(part.rowVersion)}>
              Keep mine in its place
            </Button>
          </span>
        </div>
      ) : null}
      <div className="pb-actions pb-pipe-gap">
        <Button type="submit" appearance="secondary" disabled={isBusy || isOvertaken}>
          Save
        </Button>
        <Button appearance="subtle" onClick={onDone}>
          Close without saving
        </Button>
      </div>
    </form>
  );
}

function PartRow({
  id,
  part,
  closed,
  isOpen,
  onOpen,
  log,
}: {
  id: string;
  part: PaperPart;
  /** Why this person writes no part, or null. */
  closed: string | null;
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
  log: ActionLog;
}): ReactNode {
  const isDone = isWritten(part);
  return (
    <li data-testid={`paper-part-${part.part}`}>
      <div className="pb-pipe-paper-head">
        <span className="pb-pipe-paper-title">{part.title}</span>
        <span className="pb-meta">
          In {joinList(part.papers.map((k) => lowerFirst(PAPER[k].name)))}
        </span>
        {isDone ? (
          <span className="pb-meta">
            {part.writtenBy?.name ?? 'Somebody'}
            {part.writtenAt === null ? '' : `, ${formatDate(dayOf(part.writtenAt))}`}
          </span>
        ) : (
          <Badge tone="neutral">Not written yet</Badge>
        )}
        {closed === null && !isOpen ? (
          <Button
            size="small"
            appearance="subtle"
            aria-label={`${isDone ? 'Change' : 'Write'}, ${part.title}`}
            onClick={() => onOpen(true)}
          >
            {isDone ? 'Change' : 'Write'}
          </Button>
        ) : null}
      </div>
      {isOpen ? (
        <PartEditor id={id} part={part} log={log} onDone={() => onOpen(false)} />
      ) : isDone ? (
        <p className="pb-pipe-paper-text">{part.words}</p>
      ) : (
        <p className="pb-meta">{part.help}</p>
      )}
    </li>
  );
}

function Versions({
  id,
  versions,
  log,
}: {
  id: string;
  versions: readonly PaperVersion[];
  log: ActionLog;
}): ReactNode {
  return (
    <TableWrap label="Papers sent" file={tableFile('opportunity.papers', PAPERS_SENT, versions)}>
      <table className="pb-table" aria-label="Papers sent">
        <thead>
          <tr>
            <th>Paper</th>
            <th className="pb-col-fit">Sent</th>
            <th className="pb-col-fit">By</th>
            <th className="pb-col-fit">SHA-256</th>
            <th className="pb-col-fit">File</th>
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.id}>
              <td className="pb-col-text">{paperWords(v)}</td>
              <td className="pb-col-fit">{formatDateTime(v.sentAt)}</td>
              <td className="pb-col-fit">{v.sentBy.name}</td>
              <td className="pb-col-fit">
                <span className="pb-key" title={v.sha256}>
                  {hashShort(v.sha256)}
                </span>
              </td>
              <td className="pb-col-fit">
                {v.mayOpen ? (
                  <DownloadButton
                    isSmall
                    label="Download"
                    about={v.fileName}
                    making="Fetching it"
                    file={sentPaper(id, v)}
                    onSaid={log.record}
                  />
                ) : (
                  <span className="pb-meta">Not open to you</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function PaperCommands({
  id,
  kind,
  papers,
  open,
  closed,
  log,
}: {
  id: string;
  kind: DealPaperKind;
  papers: DealPapers;
  /** The parts somebody is writing in at the moment. */
  open: ReadonlySet<string>;
  closed: string | null;
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const { name, file } = PAPER[kind];
  const mine = papers.parts.filter((p) => p.papers.includes(kind));
  const writing = mine.filter((p) => open.has(p.part));
  const unwritten = mine.filter((p) => !isWritten(p) && !open.has(p.part));
  const sent = papers.versions.filter((v) => v.kind === kind).length;
  return (
    <div data-testid={`paper-${kind}`}>
      <Subhead>
        {name} ({file})
      </Subhead>
      <div className="pb-actions">
        <DownloadButton
          isSmall
          label="Download a draft"
          about={name}
          making="Making the paper"
          file={paperDraft(id, kind)}
          onSaid={log.record}
        />
        <Button
          size="small"
          appearance="outline"
          disabled={closed !== null || writing.length > 0 || isBusy}
          {...(closed === null ? {} : { title: closed })}
          onClick={() =>
            say(
              dealCommand.sendPaper(id, kind),
              `${name} sent and kept as version ${sent + 1}`,
              `Send the ${lowerFirst(name)}`,
            )
          }
        >
          {kind === 'committee' ? 'Send to the committee' : 'Send the first look'}
        </Button>
        {closed === null ? null : <span className="pb-meta">{closed}.</span>}
      </div>
      {writing.length === 0 ? null : (
        <p className="pb-note">
          {plural(writing.length, 'part')} {writing.length === 1 ? 'is' : 'are'} still open, and a
          paper takes only what is saved: {joinList(writing.map((p) => p.title))}.
        </p>
      )}
      {unwritten.length === 0 ? null : (
        <p className="pb-note">
          {plural(unwritten.length, 'part')} {unwritten.length === 1 ? 'is' : 'are'} not written
          yet, and the paper says so in {unwritten.length === 1 ? 'its' : 'their'} place:{' '}
          {joinList(unwritten.map((p) => p.title))}.
        </p>
      )}
    </div>
  );
}

/**
 * The papers of a deal (docs/04 M5): what the record fills in by itself, the parts a person writes,
 * a draft at any time, and every version that was sent, kept as it was with its hash. A deal that is
 * over needs no new paper, so what was sent and written stands and nothing asks for more.
 */
export function PapersCard({
  detail,
  dossier: { papers },
  roles,
  log,
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const isLive = isLiveStage(detail.stage);
  const parts = isLive ? papers.parts : papers.parts.filter(isWritten);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return (
    <Card testId="deal-papers" id="deal-papers">
      <SectionHeader
        aside={
          papers.versions.length === 0
            ? undefined
            : `${plural(papers.versions.length, 'version')} sent`
        }
      >
        Papers
      </SectionHeader>
      {isLive ? (
        <>
          <p className="pb-note pb-pipe-lead">
            The facts, the terms, the fit, the shares, the conditions and the earlier results come
            from the record. What only some of the people who can open this deal may read is left
            out. A paper that is sent is kept as it was, with its hash.
          </p>
          <div className="pb-two-col">
            {dealPaperKind.options.map((kind) => (
              <PaperCommands
                key={kind}
                id={detail.id}
                kind={kind}
                papers={papers}
                open={open}
                closed={closedTo(roles, 'POST', PAPER_PATH)}
                log={log}
              />
            ))}
          </div>
        </>
      ) : null}
      {papers.versions.length === 0 ? (
        <EmptyLine
          title={isLive ? 'No paper was sent yet' : 'No paper was sent'}
          detail={
            isLive
              ? 'Read the draft first: what you send is what the committee decides on.'
              : 'What was written for one stands below.'
          }
          testId="papers-empty"
        />
      ) : (
        <Versions id={detail.id} versions={papers.versions} log={log} />
      )}
      {papers.versions.every((v) => v.mayOpen) ? null : (
        <p className="pb-note" data-testid="papers-closed">
          A paper that is not open to you names something you may not read.
          {isLive ? ' The next one that is sent leaves it out.' : ''}
        </p>
      )}
      {parts.length === 0 ? null : (
        <>
          <Subhead>
            {isLive ? 'Parts that need your judgement' : 'What was written for them'}
          </Subhead>
          <ul className="pb-pipe-paper-parts">
            {parts.map((part) => (
              <PartRow
                key={part.part}
                id={detail.id}
                part={part}
                closed={isLive ? closedTo(roles, 'PUT', PART_PATH) : 'The deal is over'}
                isOpen={open.has(part.part)}
                onOpen={(isOpen) =>
                  setOpen((was) => {
                    const now = new Set(was);
                    if (isOpen) now.add(part.part);
                    else now.delete(part.part);
                    return now;
                  })
                }
                log={log}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
