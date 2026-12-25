import { useMemo, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { FluentProvider } from '@fluentui/react-components';
import { lookChoice } from './preferences.js';
import { createTheme } from './theme.js';

/** The kit in the look a person chose (decision 0046): its colours change with the page's. */
export function LookProvider({ children }: { children: ReactNode }): ReactNode {
  const look = useSyncExternalStore(lookChoice.on, lookChoice.get);
  const theme = useMemo(() => createTheme(look), [look]);
  return <FluentProvider theme={theme}>{children}</FluentProvider>;
}
