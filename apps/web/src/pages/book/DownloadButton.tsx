import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';

/** A workbook made in the page when somebody asks for it. What came of it is said by the page. */
export function DownloadButton({
  label,
  make,
  onSaid,
}: {
  label: string;
  /** Makes it, hands it to the browser and says so. */
  make: () => Promise<string>;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const download = useMutation({
    mutationFn: make,
    onSuccess: (words) => onSaid('good', words),
    onError: (error) => onSaid('bad', `Nothing was downloaded: ${error.message}`),
  });
  return (
    <Button
      icon={<ArrowDownload16Regular />}
      disabledFocusable={download.isPending}
      onClick={() => download.mutate()}
    >
      {download.isPending ? 'Making the workbook' : label}
    </Button>
  );
}
