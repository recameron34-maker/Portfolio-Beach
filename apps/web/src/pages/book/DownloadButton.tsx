import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import { useDownload } from '../../components/use-download.js';

/** A file as a page asks for it: what it holds, and what makes it, hands it to the browser and says so. */
export interface MadeFile<Rows> {
  read: () => Promise<Rows>;
  make: (rows: Rows, reason: string | undefined) => Promise<string>;
}

/** A file made in the page when somebody asks for it. What came of it is said by the page. */
export function DownloadButton<Rows>({
  label,
  about,
  making = 'Making the workbook',
  isSmall = false,
  file,
  onSaid,
}: {
  label: string;
  /** What it is a file of, where the page has several under one label. */
  about?: string;
  /** The label while it is made. */
  making?: string;
  isSmall?: boolean;
  file: MadeFile<Rows>;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const { start, isMaking, question } = useDownload({ ...file, onSaid });
  return (
    <>
      <Button
        icon={<ArrowDownload16Regular />}
        size={isSmall ? 'small' : 'medium'}
        {...(about === undefined ? {} : { 'aria-label': `${label}, ${about}` })}
        disabledFocusable={isMaking}
        onClick={start}
      >
        {isMaking ? making : label}
      </Button>
      {question}
    </>
  );
}
