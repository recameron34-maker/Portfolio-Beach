import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Input, Label } from '@fluentui/react-components';
import { Search16Regular } from '@fluentui/react-icons';
import type { DataHealth } from '@pb/contracts';
import { privateMode } from '../app/env.js';
import { ADMIN_TABS } from '../app/nav.js';
import { dataDictionaryQuery, dataHealthQuery, meQuery } from '../app/queries.js';
import {
  Card,
  CheckList,
  EmptyLine,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  Subhead,
  TableWrap,
  TabNav,
  Toolbar,
} from '../components/ui.js';
import type { CheckRow } from '../components/ui.js';
import { figuresMatching } from '../lib/figures.js';
import { formatDate, formatPct, plural } from '../lib/format.js';
import { limitsInWords } from '../lib/limits.js';
import { seesAllClients, WHO_READS_EVERY_CLIENT } from '../lib/roles.js';
import { dataCheckRows, dictionaryLines } from './data-display.js';

/**
 * LP ownership per closed vehicle, as the last data check. The API sums the commitments the caller
 * can see, so only a role that sees every client gets a sum that can be checked against 100%;
 * anyone else is told whose check it is rather than shown the shortfall of a partial sum as a data
 * error. Its result is a sentence, so it runs across the detail column.
 */
function ownershipRow(gaps: DataHealth['vehiclesWithOwnershipGap'], checked: boolean): CheckRow {
  if (!checked) {
    return {
      check: 'Client ownership',
      wide: true,
      result: (
        <span className="pb-check-note" data-testid="ownership-not-checked">
          LP ownership is checked against 100% for {WHO_READS_EVERY_CLIENT}, who see every client's
          commitments. Your view covers only the clients you are entitled to, so it cannot be
          checked here.
        </span>
      ),
    };
  }
  if (gaps.length === 0) {
    return {
      check: 'Client ownership',
      wide: true,
      tone: 'good',
      result: "Every closed vehicle's LP ownership sums to 100%.",
    };
  }
  return {
    check: 'Client ownership',
    wide: true,
    tone: 'bad',
    result: (
      <ul className="pb-check-lines">
        {gaps.map((v) => (
          <li key={v.vehicleName}>
            {v.vehicleName}: ownership sums to {formatPct(v.ownershipTotal)}
          </li>
        ))}
      </ul>
    ),
  };
}

export function DataHealthPage(): ReactNode {
  const q = useQuery(dataHealthQuery);
  const me = useQuery(meQuery);
  if (q.isPending || me.isPending) return <PageSkeleton rows={5} />;
  if (q.isError) return <ErrorState title="Data health unavailable" detail={q.error.message} />;
  const h = q.data;
  const checked = me.data !== undefined && seesAllClients(me.data.roles);
  return (
    <>
      <PageHeader title="Data health" meta={<>As of {formatDate(h.asOf)}</>} />
      <TabNav label="Admin" items={ADMIN_TABS} />
      <Card>
        {/* The probe and the browser tests wait on this id. */}
        <CheckList
          label="Data checks"
          testId="data-health-checks"
          rows={[...dataCheckRows(h), ownershipRow(h.vehiclesWithOwnershipGap, checked)]}
        />
      </Card>
    </>
  );
}

/* ---- Data dictionary ---- */

/** Names with what is said of each: read across, and one under the other on a phone. */
function Meanings({
  rows,
  testId,
}: {
  rows: readonly { name: string; also?: readonly string[]; is: string; open?: string | null }[];
  testId: string;
}): ReactNode {
  return (
    <div data-testid={testId}>
      <dl className="pb-meanings">
        {rows.map(({ name, also = [], is, open = null }) => (
          <div key={name}>
            <dt>
              {name}
              {also.length === 0 ? null : (
                <span className="pb-meaning-also">Also {also.join(', ')}</span>
              )}
            </dt>
            <dd>
              {is}
              {open === null ? null : <span className="pb-meaning-open">Left open: {open}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The configuration as it stands, for whoever runs the app: each term with its settings. */
function Settings({ terms }: { terms: readonly Term[] }): ReactNode {
  return (
    <Card>
      <SectionHeader aside={plural(terms.length, 'term')}>Settings</SectionHeader>
      <TableWrap label="Definitions" tall>
        <table className="pb-table is-dense pb-dict" aria-label="Definitions">
          <thead>
            <tr>
              <th scope="col">Term</th>
              <th scope="col">Definition or setting</th>
            </tr>
          </thead>
          {terms.map(({ key, lines }) => (
            <tbody key={key}>
              {lines.map((l) => (
                <tr key={l.path}>
                  <th scope="row" className="pb-dict-name" data-depth={l.depth}>
                    {l.name}
                  </th>
                  <td className="pb-dict-value">{l.value}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </TableWrap>
    </Card>
  );
}

interface Term {
  key: string;
  lines: ReturnType<typeof dictionaryLines>;
}

/**
 * The terms of the configuration that hold the words: in their own words, in their name as
 * configured, or in anything under them. Names starting with "_" are notes for the build and are
 * skipped at every level, the units note too: the page states nothing the terms do not.
 */
const termsMatching = (definitions: Readonly<Record<string, unknown>>, needle: string): Term[] =>
  Object.entries(definitions)
    .filter(([key]) => !key.startsWith('_'))
    .map(([key, value]) => ({ key, lines: dictionaryLines(key, value) }))
    .filter(
      ({ key, lines }) =>
        key.toLowerCase().includes(needle) ||
        lines.some(
          (l) => l.name.toLowerCase().includes(needle) || l.value.toLowerCase().includes(needle),
        ),
    );

/**
 * How each figure is worked out, what it is judged by, and, where the app is run by its own
 * administrators, the settings as configured. The figures are the page's own words (docs/08), so
 * they are there whatever the portal answers.
 */
export function DataDictionaryPage(): ReactNode {
  const q = useQuery(dataDictionaryQuery);
  const [typed, setTyped] = useState('');
  const needle = typed.trim().toLowerCase();
  const definitions = q.data?.definitions ?? {};
  const groups = figuresMatching(needle);
  const limits = limitsInWords(definitions).filter(({ name, says }) =>
    `${name} ${says}`.toLowerCase().includes(needle),
  );
  // What the build is configured with says nothing to a team that works in the private portal.
  const terms = privateMode ? [] : termsMatching(definitions, needle);
  const found = groups.flatMap(({ figures }) => figures).length + limits.length + terms.length;
  return (
    <>
      <PageHeader
        title="Data dictionary"
        meta="How each figure is worked out, and what it is judged by"
      />
      <TabNav label="Admin" items={ADMIN_TABS} />
      <Card>
        <SectionHeader>How each figure is worked out</SectionHeader>
        <Toolbar>
          <Field>
            <Label htmlFor="dict-filter">Find a figure</Label>
            <Input
              id="dict-filter"
              contentBefore={<Search16Regular />}
              value={typed}
              onChange={(_e, d) => setTyped(d.value)}
            />
          </Field>
          <p className="pb-meta pb-toolbar-count" aria-live="polite" data-testid="dictionary-count">
            {needle === '' ? '' : found === 1 ? '1 entry matches' : `${found} entries match`}
          </p>
        </Toolbar>
        {groups.map(({ title, figures }) => (
          <section key={title} className="pb-meaning-group" aria-label={title}>
            <Subhead>{title}</Subhead>
            <Meanings
              rows={figures}
              testId={`figures-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}
            />
          </section>
        ))}
        {groups.length > 0 ? null : found === 0 ? (
          <EmptyState title="Nothing matches" detail="Clear the field to see every figure." />
        ) : (
          <EmptyLine title="No figure matches" detail="What does is below." />
        )}
      </Card>
      {q.isPending ? (
        <Card>
          <PageSkeleton rows={4} />
        </Card>
      ) : q.isError ? (
        <ErrorState title="Limits unavailable" detail={q.error.message} />
      ) : limits.length === 0 ? null : (
        <Card>
          <SectionHeader>What a figure is judged by</SectionHeader>
          <Meanings rows={limits.map(({ name, says }) => ({ name, is: says }))} testId="limits" />
        </Card>
      )}
      {terms.length === 0 ? null : <Settings terms={terms} />}
    </>
  );
}
