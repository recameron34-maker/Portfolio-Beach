import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import './book.css';

/** Parts of a page that are looked at to check it, behind one line that says what they are. */
export function Folded({
  title,
  about,
  opens = false,
  testId = 'folded',
  children,
}: {
  title: string;
  about: string;
  /**
   * Something in it asks for the person, so it opens by itself. It never closes by itself: they
   * may be at work in it when that is settled.
   */
  opens?: boolean;
  testId?: string;
  children: ReactNode;
}): ReactNode {
  const fold = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (opens) fold.current?.setAttribute('open', '');
  }, [opens]);
  return (
    <details ref={fold} className="pb-fold" data-testid={testId}>
      <summary>
        <span className="pb-fold-title">{title}</span>
        <span className="pb-meta">{about}</span>
      </summary>
      {children}
    </details>
  );
}
