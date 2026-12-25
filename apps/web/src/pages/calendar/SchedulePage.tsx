import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import { Add16Regular, ChevronLeft16Regular, ChevronRight16Regular } from '@fluentui/react-icons';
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
import { formatDate, lowerFirst } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { useNextPlace } from '../book/next-place.js';
import { peopleQuery } from '../work/api.js';
import { mayWriteTasks } from '../work/list.js';
import { TaskForm } from '../work/TaskForm.js';
import { calendarQuery } from './api.js';
import {
  aroundOf,
  duringWords,
  entriesIn,
  entriesWords,
  hiddenWords,
  kindsIn,
  kindsOf,
  MINE,
  monthsListed,
  parseCalendarSearch,
  periodOf,
  periodWords,
  stepped,
  summaryOf,
  turned,
} from './calendar.js';
import type { CalendarSearch, CalendarView, Period } from './calendar.js';
import { DayList } from './DayList.js';
import type { Readers } from './DayList.js';
import { EntryPanel } from './EntryPanel.js';
import type { OpenedEntry } from './EntryPanel.js';
import { CALENDAR_MEDIA_TYPE, calendarFile, calendarFileName, forFile } from './file.js';
import { Month } from './Month.js';
import { PastePanel } from './PastePanel.js';
import { listedDays, nearestTo, nextWords, ofKinds, ofPerson } from './shown.js';
import { Week } from './Week.js';
import { GONE, kindWords } from './words.js';
import './schedule.css';

const TITLE = 'Team schedule';
const WHAT_STANDS_HERE =
  'What has a day stands here, worked out from the records each time the page is opened: notices to pay, dates of deals, the papers, values and reports of each quarter, terms and loans that end, and the tasks of each person. Meetings, trips and time away are what the team adds.';

const VIEWS: readonly { view: CalendarView; words: string }[] = [
  { view: 'week', words: 'Week' },
  { view: 'month', words: 'Month' },
  { view: 'list', words: 'List' },
];
/** How many months the list takes in at once. */
const SPANS = [
  { months: 1, words: '1 month' },
  { months: 3, words: '3 months' },
  { months: 12, words: '12 months' },
] as const;

/** The days on screen by their name: where the keyboard goes on when what it was on is gone. */
const PERIOD_ID = 'schedule-period';

type Go = (change: Partial<Record<keyof CalendarSearch, string | number | undefined>>) => void;

/** From week to week or month to month, and between the ways to look at them. */
function Steps({
  period,
  search,
  view,
  day,
  go,
}: {
  /** The days on screen. */
  period: Period;
  /** Steps go on from what was asked for last: two quick ones are two weeks, whatever is on screen. */
  search: CalendarSearch;
  view: CalendarView;
  day: string;
  go: Go;
}): ReactNode {
  const { months } = periodOf(search, view, day);
  const words = view === 'week' ? 'week' : months === 1 ? 'month' : `${String(months)} months`;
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
              onClick={() => go(turned(search, view, one.view, day))}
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
          onClick={() => go(stepped(search, view, day, -1))}
        />
        <Button
          size="small"
          appearance="secondary"
          onClick={() => go({ week: undefined, month: undefined })}
        >
          Today
        </Button>
        <Button
          size="small"
          appearance="subtle"
          icon={<ChevronRight16Regular />}
          aria-label={`The ${words} after`}
          onClick={() => go(stepped(search, view, day, 1))}
        />
      </div>
      <h2 id={PERIOD_ID} className="pb-schedule-period" aria-live="polite" tabIndex={-1}>
        {periodWords(period)}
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
  search: CalendarSearch;
  kinds: readonly CalendarKind[];
  view: CalendarView;
  team: readonly Person[];
  me: string | null;
  go: Go;
}): ReactNode {
  const { who = '' } = search;
  const months = monthsListed(search);
  const others = team.filter(({ id }) => id !== me);
  const whose = [
    { id: '', name: 'Everybody' },
    { id: MINE, name: 'Mine' },
    ...others,
    // An address can name somebody who has left the team since: it is said, and can be let go.
    ...(who === '' || who === MINE || others.some(({ id }) => id === who)
      ? []
      : [{ id: who, name: who === me ? 'Mine' : GONE }]),
  ];
  const there = kindsIn(entries, kinds);
  const [only] = kinds;
  return (
    <Toolbar className="pb-schedule-filters">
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

/** What can be put on the schedule from here; null for a reader who cannot, and while it is done. */
interface Adds {
  entry: (() => void) | null;
  task: (() => void) | null;
}

/** What is nearest to days with nothing on them, each a button that goes to its day. */
function Nearest({
  around,
  period,
  whom,
  readers: { team, me },
  onDay,
}: {
  /** The months around these days, and of them what was asked for. */
  around: Pick<CalendarPage, 'to' | 'entries'>;
  period: Period;
  whom: string | null;
  readers: Readers;
  onDay: (day: string) => void;
}): ReactNode {
  const { next, open } = nearestTo(around.entries, period);
  const [first] = open;
  const whose = whom === null ? '' : ` for ${whom}`;
  return (
    <div className="pb-schedule-nearest" data-testid="schedule-nearest">
      {next === null ? (
        <p>{`Nothing${whose} in the months after these days either, up to ${formatDate(around.to)}.`}</p>
      ) : (
        <button type="button" className="pb-btn-quiet" onClick={() => onDay(next.on)}>
          {`Next${whose}: ${nextWords(next, team, me)}`}
        </button>
      )}
      {first === undefined ? null : (
        <button type="button" className="pb-btn-quiet" onClick={() => onDay(first.on)}>
          {`${entriesWords(open.length)}${whose} before these days ${open.length === 1 ? 'is' : 'are'} still open`}
        </button>
      )}
    </div>
  );
}

/** Nothing on these days: what is nearest to them, why, and the ways on. */
function Nothing({
  period,
  whom,
  narrowed,
  onEverything,
  adds,
  children,
}: {
  period: Period;
  /** Whose days were asked for, in the middle of the sentence. */
  whom: string | null;
  narrowed: boolean;
  onEverything: () => void;
  adds: Adds;
  children: ReactNode;
}): ReactNode {
  return (
    <Card>
      <EmptyState
        title={`Nothing${whom === null ? '' : ` for ${whom}`} ${duringWords(period)}`}
        detail={WHAT_STANDS_HERE}
        testId="schedule-empty"
      >
        {children}
      </EmptyState>
      <span className="pb-command-buttons">
        {narrowed ? (
          <Button size="small" appearance="secondary" onClick={onEverything}>
            Show everybody and everything
          </Button>
        ) : null}
        {adds.entry === null ? null : (
          <Button size="small" appearance="secondary" onClick={adds.entry}>
            Add to the schedule
          </Button>
        )}
        {adds.task === null ? null : (
          <Button size="small" appearance="secondary" onClick={adds.task}>
            Add a task
          </Button>
        )}
      </span>
    </Card>
  );
}

/** Some days, the answer that has all of them, and how they are looked at. */
interface Screen {
  page: CalendarPage;
  period: Period;
  view: CalendarView;
}

/** The last one there was, while the next is on its way. */
function useKept<T>(now: T | null): T | null {
  const [kept, setKept] = useState(now);
  if (now !== null && now !== kept) setKept(now);
  return now ?? kept;
}

/**
 * The days that were asked for, and those on screen: they stay, under their own name, until the
 * next ones are there. Which day today is the answer says and not the browser, so where the address
 * names no week or month the portal is asked for its own month, and once more where the week of
 * today goes on into another.
 */
function useScreen(
  search: CalendarSearch,
  view: CalendarView,
): { screen: Screen | null; asked: Period; isBusy: boolean; error: unknown } {
  const on = today();
  const isNamed = (view === 'week' ? search.week : search.month) !== undefined;
  const months = view === 'list' ? monthsListed(search) : 1;
  const own = useQuery({ ...calendarQuery({ months, on }), enabled: !isNamed });
  const { from, to, month, months: many } = periodOf(search, view, own.data?.asOf ?? on);
  const isOwn = !isNamed && own.data !== undefined && own.data.from <= from && to <= own.data.to;
  const other = useQuery({
    ...calendarQuery({ month, months: many, on }),
    enabled: isNamed || (own.data !== undefined && !isOwn),
  });
  const { data, error } = isOwn || (!isNamed && own.data === undefined) ? own : other;
  const next = useMemo(
    () =>
      data === undefined ? null : { page: data, period: { from, to, month, months: many }, view },
    [data, from, to, month, many, view],
  );
  return {
    screen: useKept(next),
    asked: { from, to, month, months: many },
    isBusy: next === null,
    error: data === undefined ? error : null,
  };
}

/**
 * The team schedule (decision 0041 D32 and D50): what falls on which day over the whole book, and
 * what the team puts there itself, as a week with a row for each person, as a month and as a list,
 * of everybody or of one person, and as a file for a calendar elsewhere.
 */
export function SchedulePage(): ReactNode {
  const search = useSearch({ from: '/app/schedule' });
  const navigate = useNavigate();
  const { userId: me = null, roles = [] } = useQuery(meQuery).data ?? {};
  const people = useQuery(peopleQuery);
  const team = people.data?.items ?? [];
  const log = useActionLog();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<OpenedEntry | null>(null);
  const [pasting, setPasting] = useState(false);
  const view = search.view ?? 'week';
  const { screen, asked, isBusy, error } = useScreen(search, view);
  const go: Go = (change) =>
    void navigate({
      to: '/schedule',
      search: parseCalendarSearch({ ...search, ...change }),
      replace: true,
    });

  const kinds = kindsOf(search);
  const person = search.who === MINE ? me : (search.who ?? null);
  const theirs =
    screen === null ? [] : ofPerson(entriesIn(screen.page.entries, screen.period), person);
  const entries = ofKinds(theirs, kinds);
  const open = forFile(entries);
  // Which day today is the portal says: nothing is begun from here before it has, or cannot.
  const writes = mayWriteTasks(roles) && (screen !== null || error !== null);
  const day = screen?.page.asOf ?? today();
  // A new entry begins today, or on the first day on screen when today is not one of them.
  const { from, to } = screen?.period ?? asked;
  const isEmpty = screen !== null && entries.length === 0;
  const addTask = useId();
  useNextPlace(adding ? 1 : 0, [addTask]);
  // An entry can go after its panel has closed and given the keyboard back to it.
  useNextPlace(entries.length, [PERIOD_ID]);
  const around = useQuery({
    ...calendarQuery({ ...aroundOf(screen?.period ?? asked), on: today() }),
    enabled: isEmpty,
  });
  const isBare = isEmpty && screen.page.entries.length + (around.data?.entries.length ?? 1) === 0;
  const adds: Adds = {
    entry: writes ? () => setOpened({ id: null, on: from <= day && day <= to ? day : from }) : null,
    task: writes && !adding ? () => setAdding(true) : null,
  };
  const failed = error ?? people.error;

  const save = ({ page, period }: Screen): void => {
    const name = calendarFileName(period);
    downloadBytes(
      name,
      calendarFile(entries, { at: new Date(), zone: page.zone, team }),
      CALENDAR_MEDIA_TYPE,
    );
    log.record(
      'good',
      `${downloadStartedWords(name)}. It holds the ${open.length === 1 ? 'one entry' : entriesWords(open.length)} still open, for a calendar of your own. Of a record it says the day and the company, fund or manager, and no amount, no client and no words of a task; of what the team wrote the title, the place and the hours, and never the note.`,
    );
  };

  return (
    <>
      <PageHeader
        title={TITLE}
        {...(screen === null
          ? {}
          : { meta: `${isBare ? 'Nothing on record' : summaryOf(entries)}.` })}
        actions={
          <>
            {screen === null || open.length === 0 ? null : (
              <Button appearance="secondary" onClick={() => save(screen)}>
                Calendar file
              </Button>
            )}
            {writes && !people.isPending ? (
              <Button appearance="secondary" onClick={() => setPasting(true)}>
                Paste from Excel
              </Button>
            ) : null}
            {adds.task === null ? null : (
              <Button id={addTask} appearance="secondary" onClick={adds.task}>
                Add a task
              </Button>
            )}
            {adds.entry === null ? null : (
              <Button appearance="primary" icon={<Add16Regular />} onClick={adds.entry}>
                Add to the schedule
              </Button>
            )}
          </>
        }
      />
      {adding ? (
        <Card panel testId="schedule-add">
          <SectionHeader>Add a task</SectionHeader>
          <TaskForm
            {...(screen === null ? {} : { asOf: screen.page.asOf })}
            log={log}
            onDone={() => setAdding(false)}
            onCancel={() => setAdding(false)}
          />
        </Card>
      ) : null}
      {failed === null && (screen === null || people.isPending) ? (
        <PageSkeleton rows={6} />
      ) : (
        <>
          <Steps
            period={failed === null && screen !== null ? screen.period : asked}
            search={search}
            view={view}
            day={day}
            go={go}
          />
          {screen === null ? null : (
            <Filters
              entries={theirs}
              search={search}
              kinds={kinds}
              view={view}
              team={team}
              me={me}
              go={go}
            />
          )}
          {failed !== null || screen === null ? (
            <UnavailableState
              error={failed}
              subject="The team schedule"
              testId="schedule-unavailable"
            />
          ) : (
            <Shown
              screen={screen}
              entries={entries}
              around={around}
              search={search}
              person={person}
              isNarrowed={person !== null || kinds.length > 0}
              readers={{ me, team, today: day, onOpen: setOpened }}
              isBusy={isBusy}
              go={go}
              adds={adds}
            />
          )}
        </>
      )}
      <div className="pb-work-status">
        <ActionStatus latest={log.latest} testId="schedule-status" />
      </div>
      {opened === null ? null : (
        <EntryPanel
          key={`${opened.id ?? 'new'} ${opened.on}`}
          opened={opened}
          onSaid={log.record}
          onClosed={() => setOpened(null)}
          onFocusLost={() => document.getElementById(PERIOD_ID)?.focus({ preventScroll: true })}
        />
      )}
      {pasting ? (
        <PastePanel
          team={team}
          today={day}
          onSaid={log.record}
          onClosed={() => setPasting(false)}
        />
      ) : null}
    </>
  );
}

/** The days on screen, as they are looked at. */
function Shown({
  screen: { page, period, view },
  entries,
  around: { data: around, isPending: isLooking },
  search,
  person,
  isNarrowed,
  readers,
  isBusy,
  go,
  adds,
}: {
  screen: Screen;
  entries: readonly CalendarEntry[];
  /** The months around these days, which are asked for when there is nothing on them. */
  around: { data: CalendarPage | undefined; isPending: boolean };
  search: CalendarSearch;
  /** Whose days; null for everybody's. */
  person: string | null;
  /** Something of these days is not shown, because less was asked for. */
  isNarrowed: boolean;
  readers: Readers;
  isBusy: boolean;
  go: Go;
  adds: Adds;
}): ReactNode {
  const { me, team, today: day } = readers;
  const hidden = hiddenWords(page.hidden);
  const whom =
    person === null
      ? null
      : person === me
        ? 'you'
        : (team.find(({ id }) => id === person)?.name ?? lowerFirst(GONE));
  return (
    <>
      <div aria-busy={isBusy} className="pb-schedule-body" data-testid="schedule-body">
        {entries.length === 0 ? (
          <Nothing
            period={period}
            whom={whom}
            narrowed={isNarrowed}
            onEverything={() => go({ who: undefined, kinds: undefined })}
            adds={adds}
          >
            {around !== undefined ? (
              <Nearest
                around={{
                  to: around.to,
                  entries: ofKinds(ofPerson(around.entries, person), kindsOf(search)),
                }}
                period={period}
                whom={whom}
                readers={readers}
                onDay={(on) => go(view === 'week' ? { week: on } : { month: on.slice(0, 7) })}
              />
            ) : isLooking ? (
              <p className="pb-meta pb-schedule-looking">Looking for what comes next</p>
            ) : null}
          </Nothing>
        ) : view === 'week' ? (
          <Week entries={entries} monday={period.from} person={person} readers={readers} />
        ) : view === 'month' ? (
          <Month month={period.month} entries={entries} readers={readers} />
        ) : (
          <DayList
            key={period.from}
            days={listedDays(entries, period.from, day)}
            readers={readers}
          />
        )}
      </div>
      {page.more === 0 ? null : (
        <p className="pb-meta">
          {page.more} more are not shown.
          {view === 'list' && monthsListed(search) > 1 ? ' Choose fewer months to see them.' : null}
        </p>
      )}
      {hidden === null ? null : (
        <p className="pb-meta" data-testid="schedule-hidden">
          {hidden}
        </p>
      )}
    </>
  );
}
