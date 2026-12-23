import { createContext, use, useEffect } from 'react';

/** The paper beside the figures of a page (Paper.tsx), as what stands among them reaches it. */
export interface PaperAtHand {
  /** What is looked at stands on this page: the paper follows while it is in sight. */
  follow: (page: number) => void;
  /** The person asks for this page, and is told the words to look for on it. */
  open: (page: number, words: string | null) => void;
  /** The paper stands beside the rows now, so what is said of one of them leaves it in sight. */
  isBeside: boolean;
  /** The person came for a page of it: what the page shows by itself does not turn it to another. */
  cameForPage: boolean;
}

export const AtHand = createContext<PaperAtHand | null>(null);

/** The paper the figures of the page stand on, or null where none is at hand. */
export const usePaper = (): PaperAtHand | null => use(AtHand);

/** Keeps the paper at the page of what is looked at. */
export function useFollowPage(page: number | null): void {
  const follow = usePaper()?.follow;
  useEffect(() => {
    if (page !== null) follow?.(page);
  }, [follow, page]);
}
