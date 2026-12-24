import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { missingQuery } from '../../app/queries.js';
import { Card, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { useMay } from './may.js';
import { heldBackWords, isNeeded, NEED_WORDS, whoWords } from './missing-words.js';
import './book.css';

const TITLE = 'What to add next';
/** The gaps that hold back most, which come first; the page about them has the others. */
const FIRST = 3;

/**
 * The next steps for a book with gaps, on Home under figures that do not cover every position
 * (docs/04 M1, decision 0041 D17). It is there for those who can add a record; the note under the
 * figures leads everyone else to the same page.
 */
export function NextToAdd(): ReactNode {
  const mayEnter = useMay('enter');
  const missing = useQuery({ ...missingQuery, enabled: mayEnter });
  const gaps = missing.data?.gaps.filter(({ need }) => isNeeded(need));
  if (!mayEnter || missing.isError || gaps?.length === 0) return null;
  return (
    <Card testId="next-to-add">
      <SectionHeader>{TITLE}</SectionHeader>
      {gaps === undefined ? (
        <RowsSkeleton rows={FIRST} label="Loading what is missing" />
      ) : (
        <>
          <ul className="pb-item-list" aria-label={TITLE}>
            {gaps.slice(0, FIRST).map((gap) => (
              <li key={gap.need} className="pb-gap-line">
                <div className="pb-gap-what">
                  <span className="pb-gap-name">{NEED_WORDS[gap.need]}</span>
                  <span className="pb-meta">{whoWords(gap)}</span>
                </div>
                <div className="pb-gap-why">{heldBackWords(gap.holdsBack, gap.need)}</div>
              </li>
            ))}
          </ul>
          <p className="pb-meta">
            Add them under <Link to="/data/missing">What is missing</Link>, one at a time or as a
            workbook.
          </p>
        </>
      )}
    </Card>
  );
}
