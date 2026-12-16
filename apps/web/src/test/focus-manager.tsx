import type { ReactNode } from 'react';
import { useFocusFinders } from '@fluentui/react-components';

/**
 * Holds Fluent's focus manager (tabster) for as long as the page is rendered, as the app shell
 * does in the app. A page rendered alone may have a dialog as the manager's only holder: closing
 * that dialog then disposes the manager before it lifts the aria-hidden it put on the page, and
 * the page stays out of the accessibility tree for the rest of the test. That happens only when
 * the dialog was open long enough for the aria-hidden to be set, as on a busy CI runner.
 */
export function FocusManagerHost({ children }: { children: ReactNode }): ReactNode {
  useFocusFinders();
  return children;
}
