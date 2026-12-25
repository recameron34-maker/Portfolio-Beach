import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { daysBetween } from '@pb/calc';
import type { CalendarEntry, DealStage, WorkLine } from '@pb/contracts';
import { compareDue } from '@pb/workflows';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Badge, Card, EmptyLine, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { today } from '../../lib/day.js';
import { formatDate, formatMonthYear, plural } from '../../lib/format.js';
import { dueLabel, dueTone, humanizeState } from '../../lib/states.js';
import { calendarQuery } from '../calendar/api.js';
import { smallOf } from '../calendar/shown.js';
import { mondayOf } from '../calendar/week.js';
import { placeOf as placeOnSchedule, titleOf as titleOnSchedule } from '../calendar/words.js';
import { ALERT_DAYS_BEFORE_DUE } from '../deal/data.js';
import { everyOpportunityQuery } from '../pipeline/api.js';
import { dueWords } from '../pipeline/deal-words.js';
import { LIVE_STAGES } from '../pipeline/pipeline.js';
import { workQuery } from '../work/api.js';
import { NOTHING, summaryOf } from '../work/list.js';
import { linkTo, placeOf, titleOf } from '../work/words.js';
import type { Place } from '../work/words.js';

/*
 * The cards of Home that stand on it only for who asks for them under Preferences (decision 0046):
 * the first lines of My work, of the team schedule and of the pipeline. Each says how much there
 * is and leads to its page, which has all of it.
 */

/** Lines a card shows. */
const LINES = 6;

interface HomeLine {
  key: string;
  title: string;
  place: Place | null;
  /** The record it is about, or what else is good to know. */
  small: string | null;
  /** Its day, or how it stands. */
  aside: ReactNode;
}

function Lines({ label, lines }: { label: string; lines: readonly HomeLine[] }): ReactNode {
  return (
    <ul className="pb-home-lines" aria-label={label}>
      {lines.slice(0, LINES).map(({ key, title, place, small, aside }) => (
        <li key={key}>
          <div>
            {place === null ? <span>{title}</span> : <Link {...linkTo(place)}>{title}</Link>}
            {small === null || small === '' ? null : (
              <span className="pb-home-lines-small">{small}</span>
            )}
          </div>
          <span className="pb-home-lines-aside">{aside}</span>
        </li>
      ))}
    </ul>
  );
}

const lineOfWork = (line: WorkLine, on: string): HomeLine => {
  const days = line.due === null ? null : daysBetween(on, line.due);
  return {
    key: line.key,
    title: titleOf(line),
    place: placeOf(line),
    small: line.about?.name ?? null,
    aside:
      days === null ? null : (
        <Badge tone={dueTone(days, ALERT_DAYS_BEFORE_DUE)}>{dueLabel(days)}</Badge>
      ),
  };
};

/** What waits for the reader: the first lines of My work. */
export function WaitingCard(): ReactNode {
  const q = useQuery({
    ...workQuery({ who: 'mine', on: today() }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card testId="home-waiting">
      <SectionHeader>Waiting for you</SectionHeader>
      {q.isPending ? <RowsSkeleton rows={4} label="Loading what waits for you" /> : null}
      {q.isError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="My work"
          testId="home-waiting-unavailable"
        />
      ) : null}
      {q.data === undefined ? null : q.data.lines.length === 0 ? (
        <EmptyLine title={NOTHING.mine} />
      ) : (
        <>
          <Lines
            label="Waiting for you"
            lines={q.data.lines.map((line) => lineOfWork(line, q.data.asOf))}
          />
          <p className="pb-meta">
            {summaryOf(q.data, 'mine')}. <Link to="/work">Open My work</Link> to take each step.
          </p>
        </>
      )}
    </Card>
  );
}

/** This month and the next: at the end of a month there is still one ahead. */
const MONTHS_AHEAD = 2;

/** What the team wrote itself has no page of its own: the week it is in opens instead. */
const lineOfSchedule = (entry: CalendarEntry): HomeLine => ({
  key: entry.key,
  title: titleOnSchedule(entry),
  place:
    entry.kind === 'team'
      ? { to: '/schedule', search: { week: mondayOf(entry.on) } }
      : placeOnSchedule(entry),
  small: smallOf(entry, entry.on),
  aside: formatDate(entry.on),
});

/** What comes next: the first days of the team schedule from today on. */
export function ComingCard(): ReactNode {
  const q = useQuery({
    ...calendarQuery({ months: MONTHS_AHEAD, on: today() }),
    placeholderData: keepPreviousData,
  });
  const ahead = q.data?.entries.filter(
    ({ done, on, until }) => !done && (until ?? on) >= q.data.asOf,
  );
  const by = q.data === undefined ? '' : `by the end of ${formatMonthYear(q.data.to)}`;
  const left = (ahead?.length ?? 0) + (q.data?.more ?? 0) - LINES;
  return (
    <Card testId="home-coming">
      <SectionHeader>Coming up</SectionHeader>
      {q.isPending ? <RowsSkeleton rows={4} label="Loading the team schedule" /> : null}
      {q.isError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="The team schedule"
          testId="home-coming-unavailable"
        />
      ) : null}
      {ahead === undefined ? null : (
        <>
          {ahead.length === 0 ? (
            <EmptyLine title={`Nothing is ahead ${by}`} />
          ) : (
            <Lines label="Coming up" lines={ahead.map(lineOfSchedule)} />
          )}
          <p className="pb-meta">
            {left > 0 ? `${String(left)} more ${by}. ` : ''}
            <Link to="/schedule">Open the team schedule</Link>.
          </p>
        </>
      )}
    </Card>
  );
}

const IN_PROGRESS: ReadonlySet<DealStage> = new Set(
  LIVE_STAGES.filter((stage) => stage !== 'Closed'),
);

/** The deals in progress, the ones that are due first on top, as a column of the board has them. */
export function DealsCard(): ReactNode {
  const q = useQuery({ ...everyOpportunityQuery, placeholderData: keepPreviousData });
  const deals = q.data?.items.filter(({ stage }) => IN_PROGRESS.has(stage)).sort(compareDue);
  return (
    <Card testId="home-deals">
      <SectionHeader>Deals in progress</SectionHeader>
      {q.isPending ? <RowsSkeleton rows={4} label="Loading the deals" /> : null}
      {q.isError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="The pipeline"
          testId="home-deals-unavailable"
        />
      ) : null}
      {deals === undefined ? null : (
        <>
          {deals.length === 0 ? (
            <EmptyLine title="No deal is in progress" />
          ) : (
            <Lines
              label="Deals in progress"
              lines={deals.map(({ id, name, stage, sponsor, due }) => {
                const said = due === null ? null : dueWords(due);
                return {
                  key: id,
                  title: name,
                  place: { to: `/pipeline/${id}` },
                  small: `${humanizeState(stage)}. ${sponsor.name}`,
                  aside: said === null ? null : <Badge tone={said.tone}>{said.text}</Badge>,
                };
              })}
            />
          )}
          <p className="pb-meta">
            {deals.length === 0 ? '' : `${plural(deals.length, 'deal')} in progress. `}
            <Link to="/pipeline">Open the pipeline</Link>.
          </p>
        </>
      )}
    </Card>
  );
}
