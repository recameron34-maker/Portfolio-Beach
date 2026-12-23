import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import { describeActionError } from '../../app/mutations.js';
import { lowerFirst } from './book.js';

/** A file made in the page when somebody asks for it. What came of it is said by the page. */
export function DownloadButton({
  label,
  making = 'Making the workbook',
  make,
  onSaid,
}: {
  label: string;
  /** What it says while the file is made. */
  making?: string;
  /** Makes it, hands it to the browser and says so. */
  make: () => Promise<string>;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const download = useMutation({
    // With no connection it fails and says so, and does not wait for one.
    networkMode: 'always',
    mutationFn: make,
    onSuccess: (words) => onSaid('good', words),
    onError: (error) =>
      onSaid('bad', `Nothing was downloaded: ${lowerFirst(describeActionError(error))}`),
  });
  return (
    <Button
      icon={<ArrowDownload16Regular />}
      disabledFocusable={download.isPending}
      onClick={() => download.mutate()}
    >
      {download.isPending ? making : label}
    </Button>
  );
}
