import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { CommitmentList, ConvertedFigure, FundCommitmentRow } from '@pb/contracts';
import { CAPITAL_TABS } from '../../app/nav.js';
import { commitmentsQuery } from '../../app/queries.js';
import { HorizontalBars } from '../../components/charts/index.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { RecordLogo } from '../../components/RecordLogo.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Card,
  EmptyLine,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import { formatDate, formatMoneyM, joinList, labelOf, MISSING, plural } from '../../lib/format.js';
import { anyConverted, inBookCurrency, unconverted } from '../../lib/currency-words.js';
import { foundBy, useListAddress } from '../../lib/list-address.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { totalWaits } from '../../lib/value-words.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import {
  COMMITMENT_RETURNS,
  CommitmentFigures,
  CommitmentHeads,
  FundTermsLines,
} from './commitment-figures.js';
import { commitmentColumns, commitmentLines } from './commitment-file.js';
import { noticeVehicles, unfundedCaveats, unfundedChart } from './notices.js';
import './capital.css';
import { balanceTiles } from '../../lib/tiles.js';

/**
 * What identifies a sponsor fund under its name: the sponsor, the vintage and the strategy. A
 * vintage or strategy the record lacks shows the missing placeholder (docs/06), named for a screen
 * reader and in its title, since the line has no column header to name it.
 */
function fundDetail(row: FundCommitmentRow): ReactNode[] {
  const missing = (what: string): ReactNode => (
    <span title={`${what} not recorded`}>
      <span aria-hidden="true">{MISSING}</span>
      <span className="pb-visually-hidden">{what} not recorded</span>
    </span>
  );
  return [
    row.sponsorName,
    row.vintage === null ? missing('Vintage') : String(row.vintage),
    row.strategy === null ? missing('Strategy') : labelOf(row.strategy),
  ];
}

function UnfundedCard({ list, noted }: { list: CommitmentList; noted: number }): ReactNode {
  const chart = unfundedChart(list.items);
  const caveats = unfundedCaveats(chart);
  // The note under the tiles names the commitments with no recorded cash flow: when they are the
  // ones the chart leaves out, the visible caveats do not say so again. The summary keeps it all.
  const shown =
    chart.omitted + chart.missing + chart.unrated === noted
      ? unfundedCaveats({ ...chart, omitted: 0, missing: 0 })
      : caveats;
  const largest = chart.bars[0];
  return (
    <Card testId="unfunded-card">
      <SectionHeader aside={`By sponsor fund, as of ${formatDate(list.asOf)}`}>
        Unfunded
      </SectionHeader>
      {largest === undefined ? (
        <EmptyLine
          title="No unfunded figures yet"
          detail="Unfunded is known once what was called from a commitment is on record: each call by its date, or the total its capital account statement gives."
        />
      ) : (
        <>
          <HorizontalBars
            title="Unfunded by sponsor fund"
            subtitle="Commitments whose calls are on record or stated"
            data={chart.bars}
            kind="money"
            valueColumn="Unfunded"
            summary={[
              `Unfunded by sponsor fund across ${plural(chart.bars.length, 'commitment')}; the largest is ${largest.label} at ${largest.display}.`,
              ...caveats,
            ].join(' ')}
            testId="unfunded-chart"
          />
          {shown.length > 0 ? (
            <p className="pb-meta" data-testid="unfunded-caveats">
              {shown.join(' ')}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

/**
 * One row a commitment, folded to its figures: the sponsor fund with what identifies it under its
 * name, the vehicle with the client a separate account is for, then what was committed and when,
 * what was called and came back, the value and the return. The total row is the API's, and it
 * totals no NAV and no return.
 */
function CommitmentsTable({
  rows,
  list,
  showTotal,
}: {
  rows: readonly FundCommitmentRow[];
  list: CommitmentList;
  showTotal: boolean;
}): ReactNode {
  const t = list.totals;
  const totals = [
    { text: formatMoneyM(t.amount), of: 'committed' },
    { text: formatMoneyM(t.called), of: 'paid_in' },
    { text: formatMoneyM(t.distributed), of: 'received' },
    { text: formatMoneyM(t.unfunded), of: 'unfunded' },
  ] as const;
  return (
    <TableWrap label="Commitments" file="above">
      <table className="pb-table pb-cap-commitments" aria-label="Commitments">
        <thead>
          <tr>
            <th>Sponsor fund</th>
            <th>Vehicle</th>
            <CommitmentHeads />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="pb-cap-fund">
                <RecordLogo of="sponsor" name={r.sponsorName} />
                {r.sponsorFundName}
                <span className="pb-cell-sub pb-cap-fund-detail">
                  {fundDetail(r).map((part, i) => (
                    <span key={i}>{part}</span>
                  ))}
                </span>
                <FundTermsLines terms={r.terms} asOf={list.asOf} />
              </td>
              <td className="pb-cap-vehicle">
                {/* The API names a client only for a separate account the reader may see; a
                    pooled vehicle has no one client, so no line stands in for one. */}
                {r.vehicleName}
                {r.clientName === null ? null : <span className="pb-cell-sub">{r.clientName}</span>}
              </td>
              <CommitmentFigures row={r} />
            </tr>
          ))}
        </tbody>
        {showTotal ? (
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td />
              {totals.map(({ text, of }) => (
                <ReasonCell key={of} text={text} why={totalWaits(rows, of, 'commitment')} />
              ))}
              {/* The API totals no NAV and no return, and the page never works one out. */}
              <td />
              <td />
              <td />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </TableWrap>
  );
}

/**
 * The commitments whose calls are not known, in words: those with no cash flow yet, and those with
 * payments missing from the record. They count in what was committed and in nothing else. One that
 * only waits for an exchange rate is not among them: its figures are known, and leave the totals
 * open.
 */
function countOutside(rows: readonly FundCommitmentRow[]): { count: number; words: string } {
  const outside = rows.filter(
    (r) =>
      r.called === null &&
      r.distributed === null &&
      r.unfunded === null &&
      unconverted(r.converted, 'paid_in') === undefined,
  );
  const missing = outside.filter((r) => r.payments === 'missing').length;
  const none = outside.length - missing;
  const have = (n: number): string => (n === 1 ? 'has' : 'have');
  const parts = [
    ...(none === 0 ? [] : [{ n: none, what: 'no recorded cash flow' }]),
    ...(missing === 0 ? [] : [{ n: missing, what: 'payments missing from the record' }]),
  ];
  return {
    count: outside.length,
    words: joinList(
      parts.map(({ n, what }, i) =>
        i === 0 ? `${plural(n, 'commitment')} ${have(n)} ${what}` : `${n} ${have(n)} ${what}`,
      ),
    ),
  };
}

/**
 * Commitments and unfunded (docs/04 M17): what each vehicle committed to each sponsor fund, what
 * the approved cash flows, or the totals of a statement, say was called, distributed and recalled,
 * and what stays unfunded. Totals come from the API (docs/08); the page never sums money.
 */
export function CommitmentsPage(): ReactNode {
  const [address, narrowBy] = useListAddress('commitments');
  const { q: words, vehicle = '' } = address;
  const q = useQuery({
    ...commitmentsQuery,
    placeholderData: keepPreviousData,
    retry: retryUnlessUnavailable,
  });
  const log = useActionLog();
  if (q.isPending) return <PageSkeleton tiles={4} rows={8} />;
  if (q.isError) {
    return (
      <>
        <PageHeader title="Commitments and unfunded" />
        <TabNav label="Capital activity" items={CAPITAL_TABS} />
        <UnavailableState
          card
          error={q.error}
          subject="Commitments"
          errorTitle="Commitments unavailable"
          testId="commitments-unavailable"
        />
      </>
    );
  }
  const list = q.data;
  const t = list.totals;
  const vehicles = noticeVehicles(list.items);
  const vehicleName = vehicles.find((v) => v.id === vehicle)?.name;
  const everyOne = vehicle === '' && words === undefined;
  const rows = list.items.filter(
    (r) =>
      (vehicle === '' || r.vehicleId === vehicle) &&
      foundBy(words, [r.sponsorFundName, r.sponsorName, r.vehicleName, r.clientName]),
  );
  // A commitment with no recorded cash flow counts in Committed only. Each tile that leaves one
  // out says how many it covers (a count of rows, never a sum), so Committed less Called is not
  // read as Unfunded.
  const all = list.items.length;
  const basis = (
    hint: string,
    field: 'called' | 'distributed' | 'unfunded',
    of: ConvertedFigure,
  ): string => {
    const known = list.items.filter((r) => r[field] !== null).length;
    return (
      totalWaits(list.items, of, 'commitment') ??
      (known === all ? hint : `${hint}, ${known} of ${plural(all, 'commitment')}`)
    );
  };
  const left = countOutside(list.items);
  const header = (
    <>
      <PageHeader
        title="Commitments and unfunded"
        meta={
          <span className="pb-meta-list">
            <span>As of {formatDate(list.asOf)}</span>
            {inBookCurrency(anyConverted(list.items)).map((words) => (
              <span key={words}>{words}</span>
            ))}
          </span>
        }
        actions={
          <RecordButton kind="commitment" label="Add commitment" primary onSaid={log.record} />
        }
      />
      <TabNav label="Capital activity" items={CAPITAL_TABS} />
      <RecordResult log={log} />
    </>
  );
  if (all === 0)
    return (
      <>
        {header}
        <Card testId="commitments-card">
          <EmptyState
            title="No commitments to show"
            detail="No commitment to a sponsor fund that you may see is on record."
          />
          <AddFilesLine />
        </Card>
      </>
    );
  return (
    <>
      {header}
      <div ref={balanceTiles} className="pb-tiles" data-testid="commitment-tiles">
        <StatTile
          label="Committed"
          value={formatMoneyM(t.amount)}
          hint={totalWaits(list.items, 'committed', 'commitment') ?? plural(all, 'commitment')}
        />
        <StatTile
          label="Called"
          value={formatMoneyM(t.called)}
          hint={basis('Contributions to date', 'called', 'paid_in')}
        />
        <StatTile
          label="Distributed"
          value={formatMoneyM(t.distributed)}
          hint={basis('Distributions to date', 'distributed', 'received')}
        />
        <StatTile
          label="Unfunded"
          value={formatMoneyM(t.unfunded)}
          hint={basis('Committed less called, plus recallable', 'unfunded', 'unfunded')}
        />
      </div>
      {left.count === 0 ? null : (
        <p className="pb-meta pb-tiles-note" data-testid="commitment-tiles-basis">
          {left.words}: {left.count === 1 ? 'it counts' : 'they count'} in Committed, not in Called,
          Distributed or Unfunded.
        </p>
      )}
      <UnfundedCard list={list} noted={left.count} />
      <Card testId="commitments-card">
        <SectionHeader
          aside={
            everyOne
              ? plural(rows.length, 'commitment')
              : `${rows.length} of ${plural(list.items.length, 'commitment')}`
          }
          actions={<Link to="/analytics/pacing">Commitments against plan</Link>}
        >
          Commitments
        </SectionHeader>
        <ListBar
          views="/capital-activity/commitments"
          file={
            rows.length === 0
              ? null
              : tableFile(
                  'commitments',
                  commitmentColumns(
                    ['Sponsor fund', 'Sponsor', 'Vintage', 'Strategy', 'Vehicle', 'Client'],
                    { withTerms: true },
                  ),
                  commitmentLines(rows, everyOne ? t : undefined),
                  {
                    ...underFilters('commitments', address, {
                      vehicle: () => vehicleName ?? 'One vehicle',
                    }),
                    asOf: list.asOf,
                  },
                )
          }
          busy={false}
        >
          <ListSearch
            words={address.q}
            narrowBy={narrowBy}
            label="Search"
            placeholder="Fund, sponsor or client"
          />
          <Field>
            <Label htmlFor="commitment-vehicle">Vehicle</Label>
            <Dropdown
              id="commitment-vehicle"
              className="pb-cap-filter is-wide"
              value={vehicle === '' ? 'All vehicles' : (vehicleName ?? 'One vehicle')}
              selectedOptions={[vehicle]}
              onOptionSelect={(_e, d) => narrowBy({ vehicle: d.optionValue ?? '' })}
            >
              <Option value="">All vehicles</Option>
              {vehicles.map((v) => (
                <Option key={v.id} value={v.id}>
                  {v.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </ListBar>
        {rows.length === 0 ? (
          <EmptyState
            title="No commitments"
            detail="No commitment you are entitled to see is recorded for this selection."
          />
        ) : (
          <CommitmentsTable rows={rows} list={list} showTotal={everyOne} />
        )}
        {everyOne ? null : (
          <p className="pb-meta">
            {words === undefined
              ? 'The total covers every vehicle, so it shows only with All vehicles selected.'
              : 'The total covers every commitment, so it shows only without a search.'}
          </p>
        )}
        <p className="pb-meta" data-testid="commitments-note">
          Totals add the commitments whose figures are known; one with no cash flow and no statement
          on record shows {MISSING}. {COMMITMENT_RETURNS} Figures use calculation rules version{' '}
          {list.calcVersion}.
        </p>
      </Card>
    </>
  );
}
