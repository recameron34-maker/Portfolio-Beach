import { createContext, useContext } from 'react';

/** Closes the side panel the caller stands in; outside of one it does nothing. */
export const PanelClose = createContext<() => void>(() => undefined);

export const usePanelClose = (): (() => void) => useContext(PanelClose);
