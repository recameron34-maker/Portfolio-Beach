import { useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import { ChevronLeft16Regular, ChevronRight16Regular } from '@fluentui/react-icons';
import type { CalendarEntry, CalendarKind, CalendarPage, Person } from '@pb/contracts';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import {
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  Toolbar,
} from '../../components/ui.js';
import { today } from '../../lib/day.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { useNarrowScreen } from '../../lib/media.js';
import { useActionLog } from '../../lib/workflow.js';
import { peopleQuery } from '../work/api.js';
import { mayWriteTasks } from '../work/list.js';
import { TaskForm } from '../work/TaskForm.js';
import { calendarQuery } from './api.js';
import {
  entriesWords,
  hiddenWords,
  kindsIn,
  kindsOf,
  monthsFrom,
  periodWords,
  summaryOf,
} from './calendar.js';
import type { CalendarView } from './calendar.js';
import { DayList } from './DayList.js';
import type { Readers } from './DayList.js';
import { CALENDAR_MEDIA_TYPE, calendarFile, calendarFileName, forFile } from './file.js';
import { Month } from './Month.js';
import { listedDays, MINE, ofKinds, ofPerson, parseScheduleSearch } from './shown.js';
import type { ScheduleSearch } from './shown.js';
import { kindWords } from './words.js';
import './schedule.css';

const TITLE = 'Team schedule';
const WHAT_STANDS_HERE =
  'What has a day stands here, worked out from the records each time the page is opened: notices to pay, dates of deals, the papers, values and reports of each quarter, terms that end, and the tasks of each person.';

const VIEWS: readonly { view: CalendarView; words: string }[] = [
  { view: 'month', words: 'Month' },
  { view: 'list', words: 'List' },
];
/** How many months the list takes in at once. */
const SPANS = [
  { months: 1, words: '1 month' },
  { months: 3, words: '3 months' },
  { months: 12, words: '12 months' },
] as const;

type Go = (change: Partial<Record<keyof ScheduleSearch, string | number | undefined>>) => void;

/** From month to month, and between the ways to look at them. */
function Steps({
  page,
  month,
  view,
  months,
  go,
}: {
  page: CalendarPage;
  /** The month that was asked for last: two quick steps are two months, whatever is on screen. */
  month: string;
  view: CalendarView;
  months: number;
  go: Go;
}): ReactNode {
  const words = months === 1 ? 'month' : `${String(months)} months`;
  return (
    <Toolbar
      className="pb-schedule-steps"
      end={
        <div className="pb-segmented" role="group" aria-label="How to look at it">
          {VIEWS.map((one) => (
            <button
              key={one.view}
              type="button"
              aria-pressed={view === one.view}
              onClick={() => go({ view: one.view })}
            >
              {one.words}
            </button>
          ))}
        </div>
      }
    >
      <div className="pb-schedule-go">
        <Button
          size="small"
          appearance="subtle"
          icon={<ChevronLeft16Regular />}
          aria-label={`The ${words} before`}
          onClick={() => go({ month: monthsFrom(month, -months) })}
        />
        <Button size="small" appearance="secondary" onClick={() => go({ month: undefined })}>
          Today
        </Button>
        <Button
          size="small"
          appearance="subtle"
          icon={<ChevronRight16Regular />}
          aria-label={`The ${words} after`}
          onClick={() => go({ month: monthsFrom(month, months) })}
        />
      </div>
      <h2 className="pb-schedule-period" aria-live="polite">
        {periodWords(page)}
      </h2>
    </Toolbar>
  );
}

/** Whose days, of which kinds and, for the list, over how many months. */
function Filters({
  entries,
  search,
  kinds,
  view,
  team,
  me,
  go,
}: {
  /** Everything of the person that is looked at: what there is of each kind. */
  entries: readonly CalendarEntry[];
  search: ScheduleSearch;
  kinds: readonly CalendarKind[];
  view: CalendarView;
  team: readonly Person[];
  me: string | null;
  go: Go;
}): ReactNode {
  const { who = '', months = 1 } = search;
  const others = team.filter(({ id }) => id !== me);
  const whose = [
    { id: '', name: 'Everybody' },
    { id: MINE, name: 'Mine' },
    ...others,
    // An address can name somebody who has left the team since: it is said, and can be let go.
    ...(who === '' || who === MINE || others.some(({ id }) => id === who)
      ? []
      : [{ id: who, name: who === me ? 'Mine' : 'Somebody no longer on the team' }]),
  ];
  const there = kindsIn(entries, kinds);
  const [only] = kinds;
  return (
    <Toolbar>
      <Field>
        <Label htmlFor="schedule-who">For whom</Label>
        <Dropdown
          id="schedule-who"
          className="pb-w-m"
          value={whose.find(({ id }) => id === who)?.name ?? ''}
          selectedOptions={[who]}
          onOptionSelect={(_e, d) => go({ who: d.optionValue === '' ? undefined : d.optionValue })}
        >
          {whose.map(({ id, name }) => (
            <Option key={id} value={id} text={name}>
              {name}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field>
        <Label htmlFor="schedule-kinds">What</Label>
        <Dropdown
          id="schedule-kinds"
          className="pb-w-l"
          multiselect
          value={
            only === undefined
              ? 'Everything'
              : kinds.length === 1
                ? kindWords(only)
                : `${String(kinds.length)} kinds`
          }
          selectedOptions={[...kinds]}
          onOptionSelect={(_e, d) => go({ kinds: d.selectedOptions.join(',') })}
        >
          {there.map(({ kind, count }) => (
            <Option
              key={kind}
              value={kind}
              text={`${kindWords(kind)} (${String(count)})`}
            >{`${kindWords(kind)} (${String(count)})`}</Option>
          ))}
        </Dropdown>
      </Field>
      {view === 'list' ? (
        <Field>
          <Label htmlFor="schedule-months">How far</Label>
          <Dropdown
            id="schedule-months"
            className="pb-w-s"
            value={SPANS.find((span) => span.months === months)?.words ?? ''}
            selectedOptions={[String(months)]}
            onOptionSelect={(_e, d) => go({ months: d.optionValue })}
          >
            {SPANS.map((span) => (
              <Option key={span.months} value={String(span.months)}>
                {span.words}
              </Option>
            ))}
          </Dropdown>
        </Field>
      ) : null}
    </Toolbar>
  );
}

/** Nothing in these months: why, and the two ways on. */
function Nothing({
  period,
  whom,
  narrowed,
  onEverything,
  onAdd,
}: {
  period: string;
  /** Whose days were asked for, in the middle of the sentence. */
  whom: string | null;
  narrowed: boolean;
  onEverything: () => void;
  onAdd: (() => void) | null;
}): ReactNode {
  return (
    <>
      <EmptyState
        title={`Nothing${whom === null ? '' : ` for ${whom}`} in ${period}`}
        detail={WHAT_STANDS_HERE}
        testId="schedule-empty"
      />
      <span className="pb-command-buttons">
        {narrowed ? (
          <Button size="small" appearance="secondary" onClick={onEverything}>
            Show everybody and everything
          </Button>
        ) : null}
        {onAdd === null ? null : (
          <Button size="small" appearance="secondary" onClick={onAdd}>
            Add a task
          </Button>
        )}
      </span>
    </>
  );
}

/**
 * The team schedule (decision 0041 D32): what falls on which day over the whole book, as a month
 * and as a list, of everybody or of one person, and as a file for a calendar elsewhere. The days
 * are the records' own; nothing is entered here but a task.
 */
export function SchedulePage(): ReactNode {
  const search = useSearch({ from: '/app/schedule' });
  const navigate = useNavigate();
  const narrow = useNarrowScreen();
  const { userId: me = null, roles = [] } = useQuery(meQuery).data ?? {};
  const team = useQuery(peopleQuery).data?.items ?? [];
  const log = useActionLog();
  const [adding, setAdding] = useState(false);
  const view = search.view ?? (narrow ? 'list' : 'month');
  const months = view === 'list' ? (search.months ?? 1) : 1;
  const q = useQuery({
    ...calendarQuery({ month: search.month, months, on: today() }),
    // The months on screen stay until the next ones are there, under their own name.
    placeholderData: keepPreviousData,
  });
  const page = q.data;
  const go: Go = (change) =>
    void navigate({
      to: '/schedule',
      search: parseScheduleSearch({ ...search, ...change }),
      replace: true,
    });

  const kinds = kindsOf(search);
  const person = search.who === MINE ? me : (search.who ?? null);
  const theirs = page === undefined ? [] : ofPerson(page.entries, person);
  const entries = ofKinds(theirs, kinds);
  const open = forFile(entries);
  const writes = mayWriteTasks(roles);

  const save = (shown: CalendarPage): void => {
    const name = calendarFileName(shown);
    downloadBytes(name, calendarFile(entries, new Date()), CALENDAR_MEDIA_TYPE);
    log.record(
      'good',
      `${downloadStartedWords(name)}. It holds the ${open.length === 1 ? 'one entry' : entriesWords(open.length)} still open, for a calendar of your own: the day and the company, fund or manager, and no amount, no client and no words of a task.`,
    );
  };

  return (
    <>
      <PageHeader
        title={TITLE}
        {...(page === undefined ? {} : { meta: `${periodWords(page)}. ${summaryOf(entries)}.` })}
        actions={
          <>
            {page === undefined || open.length === 0 ? null : (
              <Button appearance="secondary" onClick={() => save(page)}>
                Calendar file
              </Button>
            )}
            {writes && !adding ? (
              <Button appearance="secondary" onClick={() => setAdding(true)}>
                Add a task
              </Button>
            ) : null}
          </>
        }
      />
      {adding ? (
        <Card panel testId="schedule-add">
          <SectionHeader>Add a task</SectionHeader>
          <TaskForm
            {...(page === undefined ? {} : { asOf: page.asOf })}
            log={log}
            onDone={() => setAdding(false)}
            onCancel={() => setAdding(false)}
          />
        </Card>
      ) : null}
      {page === undefined ? (
        q.isError ? (
          <UnavailableState
            error={q.error}
            subject="The team schedule"
            testId="schedule-unavailable"
          />
        ) : (
          <PageSkeleton rows={6} />
        )
      ) : (
        <Shown
          page={page}
          entries={entries}
          theirs={theirs}
          search={search}
          kinds={kinds}
          view={view}
          months={months}
          readers={{ me, team, today: page.asOf }}
          busy={q.isPlaceholderData}
          go={go}
          onAdd={writes && !adding ? () => setAdding(true) : null}
        />
      )}
      <div className="pb-work-status">
        <ActionStatus latest={log.latest} testId="schedule-status" />
      </div>
    </>
  );
}

/** The months that were asked for, as they are looked at. */
function Shown({
  page,
  entries,
  theirs,
  search,
  kinds,
  view,
  months,
  readers,
  busy,
  go,
  onAdd,
}: {
  page: CalendarPage;
  entries: readonly CalendarEntry[];
  theirs: readonly CalendarEntry[];
  search: ScheduleSearch;
  kinds: readonly CalendarKind[];
  view: CalendarView;
  months: number;
  readers: Readers;
  busy: boolean;
  go: Go;
  onAdd: (() => void) | null;
}): ReactNode {
  const { me, team, today: day } = readers;
  const hidden = hiddenWords(page.hidden);
  const whom =
    search.who === undefined
      ? null
      : search.who === MINE || search.who === me
        ? 'you'
        : (team.find(({ id }) => id === search.who)?.name ?? 'somebody no longer on the team');
  return (
    <>
      <Steps
        page={page}
        month={search.month ?? page.asOf.slice(0, 7)}
        view={view}
        months={months}
        go={go}
      />
      <Filters
        entries={theirs}
        search={search}
        kinds={kinds}
        view={view}
        team={team}
        me={me}
        go={go}
      />
      <div aria-busy={busy} className="pb-schedule-body" data-testid="schedule-body">
        {entries.length === 0 ? (
          <Nothing
            period={periodWords(page)}
            whom={whom}
            narrowed={search.who !== undefined || kinds.length > 0}
            onEverything={() => go({ who: undefined, kinds: undefined })}
            onAdd={onAdd}
          />
        ) : view === 'month' ? (
          <Month month={page.from.slice(0, 7)} entries={entries} readers={readers} />
        ) : (
          <DayList key={page.from} days={listedDays(entries, page.from, day)} readers={readers} />
        )}
      </div>
      {page.more === 0 ? null : (
        <p className="pb-meta">{page.more} more are not shown. Choose fewer months to see them.</p>
      )}
      {hidden === null ? null : (
        <p className="pb-meta" data-testid="schedule-hidden">
          {hidden}
        </p>
      )}
    </>
  );
}
