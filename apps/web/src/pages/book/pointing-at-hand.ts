import { createContext, use } from 'react';

/** Where a person begins to point: at a paper of the file, for a field of it, on one of its pages. */
export interface PointStart {
  /** The paper, by the name of its sheet. */
  sheet?: string;
  field?: string;
  page?: number;
}

/** Pointing at the pages of a paper (PointAtPage.tsx), as what stands on its page reaches it. */
export interface Pointing {
  open: (start: PointStart) => void;
  /** What it is called where it leads from the paper as a whole. */
  way: string;
}

export const PointingAtHand = createContext<Pointing | null>(null);

/** The way to point at the paper of this page, or null where there is none to point at. */
export const usePointing = (): Pointing | null => use(PointingAtHand);
