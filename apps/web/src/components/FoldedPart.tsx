import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * A part of a form under one heading, folded away while the form asks for nothing of it. It stays
 * as the person leaves it, except that it cannot be folded over a field that needs another look:
 * it opens for that field, and stays open while the field is put right.
 */
export function FoldedPart({
  label,
  asked = false,
  marked,
  className,
  testId,
  children,
}: {
  label: string;
  asked?: boolean;
  marked: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}): ReactNode {
  const [left, setLeft] = useState<boolean | null>(null);
  if (marked && left !== true) setLeft(true);
  const open = left ?? asked;
  const fold = useRef<HTMLDetailsElement>(null);
  // On every drawing: the browser folds it by itself, and React would not see that it did.
  useLayoutEffect(() => {
    if (fold.current !== null && fold.current.open !== open) fold.current.open = open;
  });
  return (
    <details
      ref={fold}
      className={className === undefined ? 'pb-details' : `pb-details ${className}`}
      data-testid={testId}
      onToggle={(event) => {
        const now = event.currentTarget.open;
        if (now !== open) setLeft(now);
      }}
    >
      <summary>{label}</summary>
      {children}
    </details>
  );
}
