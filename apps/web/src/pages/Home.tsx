import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type {
  AnalyticsSummary,
  CapitalNoticePage,
  CapitalNoticeRow,
  Watchlist,
  WatchlistItem,
} from '@pb/contracts';
import {
  analyticsQuery,
  capitalNoticesQuery,
  dataHealthQuery,
  meQuery,
  watchlistQuery,
} from '../app/queries.js';
import { HorizontalBars, knownRuns, Sparkline } from '../components/charts/index.js';
import { CoverageNote } from '../components/CoverageNote.js';
import { NavTrendCard } from '../components/NavTrendCard.js';
import { roleWords } from '../components/people.js';
import { PreviewGuide } from '../components/PreviewGuide.js';
import { UnavailableState } from '../components/UnavailableState.js';
import { WatchLimits } from '../components/WatchLimits.js';
import { TableWrap } from '../components/TableWrap.js';
import {
  Badge,
  Card,
  CheckList,
  EmptyState,
  NumCell,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  StatTile,
} from '../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatMoneyMIn,
  irrDisplay,
  labelOf,
  plural,
} from '../lib/format.js';
import { inBookCurrency } from '../lib/currency-words.js';
import { irrFlagHint, watchFlagLabel } from '../lib/labels.js';
import { isSettled, noticeState, paymentNote } from '../lib/notices.js';
import { leftOutNote, NAV_BASIS, POOLED_IRR_BASIS, salesInNav } from '../lib/value-words.js';
import { usePreviewGuide } from '../lib/preview-guide.js';
import { homeChoice, homeRows } from '../lib/home-cards.js';
import type { HomeSection } from '../lib/home-cards.js';
import { DEFAULT_HOME, focusOf } from '../lib/role-focus.js';
import type { RoleFocus, WorkLink } from '../lib/role-focus.js';
import { tableFile } from '../lib/table-file.js';
import { largestByNav } from './analytics/helpers.js';
import { NextToAdd } from './book/NextToAdd.js';
import { POSITIONS, useNoneOnRecord } from './book/nothing-on-record.js';
import { RowsWaiting } from './book/RowsWaiting.js';
import { StartHere } from './book/StartHere.js';
import { attentionFile } from './capital/notice-files.js';
import { dataCheckRows } from './data-display.js';
import { ComingCard, DealsCard, WaitingCard } from './home/MoreCards.js';
import { NextStepsCard } from './notes/NextStepsCard.js';
import { FLAGGED } from './portfolio/watchlist-files.js';
import { balanceTiles } from '../lib/tiles.js';
import { checkedCount, cleanTitle, cleanWords, WHERE_ON_RECORD } from '../lib/watch-words.js';

/** What gives Home something to show: with none of it the page leads with how to fill the portal. */
const SHOWS_FROM = [...POSITIONS, 'notice'] as const;

/** Rows the dashboard shows before pointing at the full list. */
const ATTENTION_ROWS = 8;
const NOTICE_ROWS = 6;

/** Numbers feed chart geometry only; every displayed figure is formatted from the API's decimal string. */
const toNumber = (value: string | null): number | null => (value === null ? null : Number(value));

function Tiles({ summary }: { summary: AnalyticsSummary }): ReactNode {
  const a = summary.active;
  // The NAV is of every position, as its trend and its parts are: what is still owed on a sale is
  // in all three.
  const sales = salesInNav(summary);
  // The sparkline shows the latest unbroken run of calculable quarters only, so it never draws
  // across a quarter whose NAV is not calculable and its label counts what it shows.
  const series = summary.navSeries.map((p) => toNumber(p.value));
  const latestRun = knownRuns(series).at(-1) ?? [];
  const navPoints = latestRun.at(-1)?.i === series.length - 1 ? latestRun.map((p) => p.v) : [];
  // Seven cells: one row from about 1100px, four and three below that, two on a phone. Each hint
  // names the figure's basis; how the figure is worked out is under the pointer.
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles pb-home-figures" data-testid="home-tiles">
        <StatTile label="Active positions" value={String(summary.activeInvestments)} />
        <StatTile
          label="Invested capital"
          value={formatMoneyM(a.invested)}
          hint="Active positions"
        />
        <StatTile
          label="Current NAV"
          value={formatMoneyM(summary.totals.nav)}
          hint={sales === null ? 'Locked marks' : `Includes ${sales}`}
          title={NAV_BASIS}
          figure={
            navPoints.length >= 2 ? (
              <Sparkline
                values={navPoints}
                label={`NAV trend over the last ${navPoints.length} quarters`}
              />
            ) : undefined
          }
        />
        <StatTile
          label="Gross MOIC"
          value={formatMoic(a.grossMoic)}
          hint="Pooled"
          title="(distributions + NAV) / invested"
        />
        <StatTile
          label="DPI"
          value={formatMoic(a.dpi)}
          hint="Pooled"
          title="Distributions / invested"
        />
        <StatTile
          label="TVPI"
          value={formatMoic(a.tvpi)}
          hint="Pooled"
          title="Total value / invested"
        />
        <StatTile
          label="Gross IRR"
          value={irrDisplay(a)}
          hint={irrFlagHint(a.irrFlag) ?? 'Pooled, XIRR'}
          title={POOLED_IRR_BASIS}
        />
      </div>
      <CoverageNote metrics={a} />
      {a.coverage === null ? null : <NextToAdd />}
    </>
  );
}

function AttentionRow({ item }: { item: WatchlistItem }): ReactNode {
  return (
    <tr>
      <td>
        <Link to="/portfolio/$id" params={{ id: item.investmentId }}>
          {item.companyName}
        </Link>
        <span className="pb-cell-sub">{item.vehicleName}</span>
      </td>
      <td>
        <span className="pb-marker-row">
          {item.flags.map((f) => (
            <span key={f.code} title={f.message}>
              <Badge tone={f.severity}>{watchFlagLabel(f.code)}</Badge>
            </span>
          ))}
        </span>
      </td>
    </tr>
  );
}

/**
 * The watchlist's counts in one line of dots for the section's aside. A clean list has no zeros
 * before its count: they would be read as something to look into. A position without figures is
 * counted apart, for nobody knows whether it is clear.
 */
function AttentionCounts({ list }: { list: Watchlist }): ReactNode {
  const { bad, watch, clear, unknown } = list.counts;
  const flagged = list.items.length > 0;
  return (
    <span className="pb-count-dots">
      {flagged ? (
        <>
          <Badge tone={bad > 0 ? 'bad' : 'neutral'}>
            {bad} {bad === 1 ? 'needs' : 'need'} action
          </Badge>
          <Badge tone={watch > 0 ? 'watch' : 'neutral'}>{watch} watch</Badge>
        </>
      ) : null}
      {flagged || clear > 0 ? (
        <Badge tone={clear > 0 ? 'good' : 'neutral'}>
          {flagged || unknown > 0 ? clear : plural(clear, 'position')} clear
        </Badge>
      ) : null}
      {unknown > 0 ? <Badge>{unknown} without figures</Badge> : null}
    </span>
  );
}

/**
 * The flagged positions, or that there are none: then how many were checked and against which
 * limits, so a clean book is told from one nobody looked at.
 */
function AttentionBody({ data }: { data: Watchlist }): ReactNode {
  const shown = data.items.slice(0, ATTENTION_ROWS);
  const checked = checkedCount(data);
  const link = <Link to="/portfolio/watchlist">Open the watchlist</Link>;
  if (shown.length === 0)
    return (
      <>
        <EmptyState title={cleanTitle(data)} detail={cleanWords(data, true)} />
        {checked === 0 ? null : <WatchLimits list={data} columns={1} />}
        <p className="pb-meta">
          {checked === 0 ? '' : `${WHERE_ON_RECORD} `}
          {link} for everything that raises a flag
          {data.counts.unknown === 0 ? '' : ' and the positions without figures'}.
        </p>
      </>
    );
  return (
    <>
      <TableWrap
        label="Flagged positions"
        file={tableFile('flagged', FLAGGED, data.items, { asOf: data.asOf })}
      >
        <table className="pb-table" aria-label="Flagged positions">
          <thead>
            <tr>
              <th>Company</th>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <AttentionRow key={item.investmentId} item={item} />
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-meta">
        {data.items.length} of {plural(checked, 'position')} flagged as of {formatDate(data.asOf)}.{' '}
        {link}
        {data.items.length > shown.length
          ? ` for all ${data.items.length} of them.`
          : ' for the limits and every flag.'}
      </p>
    </>
  );
}

function AttentionCard(): ReactNode {
  const q = useQuery({ ...watchlistQuery, placeholderData: keepPreviousData });
  return (
    <Card testId="home-attention">
      <SectionHeader aside={q.data !== undefined ? <AttentionCounts list={q.data} /> : undefined}>
        Attention
      </SectionHeader>
      {q.isPending ? <RowsSkeleton rows={4} label="Loading the watchlist" /> : null}
      {q.isError ? <UnavailableState inline error={q.error} subject="The watchlist" /> : null}
      {q.data !== undefined ? <AttentionBody data={q.data} /> : null}
    </Card>
  );
}

/** One notice still to be paid or received; `known` says beside its date what is known of its payment. */
function NoticeRow({
  notice: n,
  known,
}: {
  notice: CapitalNoticeRow;
  known: string | null;
}): ReactNode {
  const { word, tone } = noticeState(n.state);
  const isOverdue = n.daysToDue < 0;
  return (
    <tr>
      <td>
        <Link to="/capital-activity/$id" params={{ id: n.id }}>
          {labelOf(n.noticeType)}
        </Link>
        <span className="pb-cell-sub">{n.companyName ?? n.sponsorFundName ?? n.vehicleName}</span>
      </td>
      <td className="pb-nowrap">
        <span className="pb-marker-row">
          <span className={isOverdue ? 'pb-overdue-date' : undefined}>{formatDate(n.dueDate)}</span>
          {isOverdue ? <Badge tone="bad">Overdue</Badge> : null}
        </span>
        {known === null ? null : <span className="pb-cell-sub">{known}</span>}
      </td>
      <NumCell>{formatMoneyMIn(n.amount, n.currency)}</NumCell>
      <td>
        <Badge tone={tone}>{word}</Badge>
      </td>
    </tr>
  );
}

/** What is still to be paid or received: a notice whose money has moved is done, and is not here. */
function NoticesBody({ page }: { page: CapitalNoticePage }): ReactNode {
  const due = page.attention.filter((n) => !isSettled(n.state));
  const rows = due.slice(0, NOTICE_ROWS);
  if (rows.length === 0) {
    return (
      <EmptyState
        title="Nothing due"
        detail={`No notice waits for its payment as of ${formatDate(page.asOf)}.`}
      />
    );
  }
  return (
    <>
      <TableWrap
        label="Capital activity in flight or due soon"
        file={attentionFile(due, page, 'notice')}
      >
        <table className="pb-table" aria-label="Capital activity in flight or due soon">
          <thead>
            <tr>
              <th>Notice</th>
              <th>Due</th>
              <th className="num">Amount</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => (
              <NoticeRow key={n.id} notice={n} known={paymentNote(n, page)} />
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-meta">
        <Link to="/capital-activity">Open capital activity</Link>
        {due.length > rows.length
          ? ` for all ${due.length} notices in flight or due soon.`
          : ' for every notice.'}
      </p>
    </>
  );
}

function CapitalActivityCard(): ReactNode {
  const q = useQuery({ ...capitalNoticesQuery({}), placeholderData: keepPreviousData });
  return (
    <Card testId="home-capital">
      <SectionHeader
        aside={
          q.data !== undefined
            ? `Alerts ${plural(q.data.alertDaysBeforeDue, 'day')} before due`
            : undefined
        }
      >
        Capital activity
      </SectionHeader>
      {q.isPending ? <RowsSkeleton rows={4} label="Loading capital notices" /> : null}
      {q.isError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="Capital activity"
          testId="home-capital-unavailable"
        />
      ) : null}
      {q.data !== undefined ? <NoticesBody page={q.data} /> : null}
    </Card>
  );
}

/** Bars a card of Home draws; Analytics has every one of them. */
const MOST_BARS = 12;

/** The NAV by vehicle, by sector or by sponsor. The chart's title is its section's heading. */
function ExposureCard({ summary, by }: { summary: AnalyticsSummary; by: ExposureBy }): ReactNode {
  const { of, one, testId } = EXPOSURES[by];
  const title = `Exposure by ${one}`;
  const buckets = summary.exposures[of];
  // A book has as many sponsors as it likes: the card shows the largest, and says how many.
  const most = buckets.length > MOST_BARS;
  const shown = most
    ? [...buckets].sort((a, b) => Number(b.nav ?? '0') - Number(a.nav ?? '0')).slice(0, MOST_BARS)
    : buckets;
  const leftOut = leftOutNote(buckets, false);
  return (
    <Card>
      {buckets.length === 0 ? (
        <>
          <SectionHeader>{title}</SectionHeader>
          <EmptyState
            title="No active positions"
            detail="Exposure appears once positions are active."
          />
        </>
      ) : (
        <>
          <HorizontalBars
            title={title}
            heading
            subtitle={NAV_BASIS}
            data={shown.map((b) => ({
              label: b.label,
              value: Number(b.nav ?? '0'),
              display: formatMoneyM(b.nav),
            }))}
            kind="money"
            valueColumn="NAV"
            summary={`NAV by ${one} across ${plural(buckets.length, one)}; ${largestByNav(buckets)}.`}
            testId={testId}
          />
          {most ? (
            <p className="pb-meta">
              The {MOST_BARS} largest of {plural(buckets.length, one)}.{' '}
              <Link to="/analytics">Open Analytics</Link> for all of them.
            </p>
          ) : null}
          {leftOut !== null ? (
            <p className="pb-meta" data-testid={`${testId}-left-out`}>
              {leftOut}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}
type ExposureBy = 'exposure' | 'sectors' | 'sponsors';
const EXPOSURES = {
  exposure: { of: 'vehicle', one: 'vehicle', testId: 'home-exposure' },
  sectors: { of: 'sector', one: 'sector', testId: 'home-sectors' },
  sponsors: { of: 'sponsor', one: 'sponsor', testId: 'home-sponsors' },
} as const satisfies Record<
  ExposureBy,
  { of: keyof AnalyticsSummary['exposures']; one: string; testId: string }
>;

function DataHealthCard(): ReactNode {
  const health = useQuery({ ...dataHealthQuery, placeholderData: keepPreviousData });
  return (
    <Card>
      <SectionHeader>Data health</SectionHeader>
      {health.isPending ? <RowsSkeleton rows={3} label="Loading data health" /> : null}
      {health.isError ? (
        <UnavailableState inline error={health.error} subject="Data health" />
      ) : null}
      {health.data !== undefined ? (
        <>
          <CheckList label="Data checks" rows={dataCheckRows(health.data).slice(0, 3)} />
          <p className="pb-meta">
            <Link to="/data/health">Open data health</Link> for every check.
          </p>
        </>
      ) : null}
    </Card>
  );
}

/**
 * The work of the signed-in role, first on the page: what the role does here in a sentence, and
 * a link to each place it does it (config/role_focus.json). It orders and describes; what a
 * person may open or change is the API's to decide.
 */
/** Places to go, one a row: the link, then what is there on the same line. */
function WorkList({ links, label }: { links: readonly WorkLink[]; label: string }): ReactNode {
  return (
    <ul className="pb-home-work" aria-label={label}>
      {links.map((link) => (
        <li key={link.to}>
          <Link to={link.to}>{link.label}</Link>
          <span className="pb-home-work-what">{link.what}</span>
        </li>
      ))}
    </ul>
  );
}

function WorkCard({ focus }: { focus: RoleFocus }): ReactNode {
  return (
    <Card testId="home-work">
      <SectionHeader aside={focus.area}>Your work</SectionHeader>
      <p className="pb-meta pb-home-work-does" data-testid="home-work-does">
        {focus.does}
      </p>
      <WorkList links={focus.work} label="Your work" />
    </Card>
  );
}

/** Where a user with no configured role (the service account) starts. */
const START_HERE: readonly WorkLink[] = [
  {
    to: '/portfolio',
    label: 'Portfolio grid',
    what: 'Every position with invested capital, NAV, MOIC and IRR',
  },
  {
    to: '/analytics',
    label: 'Analytics',
    what: 'Exposure, performance, credit book and realizations',
  },
  { to: '/valuations', label: 'Valuations', what: 'Versions and states across the portfolio' },
  { to: '/capital-activity', label: 'Capital activity', what: 'Calls, distributions and funding' },
  { to: '/sponsors', label: 'Sponsors', what: 'Funds, positions and commitments by sponsor' },
  {
    to: '/data/health',
    label: 'Data health',
    what: 'Orphans, open exceptions and late figures',
  },
  {
    to: '/data/dictionary',
    label: 'Data dictionary',
    what: 'Field definitions and display rules',
  },
];

/** What a team has before its first holding: the cards that stand though nothing is on record. */
const BEFORE_HOLDINGS: ReadonlySet<HomeSection> = new Set(['work', 'waiting', 'coming', 'deals']);
/** The cards drawn from the figures of the whole portfolio, which are read together. */
const OF_THE_WHOLE: ReadonlySet<HomeSection> = new Set([
  'tiles',
  'exposure',
  'sectors',
  'sponsors',
  'trend',
]);

function StartHereCard(): ReactNode {
  return (
    <Card>
      <SectionHeader>Start here</SectionHeader>
      <WorkList links={START_HERE} label="Start here" />
    </Card>
  );
}

/**
 * The page a person opens every morning: the cards they chose under Preferences, in their order
 * (decision 0046), and until then those of their role: its work, pooled figures, what needs
 * attention, capital activity, exposure and trend, data health. A portal with nothing on record
 * leads with how to fill it.
 */
export function HomePage(): ReactNode {
  const me = useQuery(meQuery);
  const analytics = useQuery({ ...analyticsQuery, placeholderData: keepPreviousData });
  const guide = usePreviewGuide();
  const chosen = useSyncExternalStore(homeChoice.on, homeChoice.get);
  const summary = analytics.data;
  const start = useNoneOnRecord(
    SHOWS_FROM,
    summary !== undefined && summary.activeInvestments + summary.realizedInvestments === 0,
  );
  if (me.isPending || analytics.isPending || start.isPending)
    return <PageSkeleton tiles={7} rows={3} />;
  const name = me.data?.displayName;
  const focus = focusOf(me.data?.roles);
  // Whoever works every desk is of the team as a whole: a list of every role would say less.
  const roles =
    me.data === undefined
      ? ''
      : focus?.role === 'everyDesk'
        ? focus.area.toLowerCase()
        : roleWords(me.data.roles);
  // With nothing on record there are no figures, and the way to fill the portal stands in their place.
  const cards = chosen ?? focus?.home ?? DEFAULT_HOME;
  const wanted = start.isNone ? cards.filter((key) => BEFORE_HOLDINGS.has(key)) : cards;
  // Figures that cannot be read are said once, where the first card drawn from them would stand.
  const [unread, ...unreadToo] =
    summary === undefined ? wanted.filter((key) => OF_THE_WHOLE.has(key)) : [];
  const sections = wanted.filter((key) => !unreadToo.includes(key));
  const section = (key: HomeSection): ReactNode => {
    if (key === unread)
      return <UnavailableState key={key} error={analytics.error} subject="Portfolio analytics" />;
    switch (key) {
      case 'work':
        return focus === null ? <StartHereCard key={key} /> : <WorkCard key={key} focus={focus} />;
      case 'tiles':
        return summary !== undefined ? <Tiles key={key} summary={summary} /> : null;
      case 'attention':
        return <AttentionCard key={key} />;
      case 'capital':
        return <CapitalActivityCard key={key} />;
      case 'exposure':
      case 'sectors':
      case 'sponsors':
        return summary !== undefined ? <ExposureCard key={key} summary={summary} by={key} /> : null;
      case 'trend':
        return summary !== undefined ? (
          <NavTrendCard key={key} points={summary.navSeries} testId="home-nav-series" />
        ) : null;
      case 'dataHealth':
        return <DataHealthCard key={key} />;
      case 'waiting':
        return <WaitingCard key={key} />;
      case 'coming':
        return <ComingCard key={key} />;
      case 'deals':
        return <DealsCard key={key} />;
    }
  };
  return (
    <>
      <PageHeader
        title="Home"
        meta={
          <>
            {summary !== undefined ? `As of ${formatDate(summary.asOf)}. ` : ''}
            {name === undefined ? '' : `${name}${roles === '' ? '' : `, ${roles}`}. `}
            {start.isNone ? null : 'Figures cover the positions visible to you.'}
            {inBookCurrency(summary?.exposures.currency !== undefined).map((words) => ` ${words}.`)}
          </>
        }
        actions={
          <>
            {guide.hidden ? (
              <Button
                size="small"
                appearance="secondary"
                autoFocus={guide.focus === 'show'}
                onClick={guide.show}
              >
                Show the preview guide
              </Button>
            ) : null}
            <Link to="/preferences" hash="home">
              Change this page
            </Link>
          </>
        }
      />
      <RowsWaiting />
      {start.isNone ? <StartHere /> : null}
      <NextStepsCard />
      {cards.length === 0 ? (
        <Card testId="home-empty">
          <EmptyState
            title="You chose no card for this page"
            detail="Preferences lists every card there is."
          />
        </Card>
      ) : null}
      {homeRows(sections).map((row) =>
        row.length === 2 ? (
          <div className="pb-two-col" key={row.join('+')}>
            {row.map(section)}
          </div>
        ) : (
          row.map(section)
        ),
      )}
      {/* The preview's walkthroughs come after the dashboard: a reader sees the portfolio first. */}
      {guide.open ? (
        <PreviewGuide variant="home" onHide={guide.hide} focusHide={guide.focus === 'hide'} />
      ) : null}
    </>
  );
}
