import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Option } from '@fluentui/react-components';
import { D } from '@pb/calc';
import type {
  DealDossier,
  DealSplit,
  OpportunityDetail,
  SplitBody,
  SplitVersion,
} from '@pb/contracts';
import {
  followsPolicy,
  isLiveStage,
  NO_VEHICLE_YET,
  proposeSplit,
  roundingWords,
  splitDifference,
} from '@pb/workflows';
import type { SplitProposal } from '@pb/workflows';
import { vehiclesQuery } from '../../app/queries.js';
import { SecondPerson } from '../../components/SecondPerson.js';
import { ReasonDialog } from '../../components/WorkflowActions.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, NumCell, SectionHeader } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, groupThousands, MISSING } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import type { ActionLog } from '../../lib/workflow.js';
import { closedTo, dealCommand, useSay } from './deal-api.js';
import { splitColumns, splitLines } from './deal-files.js';
import { AMOUNT_FROM, SPLIT_STATE } from './deal-words.js';
import { DealForm, LongField, TextField } from './DealForm.js';
import { isAmount, isPositiveAmount } from './pipeline.js';

const PATH = '/opportunities/{id}/splits';

/** An amount to the cent, grouped, with the deal's currency said once in the table's head. */
function exact(value: string | null): string {
  if (value === null || !isAmount(value)) return MISSING;
  const [whole = '0', cents = '00'] = D(value).toFixed(2).split('.');
  return `${groupThousands(whole)}.${cents}`;
}

/** A vehicle in the split: what it asked for, and a share of its own where one was given. */
interface TypedLine {
  vehicleId: string;
  name: string;
  asked: string;
  capitalLeft: string | null;
  isOnDeal: boolean;
  /** Null while it takes what the policy gives. */
  share: string | null;
}

/** All that a person typed; what they did not follows the record, which may change meanwhile. */
interface Typed {
  amount: string | null;
  shares: ReadonlyMap<string, string>;
  /** The vehicles that have no line on the deal yet. */
  added: readonly { id: string; name: string; asked: string }[];
  reason: string;
}
const NOTHING_TYPED: Typed = { amount: null, shares: new Map(), added: [], reason: '' };

function linesOf({ vehicles }: DealSplit, { shares, added }: Typed): TypedLine[] {
  const isHeld = new Set(vehicles.map((v) => v.id));
  return [
    ...vehicles.map((v) => ({ ...v, isOnDeal: true })),
    ...added
      .filter((v) => !isHeld.has(v.id))
      .map((v) => ({ ...v, capitalLeft: null, isOnDeal: false })),
  ].map(({ id, ...v }) => ({ ...v, vehicleId: id, share: shares.get(id) ?? null }));
}

function proposalFor(
  amount: string,
  lines: readonly TypedLine[],
  policy: DealSplit['policy'],
): SplitProposal | null {
  if (!isPositiveAmount(amount) || !lines.every((l) => isAmount(l.asked))) return null;
  return proposeSplit(
    amount.trim(),
    lines.map((l) => ({ id: l.vehicleId, asked: l.asked.trim(), capitalLeft: l.capitalLeft })),
    policy,
  );
}

function AddVehicle({
  taken,
  onAdd,
}: {
  taken: readonly string[];
  onAdd: (vehicle: { id: string; name: string }) => void;
}): ReactNode {
  const vehicles = useQuery({ ...vehiclesQuery, retry: retryUnlessUnavailable });
  const free = (vehicles.data?.items ?? []).filter((v) => !taken.includes(v.id));
  return (
    <Dropdown
      className="pb-pipe-control"
      aria-label="Add a vehicle"
      placeholder={vehicles.isError ? 'Vehicles could not load' : 'Add a vehicle'}
      value=""
      selectedOptions={[]}
      onOptionSelect={(_e, d) => {
        const vehicle = free.find((v) => v.id === d.optionValue);
        if (vehicle !== undefined) onAdd({ id: vehicle.id, name: vehicle.name });
      }}
    >
      {free.map((v) => (
        <Option key={v.id} value={v.id} text={v.name}>
          {v.name}
        </Option>
      ))}
    </Dropdown>
  );
}

function SplitForm({
  id,
  split,
  currency,
  log,
}: {
  id: string;
  split: DealSplit;
  currency: string;
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [isTried, setTried] = useState(false);
  const change = (to: Partial<Typed>): void => setTyped((all) => ({ ...all, ...to }));
  const { reason } = typed;
  const amount = typed.amount ?? split.amount ?? '';
  const lines = linesOf(split, typed);
  const proposal = proposalFor(amount, lines, split.policy);
  const given = new Map(
    proposal?.ok === true ? proposal.lines.map((l) => [l.vehicleId, l.amount]) : [],
  );
  const shareOf = (l: TypedLine): string => l.share ?? given.get(l.vehicleId) ?? '';
  const isEmpty = lines.length === 0;
  const hasCapitalLeft = lines.some((l) => l.capitalLeft !== null);
  const shares = lines.map((l) => ({ vehicleId: l.vehicleId, amount: shareOf(l).trim() }));
  const isComplete = isPositiveAmount(amount) && shares.every((l) => isAmount(l.amount));
  const difference = isComplete ? splitDifference(amount.trim(), shares) : null;
  const isShared = proposal !== null && isComplete && followsPolicy(proposal, shares);
  // The policy shares what is on record: another amount goes to an approver, however it is shared.
  const isPolicy = isShared && split.amount !== null && D(split.amount).eq(D(amount.trim()));
  /** Whether it is known by now that these are not the policy's shares of what is on record. */
  const isOwn = !isPolicy && (isComplete || lines.some((l) => l.share !== null));
  const wrong = !isPositiveAmount(amount)
    ? 'Say how much there is to share'
    : !isComplete
      ? 'Every vehicle needs what it asked for and a share, and 0 is a share'
      : difference !== null && !difference.isZero()
        ? `The shares come to ${exact(difference.abs().toFixed(2))} ${difference.isNegative() ? 'less' : 'more'} than the amount`
        : null;
  const send = (): void => {
    setTried(true);
    if (wrong !== null || (!isPolicy && reason.trim() === '')) return;
    const body: SplitBody = {
      amount: amount.trim(),
      lines: lines.map((l, i) => ({
        vehicleId: l.vehicleId,
        ...(l.isOnDeal ? {} : { asked: l.asked.trim() }),
        amount: shares[i]?.amount ?? '0',
      })),
      ...(isPolicy ? {} : { reason: reason.trim() }),
    };
    say(
      dealCommand.split(id, body),
      isPolicy ? 'The shares of the policy are in force' : 'The split waits for an approver',
      'Share the deal out',
      () => {
        setTyped(NOTHING_TYPED);
        setTried(false);
      },
    );
  };
  return (
    <>
      {isEmpty ? null : (
        <TableWrap label="Shares by vehicle" file={{ none: 'a form' }}>
          <table className="pb-table pb-pipe-allocations" aria-label="Shares by vehicle">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th className="num">Asked for ({currency})</th>
                {hasCapitalLeft ? <th className="num">Left to invest</th> : null}
                <th className="num">The policy gives</th>
                <th className="num">Share</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.vehicleId}>
                  <th scope="row">{l.name}</th>
                  {l.isOnDeal ? (
                    <NumCell>{exact(l.asked)}</NumCell>
                  ) : (
                    <td className="num">
                      <Input
                        className="pb-pipe-control is-short"
                        aria-label={`Asked for, ${l.name}`}
                        inputMode="decimal"
                        value={l.asked}
                        onChange={(_e, d) =>
                          change({
                            added: typed.added.map((v) =>
                              v.id === l.vehicleId ? { ...v, asked: d.value } : v,
                            ),
                          })
                        }
                      />
                    </td>
                  )}
                  {hasCapitalLeft ? <NumCell>{exact(l.capitalLeft)}</NumCell> : null}
                  <NumCell>{exact(given.get(l.vehicleId) ?? null)}</NumCell>
                  <td className="num">
                    <Input
                      className="pb-pipe-control is-short"
                      aria-label={`Share, ${l.name}`}
                      inputMode="decimal"
                      value={shareOf(l)}
                      onChange={(_e, d) =>
                        change({ shares: new Map(typed.shares).set(l.vehicleId, d.value) })
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <div className="pb-pipe-allocation-foot">
        <AddVehicle
          taken={lines.map((l) => l.vehicleId)}
          onAdd={(v) => change({ added: [...typed.added, { ...v, asked: '' }] })}
        />
        {lines.some((l) => l.share !== null) ? (
          <Button size="small" appearance="subtle" onClick={() => change({ shares: new Map() })}>
            Take the policy&apos;s shares again
          </Button>
        ) : null}
      </div>
      <p className="pb-note" data-testid="split-policy">
        {isEmpty
          ? NO_VEHICLE_YET
          : proposal?.ok === false
            ? proposal.why
            : `The policy shares by what each vehicle ${proposal?.ok === true && proposal.basis === 'capital_left' ? 'has left to invest' : 'asked for'}. ${roundingWords(split.policy)}`}
      </p>
      {isEmpty ? null : (
        <DealForm
          label="Share the deal out"
          testId="split-form"
          command={isPolicy ? 'Use these shares' : 'Send for approval'}
          waits={wrong}
          isBusy={isBusy}
          onSend={send}
        >
          <TextField
            label={`Amount to share (${currency})`}
            isRequired
            isDecimal
            hint={
              split.amount === null || split.amountFrom === null
                ? 'Neither an offer, a decision nor a target is on record, so say it here.'
                : `On record: ${exact(split.amount)}, ${AMOUNT_FROM[split.amountFrom]}.`
            }
            value={amount}
            onChange={(value) => change({ amount: value })}
          />
          {isOwn ? (
            <LongField
              label={
                isShared ? 'Where this amount comes from' : 'Why it is not what the policy gives'
              }
              isRequired
              hint="An approver other than you reads it and answers."
              wrong={isTried && reason.trim() === '' ? 'Give the reason.' : null}
              value={reason}
              onChange={(value) => change({ reason: value })}
            />
          ) : null}
        </DealForm>
      )}
    </>
  );
}

function VersionCommands({
  id,
  version,
  roles,
  userId,
  log,
}: {
  id: string;
  version: SplitVersion;
  roles: readonly string[];
  userId: string | null;
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [isReturning, setReturning] = useState(false);
  const isOwn = version.preparedBy.id === userId;
  const name = `split ${version.version}`;
  if (isOwn)
    return (
      <>
        <Button
          size="small"
          appearance="outline"
          disabled={isBusy}
          onClick={() =>
            say(
              dealCommand.answerSplit(id, version.id, { command: 'withdraw' }),
              `Withdrawn: ${name}`,
              `Withdraw ${name}`,
            )
          }
        >
          Withdraw
        </Button>
        <span className="pb-meta">
          <SecondPerson
            otherwise="You sent these shares: somebody else approves them."
            own="You sent these shares. To approve them yourself, take a second look: the audit trail says that you did."
          />
        </span>
      </>
    );
  if (!roles.includes('approver')) return <span className="pb-meta">An approver answers it.</span>;
  return (
    <span className="pb-command-buttons">
      <Button
        size="small"
        appearance="outline"
        disabled={isBusy}
        onClick={() =>
          say(
            dealCommand.answerSplit(id, version.id, { command: 'approve' }),
            `Approved and in force: ${name}`,
            `Approve ${name}`,
          )
        }
      >
        Approve
      </Button>
      <Button size="small" appearance="subtle" disabled={isBusy} onClick={() => setReturning(true)}>
        Send back
      </Button>
      {isReturning ? (
        <ReasonDialog
          title="Send back"
          subject={`Split ${version.version} of this deal`}
          onCancel={() => setReturning(false)}
          onSubmit={(note) => {
            setReturning(false);
            say(
              dealCommand.answerSplit(id, version.id, { command: 'return', note }),
              `Sent back: ${name}`,
              `Send back ${name}`,
            );
          }}
        />
      ) : null}
    </span>
  );
}

function VersionTable({
  version,
  currency,
}: {
  version: SplitVersion;
  currency: string;
}): ReactNode {
  const label = `Split ${version.version}`;
  return (
    <TableWrap
      label={label}
      file={tableFile('opportunity.split', splitColumns(currency), splitLines(version), {
        title: label,
      })}
    >
      <table className="pb-table" aria-label={label}>
        <thead>
          <tr>
            <th>Vehicle</th>
            <th className="num">{`Asked for (${currency})`}</th>
            <th className="num">The policy gave</th>
            <th className="num">Share</th>
          </tr>
        </thead>
        <tbody>
          {version.lines.map((l) => (
            <tr key={l.vehicle.id}>
              <th scope="row">{l.vehicle.name}</th>
              <NumCell>{exact(l.asked)}</NumCell>
              <NumCell>{exact(l.proposed)}</NumCell>
              <NumCell>{exact(l.amount)}</NumCell>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              Together
            </th>
            <NumCell>{exact(version.amount)}</NumCell>
          </tr>
        </tfoot>
      </table>
    </TableWrap>
  );
}

function versionWords(v: SplitVersion): string {
  const by = `Set by ${v.preparedBy.name} on ${formatDate(dayOf(v.preparedAt))}`;
  const why = v.followsPolicy
    ? 'as the policy gives it'
    : `with the reason: ${v.reason ?? MISSING}`;
  const decided =
    v.decidedBy === null || v.state === 'Withdrawn'
      ? ''
      : ` ${v.state === 'Approved' ? 'Approved' : 'Sent back'} by ${v.decidedBy.name} on ${formatDate(dayOf(v.decidedAt ?? v.preparedAt))}${v.decisionNote === null ? '' : `: ${v.decisionNote.replace(/\.$/, '')}`}.`;
  return `${by}, ${why.replace(/\.$/, '')}.${decided}`;
}

/** Said of shares of a live deal that come to another amount than there is to share; null where they do not. */
function movedWords({ amount, amountFrom }: DealSplit, shared: string): string | null {
  if (amount === null || amountFrom === null || D(amount).eq(D(shared))) return null;
  return `These shares come to ${exact(shared)}. On record now is ${exact(amount)}, ${AMOUNT_FROM[amountFrom]}.`;
}

/**
 * How the deal is shared between our vehicles (docs/18 section 4.3): the shares in force or on
 * their way, every earlier version folded, and the form that starts from what the policy gives.
 */
export function SplitCard({
  detail,
  dossier: { split },
  roles,
  userId,
  log,
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
  roles: readonly string[];
  userId: string | null;
  log: ActionLog;
}): ReactNode {
  const waiting = split.versions.find((v) => v.state === 'Sent');
  const inForce = split.versions.find((v) => v.state === 'Approved');
  const shown = [waiting, inForce].filter((v) => v !== undefined);
  const earlier = split.versions.filter((v) => !shown.includes(v));
  const isLive = isLiveStage(detail.stage);
  const movedOf = (v: SplitVersion): string | null => (isLive ? movedWords(split, v.amount) : null);
  const isOpen = isLive && waiting === undefined;
  const canShare = isOpen && closedTo(roles, 'POST', PATH) === null;
  // Its lines may say what each vehicle received though no split was ever sent.
  const isWaiting = isOpen && D(detail.allocationTotals.received).lte(0);
  return (
    <Card testId="deal-split" id="deal-split">
      <SectionHeader>Shares between our vehicles</SectionHeader>
      {shown.length === 0 && !canShare ? (
        <EmptyLine
          title={isWaiting ? 'Not shared out yet' : 'Not shared out by the policy'}
          detail={
            isWaiting
              ? 'The deal team or operations do that, from what the policy gives each vehicle.'
              : 'What each vehicle asked for and received stands under Allocations.'
          }
          testId="split-empty"
        />
      ) : null}
      {shown.map((v) => (
        <div key={v.id} data-testid={`split-${v.version}`}>
          <p className="pb-pipe-said">
            <Badge tone={SPLIT_STATE[v.state].tone}>{SPLIT_STATE[v.state].text}</Badge>{' '}
            {versionWords(v)}
          </p>
          <VersionTable version={v} currency={detail.currency} />
          {movedOf(v) === null ? null : (
            <p className="pb-note" data-testid="split-moved">
              {movedOf(v)}
            </p>
          )}
          {v.state === 'Sent' ? (
            <div className="pb-actions pb-pipe-gap">
              <VersionCommands id={detail.id} version={v} roles={roles} userId={userId} log={log} />
            </div>
          ) : null}
        </div>
      ))}
      {!canShare ? null : inForce === undefined ? (
        <SplitForm id={detail.id} split={split} currency={detail.currency} log={log} />
      ) : (
        <details className="pb-details">
          <summary>Share it out again</summary>
          <SplitForm id={detail.id} split={split} currency={detail.currency} log={log} />
        </details>
      )}
      {earlier.length === 0 ? null : (
        <details className="pb-details">
          <summary>Earlier versions ({earlier.length})</summary>
          <ul className="pb-list">
            {earlier.map((v) => (
              <li key={v.id}>
                Version {v.version}, {SPLIT_STATE[v.state].text.toLowerCase()}. {versionWords(v)}{' '}
                {v.lines.map((l) => `${l.vehicle.name} ${exact(l.amount)}`).join('; ')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
