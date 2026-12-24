import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { CashFlowPage, CashFlowRow, CashFlowTotals, VehicleSummary } from '@pb/contracts';
import { CAPITAL_TABS } from '../../app/nav.js';
import {
  commitmentsQuery,
  everyInvestmentQuery,
  LIST_LIMIT,
  sponsorsQuery,
  taxonomyQuery,
  vehiclesQuery,
} from '../../app/queries.js';
import { DayFilter } from '../../components/DayFilter.js';
import { FilterField, FoldedFilters } from '../../components/FilterFields.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  NumCell,
  PageHeader,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import { ReasonDialog } from '../../components/WorkflowActions.js';
import { formatDate, formatMoneyM, labelOf, MISSING } from '../../lib/format.js';
import { noFilters, useListAddress } from '../../lib/list-address.js';
import type { NarrowBy } from '../../lib/list-address.js';
import { useNarrowScreen } from '../../lib/media.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FilterNames, TableFile } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { useEnterRecord } from '../book/api.js';
import { amountText, count, paymentsText } from '../book/book.js';
import { useMayEnter } from '../book/may.js';
import { isOnRecord, notEnteredWords, refusalOf, WAITS } from '../book/record-entry.js';
import { EditRecordButton, RecordButton, RecordResult } from '../book/RecordButton.js';
import { NamedRecordField } from '../work/NamedRecordField.js';
import { recordChoices } from '../work/records.js';
import type { RecordChoice } from '../work/records.js';
import { cashFlowsAfter, cashFlowsQuery } from './api.js';
import { BY_TYPE, PAYMENTS, STEPS, sumLines } from './cash-flow-files.js';
import {
  amountOnRecord,
  begunWith,
  chosenOf,
  isNarrowed,
  isOf,
  nameInBook,
  nameOfChosen,
  narrowedTo,
  noticeWords,
  paidOrReceived,
  paymentWords,
  sourceOf,
  subjectDetail,
  subjectOf,
  takenOutWords,
  tieOf,
} from './cash-flows.js';
import type { LedgerAddress, TieLine } from './cash-flows.js';
import './capital.css';

type Narrow = NarrowBy<'cash_flows'>;
type Said = (tone: 'good' | 'bad', words: string) => void;

/** One field for the three things a payment is of: it finds each by its name, and one goes for another. */
function OfField({
  address,
  narrowBy,
  first,
}: {
  address: LedgerAddress;
  narrowBy: Narrow;
  first: CashFlowRow | undefined;
}): ReactNode {
  /** The lists are asked for once somebody looks for one. */
  const [asked, setAsked] = useState(false);
  const [picked, setPicked] = useState<RecordChoice | null>(null);
  const investments = useQuery({ ...everyInvestmentQuery({ limit: LIST_LIMIT }), enabled: asked });
  const commitments = useQuery({ ...commitmentsQuery, enabled: asked });
  const sponsors = useQuery({ ...sponsorsQuery, enabled: asked });
  const [i, c, s] = [investments.data?.items, commitments.data?.items, sponsors.data?.items];
  const choices = useMemo(
    () => recordChoices({ investments: i, commitments: c, sponsors: s }).filter(isOf),
    [i, c, s],
  );
  const chosen = chosenOf(address);
  const name =
    chosen === null
      ? null
      : picked?.id === chosen.id
        ? picked.name
        : nameOfChosen(chosen.entity, first);
  return (
    <NamedRecordField
      label="Investment, fund or sponsor"
      placeholder="All of them"
      filterClass="pb-cap-filter is-wide"
      choices={choices}
      settled={asked && [investments, commitments, sponsors].every((list) => !list.isLoading)}
      value={chosen === null || name === null ? null : { id: chosen.id, name }}
      onAsk={() => setAsked(true)}
      onChange={(choice) => {
        const one = choice !== null && isOf(choice) ? choice : null;
        setPicked(one);
        narrowBy(narrowedTo(one));
      }}
    />
  );
}

/** The search and the filters; a phone keeps all but the search behind one button. */
function Filters({
  address,
  narrowBy,
  first,
  vehicles,
}: {
  address: LedgerAddress;
  narrowBy: Narrow;
  /** The first of the payments found, which names what the address names by its id. */
  first: CashFlowRow | undefined;
  vehicles: readonly VehicleSummary[];
}): ReactNode {
  const narrow = useNarrowScreen();
  const lists = useQuery(taxonomyQuery).data?.domains ?? [];
  const types = lists.find(({ domain }) => domain === 'flow_type')?.terms ?? [];
  const { q, ...filters } = address;
  const fields = (
    <>
      <FilterField
        label="Vehicle"
        all="All vehicles"
        className="pb-cap-filter is-wide"
        options={vehicles.map(({ id, name }) => ({ value: id, label: name }))}
        value={address.vehicle ?? ''}
        onPick={(vehicle) => narrowBy({ vehicle })}
      />
      <OfField address={address} narrowBy={narrowBy} first={first} />
      <FilterField
        label="Type"
        all="All types"
        className="pb-cap-filter"
        options={types.map(({ code, label }) => ({ value: code, label }))}
        value={address.type ?? ''}
        onPick={(type) => narrowBy({ type })}
      />
      <div className="pb-cap-days">
        <DayFilter label="From" day={address.from} onDay={(from) => narrowBy({ from })} />
        <DayFilter label="To" day={address.to} onDay={(to) => narrowBy({ to })} />
      </div>
    </>
  );
  return (
    <>
      <ListSearch
        words={q}
        narrowBy={narrowBy}
        label="Search"
        placeholder="Company, fund or vehicle"
      />
      {narrow ? <FoldedFilters set={Object.keys(filters).length}>{fields}</FoldedFilters> : fields}
    </>
  );
}

/* ---- What they come to ---- */

function TypesTable({ totals, file }: { totals: CashFlowTotals; file: TableFile }): ReactNode {
  const money = (amount: string): string => amountText(amount, totals.currency, true);
  return (
    <TableWrap label="Totals by type" file={file}>
      <table className="pb-table pb-cap-sums" aria-label="Totals by type">
        <thead>
          <tr>
            <th>Type</th>
            <th className="num">Payments</th>
            <th className="num">Paid out</th>
            <th className="num">Received</th>
          </tr>
        </thead>
        <tbody>
          {totals.types.map((of) => (
            <tr key={of.flowType}>
              <th scope="row">{labelOf(of.flowType)}</th>
              <NumCell>{count(of.count)}</NumCell>
              <NumCell>{money(of.paidOut)}</NumCell>
              <NumCell>{money(of.received)}</NumCell>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Together</th>
            <NumCell>{count(totals.count)}</NumCell>
            <NumCell>{money(totals.paidOut)}</NumCell>
            <NumCell>{money(totals.received)}</NumCell>
          </tr>
          <tr>
            <th scope="row" colSpan={3}>
              Net
            </th>
            <NumCell>{money(totals.net)}</NumCell>
          </tr>
        </tfoot>
      </table>
    </TableWrap>
  );
}

/** How the payments listed come to what the other pages show of the same investments. */
function StepsToThePages({
  lines,
  currency,
  file,
}: {
  lines: readonly TieLine[];
  currency: string;
  file: TableFile;
}): ReactNode {
  const money = (amount: string | null): string =>
    amount === null ? MISSING : amountText(amount, currency, true);
  const cells = ({ of, invested, distributed }: TieLine): ReactNode => (
    <>
      <td>{of}</td>
      <NumCell>{money(invested)}</NumCell>
      <ReasonCell text={money(distributed)} why="A statement does not say it" />
    </>
  );
  const last = lines.at(-1);
  if (last === undefined) return null;
  const label = 'From payments to the pages';
  return (
    <TableWrap label={label} file={file}>
      <table className="pb-table pb-cap-sums" aria-label={label}>
        <thead>
          <tr>
            <th>What</th>
            <th>Of</th>
            <th className="num">Invested</th>
            <th className="num">Distributions</th>
          </tr>
        </thead>
        <tbody>
          {lines.slice(0, -1).map((line) => (
            <tr key={line.label}>
              <th scope="row">{line.label}</th>
              {cells(line)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{last.label}</th>
            {cells(last)}
          </tr>
        </tfoot>
      </table>
    </TableWrap>
  );
}

/**
 * What the payments under the filters come to. The four figures and whether the other pages show
 * the same always stand there; each type and each step to those pages open under them, so the
 * payments themselves are not a screen away.
 */
function Totals({
  totals,
  under,
}: {
  totals: CashFlowTotals;
  /** What the payments are narrowed by, as the files of these tables say it. */
  under: Pick<TableFile, 'filters' | 'narrowed'>;
}): ReactNode {
  const tie = tieOf(totals);
  const none = totals.count === 0;
  const money = (amount: string): string => (none ? MISSING : formatMoneyM(amount));
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles" data-testid="cash-flow-tiles">
        <StatTile label="Invested" value={money(totals.paidIn)} hint="Contributions" />
        <StatTile
          label="Fees and expenses"
          value={money(totals.feesAndExpenses)}
          hint="Paid beside them"
        />
        <StatTile label="Distributions" value={money(totals.received)} hint="Everything received" />
        <StatTile label="Net" value={money(totals.net)} hint="Received less paid out" />
      </div>
      {none ? null : (
        <div className="pb-cap-adds-up" data-testid="cash-flow-totals">
          {tie === null ? null : <p className="pb-meta">{tie.words}</p>}
          <details className="pb-details">
            <summary>
              {tie === null || tie.lines.length === 0
                ? 'Totals by type'
                : 'Totals by type, and each step to what the pages show'}
            </summary>
            <TypesTable
              totals={totals}
              file={tableFile('cash_flows.types', BY_TYPE, sumLines(totals), under)}
            />
            {tie === null ? null : (
              <StepsToThePages
                lines={tie.lines}
                currency={totals.currency}
                file={tableFile('cash_flows.pages', STEPS, tie.lines, under)}
              />
            )}
          </details>
        </div>
      )}
    </>
  );
}

/* ---- The payments ---- */

/**
 * Takes one payment out of the record: the correction to nothing that its form makes, with the
 * reason asked for first. The payment stays in the audit trail and is deleted nowhere.
 */
function TakeOut({ row, onSaid }: { row: CashFlowRow; onSaid: Said }): ReactNode {
  const [asking, setAsking] = useState(false);
  const enter = useEnterRecord();
  const title = 'Take this payment out';
  const take = (reason: string): void => {
    setAsking(false);
    enter
      .mutateAsync({
        kind: 'cash_flow',
        recordId: row.id,
        shown: { amount: amountOnRecord(row) },
        values: { amount: '0' },
        reason,
      })
      .then(
        (file) => onSaid('good', isOnRecord(file) ? takenOutWords(row) : WAITS),
        (error: unknown) => onSaid('bad', notEnteredWords(title, error, refusalOf(error, []))),
      );
  };
  return (
    <>
      <Button
        appearance="subtle"
        size="small"
        disabledFocusable={enter.isPending}
        aria-label={`Take out: ${paymentWords(row)}`}
        onClick={() => setAsking(true)}
      >
        {enter.isPending ? 'Taking it out' : 'Take out'}
      </Button>
      {asking ? (
        <ReasonDialog
          title={title}
          subject={`${paymentWords(row)}. It will count nowhere any more, and its history is kept.`}
          onCancel={() => setAsking(false)}
          onSubmit={take}
        />
      ) : null}
    </>
  );
}

/** The file with its row, or the document at the page it was read from, and the notice it settled. */
function CameFrom({ row }: { row: CashFlowRow }): ReactNode {
  const { document, notice } = row;
  const source = sourceOf(row);
  const from =
    document === undefined ? (
      source
    ) : (
      <Link
        to="/documents/$id"
        params={{ id: document.id }}
        search={document.page === null ? {} : { page: document.page }}
      >
        {source}
      </Link>
    );
  const settled =
    notice === null ? null : (
      <Link to="/capital-activity/$id" params={{ id: notice.id }}>
        {noticeWords(notice)}
      </Link>
    );
  return (
    <td className="pb-cap-source">
      {from ?? settled ?? MISSING}
      {from === null || settled === null ? null : <span className="pb-cell-sub">{settled}</span>}
    </td>
  );
}

function PaymentRow({
  row,
  mayEnter,
  onSaid,
}: {
  row: CashFlowRow;
  mayEnter: boolean;
  onSaid: Said;
}): ReactNode {
  const { paidOut, received } = paidOrReceived(row);
  const inFull = (amount: string | null): string =>
    amount === null ? '' : amountText(amount, row.currency, true);
  return (
    <tr>
      <td className="pb-nowrap">{formatDate(row.date)}</td>
      <td className="pb-cap-fund">
        {row.investmentId === null ? (
          subjectOf(row)
        ) : (
          <Link to="/portfolio/$id" params={{ id: row.investmentId }}>
            {subjectOf(row)}
          </Link>
        )}
        <span className="pb-cell-sub pb-cap-fund-detail">
          {subjectDetail(row).map((part) => (
            <span key={part}>{part}</span>
          ))}
        </span>
      </td>
      <td className="pb-cap-vehicle">
        <Link to="/portfolio/vehicles/$id" params={{ id: row.vehicleId }}>
          {row.vehicleName}
        </Link>
        {row.clientName === null ? null : <span className="pb-cell-sub">{row.clientName}</span>}
      </td>
      <td>
        {labelOf(row.flowType)}
        {row.note === null ? null : <span className="pb-cell-sub">{row.note}</span>}
      </td>
      <NumCell>{inFull(paidOut)}</NumCell>
      <NumCell>{inFull(received)}</NumCell>
      <CameFrom row={row} />
      {mayEnter ? (
        <td className="pb-cap-row-actions">
          <span className="pb-actions">
            <EditRecordButton
              kind="cash_flow"
              id={row.id}
              name={nameInBook(row)}
              quiet
              label={`Edit: ${paymentWords(row)}`}
              onSaid={onSaid}
            />
            <TakeOut row={row} onSaid={onSaid} />
          </span>
        </td>
      ) : null}
    </tr>
  );
}

function PaymentsTable({
  rows,
  busy,
  onSaid,
}: {
  rows: readonly CashFlowRow[];
  busy: boolean;
  onSaid: Said;
}): ReactNode {
  const mayEnter = useMayEnter('cash_flow');
  return (
    <TableWrap label="Cash flows" busy={busy} file="above">
      <table className="pb-table pb-cap-payments" aria-label="Cash flows">
        <thead>
          <tr>
            <th>Date</th>
            <th>Investment or fund</th>
            <th>Vehicle</th>
            <th>Type</th>
            <th className="num">Paid out</th>
            <th className="num">Received</th>
            <th>Came from</th>
            {mayEnter ? (
              <th>
                <span className="pb-visually-hidden">Change it</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <PaymentRow key={row.id} row={row} mayEnter={mayEnter} onSaid={onSaid} />
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** "5,012 payments", or how many of them stand here so far. */
const howMany = (shown: number, all: number): string =>
  shown === all ? paymentsText(all) : `${count(shown)} of ${paymentsText(all)}`;

/**
 * The ledger (docs/04 M16; decision 0041, D27): every payment on record, newest first, with where
 * it came from, and what the payments under the filters come to, beside what the other pages show
 * for the same investments. A payment is added, corrected and taken out by the form of the book.
 */
export function CashFlowsPage(): ReactNode {
  const [address, narrowBy] = useListAddress('cash_flows');
  const log = useActionLog();
  const list = useInfiniteQuery({ ...cashFlowsQuery(address), placeholderData: keepPreviousData });
  const vehicles = useQuery(vehiclesQuery).data?.items ?? [];
  const pages: readonly CashFlowPage[] = list.data?.pages ?? [];
  const rows = pages.flatMap((page) => page.items);
  // While another list is on its way the one before it still stands here, and names nothing of it.
  const busy = isBehind(list);
  const first = busy ? undefined : rows[0];
  const totals = pages[0]?.totals ?? null;
  const narrowed = isNarrowed(address);
  if (list.isPending) return <PageSkeleton tiles={4} rows={8} />;
  const header = (
    <>
      <PageHeader
        title="Cash flows"
        meta="Every payment on record, the newest first"
        actions={
          <RecordButton
            kind="cash_flow"
            label="Add cash flow"
            begin={begunWith(address, first)}
            primary
            onSaid={log.record}
          />
        }
      />
      <TabNav label="Capital activity" items={CAPITAL_TABS} />
      <RecordResult log={log} />
    </>
  );
  if (!list.isError && totals !== null && totals.count === 0 && !narrowed)
    return (
      <>
        {header}
        <Card testId="cash-flows">
          <EmptyState
            title="No cash flows on record"
            detail="Every contribution, distribution and fee stands here once it is on record, with where it came from."
          />
          <AddFilesLine />
        </Card>
      </>
    );
  const names: FilterNames<'cash_flows'> = {
    vehicle: (id) => vehicles.find((one) => one.id === id)?.name ?? 'One vehicle',
    investment: () => nameOfChosen('core.investment', first),
    fund: () => nameOfChosen('core.sponsor_fund', first),
    sponsor: () => nameOfChosen('core.sponsor', first),
  };
  const under = underFilters('cash_flows', address, names);
  const bar = (
    <ListBar
      views="/capital-activity/cash-flows"
      file={
        rows.length === 0
          ? null
          : tableFile(
              'cash_flows',
              PAYMENTS,
              () => everyRow(pages, (cursor) => cashFlowsAfter(address, cursor)),
              under,
            )
      }
      busy={busy}
      count={
        <span aria-live="polite">
          {rows.length === 0 ? '' : howMany(rows.length, totals?.count ?? rows.length)}
        </span>
      }
      action={
        narrowed ? (
          <Button appearance="subtle" onClick={() => narrowBy(noFilters('cash_flows'))}>
            Clear filters
          </Button>
        ) : undefined
      }
    >
      <Filters address={address} narrowBy={narrowBy} first={first} vehicles={vehicles} />
    </ListBar>
  );
  const isUnread = list.isError && pages.length === 0;
  return (
    <>
      {header}
      {totals === null ? null : <Totals totals={totals} under={under} />}
      <Card testId="cash-flows">
        <SectionHeader>Payments</SectionHeader>
        {bar}
        {isUnread ? (
          <UnavailableState
            error={list.error}
            subject="Cash flows"
            errorTitle="Cash flows unavailable"
            testId="cash-flows-unavailable"
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No payment is found under these filters"
            detail="Change a filter, or clear them to see every payment you may see."
          />
        ) : (
          <PaymentsTable rows={rows} busy={list.isPlaceholderData} onSaid={log.record} />
        )}
        {list.isFetchNextPageError ? (
          <UnavailableState error={list.error} subject="The rest of the list" inline />
        ) : null}
        {list.hasNextPage ? (
          <p className="pb-actions">
            <Button
              disabledFocusable={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? 'Loading more' : 'Show more'}
            </Button>
          </p>
        ) : null}
      </Card>
    </>
  );
}
