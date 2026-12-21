import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FluentProvider } from '@fluentui/react-components';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createRouter,
  createRootRoute,
  createRoute,
  RouterProvider,
  createMemoryHistory,
  Link,
  useRouterState,
  useNavigate,
} from '@tanstack/react-router';
import '../../../apps/web/src/styles.css';
import { PortfolioPage } from '../../../apps/web/src/pages/Portfolio.tsx';
import { createTheme, cssVariables } from '../../../apps/web/src/app/theme.ts';
import { PageHeader, TabNav, SectionHeader, Badge } from '../../../apps/web/src/components/ui.tsx';
import { Stamp } from '../../../apps/web/src/components/marks/Stamp.tsx';
import { NAV_GROUPS, PORTFOLIO_TABS } from '../../../apps/web/src/app/nav.ts';
import { formatDate, formatMoic, irrDisplay } from '../../../apps/web/src/lib/format.ts';
import { data, initialize, selectSchedule } from './data.mjs';
import {
  identity,
  periods,
  money,
  summarize,
  groups,
  reviewFlags,
  compare,
} from '../portfolio/book.mjs';
import { issueColumns } from './coverage.mjs';
import { catalog, headers } from './tables.mjs';
import './portal.css';

const base = '/secret/team';
const nav = [
  ...NAV_GROUPS.filter((n) => !['Home', 'Admin', 'Assistants'].includes(n.label)),
  { to: '/data', label: 'Data' },
];
const tables = Object.entries(catalog);
const published = new URLSearchParams(location.search).get('approved') === '1';
const fmt = (d) => new Date(d).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const canEdit = () =>
  !published &&
  ['owner', 'editor'].includes(data.saved.role) &&
  ['draft', 'returned'].includes(data.saved.phase);
const stamp = document.createElement('style');
stamp.textContent = cssVariables();
document.head.appendChild(stamp);

function Rows({ columns, rows, search = false }) {
  const [filter, set] = useState(''),
    [page, turn] = useState(0);
  const shown = filter
    ? rows.filter((row) =>
        row.some((v) => typeof v === 'string' && v.toLowerCase().includes(filter.toLowerCase())),
      )
    : rows;
  const start = page * 50;
  return (
    <>
      {search && (
        <div className="pe-actions">
          <input
            placeholder="Search these records"
            aria-label="Search records"
            value={filter}
            onChange={(e) => {
              set(e.target.value);
              turn(0);
            }}
          />
          <span>{shown.length} records</span>
        </div>
      )}
      {shown.length ? (
        <div className="pe-scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {columns.map((name, i) => (
                  <th key={i}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(start, start + 50).map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>{v === '' || v === null || v === undefined ? '-' : v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="pb-meta">
          {filter ? 'No matching records.' : 'No records in this selection.'}
        </p>
      )}
      {shown.length > 50 && (
        <div className="pe-actions">
          <button disabled={!page} onClick={() => turn(page - 1)}>
            Previous
          </button>
          {start + 1}–{Math.min(start + 50, shown.length)} of {shown.length}
          <button disabled={start + 50 >= shown.length} onClick={() => turn(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
function Measures({ positions }) {
  const r = summarize(positions);
  return (
    <dl className="pe-figs">
      {[
        ['Fair value', money(r.fairValue)],
        ['Cost', money(r.cost)],
        ['Paid in', money(r.paidIn)],
        ['Distributed', money(r.distributions)],
        ['Unfunded', money(r.unfunded)],
        ['TVPI', r.tvpi],
      ].map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? 'Missing'}</dd>
        </div>
      ))}
    </dl>
  );
}
function Exposure({ group }) {
  const [by, set] = useState(group);
  return (
    <>
      <div className="pe-actions">
        <label>
          Group by{' '}
          <select value={by} onChange={(e) => set(e.target.value)}>
            {['vehicle', 'sponsor', 'sector', 'strategy'].map((k) => (
              <option value={k} key={k}>
                {k.slice(0, 1).toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Rows
        columns={[
          'Group',
          'Positions',
          'Fair value',
          'Cost',
          'Value less cost',
          'Unfunded',
          'DPI',
          'RVPI',
          'TVPI',
        ]}
        rows={groups(data.selected, by).map((g) => [
          g.name || 'Unclassified',
          g.count,
          money(g.fairValue),
          money(g.cost),
          money(g.change),
          money(g.unfunded),
          g.dpi,
          g.rvpi,
          g.tvpi,
        ])}
      />
    </>
  );
}
function Register({ name, rows }) {
  const info = catalog[name];
  const items = rows || data.saved.tables[name] || [];
  if (!items.length)
    return (
      <p className="pe-message">
        No {info.title.toLowerCase()} supplied. Populate the “{info.title}” worksheet in the full PE
        template.
      </p>
    );
  return <Rows key={name} search columns={headers(name)} rows={items} />;
}
function PositionChecks() {
  const [open, toggle] = useState(false);
  return (
    <details className="pe-message" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Position input checks · {data.issues.length} dated positions to review</summary>
      <p>
        Checks across all dates for missing return inputs, same-date locked marks and monitoring
        rows. Use the workbook’s Input map to review other areas.
      </p>
      {open && data.issues.length > 0 && <Rows columns={issueColumns} rows={data.issues} search />}
    </details>
  );
}
function WorkbookCoverage({ choose }) {
  const areas = [...new Set(tables.map(([, d]) => d.area))];
  return (
    <section>
      <dl className="pe-figs">
        {[
          ['Reporting dates', periods(data.rows).length],
          ['Dated positions', data.rows.length],
          [
            'Supporting records',
            Object.values(data.tables).reduce((total, rows) => total + rows.length, 0),
          ],
          ['Positions to check', data.issues.length],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value.toLocaleString('en-US')}</dd>
          </div>
        ))}
      </dl>
      <PositionChecks />
      <details className="pe-message">
        <summary>Workbook coverage by area</summary>
        <p>
          Choose a worksheet to inspect its records. Empty optional sheets are available for later
          imports.
        </p>
        {areas.map((area) => {
          const group = tables.filter(([, d]) => d.area === area);
          return (
            <div key={area}>
              <SectionHeader>
                {area} · {group.filter(([key]) => data.tables[key]?.length).length} of{' '}
                {group.length} sheets
              </SectionHeader>
              <div className="pe-actions">
                {group.map(([key, d]) => (
                  <button
                    key={key}
                    onClick={() => {
                      choose(key);
                      document.getElementById('register').scrollIntoView({ block: 'start' });
                    }}
                  >
                    {d.title} · {data.tables[key]?.length || 0}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </details>
    </section>
  );
}
function GettingStarted({ book, approved }) {
  if (approved || !canEdit())
    return (
      <>
        <PageHeader title={approved ? 'Awaiting approval' : 'Awaiting a draft'} />
        <p className="pe-message">
          {approved
            ? 'Your PE portfolio will appear here once a reviewer approves the first version.'
            : 'An editor must save and submit the first draft for your review.'}
        </p>
      </>
    );
  return (
    <>
      <PageHeader title="Start your portfolio" meta={book.organization + ' · Private equity'} />
      <p>
        Prepare the first reporting date for your team. Only authorized PE members can access the
        saved book.
      </p>
      <ol className="pe-steps">
        <li>
          <strong>Prepare your schedule</strong>
          <p>
            Download the template from the import screen. Start with Holdings and independent
            Control totals for each date and currency.
          </p>
        </li>
        <li>
          <strong>Link your records</strong>
          <p>
            Use the Input map for companies, sponsors, commitments, valuations and cash flows. Keep
            the same investment IDs across reporting dates. Supporting sheets can follow later.
          </p>
        </li>
        <li>
          <strong>Validate and save</strong>
          <p>
            Review any differences. Choose Save to portal, then Confirm save. Check the server
            receipt before leaving the page.
          </p>
        </li>
        <li>
          <strong>Release to PE readers</strong>
          <p>
            {book.role === 'owner' && (
              <>
                <a href={base + '#members'}>Invite a reviewer</a> and give them their own code.{' '}
              </>
            )}
            Submit the book for independent review. Readers see the approved copy while editors work
            on the next draft.
          </p>
        </li>
      </ol>
    </>
  );
}
function Area({ area }) {
  const available = area === 'Data' ? tables : tables.filter(([, d]) => d.area === area);
  const [name, change] = useState(
    available.find(([key]) => data.tables[key]?.length)?.[0] || available[0][0],
  );
  return (
    <>
      <PageHeader
        title={area}
        meta={
          'Saved records across all dates and currencies · ' +
          available.filter(([k]) => data.tables[k]).length +
          ' of ' +
          available.length +
          ' sheets populated'
        }
      />
      {area === 'Data' && <WorkbookCoverage choose={change} />}
      {area === 'Analytics' && (
        <>
          <SectionHeader>
            Exposure · {data.currency} · {formatDate(data.day)}
          </SectionHeader>
          <Exposure group="sector" />
        </>
      )}
      <div className="pe-actions" id="register">
        <label>
          Worksheet{' '}
          <select aria-label="Worksheet" value={name} onChange={(e) => change(e.target.value)}>
            {available.map(([key, d]) => (
              <option key={key} value={key}>
                {d.title} ({data.tables[key]?.length || 0})
              </option>
            ))}
          </select>
        </label>
      </div>
      <Register name={name} />
    </>
  );
}
function Position({ i }) {
  const r = data.selected[i],
    item = data.items[i];
  if (!r) return <Link to="/portfolio">Back to portfolio</Link>;
  const related = tables.flatMap(([key, d]) => {
    if (key === 'cashFlow') {
      const linked = data.flows.get(identity(r));
      return linked?.length ? [[key, linked.map((f) => d.fields.map(([name]) => f[name]))]] : [];
    }
    const j = d.fields.findIndex((f) => f[3] === 'holdings');
    const rows =
      j < 0 ? [] : data.saved.tables[key]?.filter((row) => row[j].toLowerCase() === identity(r));
    return rows?.length ? [[key, rows]] : [];
  });
  return (
    <>
      <Link to="/portfolio">Back to positions</Link>
      <PageHeader
        title={r.name}
        meta={[r.id, r.vehicle, item.sponsorName, item.dealType, item.sector, item.geography]
          .filter(Boolean)
          .join(' · ')}
      />
      <Measures positions={[r]} />
      <div className="pe-actions">
        Gross MOIC {formatMoic(item.grossMoic)} · Gross IRR {irrDisplay(item)} · Entry{' '}
        {formatDate(item.entryDate)}
      </div>
      {r.note && <p className="pe-message">{r.note}</p>}
      <SectionHeader>Valuation history · {r.currency}</SectionHeader>
      <Rows
        columns={['Date', 'Fair value', 'Cost', 'Paid in', 'Distributed', 'Unfunded', 'Note']}
        rows={data.rows
          .filter((p) => identity(p) === identity(r) && p.currency === r.currency)
          .sort((a, b) => b.asOf.localeCompare(a.asOf))
          .map((p) => [
            p.asOf,
            ...[p.fairValue, p.cost, p.paidIn, p.distributions, p.unfunded].map(money),
            p.note,
          ])}
      />
      {related.map(([key, rows]) => (
        <section key={key}>
          <SectionHeader>{catalog[key].title}</SectionHeader>
          <Register name={key} rows={rows} />
        </section>
      ))}
    </>
  );
}
function Portfolio({ path }) {
  if (path === '/portfolio')
    return (
      <>
        <Measures positions={data.selected} />
        <PortfolioPage />
        <p className="pb-meta">
          The grid shows amounts in millions. Invested uses cumulative paid in. IRR requires
          matching dated cash flows with approved status. Check missing inputs in Data. Open a row
          for exact amounts and supporting records.
        </p>
      </>
    );
  const tab = PORTFOLIO_TABS.find((t) => t.to === path);
  if (!tab) return <Position i={Number(path.split('/').pop()) - 1} />;
  const prev = periods(
    data.rows.filter((r) => r.asOf < data.day && r.currency === data.currency),
  )[0];
  const prior = new Map(
    data.rows
      .filter((r) => r.asOf === prev && r.currency === data.currency)
      .map((r) => [identity(r), r]),
  );
  const total = summarize(data.selected).fairValue;
  const monitored = data.selected.map((r, i) => [
    <Link to={'/portfolio/' + (i + 1)} key={i}>
      {r.name}
    </Link>,
    r.vehicle,
    money(r.fairValue),
    money(compare(r, prior).delta),
    reviewFlags(r, prior, total).join(' · '),
    r.note,
  ]);
  return (
    <>
      <PageHeader title="Portfolio" meta={tab.label} />
      <TabNav label="Portfolio" items={PORTFOLIO_TABS} />
      {tab.label === 'Vehicles' ? (
        <Exposure group="vehicle" />
      ) : (
        <Rows
          columns={['Company', 'Vehicle', 'Fair value', 'Change', 'Review flags', 'Note']}
          rows={tab.label === 'Watchlist' ? monitored.filter((r) => r[4] || r[5]) : monitored}
        />
      )}
    </>
  );
}
function View() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [selection, change] = useState('initial');
  const book = data.saved;
  const area =
    nav.find((n) => path === n.to || path.startsWith(n.to + '/')) ||
    nav.find((n) => n.label === 'Portfolio');
  const approved = published || book.role === 'reader';
  const dates = periods(data.rows);
  const currencies = (d) =>
    [...new Set(data.rows.filter((r) => r.asOf === d).map((r) => r.currency))].sort();
  function set(day, ccy) {
    const choices = currencies(day);
    selectSchedule(day, choices.includes(ccy) ? ccy : choices[0]);
    change(day + data.currency);
    if (path.startsWith('/portfolio/')) void navigate({ to: '/portfolio' });
  }
  return (
    <div className="pb-shell pe-app">
      <a href="#main" className="pb-skip">
        Skip to content
      </a>
      <aside className="pb-rail">
        <div className="pb-rail-inner">
          <div className="pb-rail-brand">
            <Link to="/portfolio" className="pb-wordmark">
              <span className="pb-wordmark-lockup">
                <Stamp />
                <span className="pb-wordmark-name">Portfolio Beach</span>
              </span>
            </Link>
          </div>
          <nav aria-label="Private equity" className="pb-nav">
            <div className="pb-nav-group-label">{book.organization} · Private equity</div>
            {nav.map((n) => (
              <Link
                to={n.to}
                key={n.to}
                className="pb-nav-item"
                aria-current={area === n ? 'page' : undefined}
              >
                {n.label}
              </Link>
            ))}
            <div className="pb-nav-group-label">Team</div>
            <a href={base} className="pb-nav-item">
              Team book
            </a>
            {canEdit() && (
              <a className="pb-nav-item" href={base + '#import'}>
                Import Excel
              </a>
            )}
            {book.role === 'owner' && (
              <a className="pb-nav-item" href={base + '#members'}>
                Manage access
              </a>
            )}
          </nav>
        </div>
      </aside>
      <header className="pe-top">
        <Badge tone="brand">
          {approved || book.phase === 'approved'
            ? book.approved
              ? 'Approved'
              : 'Awaiting approval'
            : book.phase === 'submitted'
              ? 'In review'
              : book.phase === 'returned'
                ? 'Returned'
                : 'Working draft'}{' '}
          · v{book.version}
        </Badge>
        <span>
          {book.organization} ·{' '}
          {book.role === 'owner' ? 'PE owner' : book.alias + ' · ' + book.role}
        </span>
        <span className="pe-spacer"></span>
        <button onClick={() => location.reload()}>Refresh</button>
        <form
          action={base + '/logout'}
          method="post"
          onSubmit={() => channel?.postMessage('team-locked')}
        >
          <button>Sign out</button>
        </form>
      </header>
      <main className="pb-main" id="main" tabIndex={-1}>
        <div className="pe-actions pe-summary">
          <span>
            {book.rows.length
              ? 'Saved on server · ' +
                book.rows.length +
                ' dated positions' +
                (book.savedAt ? ' · ' + fmt(book.savedAt) : '')
              : 'No saved positions'}
          </span>
          {book.role !== 'reader' && (
            <a href={base + '/portal' + (approved ? '' : '?approved=1')}>
              {approved ? 'Working book' : 'Approved book'}
            </a>
          )}
          {!approved && book.phase === 'submitted' && book.role === 'reviewer' && (
            <a className="pe-primary" href={base}>
              Review submission
            </a>
          )}
          {!approved && book.phase === 'approved' && ['owner', 'editor'].includes(book.role) && (
            <a className="pe-primary" href={base}>
              Open next draft in team book
            </a>
          )}
          {canEdit() && (
            <a className="pe-primary" href={base + '#import'}>
              Import Excel
            </a>
          )}
        </div>
        {book.feedback && !approved && (
          <p className="pe-message">Reviewer feedback · {book.feedback}</p>
        )}
        {dates.length ? (
          <>
            <div className="pe-actions" key={selection}>
              <label>
                Reporting date{' '}
                <select
                  aria-label="Reporting date"
                  value={data.day}
                  onChange={(e) => set(e.target.value, data.currency)}
                >
                  {dates.map((d) => (
                    <option key={d} value={d}>
                      {formatDate(d)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Currency{' '}
                <select
                  aria-label="Currency"
                  value={data.currency}
                  onChange={(e) => set(data.day, e.target.value)}
                >
                  {currencies(data.day).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <span id="freshness" role="status"></span>
            </div>
            {area.label === 'Portfolio' ? (
              <Portfolio key={selection + path} path={path} />
            ) : (
              <Area key={area.to + selection} area={area.label} />
            )}
          </>
        ) : (
          <GettingStarted book={book} approved={approved} />
        )}
        <p className="pe-footer">
          {book.organization} · Private equity only. Supporting sheets are read-only evidence.
          Imported decisions never grant access or release funds.
        </p>
      </main>
    </div>
  );
}

const root = document.getElementById('root');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pb-pe-lock') : null;
const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
let locked = false,
  app,
  heartbeat,
  expiry;
function lock() {
  if (locked) return;
  locked = true;
  clearInterval(heartbeat);
  clearTimeout(expiry);
  app?.unmount();
  queries.clear();
  for (const k of Object.keys(data)) delete data[k];
  const link = document.createElement('a');
  link.href = base + '/portal';
  link.textContent = 'Open the portal again';
  root.replaceChildren('Access interrupted. ', link);
}
if (channel)
  channel.onmessage = (e) => {
    if (['locked', 'team-locked'].includes(e.data)) lock();
  };
window.addEventListener('pagehide', lock);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
async function read(path) {
  const r = await fetch(base + '/' + path, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw Error('Unable to verify session');
  return r.json();
}
async function pulse() {
  if (locked) return;
  try {
    const who = await read('pulse');
    if (locked || who.id !== data.saved.id || who.role !== data.saved.role) return lock();
    const message = document.getElementById('freshness');
    if (message && (published ? who.approved : who.version) !== data.saved.version)
      message.textContent = 'A newer version is available. Refresh to open it.';
  } catch {
    lock();
  }
}
async function start() {
  const started = Date.now();
  const book = await read(published ? 'published' : 'state');
  if (locked) return;
  initialize(book);
  const day = periods(data.rows)[0];
  const currencies = data.rows.filter((r) => r.asOf === day).map((r) => r.currency);
  selectSchedule(day, currencies.includes('USD') ? 'USD' : currencies[0]);
  const main = createRootRoute({ component: View });
  const router = createRouter({
    routeTree: main.addChildren([createRoute({ getParentRoute: () => main, path: '$' })]),
    history: createMemoryHistory({ initialEntries: ['/portfolio'] }),
  });
  app = createRoot(root);
  app.render(
    <FluentProvider theme={createTheme()}>
      <QueryClientProvider client={queries}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </FluentProvider>,
  );
  expiry = setTimeout(lock, Math.max(0, started + book.remaining - Date.now()));
  heartbeat = setInterval(() => void pulse(), 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void pulse();
  });
}
void start().catch(lock);
