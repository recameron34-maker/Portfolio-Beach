import { useCallback, useState } from 'react';
import { showPdf, tabFor } from '../../lib/download.js';
import { whyNotDone } from './api.js';

/* Whether a paper can stand in the page, and the tab it opens in where it cannot (decision 0041, D24). */

/** Whether this browser shows a PDF inside a page. A phone that says so shows its first page only. */
export const showsPdf = (): boolean => navigator.pdfViewerEnabled === true;

/** Opens the paper in a tab, at a page of it; and why it did not open, once that was so. */
export function useInTab(
  name: string,
  read: () => Promise<Blob>,
): { inTab: (page: number | null) => void; notOpened: string } {
  const [notOpened, setNotOpened] = useState('');
  const inTab = useCallback(
    (page: number | null): void => {
      const tab = tabFor(name);
      if (tab === null) {
        setNotOpened('Your browser did not open a tab for it. Allow new tabs, and try again.');
        return;
      }
      setNotOpened('');
      read()
        .then(async (paper) => showPdf(tab, new Uint8Array(await paper.arrayBuffer()), page))
        .catch((error: unknown) => {
          tab.close();
          setNotOpened(whyNotDone(error, 'The paper could not be opened.'));
        });
    },
    [name, read],
  );
  return { inTab, notOpened };
}
