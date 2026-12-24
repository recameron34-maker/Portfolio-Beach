import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Option } from '@fluentui/react-components';
import type { AllocationRow, AllocationTotals, ClosingSummary } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { clientsQuery, vehiclesQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyState, SectionHeader } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { plural } from '../../lib/format.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { blockedTitle, resultSuffix } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AllocationLead, AllocationLinesTable } from './AllocationLines.js';
import { usePutAllocations } from './api.js';
import {
  allocatedTotal,
  allocationsBody,
  isCompleteLine,
  linesOf,
  lowerFirst,
  mayUse,
  missingReceivedLines,
  PIPELINE_ROLES,
  tieOutLabel,
  tieOutTone,
} from './pipeline.js';
import type { AllocationLine } from './pipeline.js';

const INCOMPLETE = 'Every line needs a vehicle and a requested amount';

/**
 * The received total of the lines as typed against the closing commitment, or what the tie-out
 * waits for when no closing exists (M22), beside the Save button: a running total of the edit, not
 * the saved figures (the lead above the lines states those). The total is what was received: a
 * requested amount never stands in. Only writers see it, and writers are shown every line; with
 * no line typed there is nothing to total, so the editor leaves it out.
 */
function TypedTotalLine({
  closing,
  total,
}: {
  closing: ClosingSummary | null;
  total: string | null;
}): ReactNode {
  const { money, words } = useAmounts();
  if (closing === null) {
    return (
      <span className="pb-meta">
        Received {money(total)}. The tie-out starts once the closing record exists.
      </span>
    );
  }
  return (
    <>
      <span className="pb-meta">
        Received {money(total)} against a commitment of {money(closing.commitmentAmount)}.
      </span>
      <Badge tone={tieOutTone(closing.allocationTieOut)}>
        {words(tieOutLabel(closing.allocationTieOut))}
      </Badge>
    </>
  );
}

const EMPTY_LINE: AllocationLine = { vehicleId: '', clientId: '', requested: '', received: '' };

function Editor({
  opportunityId,
  name,
  rows,
  closing,
  roles,
  log,
}: {
  opportunityId: string;
  name: string;
  rows: readonly AllocationRow[];
  closing: ClosingSummary | null;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const vehicles = useQuery({ ...vehiclesQuery, retry: retryUnlessUnavailable });
  const clients = useQuery({ ...clientsQuery, retry: retryUnlessUnavailable });
  const put = usePutAllocations();
  const { words } = useAmounts();
  const [lines, setLines] = useState<AllocationLine[]>(() => linesOf(rows));
  // The saved lines the typed ones began with. Once others are saved, those are shown: the whole
  // list is replaced at a save, so one typed over the lines before would put the old amounts back.
  const saved = JSON.stringify(linesOf(rows));
  const [begun, setBegun] = useState(saved);
  const [overtaken, setOvertaken] = useState(false);
  if (saved !== begun) {
    const own = put.isPending || JSON.stringify(linesOf(put.data?.allocations ?? [])) === saved;
    setOvertaken(!own && JSON.stringify(lines) !== begun);
    setLines(linesOf(rows));
    setBegun(saved);
  }
  const vehicleItems = vehicles.data?.items ?? [];
  const clientItems = clients.data?.items ?? [];
  const complete = lines.every(isCompleteLine);
  const total = allocatedTotal(lines);
  const missing = missingReceivedLines(lines);
  const blocked =
    blockedTitle({
      allowed: mayUse(roles, PIPELINE_ROLES.allocations),
      roles: PIPELINE_ROLES.allocations,
    }) ?? (complete ? null : INCOMPLETE);
  const edit = (change: (lines: AllocationLine[]) => AllocationLine[]): void => {
    setLines(change);
    setOvertaken(false);
  };
  const update = (index: number, patch: Partial<AllocationLine>): void =>
    edit((ls) => ls.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const remove = (index: number): void => edit((ls) => ls.filter((_l, i) => i !== index));
  const save = (): void => {
    if (blocked !== null) return;
    put.mutate(
      { id: opportunityId, body: allocationsBody(lines) },
      {
        onSuccess: (updated) =>
          log.record(
            'good',
            `Allocations saved for ${updated.name}: ${plural(updated.allocations.length, 'line')}, ${
              updated.closing === null
                ? 'no closing record to tie out yet'
                : words(lowerFirst(tieOutLabel(updated.closing.allocationTieOut)))
            } ${resultSuffix()}`,
          ),
        onError: (error) =>
          log.record('bad', `Save allocations for ${name}: ${describeActionError(error)}`),
      },
    );
  };
  return (
    <>
      {overtaken ? (
        <p role="status" className="pb-notice pb-notice-bad" data-testid="allocations-overtaken">
          Someone else saved these lines while you were typing, so they show what is saved now.
          Check them, then type your change again.
        </p>
      ) : null}
      {lines.length === 0 ? (
        <EmptyState
          title="No allocation lines"
          detail="Add a line per vehicle, and per client for a client-directed share."
          testId="allocations-empty"
        />
      ) : (
        <TableWrap label="Allocations" file={{ none: 'a form' }}>
          <table className="pb-table pb-pipe-allocations" aria-label="Allocations">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Client</th>
                <th className="num">Requested</th>
                <th className="num">Received</th>
                <th>Remove</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => {
                const vehicleName = vehicleItems.find((v) => v.id === line.vehicleId)?.name ?? '';
                const clientName = clientItems.find((c) => c.id === line.clientId)?.name ?? '';
                return (
                  <tr key={i} data-testid={`allocation-row-${i}`}>
                    <td>
                      <Dropdown
                        className="pb-pipe-control"
                        aria-label={`Vehicle, line ${i + 1}`}
                        placeholder={
                          vehicles.isError ? 'Vehicles could not load' : 'Choose a vehicle'
                        }
                        value={vehicleName}
                        selectedOptions={line.vehicleId === '' ? [] : [line.vehicleId]}
                        onOptionSelect={(_e, d) => update(i, { vehicleId: d.optionValue ?? '' })}
                      >
                        {vehicleItems.map((v) => (
                          <Option key={v.id} value={v.id} text={v.name}>
                            {v.name}
                          </Option>
                        ))}
                      </Dropdown>
                    </td>
                    <td>
                      <Dropdown
                        className="pb-pipe-control"
                        aria-label={`Client, line ${i + 1}`}
                        placeholder="Vehicle line"
                        value={clientName}
                        selectedOptions={line.clientId === '' ? [] : [line.clientId]}
                        onOptionSelect={(_e, d) => update(i, { clientId: d.optionValue ?? '' })}
                      >
                        <Option value="">Vehicle line (no client)</Option>
                        {clientItems.map((c) => (
                          <Option key={c.id} value={c.id} text={c.name}>
                            {c.name}
                          </Option>
                        ))}
                      </Dropdown>
                    </td>
                    <td className="num">
                      <Input
                        className="pb-pipe-control is-short"
                        aria-label={`Requested, line ${i + 1}`}
                        inputMode="decimal"
                        value={line.requested}
                        onChange={(_e, d) => update(i, { requested: d.value })}
                      />
                    </td>
                    <td className="num">
                      <Input
                        className="pb-pipe-control is-short"
                        aria-label={`Received, line ${i + 1}`}
                        inputMode="decimal"
                        value={line.received}
                        onChange={(_e, d) => update(i, { received: d.value })}
                      />
                    </td>
                    <td>
                      <Button
                        size="small"
                        appearance="subtle"
                        aria-label={`Remove line ${i + 1}`}
                        onClick={() => remove(i)}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {clients.isError ? (
        <p className="pb-note">
          The client list could not load, so a client cannot be picked right now. Vehicle lines can
          still be saved.
        </p>
      ) : null}
      {missing === 0 ? null : (
        <p className="pb-note" data-testid="allocations-missing-received">
          {plural(missing, 'line')} {missing === 1 ? 'has' : 'have'} no received amount yet. The
          tie-out counts received amounts only: a requested amount never stands in for one.
        </p>
      )}
      <div className="pb-pipe-allocation-foot">
        <Button
          size="small"
          appearance="secondary"
          onClick={() => edit((ls) => [...ls, { ...EMPTY_LINE }])}
        >
          Add line
        </Button>
        <Button
          size="small"
          appearance="primary"
          disabled={blocked !== null || put.isPending}
          {...(blocked === null ? {} : { title: blocked })}
          onClick={save}
        >
          Save allocations
        </Button>
        {lines.length === 0 ? null : <TypedTotalLine closing={closing} total={total} />}
      </div>
    </>
  );
}

/**
 * Requested against received by vehicle and client (docs/04 M5, M22). The card leads with the
 * deal's own figures, the same for every reader: the closing commitment and the received total
 * against it once a closing record exists, the requested total beside the target commitment
 * before. The lines follow by vehicle, the client lines under their vehicle as quiet secondary
 * detail (AllocationLines.tsx). The whole list is saved at once (PUT replaces it); the tie-out of
 * the received amounts against the closing commitment decides whether the deal can close. Roles
 * the route does not admit see the lines read only, and so does everyone while the lines take no
 * change (`lock` says why: the closing is confirmed, or the deal is closed). A reader who is shown
 * fewer lines than the deal has (a client line follows the client's entitlement, SEC-5.2) is told
 * how many are not shown; writers are always shown every line.
 */
export function AllocationsEditor({
  opportunityId,
  name,
  rows,
  totals,
  targetCommitment,
  closing,
  roles,
  log,
  lock,
}: {
  opportunityId: string;
  name: string;
  /** The lines the reader is shown. */
  rows: readonly AllocationRow[];
  /** The totals of every line of the deal, with the number the reader is not shown. */
  totals: AllocationTotals;
  targetCommitment: string | null;
  closing: ClosingSummary | null;
  roles: readonly string[];
  log: ActionLog;
  /** Why the lines take no change (allocationsLock), or null while they do. */
  lock: string | null;
}): ReactNode {
  const canEdit = mayUse(roles, PIPELINE_ROLES.allocations) && lock === null;
  return (
    <Card testId="allocations-editor">
      <SectionHeader aside={totals.lines === 0 ? undefined : plural(totals.lines, 'line')}>
        Allocations
      </SectionHeader>
      {lock === null ? null : (
        <p className="pb-note" data-testid="allocations-lock">
          {lock}.
        </p>
      )}
      <AllocationLead
        totals={totals}
        commitment={closing?.commitmentAmount ?? null}
        tieOut={closing?.allocationTieOut ?? null}
        targetCommitment={targetCommitment}
      />
      {canEdit ? (
        <Editor
          opportunityId={opportunityId}
          name={name}
          rows={rows}
          closing={closing}
          roles={roles}
          log={log}
        />
      ) : totals.lines === 0 ? (
        <EmptyState
          title="No allocation lines"
          detail="The deal team or operations records the allocation by vehicle and client."
          testId="allocations-empty"
        />
      ) : (
        <AllocationLinesTable rows={rows} hiddenLines={totals.hiddenLines} />
      )}
    </Card>
  );
}
