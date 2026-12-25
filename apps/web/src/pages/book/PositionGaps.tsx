import { useId } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { missingQuery } from '../../app/queries.js';
import { Card, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { useActionLog } from '../../lib/workflow.js';
import { heldBackWords, isNeeded, NEED_WORDS } from './missing-words.js';
import { MissingLine } from './MissingLine.js';
import { useNextPlace } from './next-place.js';
import './book.css';

const TITLE = 'What is missing';

/**
 * What one position lacks, what that holds back, and the form that closes each (docs/04 M1,
 * decision 0041 D17). It is one position's part of the answer the page about the whole book shows,
 * and it is not there for a position that lacks nothing it needs.
 */
export function PositionGaps({ investmentId }: { investmentId: string }): ReactNode {
  const id = useId();
  const log = useActionLog();
  const missing = useQuery(missingQuery);
  const own = (missing.data?.gaps ?? [])
    .filter(({ need }) => isNeeded(need))
    .flatMap(({ need, items }) =>
      items.filter((item) => item.investmentId === investmentId).map((item) => ({ need, item })),
    );
  useNextPlace(own.length, [id]);
  if (own.length === 0 && log.latest === null) return null;
  return (
    <Card testId="position-gaps">
      <SectionHeader>{TITLE}</SectionHeader>
      <ActionStatus latest={log.latest} testId="position-gaps-status" id={id} />
      {own.length === 0 ? (
        <p className="pb-meta">Nothing is missing for this position now.</p>
      ) : (
        <ul className="pb-item-list" aria-label={TITLE}>
          {own.map(({ need, item }) => (
            <MissingLine
              key={need}
              what={<span className="pb-gap-name">{NEED_WORDS[need]}</span>}
              need={need}
              item={item}
              held={heldBackWords(item.holdsBack, need)}
              onSaid={log.record}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}
