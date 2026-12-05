import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AuditEventRow, WallList } from '@pb/contracts';
import { ADMIN_TABS } from '../../app/nav.js';
import {
  auditQuery,
  flagsQuery,
  healthReadyQuery,
  meQuery,
  mockUsersQuery,
  wallsQuery,
} from '../../app/queries.js';
import {
  Badge,
  Card,
  CheckList,
  EmptyState,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  TableWrap,
  TabNav,
} from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { formatDateTime, plural } from '../../lib/format.js';
import { withoutReferences } from '../../lib/references.js';
import { checkWords } from '../data-display.js';
import { ROLE_ROWS, ROLE_SOURCE } from './roles.js';

/* ---- Audit trail (SEC-11) ---- */

function AuditTable({ items }: { items: AuditEventRow[] }): ReactNode {
  return (
    <TableWrap label="Audit events">
      <table className="pb-table" aria-label="Audit events">
        <thead>
          <tr>
            <th>Time</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Entity</th>
            <th>Entity id</th>
            <th>Reason</th>
            <th>Request</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id}>
              <td className="pb-nowrap">{formatDateTime(e.at)}</td>
              <td>
                {e.actorName ?? (
                  <Badge plain tone="neutral">
                    {e.actorType}
                  </Badge>
                )}
              </td>
              <td>
                <span className="pb-key">{e.action}</span>
              </td>
              <td>{e.entity}</td>
              <td>
                {e.entityId === null ? (
                  <span className="pb-meta">none</span>
                ) : (
                  <span className="pb-meta pb-truncated-id" title={e.entityId}>
                    {e.entityId.slice(0, 8)}
                  </span>
                )}
              </td>
              <td>{e.reason ?? <span className="pb-meta">none given</span>}</td>
              <td>
                <span className="pb-meta">{e.requestId ?? 'none'}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** The append-only audit trail: who, what, when and why. Values and hashes never leave the database (SEC-11.4). */
export function AuditPage(): ReactNode {
  const q = useQuery(auditQuery({}));
  return (
    <>
      <PageHeader
        title="Audit trail"
        meta="Who did what and when, newest first. Appended on every business change; never edited or deleted."
      />
      <TabNav label="Admin" items={ADMIN_TABS} />
      {q.isPending ? <PageSkeleton rows={8} /> : null}
      {q.isError ? (
        <UnavailableState
          card
          subject="The audit trail"
          error={q.error}
          forbidden={{
            title:
              'The audit trail is available to operations, approvers, auditors and platform admins',
            detail: 'Ask a platform administrator if you need access.',
          }}
          notReady={{ title: 'The audit trail is not available yet' }}
          errorTitle="Audit trail unavailable"
          testId="audit-unavailable"
        />
      ) : null}
      {q.data !== undefined ? (
        <Card>
          <SectionHeader
            aside={
              q.data.nextCursor === null
                ? plural(q.data.items.length, 'event')
                : `latest ${plural(q.data.items.length, 'event')}; older events exist`
            }
          >
            Events
          </SectionHeader>
          {q.data.items.length === 0 ? (
            <EmptyState
              title="No events yet"
              detail="Events appear here as soon as a business record, approval, export or flag changes."
              testId="audit-empty"
            />
          ) : (
            <AuditTable items={q.data.items} />
          )}
          <p className="pb-meta" data-testid="audit-note">
            The details payload and the before and after hashes are never shown here; they stay in
            the database for auditors with direct access.
          </p>
        </Card>
      ) : null}
    </>
  );
}

/* ---- Access and walls (SEC-5) ---- */

/** Names one after another, comma-separated, each its own element so it can be found and read. */
function NameList({
  names,
}: {
  names: { key: string; name: string; title?: string }[];
}): ReactNode {
  return names.map((n, i) => (
    <Fragment key={n.key}>
      {i > 0 ? ', ' : null}
      <span title={n.title}>{n.name}</span>
    </Fragment>
  ));
}

function WallCard({ wall }: { wall: WallList['walls'][number] }): ReactNode {
  // Records the reader may see are named; the others are counted once, never repeated by name.
  const named = wall.records.filter((r) => r.label !== null);
  const unseen = wall.records.length - named.length;
  return (
    <Card testId={`wall-${wall.id}`}>
      <SectionHeader
        aside={`${plural(wall.members.length, 'member')}, ${plural(wall.records.length, 'record')}`}
      >
        {wall.name}
      </SectionHeader>
      {wall.description !== null ? (
        <p className="pb-wall-description">{withoutReferences(wall.description)}</p>
      ) : null}
      <dl className="pb-wall-facts">
        <dt>Members</dt>
        <dd>
          {wall.members.length === 0 ? (
            <span className="pb-meta">No members yet</span>
          ) : (
            <NameList names={wall.members.map((m) => ({ key: m.userId, name: m.displayName }))} />
          )}
        </dd>
        <dt>Records</dt>
        <dd>
          {wall.records.length === 0 ? (
            <span className="pb-meta">No records yet</span>
          ) : (
            <>
              <NameList
                names={named.map((r) => ({
                  key: r.entityId,
                  name: r.label ?? '',
                  title: r.entity,
                }))}
              />
              {unseen === 0 ? null : (
                <span className="pb-meta">
                  {named.length > 0 ? ', ' : ''}
                  {plural(unseen, 'record')} you cannot see
                </span>
              )}
            </>
          )}
        </dd>
      </dl>
    </Card>
  );
}

/** Walls the caller can see and the static role table from docs/05 and the RLS matrix. */
export function AccessPage(): ReactNode {
  const walls = useQuery(wallsQuery);
  const me = useQuery(meQuery);
  const users = useQuery({ ...mockUsersQuery, enabled: me.data?.mockIdentity === true });
  const myRoles = new Set<string>(me.data?.roles ?? []);
  const holders = (role: string): string[] =>
    (users.data?.users ?? [])
      .filter((u) => (u.roles as readonly string[]).includes(role))
      .map((u) => u.displayName);
  return (
    <>
      <PageHeader
        title="Access and walls"
        meta="Roles, client entitlements and information walls"
      />
      <TabNav label="Admin" items={ADMIN_TABS} />
      {walls.isPending ? <PageSkeleton rows={3} /> : null}
      {walls.isError ? (
        <UnavailableState
          card
          subject="Walls"
          error={walls.error}
          forbidden={{ title: 'No walls are visible to you' }}
          notReady={{ title: 'Walls are not available yet' }}
          errorTitle="Walls unavailable"
          testId="walls-unavailable"
        />
      ) : null}
      {walls.data !== undefined ? (
        walls.data.walls.length === 0 ? (
          <Card>
            <EmptyState
              title="No walls are visible to you"
              detail="A wall is listed for its members, approvers and platform admins."
              testId="walls-empty"
            />
          </Card>
        ) : (
          walls.data.walls.map((w) => <WallCard key={w.id} wall={w} />)
        )
      ) : null}
      <Card>
        <SectionHeader aside={`${ROLE_ROWS.length} roles`}>What each role sees</SectionHeader>
        <TableWrap label="What each role sees">
          <table className="pb-table" aria-label="What each role sees">
            <thead>
              <tr>
                <th>Role</th>
                <th>What it can read and change</th>
              </tr>
            </thead>
            <tbody>
              {ROLE_ROWS.map((r) => {
                const names = holders(r.role);
                return (
                  <tr key={r.role}>
                    <th scope="row" className="pb-role-cell">
                      <span className="pb-role-name">{r.label}</span>
                      {myRoles.has(r.role) ? <span className="pb-role-mine">Your role</span> : null}
                      {names.length > 0 ? (
                        <span className="pb-cell-sub">Prototype users: {names.join(', ')}</span>
                      ) : null}
                    </th>
                    <td>{r.sees}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
        <p className="pb-meta" data-testid="role-source">
          {ROLE_SOURCE}
        </p>
      </Card>
    </>
  );
}

/* ---- Integration health (docs/15, docs/17 section 7) ---- */

/** Readiness checks for the database and every adapter, and the adapter kill switches. */
export function HealthPage(): ReactNode {
  const ready = useQuery({ ...healthReadyQuery, placeholderData: keepPreviousData });
  const flags = useQuery(flagsQuery);
  const switches = (flags.data?.flags ?? []).filter((f) => f.key.startsWith('adapter.'));
  return (
    <>
      <PageHeader
        title="Integration health"
        meta="Readiness of the database and every adapter, and the integration switches"
        actions={
          ready.data !== undefined ? (
            <Badge tone={ready.data.status === 'ok' ? 'good' : 'bad'}>
              {ready.data.status === 'ok' ? 'Ready' : 'Degraded'}
            </Badge>
          ) : undefined
        }
      />
      <TabNav label="Admin" items={ADMIN_TABS} />
      <Card>
        <SectionHeader
          aside={ready.data !== undefined ? `version ${ready.data.version}` : undefined}
        >
          Readiness checks
        </SectionHeader>
        {ready.isPending ? <RowsSkeleton rows={4} label="Loading the readiness checks" /> : null}
        {ready.isError ? (
          <EmptyState
            title="Readiness is unavailable"
            detail="The readiness endpoint did not answer; the API itself may be down or restarting."
            testId="health-unavailable"
          />
        ) : null}
        {ready.data !== undefined ? (
          <CheckList
            label="Readiness checks"
            rows={Object.entries(ready.data.checks).map(([name, check]) => ({
              check: checkWords(name),
              tone: check.ok ? 'good' : 'bad',
              result: check.ok ? 'OK' : 'Degraded',
              detail: check.detail === undefined ? undefined : withoutReferences(check.detail),
            }))}
          />
        ) : null}
      </Card>
      <Card>
        <SectionHeader aside={`${switches.length} adapters`}>Kill switches</SectionHeader>
        {flags.isPending ? <RowsSkeleton rows={3} label="Loading the kill switches" /> : null}
        {flags.isError ? (
          <EmptyState
            title="Flags are unavailable"
            detail="The kill switches could not be read; the Flags tab shows the same list."
          />
        ) : null}
        {flags.data !== undefined ? (
          switches.length === 0 ? (
            <EmptyState title="No integration switches are configured." />
          ) : (
            <TableWrap label="Kill switches">
              <table className="pb-table pb-table-short" aria-label="Kill switches">
                <thead>
                  <tr>
                    <th>Integration</th>
                    <th className="pb-col-fit">State</th>
                  </tr>
                </thead>
                <tbody>
                  {switches.map((f) => (
                    <tr key={f.key}>
                      <td>{withoutReferences(f.description)}</td>
                      <td className="pb-col-fit">
                        <Badge tone={f.enabled ? 'good' : 'neutral'}>
                          {f.enabled ? 'On' : 'Off'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )
        ) : null}
        {/* True until every switch stops its adapter's calls (decision 0028, D6): nothing reads
            these six yet. When that is built, this sentence and its test change together. */}
        <p className="pb-meta">
          Switching one off is recorded and shown here, but does not stop the integration yet.
          Platform admins change these under Flags, with a reason; the switches for the assistant
          and AI processing are there too.
        </p>
      </Card>
    </>
  );
}
