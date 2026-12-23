import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import {
  Button,
  Dropdown,
  Field as FluentField,
  Input,
  Option,
  Textarea,
} from '@fluentui/react-components';
import { icDecisionOutcome } from '@pb/contracts';
import type { DealStage, IcDecision } from '@pb/contracts';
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
import { DocumentField } from '../documents/DocumentField.js';
import type { ChosenDocument } from '../documents/DocumentField.js';
import { useRecordIcDecision } from './api.js';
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

/** What the paper a committee decides on is filed as, when it is added here. */
const COMMITTEE_PAPER = 'doc_type.investment_memo';

function DecisionForm({
  opportunityId,
  stage,
  roles,
  log,
}: {
  opportunityId: string;
  stage: DealStage;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const record = useRecordIcDecision();
  const { money, unit } = useAmounts();
  const [decisionDate, setDecisionDate] = useState('');
  const [decision, setDecision] = useState<Outcome | ''>('');
  const [amount, setAmount] = useState('');
  const [conditions, setConditions] = useState('');
  const [memo, setMemo] = useState<ChosenDocument | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [touched, setTouched] = useState(false);
  const reasonId = useId();
  const amountText = amount.trim();
  const amountOk = amountText === '' || isPositiveAmount(amountText);
  const ready = isIsoDate(decisionDate) && amountOk;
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
          conditions: conditionsFromText(conditions),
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
      <FluentField label="Decision" required>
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
        hint="One per line; blank lines are dropped. Each condition of an approval becomes an open diligence task for the deal lead."
      >
        <Textarea
          value={conditions}
          resize="vertical"
          onChange={(_e, d) => setConditions(d.value)}
        />
      </FluentField>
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
 * from IC to Approved. Approvers record them while the deal sits at IC.
 */
export function IcDecisionsCard({
  opportunityId,
  stage,
  decisions,
  roles,
  log,
  readOnly = false,
}: {
  opportunityId: string;
  stage: DealStage;
  decisions: readonly IcDecision[];
  roles: readonly string[];
  log: ActionLog | null;
  readOnly?: boolean;
}): ReactNode {
  const { money } = useAmounts();
  const rows = [...decisions].sort((a, b) => b.decisionDate.localeCompare(a.decisionDate));
  return (
    <Card testId="ic-decisions">
      <SectionHeader
        aside={rows.length === 0 ? undefined : `${plural(rows.length, 'decision')}, newest first`}
      >
        IC decisions
      </SectionHeader>
      {rows.length === 0 ? (
        <EmptyState
          title="No IC decision recorded"
          detail="An approver records the committee's decision, its amount and conditions while the deal is at IC."
          testId="ic-decisions-empty"
        />
      ) : (
        <TableWrap label="IC decisions" file={tableFile('opportunity.decisions', DECISIONS, rows)}>
          <table className="pb-table" aria-label="IC decisions">
            <thead>
              <tr>
                <th>Date</th>
                <th>Decision</th>
                <th className="num">Amount</th>
                <th>Conditions</th>
                <th>Recorded by</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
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
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {readOnly || log === null ? null : (
        <DecisionForm opportunityId={opportunityId} stage={stage} roles={roles} log={log} />
      )}
    </Card>
  );
}
