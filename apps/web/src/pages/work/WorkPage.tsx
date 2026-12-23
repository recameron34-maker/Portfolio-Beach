import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Option } from '@fluentui/react-components';
import type { WorkPage as Work, WorkWho } from '@pb/contracts';
import { privateMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  Toolbar,
} from '../../components/ui.js';
import { today } from '../../lib/day.js';
import { formatDate, lowerFirst, plural } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { useNextPlace } from '../book/next-place.js';
import { workQuery } from './api.js';
import {
  hiddenWords,
  mayWriteTasks,
  NOTHING,
  parseWorkSearch,
  secondPersonWords,
  summaryOf,
} from './list.js';
import type { WorkSearch } from './list.js';
import { TaskForm } from './TaskForm.js';
import { DoneTasks } from './Tasks.js';
import { kindWords } from './words.js';
import { WorkLines } from './WorkLines.js';
import './work.css';

const TITLE = 'My work';
const WHAT_STANDS_HERE =
  'What waits to be reviewed, valued, approved or answered stands here by the day it is due, worked out from the records each time the page is opened.';

const WHO: readonly { who: WorkWho; words: string }[] = [
  { who: 'mine', words: 'Mine' },
  { who: 'everyone', words: "Everyone's" },
  // Given to nobody yet, or to somebody who has left: it stands in no person's own list.
  { who: 'nobody', words: "Nobody's" },
];

function Filters({
  page,
  search,
  onSearch,
}: {
  page: Work;
  search: WorkSearch;
  onSearch: (search: WorkSearch) => void;
}): ReactNode {
  const who = search.who ?? 'mine';
  const kinds = page.kinds.filter((one) => one[who] > 0 || one.kind === search.kind);
  const every = `Every kind (${String(page.counts[who])})`;
  const words = (one: (typeof kinds)[number]): string =>
    `${kindWords(one.kind)} (${String(one[who])})`;
  const chosen = kinds.find(({ kind }) => kind === search.kind);
  return (
    <Toolbar>
      <div className="pb-segmented" role="group" aria-label="Whose work">
        {WHO.filter(
          (one) => one.who !== 'nobody' || who === 'nobody' || page.counts.nobody > 0,
        ).map((one) => (
          <button
            key={one.who}
            type="button"
            aria-pressed={who === one.who}
            onClick={() => onSearch(parseWorkSearch({ ...search, who: one.who }))}
          >
            {one.words} {page.counts[one.who]}
          </button>
        ))}
      </div>
      <Dropdown
        aria-label="Kind of work"
        className="pb-w-l"
        value={
          search.kind === undefined
            ? every
            : chosen === undefined
              ? `${kindWords(search.kind)} (0)`
              : words(chosen)
        }
        selectedOptions={[search.kind ?? '']}
        onOptionSelect={(_e, d) => onSearch(parseWorkSearch({ ...search, kind: d.optionValue }))}
      >
        <Option value="">{every}</Option>
        {kinds.map((one) => (
          <Option key={one.kind} value={one.kind} text={words(one)}>
            {words(one)}
          </Option>
        ))}
      </Dropdown>
    </Toolbar>
  );
}

/** Where nothing of a kind was found, whosever it was asked for. */
const NO_KIND: Readonly<Record<WorkWho, string>> = {
  mine: 'for you',
  everyone: 'on record',
  nobody: 'without somebody to do them',
};

function Nothing({ page, search }: { page: Work; search: WorkSearch }): ReactNode {
  const who = search.who ?? 'mine';
  if (search.kind !== undefined)
    return (
      <EmptyState
        title={`No ${lowerFirst(kindWords(search.kind))} ${NO_KIND[who]}`}
        detail={WHAT_STANDS_HERE}
        testId="work-empty"
      />
    );
  const others = who === 'mine' ? page.counts.everyone : 0;
  return (
    <>
      <EmptyState
        title={NOTHING[who]}
        detail={`${WHAT_STANDS_HERE}${others === 0 ? '' : ` ${plural(others, 'item')} ${others === 1 ? 'waits' : 'wait'} for somebody else: choose Everyone's to see ${others === 1 ? 'it' : 'them'}.`}`}
        testId="work-empty"
      />
      <AddFilesLine purpose="to start the book" without={['holding', 'commitment']} />
    </>
  );
}

function Body({
  page,
  search,
  roles,
  log,
}: {
  page: Work;
  search: WorkSearch;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const second = secondPersonWords(
    page.counts.secondPerson,
    // The owner of a private portal has a second seat to approve from (decision 0041, D5).
    privateMode && roles.includes('platform_admin'),
  );
  const hidden = hiddenWords(page.hidden);
  return (
    <>
      {second === null ? null : (
        <p className="pb-meta" data-testid="work-second">
          {second}
        </p>
      )}
      {page.lines.length === 0 ? <Nothing page={page} search={search} /> : null}
      <WorkLines lines={page.lines} roles={roles} today={page.asOf} log={log} />
      {page.more === 0 ? null : (
        <p className="pb-meta">
          {page.more} more are not shown. Choose a kind to see fewer at a time.
        </p>
      )}
      {hidden === null ? null : (
        <p className="pb-meta" data-testid="work-hidden">
          {hidden}
        </p>
      )}
    </>
  );
}

/**
 * My work (decision 0041 D32): everything over the whole book that waits for this person, or for
 * anybody, by the day it is due. The API works it out as it is asked for, by the rules each area
 * goes by, so it never disagrees with the page a line opens.
 */
export function WorkPage(): ReactNode {
  const search = useSearch({ from: '/app/work' });
  const navigate = useNavigate();
  const roles = useQuery(meQuery).data?.roles ?? [];
  const who = search.who ?? 'mine';
  const q = useQuery({
    ...workQuery({ who, kind: search.kind, on: today() }),
    placeholderData: keepPreviousData,
  });
  const log = useActionLog();
  const [adding, setAdding] = useState(false);
  const add = useId();
  useNextPlace(adding ? 1 : 0, [add]);
  const page = q.data;
  const writes = mayWriteTasks(roles);
  return (
    <>
      <PageHeader
        title={TITLE}
        {...(page === undefined
          ? {}
          : { meta: `As of ${formatDate(page.asOf)}. ${summaryOf(page, who)}.` })}
        {...(writes && !adding
          ? {
              actions: (
                <Button id={add} appearance="secondary" onClick={() => setAdding(true)}>
                  Add a task
                </Button>
              ),
            }
          : {})}
      />
      {adding ? (
        <Card panel testId="work-add">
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
          <UnavailableState error={q.error} subject="Your work" testId="work-unavailable" />
        ) : (
          <PageSkeleton rows={6} />
        )
      ) : (
        <>
          <Filters
            page={page}
            search={search}
            onSearch={(next) => void navigate({ to: '/work', search: next, replace: true })}
          />
          <Body page={page} search={search} roles={roles} log={log} />
          <DoneTasks about={null} roles={roles} log={log} />
        </>
      )}
    </>
  );
}
