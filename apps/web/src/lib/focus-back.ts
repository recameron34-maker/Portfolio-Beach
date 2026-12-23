import { useEffect, useState } from 'react';

/**
 * For a dialog that has no trigger of its own: once it has gone, and holds the focus inside itself
 * no longer, the focus goes back to what it was opened from.
 */
export function useFocusBack(): void {
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );
}
