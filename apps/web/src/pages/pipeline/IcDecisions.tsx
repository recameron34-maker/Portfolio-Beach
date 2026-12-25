import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Dropdown,
  Field as FluentField,
  Input,
  Option,
  Textarea,
} from '@fluentui/react-components';
import { icDecisionOutcome } from '@pb/contracts';
import type { DealDossier, DealStage, IcConditionInput, IcDecision } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyState, NumCell, SectionHeader } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { formatDate, plural } from '../../lib/format.js';
import { humanizeState } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { blockedTitle, resultSuffix } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { DownloadButton } from '../book/DownloadButton.js';
import { DocumentField } from '../documents/DocumentField.js';
import type { ChosenDocument } from '../documents/DocumentField.js';
import { peopleQuery } from '../work/api.js';
import { useRecordIcDecision } from './api.js';
import { minuteOf } from './deal-api.js';
import {
  conditionsFromText,
  decisionTone,
  isIsoDate,
  isPositiveAmount,
  mayUse,
  PIPELINE_ROLES,
} from './pipeline.js';

type Outcome = IcDecision['decision'];

const OUTCOMES: readonly Outcome[] = icDecisionOutcome.options;

function isOutcome(value: string): value is Outcome {
  return (OUTCOMES as readonly string[]).includes(value);
}

const NOT_AT_IC = 'IC decisions are recorded while the deal is at IC';

/** Who sees to a condition and until when: '' for the deal lead, and for no day. */
interface Charge {
  ownerId: string;
  dueDate: string;
}
const NOBODY: Charge = { ownerId: '', dueDate: '' };

/** Each condition as typed, with who sees to it and by when. */
function ConditionCharges({
  conditions,
  charges,
  onChange,
}: {
  conditions: readonly string[];
  charges: readonly Charge[];
  onChange: (at: number, charge: Charge) => void;
}): ReactNode {
  const team = useQuery(peopleQuery);
  const people = team.data?.items ?? [];
  return (
    <ul className="pb-pipe-span-2 pb-pipe-charges" data-testid="ic-condition-charges">
      {conditions.map((condition, i) => {
        const charge = charges[i] ?? NOBODY;
        return (
          <li key={i}>
            <span>{condition}</span>
            <Dropdown
              className="pb-pipe-control"
              aria-label={`Who sees to condition ${i + 1}`}
              value={people.find((p) => p.id === charge.ownerId)?.name ?? 'The deal lead'}
              selectedOptions={[charge.ownerId]}
              onOptionSelect={(_e, d) => onChange(i, { ...charge, ownerId: d.optionValue ?? '' })}
            >
              <Option value="">The deal lead</Option>
              {people.map((p) => (
                <Option key={p.id} value={p.id} text={p.name}>
                  {p.name}
                </Option>
              ))}
            </Dropdown>
            <Input
              type="date"
              className="pb-pipe-control is-short"
              aria-label={`Condition ${i + 1} is due on`}
              value={charge.dueDate}
              onChange={(_e, d) => onChange(i, { ...charge, dueDate: d.value })}
            />
          </li>
        );
      })}
    </ul>
  );
}

const conditionInput = (text: string, { ownerId, dueDate }: Charge = NOBODY): IcConditionInput =>
  ownerId === '' && !isIsoDate(dueDate)
    ? text
    : {
        text,
        ...(ownerId === '' ? {} : { ownerId }),
        ...(isIsoDate(dueDate) ? { dueDate } : {}),
      };

/** What the paper a committee decides on is filed as, when it is added here. */
const COMMITTEE_PAPER = 'doc_type.investment_memo';

function DecisionForm({
  opportunityId,
  stage,
  tally,
  roles,
  log,
}: {
  opportunityId: string;
  stage: DealStage;
  /** Where the committee's votes stand; null for a team without one, or while none is asked for. */
  tally: DealDossier['votes']['tally'];
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const record = useRecordIcDecision();
  const { money, unit } = useAmounts();
  const [decisionDate, setDecisionDate] = useState('');
  const [decision, setDecision] = useState<Outcome | ''>('');
  const [amount, setAmount] = useState('');
  const [conditions, setConditions] = useState('');
  const [charges, setCharges] = useState<readonly Charge[]>([]);
  const [memo, setMemo] = useState<ChosenDocument | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [touched, setTouched] = useState(false);
  const reasonId = useId();
  const amountText = amount.trim();
  const amountOk = amountText === '' || isPositiveAmount(amountText);
  // What the votes do not carry is not sent: the reason stands under the field.
  const notCarried =
    tally !== null && decision !== '' && decision !== 'deferred' && decision !== tally.carries
      ? tally.says
      : null;
  const typed = conditionsFromText(conditions);
  const ready = isIsoDate(decisionDate) && amountOk && notCarried === null;
  const roleBlocked = blockedTitle({
    allowed: mayUse(roles, PIPELINE_ROLES.icDecision),
    roles: PIPELINE_ROLES.icDecision,
  });
  const blocked = roleBlocked ?? (stage === 'IC' ? null : NOT_AT_IC);
  const submit = (): void => {
    setTouched(true);
    if (!ready || blocked !== null || decision === '') return;
    record.mutate(
      {
        id: opportunityId,
        body: {
          decisionDate,
          decision,
          ...(amountText === '' ? {} : { amount: amountText }),
          conditions: typed.map((text, i) => conditionInput(text, charges[i])),
          ...(memo === null ? {} : { memoDocumentId: memo.id }),
        },
      },
      {
        onSuccess: () => {
          log.record(
            'good',
            `IC decision recorded: ${humanizeState(decision)} on ${formatDate(decisionDate)} ${resultSuffix()}`,
          );
          setConditions('');
          setCharges([]);
          setMemo(null);
          setAmount('');
          setDecision('');
          setDecisionDate('');
          setTouched(false);
        },
        onError: (error) => log.record('bad', `Record IC decision: ${describeActionError(error)}`),
      },
    );
  };
  const button = (
    <Button
      appearance="secondary"
      type="submit"
      disabled={blocked !== null || isAdding || record.isPending}
      {...(blocked === null ? {} : { title: blocked, 'aria-describedby': reasonId })}
    >
      Record decision
    </Button>
  );
  const reason =
    blocked === null ? null : (
      <span className="pb-meta" id={reasonId}>
        {blocked}.
      </span>
    );
  // A role the route does not admit never records a decision: the command and why, on one line.
  if (roleBlocked !== null) {
    return (
      <form
        noValidate
        className="pb-actions pb-pipe-gap"
        data-testid="ic-decision-form"
        aria-label="Record an IC decision"
        onSubmit={(e) => e.preventDefault()}
      >
        {button}
        {reason}
      </form>
    );
  }
  return (
    <form
      noValidate
      className="pb-pipe-form"
      data-testid="ic-decision-form"
      aria-label="Record an IC decision"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FluentField
        label="Decision date"
        required
        {...(touched && !isIsoDate(decisionDate)
          ? { validationState: 'error' as const, validationMessage: 'Give the decision date.' }
          : {})}
      >
        <Input type="date" value={decisionDate} onChange={(_e, d) => setDecisionDate(d.value)} />
      </FluentField>
      <FluentField
        label="Decision"
        required
        {...(notCarried !== null
          ? { validationState: 'error' as const, validationMessage: notCarried }
          : touched && decision === ''
            ? { validationState: 'error' as const, validationMessage: 'Choose the decision.' }
            : tally === null
              ? {}
              : { hint: tally.says })}
      >
        <Dropdown
          placeholder="Choose"
          value={decision === '' ? '' : humanizeState(decision)}
          selectedOptions={decision === '' ? [] : [decision]}
          onOptionSelect={(_e, d) => {
            const v = d.optionValue ?? '';
            setDecision(isOutcome(v) ? v : '');
          }}
        >
          {OUTCOMES.map((o) => (
            <Option key={o} value={o} text={humanizeState(o)}>
              {humanizeState(o)}
            </Option>
          ))}
        </Dropdown>
      </FluentField>
      <FluentField
        label={`Amount (${unit})`}
        {...(touched && !amountOk
          ? {
              validationState: 'error' as const,
              validationMessage: 'Digits with an optional decimal point, above zero.',
            }
          : {
              hint: amountText !== '' && amountOk ? `Reads as ${money(amountText)}.` : 'Optional.',
            })}
      >
        <Input inputMode="decimal" value={amount} onChange={(_e, d) => setAmount(d.value)} />
      </FluentField>
      <FluentField
        className="pb-pipe-span-2"
        label="Conditions"
        hint="One per line; blank lines are dropped. Each condition of an approval becomes an open diligence task for the deal lead, or for whoever you name beside it."
      >
        <Textarea
          value={conditions}
          resize="vertical"
          onChange={(_e, d) => setConditions(d.value)}
        />
      </FluentField>
      {typed.length === 0 ? null : (
        <ConditionCharges
          conditions={typed}
          charges={charges}
          onChange={(at, charge) =>
            setCharges((all) => typed.map((_text, i) => (i === at ? charge : (all[i] ?? NOBODY))))
          }
        />
      )}
      <div className="pb-pipe-span-2">
        <DocumentField
          label="Committee paper"
          hint="Optional: the paper the committee decided on."
          value={memo}
          onChange={setMemo}
          onAdding={setIsAdding}
          opportunityId={opportunityId}
          fileType={COMMITTEE_PAPER}
        />
      </div>
      <div className="pb-actions pb-pipe-form-end">
        {button}
        {reason}
      </div>
    </form>
  );
}

const DECISIONS: readonly FileColumn<IcDecision>[] = [
  ['Date', 'day', (d) => d.decisionDate],
  ['Decision', 'text', (d) => humanizeState(d.decision)],
  ['Amount', 'money', (d) => d.amount],
  ['Conditions', 'text', (d) => (d.conditions.length === 0 ? 'None' : d.conditions.join('; '))],
  ['Recorded by', 'text', (d) => d.recordedBy.name],
];

/**
 * IC decisions (docs/18 section 4): a new row supersedes; the latest approved one clears the gate
 * from IC to Approved. Approvers record them while the deal sits at IC: for a team with a committee
 * the one its votes carry (section 4.2). Each has its minute as a Word file.
 */
export function IcDecisionsCard({
  opportunityId,
  stage,
  decisions,
  dossier = null,
  roles,
  log,
  readOnly = false,
}: {
  opportunityId: string;
  stage: DealStage;
  decisions: readonly IcDecision[];
  /** What stands beside the deal, once it is read: whether a committee votes, and how it stands. */
  dossier?: DealDossier | null;
  roles: readonly string[];
  log: ActionLog | null;
  readOnly?: boolean;
}): ReactNode {
  const { money } = useAmounts();
  return (
    <Card testId="ic-decisions">
      <SectionHeader
        aside={
          decisions.length === 0
            ? undefined
            : `${plural(decisions.length, 'decision')}, newest first`
        }
      >
        IC decisions
      </SectionHeader>
      {decisions.length === 0 ? (
        <EmptyState
          title="No IC decision recorded"
          detail="An approver records the committee's decision, its amount and conditions while the deal is at IC."
          testId="ic-decisions-empty"
        />
      ) : (
        <TableWrap
          label="IC decisions"
          file={tableFile('opportunity.decisions', DECISIONS, decisions)}
        >
          <table className="pb-table" aria-label="IC decisions">
            <thead>
              <tr>
                <th>Date</th>
                <th>Decision</th>
                <th className="num">Amount</th>
                <th>Conditions</th>
                <th>Recorded by</th>
                {log === null ? null : <th className="pb-col-fit">Minute</th>}
              </tr>
            </thead>
            <tbody>
              {decisions.map((d) => (
                <tr key={d.id}>
                  <td className="pb-nowrap">{formatDate(d.decisionDate)}</td>
                  <td>
                    <Badge tone={decisionTone(d.decision)}>{humanizeState(d.decision)}</Badge>
                    {d.memoDocumentId === null ? null : (
                      <span className="pb-cell-sub">
                        <Link to="/documents/$id" params={{ id: d.memoDocumentId }}>
                          Committee paper
                        </Link>
                      </span>
                    )}
                  </td>
                  <NumCell>{money(d.amount)}</NumCell>
                  <td>
                    {d.conditions.length === 0 ? (
                      <span className="pb-meta">None</span>
                    ) : (
                      <ul className="pb-list">
                        {d.conditions.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td>{d.recordedBy.name}</td>
                  {log === null ? null : (
                    <td className="pb-col-fit">
                      <DownloadButton
                        isSmall
                        label="Download"
                        about={`minute of ${formatDate(d.decisionDate)}`}
                        making="Making the minute"
                        file={minuteOf(opportunityId, d.id)}
                        onSaid={log.record}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {readOnly || log === null ? null : (
        <DecisionForm
          opportunityId={opportunityId}
          stage={stage}
          tally={dossier?.votes.tally ?? null}
          roles={roles}
          log={log}
        />
      )}
      {readOnly || dossier === null || dossier.committee.members.length > 0 ? null : (
        <p className="pb-note" data-testid="no-committee">
          No committee is set, so one recorded decision is enough. If several of you decide
          together, an approver names who votes under{' '}
          <Link to="/pipeline/decisions">Decisions</Link>.
        </p>
      )}
    </Card>
  );
}
