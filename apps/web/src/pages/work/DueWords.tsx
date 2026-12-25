import type { ReactNode } from 'react';
import { daysBetween } from '@pb/calc';
import type { WorkLine } from '@pb/contracts';
import { Badge } from '../../components/ui.js';
import { formatDate } from '../../lib/format.js';
import { dueLabel, dueTone } from '../../lib/states.js';
import { ALERT_DAYS_BEFORE_DUE } from '../deal/data.js';

type Waits = Pick<WorkLine, 'due' | 'since'>;

/** Since when a line waits, where that adds something: before the day it is due, and not still to come. */
const sinceOf = ({ due, since }: Waits, today: string): string | null =>
  since === null || since > today || (due !== null && since >= due) ? null : formatDate(since);

/** By when something that waits is due, and since when it waits. */
export function DueWords({ line, today }: { line: Waits; today: string }): ReactNode {
  const { due } = line;
  const since = sinceOf(line, today);
  if (due === null) return since === null ? null : <span className="pb-meta">Since {since}</span>;
  const days = daysBetween(today, due);
  return (
    <>
      <Badge tone={dueTone(days, ALERT_DAYS_BEFORE_DUE)}>{dueLabel(days)}</Badge>
      <span className="pb-meta">
        {formatDate(due)}
        {since === null ? null : `, since ${since}`}
      </span>
    </>
  );
}
