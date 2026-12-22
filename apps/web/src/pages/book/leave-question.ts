import { useRef, useState } from 'react';

/**
 * What a panel with a form asks before it closes over something typed: it is kept nowhere else.
 * `holds` says whether there is anything to lose.
 */
export function useLeaveQuestion(holds: () => boolean): {
  /** The question stands at the foot of the panel. */
  leaving: boolean;
  mayClose: () => boolean;
  /** Back to the field the person came from. */
  stay: () => void;
  /** They went on typing, which answers it. */
  goOn: () => void;
} {
  const [leaving, setLeaving] = useState(false);
  const cameFrom = useRef<Element | null>(null);
  return {
    leaving,
    mayClose: () => {
      if (!holds()) return true;
      if (!leaving) {
        const from = document.activeElement;
        cameFrom.current = from;
        // Left before the question stands: an amount that is tidied then is typing, which ends it.
        if (from instanceof HTMLElement) from.blur();
      }
      setLeaving(true);
      return false;
    },
    stay: () => {
      setLeaving(false);
      if (cameFrom.current instanceof HTMLElement) cameFrom.current.focus();
    },
    goOn: () => setLeaving(false),
  };
}
