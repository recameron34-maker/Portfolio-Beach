import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Field as FluentField, Input, Option } from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import { STATISTIC_NAMES, statisticLabel } from '@pb/contracts';
import type { ApprovedStatistic, Principal } from '@pb/contracts';
import { statisticExpired } from '@pb/workflows';
import { ApiError } from '../../api/client.js';
import { Badge, Card, PageSkeleton, SectionHeader, SimulatedBadge } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ReasonDialog } from '../../components/WorkflowActions.js';
import { formatDate } from '../../lib/format.js';
import type { ActionLog } from '../../lib/workflow.js';
import {
  describeStatisticError,
  statisticRegisterQuery,
  useProposeStatistic,
  useStatisticCommand,
} from './statistics-api.js';
import {
  proposalBody,
  proposalFor,
  statisticQuarterChoices,
  proposalProblems,
  STATISTIC_TONES,
  statisticFacts,
  statisticRights,
  statisticTitle,
  statisticValue,
} from './statistics.js';
import type { ProposalForm, StatisticRights } from './statistics.js';

/**
 * The Disclosures tab's second section, the approved statistics register (docs/04 M19, docs/18
 * section 21, decision 0031 S29): each statistic with its value, dates, state and people, newest
 * as-of date first. Investor relations propose one; an approver who did not propose it approves
 * it, and an approver withdraws one with a reason. A role that may not read the register sees
 * nothing of it and never asks for it. Results go to the page's one status region.
 */
export function StatisticsSection({
  me,
  log,
  focusStatus,
}: {
  me: Principal | undefined;
  log: ActionLog;
  focusStatus: () => void;
}): ReactNode {
  const readable = statisticRights(me, '').read;
  const register = useQuery(statisticRegisterQuery(readable));
  const command = useStatisticCommand();
  const [proposing, setProposing] = useState(false);
  const [withdrawing, setWithdrawing] = useState<ApprovedStatistic | null>(null);
  // The API's own list of readers is what counts: a 404 shows nothing, as for any other role.
  if (!readable || (register.error instanceof ApiError && register.error.status === 404))
    return null;
  const rights = statisticRights(me, register.data?.asOf ?? '');
  const approve = (s: ApprovedStatistic): void =>
    command.mutate(
      { id: s.id, rowVersion: s.rowVersion, body: { command: 'approve' } },
      {
        onSuccess: (done) => {
          log.record(
            'good',
            `${statisticTitle(done)} was approved. Reports cite it from that quarter end, through ${formatDate(done.expiresAt)}.`,
          );
          focusStatus();
        },
        onError: (err) => log.record('bad', `Approve: ${describeStatisticError(err)}`),
      },
    );
  const withdraw = (s: ApprovedStatistic, reason: string): void =>
    command.mutate(
      { id: s.id, rowVersion: s.rowVersion, body: { command: 'withdraw', reason } },
      {
        onSuccess: (done) => {
          log.record(
            'good',
            `${statisticTitle(done)} was withdrawn. No report cites it from now on, and a package that already cites it is refused at approval and at release until it is sent back and generated again.`,
          );
          focusStatus();
        },
        onError: (err) => log.record('bad', `Withdraw: ${describeStatisticError(err)}`),
      },
    );
  return (
    <>
      {proposing && register.data !== undefined ? (
        <ProposeStatisticForm
          today={register.data.asOf}
          onLog={log}
          onDone={() => setProposing(false)}
        />
      ) : null}
      <Card testId="statistics">
        <SectionHeader
          actions={
            rights.propose && !proposing ? (
              <Button
                appearance="secondary"
                icon={<Add16Regular />}
                disabled={register.data === undefined}
                onClick={() => setProposing(true)}
              >
                Propose a statistic
              </Button>
            ) : undefined
          }
        >
          Approved statistics
        </SectionHeader>
        <p className="pb-meta pb-statistics-lead">
          The figures a client report states about the firm. Each is counted by a rule from the
          positions on record, never typed, and a report cites the latest Approved one as of its
          period end.
        </p>
        {register.isPending ? (
          <PageSkeleton rows={2} />
        ) : register.isError ? (
          <UnavailableState
            error={register.error}
            subject="The approved statistics"
            testId="statistics-unavailable"
          />
        ) : register.data.statistics.length === 0 ? (
          <p className="pb-meta">No statistic has been proposed.</p>
        ) : (
          <ol className="pb-statistics" aria-label="Approved statistics">
            {register.data.statistics.map((s) => (
              <StatisticItem
                key={s.id}
                statistic={s}
                today={register.data.asOf}
                rights={rights}
                busy={command.isPending}
                onApprove={approve}
                onWithdraw={setWithdrawing}
              />
            ))}
          </ol>
        )}
      </Card>
      {withdrawing === null ? null : (
        <ReasonDialog
          title="Withdraw the statistic"
          subject={`${statisticTitle(withdrawing)}, with the value ${statisticValue(withdrawing)}. No report cites a withdrawn statistic, and a withdrawal cannot be undone.`}
          onCancel={() => setWithdrawing(null)}
          onSubmit={(reason) => {
            setWithdrawing(null);
            withdraw(withdrawing, reason);
          }}
        />
      )}
    </>
  );
}

/** One statistic: its name, value and state, then its facts in words and the rule that counted it. */
function StatisticItem({
  statistic: s,
  today,
  rights,
  busy,
  onApprove,
  onWithdraw,
}: {
  statistic: ApprovedStatistic;
  today: string;
  rights: StatisticRights;
  busy: boolean;
  onApprove: (s: ApprovedStatistic) => void;
  onWithdraw: (s: ApprovedStatistic) => void;
}): ReactNode {
  const title = statisticTitle(s);
  const actions = [
    rights.approve(s) ? (
      <Button
        key="approve"
        size="small"
        appearance="primary"
        aria-label={`Approve ${title}`}
        disabled={busy}
        onClick={() => onApprove(s)}
      >
        Approve
      </Button>
    ) : null,
    rights.withdraw(s) ? (
      <Button
        key="withdraw"
        size="small"
        appearance="secondary"
        aria-label={`Withdraw ${title}`}
        disabled={busy}
        onClick={() => onWithdraw(s)}
      >
        Withdraw
      </Button>
    ) : null,
  ].filter((button) => button !== null);
  return (
    <li className={`pb-statistic is-${s.state.toLowerCase()}`} data-testid={`statistic-${s.id}`}>
      <div className="pb-disclosure-version-head">
        <span className="pb-disclosure-version-name">{statisticLabel(s.name)}</span>
        <span className="pb-statistic-value">{statisticValue(s)}</span>
        <Badge tone={STATISTIC_TONES[s.state]}>{s.state}</Badge>
        {statisticExpired(s.expiresAt, today) ? <Badge tone="bad">Expired</Badge> : null}
        {actions.length === 0 ? null : <span className="pb-disclosure-actions">{actions}</span>}
      </div>
      <p className="pb-meta-list pb-disclosure-facts">
        {statisticFacts(s, today).map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
      </p>
      <p className="pb-meta pb-disclosure-scope-line">
        Counted by rule {s.queryCode} from the positions on record
      </p>
    </li>
  );
}

/**
 * Proposes a statistic of the register (investor relations): which one, the quarter end it is
 * counted as of (none after the API clock's day) and its expiry, the configured number of days
 * after that day unless changed. No field takes a value: the API counts it when it is proposed.
 */
function ProposeStatisticForm({
  today,
  onLog,
  onDone,
}: {
  today: string;
  onLog: ActionLog;
  onDone: () => void;
}): ReactNode {
  const propose = useProposeStatistic();
  const [form, setForm] = useState<ProposalForm>(() => proposalFor(today));
  const [touched, setTouched] = useState(false);
  const problems = proposalProblems(form, today);
  const error = (key: keyof ProposalForm): object =>
    touched && problems[key] !== undefined
      ? { validationState: 'error' as const, validationMessage: problems[key] }
      : {};
  const set = (patch: Partial<ProposalForm>): void => setForm((f) => ({ ...f, ...patch }));
  // The form replaces the button that opened it, so its first field takes focus.
  const formRef = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }, []);
  return (
    <Card panel testId="statistic-propose-form">
      <SectionHeader aside={<SimulatedBadge />}>Propose a statistic</SectionHeader>
      <p className="pb-meta">
        Its value is counted from the positions on record as of the quarter end chosen. Reports cite
        it once an approver who did not propose it approves it, through its expiry.
      </p>
      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          const body = proposalBody(form, today);
          if (body === null) return;
          propose.mutate(body, {
            onSuccess: (done) => {
              onLog.record(
                'good',
                `${statisticTitle(done)} was proposed with the value ${statisticValue(done)}. An approver who did not propose it approves it.`,
              );
              onDone();
            },
            onError: (err) =>
              onLog.record('bad', `Propose a statistic: ${describeStatisticError(err)}`),
          });
        }}
      >
        <div className="pb-disclosure-form">
          <FluentField label="Statistic" required {...error('name')}>
            <Dropdown
              className="pb-disclosure-control"
              placeholder="Choose a statistic"
              value={form.name === '' ? '' : statisticLabel(form.name)}
              selectedOptions={form.name === '' ? [] : [form.name]}
              onOptionSelect={(_e, d) => set({ name: d.optionValue ?? '' })}
            >
              {STATISTIC_NAMES.map((name) => (
                <Option key={name} value={name}>
                  {statisticLabel(name)}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          <FluentField label="As of" required {...error('asOf')}>
            <Dropdown
              className="pb-disclosure-control"
              placeholder="Choose a quarter end"
              value={form.asOf === '' ? '' : formatDate(form.asOf)}
              selectedOptions={form.asOf === '' ? [] : [form.asOf]}
              onOptionSelect={(_e, d) => set({ asOf: d.optionValue ?? '' })}
            >
              {statisticQuarterChoices(today).map((day) => (
                <Option key={day} value={day}>
                  {formatDate(day)}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          <FluentField
            label="Expires"
            required
            hint="The last day a report may cite it."
            {...error('expiresAt')}
          >
            <Input
              className="pb-disclosure-control"
              type="date"
              value={form.expiresAt}
              onChange={(_e, d) => set({ expiresAt: d.value })}
            />
          </FluentField>
        </div>
        <div className="pb-disclosure-form-actions">
          <Button appearance="secondary" onClick={onDone}>
            Cancel
          </Button>
          <Button appearance="primary" type="submit" disabled={propose.isPending}>
            Propose
          </Button>
        </div>
      </form>
    </Card>
  );
}
