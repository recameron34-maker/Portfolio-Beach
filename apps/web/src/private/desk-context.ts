import { createContext, useContext, useSyncExternalStore } from 'react';
import type { BookDesk, DeskView } from './desk.js';

export const DeskContext = createContext<BookDesk | null>(null);

/** The desk of the open portal. Only parts of the private portal use it, and only inside it. */
export function useDesk(): BookDesk {
  const desk = useContext(DeskContext);
  if (desk === null) throw new Error('This part of the page belongs to the private portal.');
  return desk;
}
export function useDeskView(): DeskView {
  const desk = useDesk();
  return useSyncExternalStore(desk.subscribe, () => desk.view);
}
