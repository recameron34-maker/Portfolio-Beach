import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular, Open16Regular } from '@fluentui/react-icons';
import { describeActionError } from '../../app/mutations.js';
import { fetchDocumentFile } from '../../app/queries.js';
import { downloadBytes, downloadStartedWords, showPdf, tabFor } from '../../lib/download.js';
import type { ActionLog } from '../../lib/workflow.js';

/**
 * The document as it was kept: a PDF opens in a tab of its own, and any file can be saved. The
 * file is asked for on each press, so that each reading of it is on the audit trail.
 */
export function FileActions({
  id,
  fileName,
  pdf,
  log,
}: {
  /** The document that keeps it. */
  id: string;
  fileName: string;
  pdf: boolean;
  log: ActionLog;
}): ReactNode {
  const read = useMutation({
    mutationFn: (_tab: Window | null) => fetchDocumentFile(id),
    onSuccess: ({ bytes, mediaType }, tab) => {
      if (tab !== null) {
        showPdf(tab, bytes);
        return;
      }
      downloadBytes(fileName, bytes, mediaType);
      log.record('good', downloadStartedWords(fileName));
    },
    onError: (error, tab) => {
      tab?.close();
      log.record('bad', `${fileName}: ${describeActionError(error)}`);
    },
  });
  return (
    <>
      {pdf ? (
        <Button
          size="small"
          appearance="primary"
          icon={<Open16Regular />}
          disabledFocusable={read.isPending}
          // Where the browser opens no tab, the file is saved instead.
          onClick={() => read.mutate(tabFor(fileName))}
        >
          Open the file
        </Button>
      ) : null}
      <Button
        size="small"
        appearance={pdf ? 'outline' : 'primary'}
        icon={<ArrowDownload16Regular />}
        disabledFocusable={read.isPending}
        onClick={() => read.mutate(null)}
      >
        Download
      </Button>
    </>
  );
}
