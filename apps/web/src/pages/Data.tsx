import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DataDictionary, DataHealth, ListAddress } from '@pb/contracts';
import { ADMIN_TABS } from '../app/nav.js';
import { dataDictionaryQuery, dataHealthQuery, meQuery } from '../app/queries.js';
import { EverythingCard } from '../components/EverythingCard.js';
import { ListBar } from '../components/ListBar.js';
import { ListSearch } from '../components/ListSearch.js';
import {
  Card,
  CheckList,
  EmptyState,
  ErrorState,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  TableWrap,
  TabNav,
} from '../components/ui.js';
import type { CheckRow } from '../components/ui.js';
import { formatDate, formatPct, plural } from '../lib/format.js';
import { useListAddress } from '../lib/list-address.js';
import { seesAllClients, WHO_READS_EVERY_CLIENT } from '../lib/roles.js';
import { tableFile, underFilters } from '../lib/table-file.js';
import type { FileColumn } from '../lib/table-file.js';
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

type Line = ReturnType<typeof dictionaryLines>[number];
/** A setting stands under its term on the page; in the file each row says which one that is. */
const DEFINITIONS: readonly FileColumn<{ term: Line | undefined; line: Line }>[] = [
  ['Term', 'text', ({ term }) => term?.name],
  ['Setting', 'text', ({ term, line }) => (line === term ? null : line.name)],
  ['Definition or setting', 'text', ({ line }) => line.value],
];

interface HeldColumn {
  sheet: string;
  name: string;
  says: string;
}
const COLUMNS: readonly FileColumn<HeldColumn>[] = [
  ['Sheet', 'text', ({ sheet }) => sheet],
  ['Column', 'text', ({ name }) => name],
  ['What it holds', 'text', ({ says }) => says],
];

/** What each column of "Everything, for your own models" holds, sheet by sheet, under the page's own search. */
function ColumnsCard({
  sheets,
  address,
}: {
  sheets: DataDictionary['everything']['sheets'];
  address: ListAddress<'definitions'>;
}): ReactNode {
  const needle = (address.q ?? '').toLowerCase();
  const all = sheets.flatMap(({ name: sheet, columns }) =>
    columns.map(({ name, says }) => ({ sheet, name, says })),
  );
  const shown = all.filter(({ sheet, name, says }) =>
    [sheet, name, says].some((words) => words.toLowerCase().includes(needle)),
  );
  if (shown.length === 0) return null;
  return (
    <Card>
      <SectionHeader
        aside={
          needle === ''
            ? `${plural(all.length, 'column')} on ${plural(sheets.length, 'sheet')}`
            : `${shown.length} of ${plural(all.length, 'column')} match`
        }
      >
        What stands in that file
      </SectionHeader>
      <TableWrap
        label="Columns of the data file"
        tall
        file={tableFile(
          'definitions.columns',
          COLUMNS,
          shown,
          underFilters('definitions.columns', address),
        )}
      >
        <table className="pb-table is-dense pb-dict" aria-label="Columns of the data file">
          <thead>
            <tr>
              <th scope="col">Sheet and column</th>
              <th scope="col">What it holds</th>
            </tr>
          </thead>
          {sheets.map(({ name, says }) => {
            const columns = shown.filter(({ sheet }) => sheet === name);
            return columns.length === 0 ? null : (
              <tbody key={name}>
                <tr>
                  <th scope="row" className="pb-dict-name">
                    {name}
                  </th>
                  <td className="pb-dict-value">{says}</td>
                </tr>
                {columns.map((column) => (
                  <tr key={column.name}>
                    <th scope="row" className="pb-dict-name" data-depth={1}>
                      {column.name}
                    </th>
                    <td className="pb-dict-value">{column.says}</td>
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </TableWrap>
    </Card>
  );
}

export function DataDictionaryPage(): ReactNode {
  const q = useQuery(dataDictionaryQuery);
  const [address, narrowBy] = useListAddress('definitions');
  if (q.isPending) return <PageSkeleton rows={8} />;
  if (q.isError) return <ErrorState title="Data dictionary unavailable" detail={q.error.message} />;
  const terms = Object.entries(q.data.definitions)
    .filter(([k]) => !k.startsWith('_'))
    .map(([key, value]) => ({ key, lines: dictionaryLines(key, value) }));
  const needle = (address.q ?? '').toLowerCase();
  // A term matches on its words, its name as configured, or anything shown under it.
  const shown =
    needle === ''
      ? terms
      : terms.filter(
          ({ key, lines }) =>
            key.toLowerCase().includes(needle) ||
            lines.some(
              (l) =>
                l.name.toLowerCase().includes(needle) || l.value.toLowerCase().includes(needle),
            ),
        );
  // Names starting with "_" are notes for the build and are skipped at every level, the units
  // note too: the page states nothing the terms themselves do not.
  return (
    <>
      <PageHeader title="Data dictionary" meta={`${plural(terms.length, 'term')}.`} />
      <TabNav label="Admin" items={ADMIN_TABS} />
      <EverythingCard />
      <Card>
        <ListBar
          views="/data/dictionary"
          count={
            // The count says how many match while a filter is set; the header has the whole.
            <span aria-live="polite" data-testid="dictionary-count">
              {needle === '' ? '' : `${shown.length} of ${plural(terms.length, 'term')} match`}
            </span>
          }
          file={
            shown.length === 0
              ? null
              : tableFile(
                  'definitions',
                  DEFINITIONS,
                  shown.flatMap(({ lines }) => lines.map((line) => ({ term: lines[0], line }))),
                  underFilters('definitions', address),
                )
          }
        >
          <ListSearch words={address.q} narrowBy={narrowBy} label="Filter terms" />
        </ListBar>
        {shown.length === 0 ? (
          <EmptyState title="No terms match" detail="Clear the filter to see every definition." />
        ) : (
          <TableWrap label="Definitions" tall file="above">
            <table className="pb-table is-dense pb-dict" aria-label="Definitions">
              <thead>
                <tr>
                  <th scope="col">Term</th>
                  <th scope="col">Definition or setting</th>
                </tr>
              </thead>
              {shown.map(({ key, lines }) => (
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
        )}
      </Card>
      <ColumnsCard sheets={q.data.everything.sheets} address={address} />
    </>
  );
}
