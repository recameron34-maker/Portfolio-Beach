import type { ReactNode } from 'react';
import { Badge } from '../../components/ui.js';
import './book.css';

/** One question: its words at the left, its answer at the right, and a word once it is settled. */
export function Question({
  answered,
  children,
  meta,
  about,
  answer,
}: {
  answered: boolean;
  children: ReactNode;
  meta?: ReactNode;
  /** What it is asked about, one by one. */
  about?: ReactNode;
  answer: ReactNode;
}): ReactNode {
  return (
    <li className="pb-book-question">
      <div className="pb-book-question-words">
        <span className="pb-book-question-text">{children}</span>
        {meta === undefined ? null : <span className="pb-meta">{meta}</span>}
        {about}
      </div>
      <div className="pb-book-question-answer">{answer}</div>
      <span className="pb-book-question-state">
        {answered ? <Badge tone="good">Settled</Badge> : null}
      </span>
    </li>
  );
}
