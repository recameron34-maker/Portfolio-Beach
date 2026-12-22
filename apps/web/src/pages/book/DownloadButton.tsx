import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import { useDownload } from '../../components/DownloadTable.js';

/** A workbook made in the page when somebody asks for it. What came of it is said by the page. */
export function DownloadButton<Rows>({
  label,
  file,
  onSaid,
}: {
  label: string;
  file: {
    /** What it holds. */
    read: () => Promise<Rows>;
    /** Makes it, hands it to the browser and says so. */
    make: (rows: Rows, reason: string | undefined) => Promise<string>;
  };
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const { start, isMaking, question } = useDownload({ ...file, onSaid });
  return (
    <>
      <Button icon={<ArrowDownload16Regular />} disabledFocusable={isMaking} onClick={start}>
        {isMaking ? 'Making the workbook' : label}
      </Button>
      {question}
    </>
  );
}
