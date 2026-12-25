import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { missingQuery } from '../../app/queries.js';
import { useMay } from './may.js';
import { isNeeded, NEED_WORDS, whoWords } from './missing-words.js';
import './book.css';

/** The gaps that hold back most, which come first; the page about them has the others. */
const FIRST = 3;

/**
 * The next steps for a book with gaps, in one line on Home under figures that do not cover every
 * position (docs/04 M1, decision 0041 D17 and D52). It is there for those who can add a record; the
 * note under the figures leads everyone else to the same page.
 */
export function NextToAdd(): ReactNode {
  const mayEnter = useMay('enter');
  const missing = useQuery({ ...missingQuery, enabled: mayEnter });
  const gaps = missing.data?.gaps.filter(({ need }) => isNeeded(need)) ?? [];
  if (!mayEnter || gaps.length === 0) return null;
  return (
    <p className="pb-meta" data-testid="next-to-add">
      <Link to="/data/missing">What to add next</Link>:{' '}
      <span className="pb-meta-list">
        {gaps.slice(0, FIRST).map((gap) => (
          <span key={gap.need}>
            {NEED_WORDS[gap.need]} ({whoWords(gap)})
          </span>
        ))}
      </span>
    </p>
  );
}
