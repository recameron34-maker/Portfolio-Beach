import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import type { ReportFile } from '@pb/contracts';
import { describeActionError } from '../../../app/mutations.js';
import { Badge } from '../../../components/ui.js';
import { downloadBytes } from '../../../lib/download.js';
import type { ActionLog } from '../../../lib/workflow.js';
import { FileInside } from './FileInside.js';
import {
  downloadStartedWords,
  FILE_FORMAT_WORDS,
  fileSizeWords,
  LOOK_INSIDE_NOTE,
  REVIEW_COPY_WORDS,
  shortHash,
} from './packages.js';
import './packages.css';

/*
 * The kept files of one owner (rpt.report_file, decision 0031 D10 and D29): a package's
 * approval or a weekly issue. Both pages list their files with this, so a file reads and
 * downloads the same way wherever it is kept; each page passes how its own route is read.
 * Before a package is approved the same list holds the review copies of the files it will have
 * (D19): each with no size and no hash, for none is kept, and marked as not approved.
 */

/** A file a list holds: a kept file, or a review copy, which has no size or hash on record. */
export type ListedFile = ReportFile | Omit<ReportFile, 'bytes' | 'sha256'>;

/**
 * One file: its title, what it is, its name, and for a kept file its size and the ends of its
 * SHA-256 with the whole value when the reader asks, or for a review copy that it is not
 * approved; then Download and Look inside. The bytes are read with the reader's own credential
 * when they ask, never before: Download hands them to the browser under the file's name, and
 * Look inside opens the file's sheets under the row (decision 0031, D13).
 */
function FileRow({
  ownerId,
  file,
  about,
  reviewStamp,
  read,
  log,
}: {
  ownerId: string;
  file: ListedFile;
  /** What the file is of, where its owner keeps several of one title (a vehicle's name). */
  about: string | null;
  /** What changes whenever a review copy's content could: its package's row version. */
  reviewStamp: string;
  read: () => Promise<Uint8Array>;
  log: ActionLog;
}): ReactNode {
  const kept = 'sha256' in file ? file : null;
  const [whole, setWhole] = useState(false);
  const [inside, setInside] = useState(false);
  const insideId = useId();
  const download = useMutation({
    mutationFn: read,
    onSuccess: (bytes) => {
      downloadBytes(file.fileName, bytes, file.mediaType);
      log.record('good', downloadStartedWords(file.fileName));
    },
    onError: (error) =>
      log.record('bad', `Download of ${file.fileName}: ${describeActionError(error)}`),
  });
  return (
    <li className="pb-pkg-file" data-testid="package-file">
      <div className="pb-pkg-file-text">
        <span className="pb-pkg-file-title">
          {about === null ? file.title : `${file.title}: ${about}`}
        </span>
        <span className="pb-meta-list">
          <span>{FILE_FORMAT_WORDS[file.format]}</span>
          {kept === null ? null : <span>{fileSizeWords(kept.bytes)}</span>}
          <span>{file.fileName}</span>
        </span>
        {kept === null ? (
          <span className="pb-pkg-file-review" data-testid="package-file-review">
            <Badge tone="watch">{REVIEW_COPY_WORDS}</Badge>
          </span>
        ) : (
          <span className="pb-pkg-file-hash">
            <span className="pb-pkg-hash-label">SHA-256</span>
            <span className="pb-key pb-pkg-hash-value" data-testid="package-file-hash">
              {whole ? kept.sha256 : shortHash(kept.sha256)}
            </span>
            <Button
              size="small"
              appearance="transparent"
              aria-expanded={whole}
              onClick={() => setWhole((shown) => !shown)}
            >
              {whole ? 'Show less of the hash' : 'Show the whole hash'}
            </Button>
          </span>
        )}
      </div>
      <div className="pb-pkg-file-actions">
        <Button
          size="small"
          appearance="outline"
          icon={<ArrowDownload16Regular />}
          disabled={download.isPending}
          onClick={() => download.mutate()}
        >
          Download
        </Button>
        <Button
          size="small"
          appearance="outline"
          aria-expanded={inside}
          aria-controls={insideId}
          onClick={() => setInside((open) => !open)}
        >
          Look inside
        </Button>
      </div>
      <div className="pb-pkg-file-inside" id={insideId}>
        {inside ? (
          <FileInside
            ownerId={ownerId}
            file={file}
            bytesKey={kept?.sha256 ?? `review ${reviewStamp} ${file.fileName}`}
            read={read}
          />
        ) : null}
      </div>
    </li>
  );
}

/** The files of `ownerId` in the order they are listed, and what Look inside is for. */
export function KeptFiles<F extends ListedFile>({
  ownerId,
  files,
  about,
  reviewStamp = '',
  read,
  log,
}: {
  ownerId: string;
  files: readonly F[];
  /** What a file is of, said after its title; nothing for an owner that keeps one file of a title. */
  about?: (file: F) => string | null;
  /** For review copies: their package's row version, which changes whenever their content could. */
  reviewStamp?: string;
  /** Reads one file's bytes from its owner's file route, with the reader's own credential. */
  read: (file: F) => Promise<Uint8Array>;
  log: ActionLog;
}): ReactNode {
  return (
    <>
      <ul className="pb-pkg-files" aria-label="Files">
        {files.map((file) => (
          <FileRow
            // An owner keeps each file under a name of its own.
            key={file.fileName}
            ownerId={ownerId}
            file={file}
            about={about?.(file) ?? null}
            reviewStamp={reviewStamp}
            read={() => read(file)}
            log={log}
          />
        ))}
      </ul>
      <p className="pb-meta pb-pkg-files-note">{LOOK_INSIDE_NOTE}</p>
    </>
  );
}
