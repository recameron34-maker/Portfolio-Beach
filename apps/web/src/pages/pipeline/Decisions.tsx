import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import { decisionWord } from '@pb/contracts';
import type { DecisionList, DecisionRow } from '@pb/contracts';
import { PIPELINE_TABS } from '../../app/nav.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
  TableWrap,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { formatDate, formatMoneyMIn, labelOf, MISSING, plural } from '../../lib/format.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { CommitteeCard } from './Committee.js';
import { decisionsQuery } from './deal-api.js';
import { DECISION, sentences, voteCounts } from './deal-words.js';
import { decisionSearch, NO_DECISION_FILTERS } from './pipeline.js';
import type { DecisionFilters } from './pipeline.js';
import './pipeline.css';

const META =
  'Every decision of the committee and every deal we passed on, with who decided, the reason and the conditions.';

/** The reason of a pass with its note, the conditions of an approval, or that none was given. */
function whyOf({ decision, passReasonCode, note, conditions }: DecisionRow): ReactNode {
  if (decision === 'passed')
    return sentences([
      passReasonCode === null ? 'No reason on record' : labelOf(passReasonCode),
      note,
    ]);
  if (conditions.length === 0) return note ?? '';
  return (
    <ul className="pb-list">
      {conditions.map((condition, i) => (
        <li key={i}>{condition}</li>
      ))}
    </ul>
  );
}

/**
 * The day it was decided. A deal brought in finished without that day had been decided by the day
 * it was recorded here, and the cell says no more than that.
 */
function DayCell({ decidedOn, recordedOn }: DecisionRow): ReactNode {
  if (decidedOn !== null) return <td className="pb-col-fit">{formatDate(decidedOn)}</td>;
  if (recordedOn === null) return <td className="pb-col-fit is-missing">Date not given</td>;
  const by = formatDate(recordedOn);
  return (
    <td
      className="pb-col-fit"
      title={`Its day was not given: it was decided by ${by}, when it was recorded here`}
    >
      By {by}
    </td>
  );
}

function Rows({ rows }: { rows: readonly DecisionRow[] }): ReactNode {
  return (
    <TableWrap label="Decisions" tall>
      <table className="pb-table" aria-label="Decisions">
        <thead>
          <tr>
            <th className="pb-col-fit">Decided on</th>
            <th>Deal</th>
            <th>Sponsor</th>
            <th className="pb-col-fit">Decision</th>
            <th className="num">Amount</th>
            <th>Reason or conditions</th>
            <th className="pb-col-fit">Votes</th>
            <th className="pb-col-fit">Recorded by</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid={`decision-row-${r.id}`}>
              <DayCell {...r} />
              <td className="pb-col-text">
                <Link to="/pipeline/$id" params={{ id: r.opportunityId }}>
                  {r.dealName}
                </Link>
                <span className="pb-cell-sub">
                  {r.companyName}, {labelOf(r.dealType)}
                </span>
              </td>
              <td className="pb-col-text">
                <Link to="/sponsors/$id" params={{ id: r.sponsor.id }}>
                  {r.sponsor.name}
                </Link>
              </td>
              <td className="pb-col-fit">
                <Badge tone={DECISION[r.decision].tone}>{DECISION[r.decision].text}</Badge>
              </td>
              <NumCell>{formatMoneyMIn(r.amount, r.currency)}</NumCell>
              <td className="pb-col-text">{whyOf(r)}</td>
              <td className="pb-col-fit">{r.votes === null ? '' : voteCounts(r.votes)}</td>
              <td className="pb-col-fit">{r.by?.name ?? MISSING}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function Choice({
  id,
  label,
  all,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  /** What stands there while it leaves nothing out. */
  all: string;
  options: readonly { value: string; text: string }[];
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <Field>
      <Label htmlFor={id}>{label}</Label>
      <Dropdown
        id={id}
        className="pb-pipe-filter"
        value={options.find((o) => o.value === value)?.text ?? all}
        selectedOptions={[value]}
        onOptionSelect={(_e, d) => onChange(d.optionValue ?? '')}
      >
        <Option value="">{all}</Option>
        {options.map((o) => (
          <Option key={o.value} value={o.value} text={o.text}>
            {o.text}
          </Option>
        ))}
      </Dropdown>
    </Field>
  );
}

const WORDS = decisionWord.options.map((value) => ({ value, text: DECISION[value].text }));

function Search({
  list,
  filters,
  onChange,
}: {
  /** What there is to search by, once it is read. */
  list: DecisionList | undefined;
  filters: DecisionFilters;
  onChange: (filters: DecisionFilters) => void;
}): ReactNode {
  const set = (patch: Partial<DecisionFilters>): void => onChange({ ...filters, ...patch });
  const isSearching = Object.values(decisionSearch(filters)).some((v) => v !== undefined);
  return (
    <Toolbar
      end={
        <Button size="small" disabled={!isSearching} onClick={() => onChange(NO_DECISION_FILTERS)}>
          Clear search
        </Button>
      }
    >
      <Field>
        <Label htmlFor="decision-q">Deal, company or words</Label>
        <Input
          id="decision-q"
          className="pb-pipe-filter"
          value={filters.q}
          onChange={(_e, d) => set({ q: d.value })}
        />
      </Field>
      <Choice
        id="decision-word"
        label="Decision"
        all="All decisions"
        options={WORDS}
        value={filters.decision}
        onChange={(value) => set({ decision: decisionWord.safeParse(value).data ?? '' })}
      />
      <Choice
        id="decision-sponsor"
        label="Sponsor"
        all="All sponsors"
        options={(list?.sponsors ?? []).map((s) => ({ value: s.id, text: s.name }))}
        value={filters.sponsorId}
        onChange={(sponsorId) => set({ sponsorId })}
      />
      <Choice
        id="decision-reason"
        label="Reason of a pass"
        all="All reasons"
        options={(list?.passReasons ?? []).map((code) => ({ value: code, text: labelOf(code) }))}
        value={filters.reason}
        onChange={(reason) => set({ reason })}
      />
      <Field>
        <Label htmlFor="decision-from">Decided from</Label>
        <Input
          id="decision-from"
          type="date"
          value={filters.from}
          onChange={(_e, d) => set({ from: d.value })}
        />
      </Field>
      <Field>
        <Label htmlFor="decision-to">Decided to</Label>
        <Input
          id="decision-to"
          type="date"
          value={filters.to}
          onChange={(_e, d) => set({ to: d.value })}
        />
      </Field>
    </Toolbar>
  );
}

function Found({ list }: { list: DecisionList }): ReactNode {
  if (list.items.length === 0)
    return (
      <EmptyState
        title="No decision matches this search"
        detail="Try part of the deal or company name, another sponsor or reason, or a wider range of dates."
        testId="decisions-none-found"
      />
    );
  return (
    <>
      <Rows rows={list.items} />
      {list.found > list.items.length ? (
        <p className="pb-meta pb-pipe-note" data-testid="decisions-truncated">
          Showing the {list.items.length} newest of {list.found}; narrow the search to see the rest.
        </p>
      ) : null}
    </>
  );
}

/**
 * Every decision (docs/04 M5): what the committee decided on each deal and every pass, searched by
 * name, sponsor, answer, reason and day; and, above it, who decides on a deal.
 */
export function DecisionsPage(): ReactNode {
  const [filters, setFilters] = useState<DecisionFilters>(NO_DECISION_FILTERS);
  const found = useQuery({
    ...decisionsQuery(decisionSearch(filters)),
    placeholderData: keepPreviousData,
  });
  const list = found.data;
  return (
    <>
      <PageHeader title="Pipeline" meta={META} />
      <TabNav label="Pipeline" items={PIPELINE_TABS} />
      <Card testId="decisions">
        <SectionHeader
          aside={
            list === undefined || list.total === 0
              ? undefined
              : `${list.found} of ${plural(list.total, 'decision')}`
          }
        >
          Decisions
        </SectionHeader>
        {list?.total === 0 ? (
          <>
            <EmptyState
              title="No decision is on record yet"
              detail="Each decision of the committee and each deal we pass on is listed here with its reason. Old deals come with their answer in the Deals sheet."
              testId="decisions-empty"
            />
            <AddFilesLine without={['deal']} />
          </>
        ) : (
          <>
            <Search list={list} filters={filters} onChange={setFilters} />
            {found.isError ? (
              <UnavailableState
                inline
                error={found.error}
                subject="The decisions"
                testId="decisions-unavailable"
              />
            ) : list === undefined ? (
              <RowsSkeleton rows={5} label="Reading the decisions" />
            ) : (
              <Found list={list} />
            )}
          </>
        )}
      </Card>
      <CommitteeCard />
    </>
  );
}
