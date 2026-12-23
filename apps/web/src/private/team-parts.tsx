import { useState } from 'react';
import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  useRestoreFocusTarget,
} from '@fluentui/react-components';
import { dialogSurfaceMotion, useReducedMotion } from '../components/motion.js';
import { TableWrap } from '../components/TableWrap.js';
import { EmptyLine, Notice, RowsSkeleton } from '../components/ui.js';
import type { SavedBook } from './server.js';
import { momentOf, sizeOf, wordsOf } from './words.js';
import './private.css';

/** What an action came to, in words. A card says it in one place, so the last one is what is read. */
export interface Outcome {
  tone: 'good' | 'bad';
  text: string;
}

export function Said({ said }: { said: Outcome | null }): ReactNode {
  return (
    <div role="status">{said === null ? null : <Notice tone={said.tone}>{said.text}</Notice>}</div>
  );
}

export function Unread({ query, what }: { query: UseQueryResult; what: string }): ReactNode {
  if (query.isPending) return <RowsSkeleton rows={3} label={`Loading ${what}`} />;
  if (query.isError)
    return (
      <>
        <EmptyLine title={`Could not read ${what}`} detail={wordsOf(query.error)} />
        <Button
          size="small"
          disabledFocusable={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Try again
        </Button>
      </>
    );
  return null;
}

export function Ask({
  title,
  children,
  yes,
  onYes,
  onNo,
}: {
  title: string;
  children: ReactNode;
  yes: string;
  onYes: () => void;
  onNo: () => void;
}): ReactNode {
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_event, data) => {
        if (!data.open) onNo();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent className="pb-dialog-content">{children}</DialogContent>
          <DialogActions>
            <Button onClick={onNo}>Cancel</Button>
            <Button appearance="primary" onClick={onYes}>
              {yes}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** The saved versions, newest first, each to download and, for the owner, to go back to. */
export function VersionTable({
  versions,
  downloading,
  onDownload,
  goingBack = false,
  onGoBack,
  undone,
}: {
  versions: readonly SavedBook[];
  downloading: boolean;
  onDownload: (version: number) => void;
  goingBack?: boolean;
  /** Called once the person has said yes. Left out for everyone but the owner. */
  onGoBack?: ((version: number) => void) | undefined;
  /** What becomes of the newest version, for whoever goes back. */
  undone: string;
}): ReactNode {
  const [back, setBack] = useState<SavedBook | null>(null);
  const opener = useRestoreFocusTarget();
  return (
    <>
      <TableWrap label="Saved versions" file={{ none: 'kept by the site and not by the book' }}>
        <table className="pb-table" aria-label="Saved versions">
          <thead>
            <tr>
              <th className="num">Version</th>
              <th>Saved</th>
              <th>By</th>
              <th>What changed</th>
              <th className="num">Size</th>
              <th>
                <span className="pb-visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {versions.map((book, index) => (
              <tr key={book.version}>
                <td className="num">{book.version}</td>
                <td className="pb-nowrap">{momentOf(book.at)}</td>
                <td>{book.by}</td>
                <td>{book.note === '' ? <span className="pb-meta">Not named</span> : book.note}</td>
                <td className="num">{sizeOf(book.bytes)}</td>
                <td>
                  <span className="pb-command-buttons">
                    <Button
                      size="small"
                      appearance="subtle"
                      disabledFocusable={downloading}
                      aria-label={`Download version ${String(book.version)}`}
                      onClick={() => {
                        onDownload(book.version);
                      }}
                    >
                      Download
                    </Button>
                    {onGoBack !== undefined && index > 0 ? (
                      <Button
                        size="small"
                        appearance="subtle"
                        disabledFocusable={goingBack}
                        aria-label={`Go back to version ${String(book.version)}`}
                        {...opener}
                        onClick={() => {
                          setBack(book);
                        }}
                      >
                        Go back to this
                      </Button>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {back === null ? null : (
        <Ask
          title={`Go back to version ${String(back.version)}`}
          yes="Go back"
          onNo={() => {
            setBack(null);
          }}
          onYes={() => {
            onGoBack?.(back.version);
            setBack(null);
          }}
        >
          <p>{`Everything becomes as it was when ${back.by} saved on ${momentOf(back.at)}, for everyone on the team.`}</p>
          <p>{undone}</p>
        </Ask>
      )}
    </>
  );
}
