import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import { describeActionError } from '../../app/mutations.js';
import { lowerFirst } from './book.js';

/** A file made when somebody asks for it. What came of it is said by the page. */
export function DownloadButton({
  label,
  about,
  making = 'Making the workbook',
  isSmall = false,
  make,
  onSaid,
}: {
  label: string;
  /** What it is a file of, where the page has several under one label. */
  about?: string;
  /** The label while it is made. */
  making?: string;
  isSmall?: boolean;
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
      size={isSmall ? 'small' : 'medium'}
      {...(about === undefined ? {} : { 'aria-label': `${label}, ${about}` })}
      disabledFocusable={download.isPending}
      onClick={() => download.mutate()}
    >
      {download.isPending ? making : label}
    </Button>
  );
}
