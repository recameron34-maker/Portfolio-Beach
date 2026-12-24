import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type {
  CapitalNoticeAlert,
  CapitalNoticeCommand,
  CapitalNoticeCommandBody,
  CapitalNoticeDetail,
  CapitalNoticeState,
  TradeTicketRow,
  WireInstructionRow,
} from '@pb/contracts';
import { capitalNoticeMachine } from '@pb/workflows';
import { ApiError } from '../../api/client.js';
import { privateMode } from '../../app/env.js';
import { describeActionError, useCapitalNoticeCommand } from '../../app/mutations.js';
import { capitalNoticeQuery, meQuery } from '../../app/queries.js';
import { plainWords } from '../../components/plain-words.js';
import { StepStrip } from '../../components/StepStrip.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Breadcrumbs,
  Card,
  EmptyLine,
  ErrorState,
  KeyValueTable,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  SimulatedBadge,
  StatTile,
} from '../../components/ui.js';
import { formatDate, formatDateTime, labelOf, MISSING } from '../../lib/format.js';
import {
  isSettled,
  noticeState,
  noticeSteps,
  OTHER_AMOUNT,
  settledByPayment,
  TO_CONFIRM,
} from '../../lib/notices.js';
import {
  commandLabel,
  commandOptions,
  dueLabel,
  dueTone,
  humanizeState,
  ticketTone,
  wireTone,
} from '../../lib/states.js';
import type { CommandOption } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import {
  ActionLogCard,
  ActionStatus,
  CommandButtons,
  ReasonDialog,
} from '../../components/WorkflowActions.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { useMay } from '../book/may.js';
import { DraftTicketDialog } from './DraftTicketDialog.js';
import { NoticeChecks } from './NoticeChecks.js';
import {
  OtherAmounts,
  PaidAlready,
  PaidLine,
  PaymentsOnRecord,
  RecordPayment,
} from './NoticePayment.js';
import {
  ALERT_DAYS_BEFORE_DUE,
  cashFlowTone,
  isStepHere,
  noticeAmount,
  noticeSubject,
  thingsStandingOut,
} from './notices.js';
import type { NoticeStepCommand } from './notices.js';
import { noticeCommandLabel, paidBy } from './payments.js';
import {
  alertWords,
  BLOCKER_WORDS,
  instructionWithheld,
  nothingToRelease,
  REGISTER_RESTRICTED,
  RELEASE_ALLOWED,
} from './tickets.js';
import { kindLabel, NUMBER_SOURCE_WORDS, RESULT_WORDS } from './wires.js';
import { RecordComments } from '../work/Comments.js';
import './capital.css';

type NoticeOption = CommandOption<CapitalNoticeState, CapitalNoticeCommand>;
type StepOption = CommandOption<CapitalNoticeState, NoticeStepCommand>;
const isStep = (o: NoticeOption): o is StepOption => isStepHere(o.command);

const BANK_DETAILS =
  'Bank details are never extracted from documents; tickets release only against a Verified instruction.';

/** Where a notice sits: Capital activity, then its notices. */
const TRAIL = [
  { label: 'Capital activity', to: '/capital-activity' },
  { label: 'Notices', to: '/capital-activity' },
];

/** The commands that move a notice on; recording a wire change is not one of them. */
const FORWARD: ReadonlySet<CapitalNoticeCommand> = new Set([
  'extract',
  'review',
  'draftTicket',
  'approveTicket',
  'confirmFunding',
  'reconcile',
]);

/** The page's one line of what came of a command; focus goes there when the command took its button with it. */
const STATUS_ID = 'notice-action-status';

/** Paid through the team's own bank or administrator: it needs no ticket and no instruction here. */
const paidElsewhere = ({ state, ticket }: CapitalNoticeDetail): boolean =>
  settledByPayment(state, ticket?.state ?? null);
const NONE_NEEDED = "None was needed: the notice's payment is on record.";

/**
 * The hold and the SEC-12.4 alerts in one block under the header, each line a dot, a word and
 * its sentence. It takes the bad band once, when a hold or a bad alert stands; otherwise it is
 * plain lines, or the one line that no alert stands. The private portal keeps no wire
 * instructions, so there only what the notice itself says is left of them.
 */
function HoldsAndAlerts({ notice }: { notice: CapitalNoticeDetail }): ReactNode {
  const paid = paidElsewhere(notice);
  const hold = privateMode || paid ? null : notice.wireChangeHold;
  const alerts = notice.alerts
    .filter((a) => !privateMode || a === 'urgency_language')
    .filter((a) => !paid || a !== 'unverified_instruction')
    .map((alert) => ({ alert, words: alertWords(alert, notice.daysToDue) }));
  const bad = hold !== null || alerts.some(({ words }) => words.tone === 'bad');
  if (privateMode && alerts.length === 0) return null;
  return (
    <section className={bad ? 'pb-cap-holds is-bad' : 'pb-cap-holds'} aria-label="Holds and alerts">
      {hold === null ? null : (
        <p className="pb-cap-hold-line" data-testid="wire-hold">
          <Badge tone="bad">Held</Badge>
          <span>
            Wire instructions changed within the hold window. Ticket approval is held until{' '}
            {formatDate(hold.until)} ({hold.holdDays} days).
          </span>
        </p>
      )}
      <div data-testid="notice-alerts">
        {alerts.length === 0 ? (
          <p className="pb-meta">No alerts on this notice.</p>
        ) : (
          <ul className="pb-cap-alert-list" aria-label="Notice alerts">
            {alerts.map(({ alert, words }) => (
              <li key={alert}>
                <Badge tone={words.tone}>{words.label}</Badge>
                <span>{words.sentence}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** What became of the money, in the word this build has for it. */
const settledWord = (): string => (privateMode ? 'Paid' : 'Settled');

/** What is on record of the notice's payment, or what is known where nothing counts yet. */
function PaymentTile({ notice }: { notice: CapitalNoticeDetail }): ReactNode {
  const ahead = notice.cashFlows.find(({ status }) => status === 'record_status.approved');
  const known =
    ahead !== undefined
      ? `Counts from ${formatDate(ahead.date)}`
      : notice.payments.length > 0
        ? TO_CONFIRM
        : notice.otherAmounts.length > 0
          ? OTHER_AMOUNT
          : privateMode
            ? 'No payment on record'
            : 'No approved cash flow yet';
  return (
    <StatTile
      label={settledWord()}
      value={noticeAmount(notice.settledAmount, notice.currency)}
      hint={notice.settledAmount === null ? known : 'Sum of approved cash flows'}
    />
  );
}

function DueTile({ notice }: { notice: CapitalNoticeDetail }): ReactNode {
  if (isSettled(notice.state)) {
    return (
      <StatTile
        label="Days to due"
        value={settledWord()}
        hint={`Was due ${formatDate(notice.dueDate)}`}
      />
    );
  }
  const tone = dueTone(notice.daysToDue, ALERT_DAYS_BEFORE_DUE);
  return (
    <StatTile
      label="Days to due"
      value={dueLabel(notice.daysToDue)}
      hint={`Due ${formatDate(notice.dueDate)}`}
      tone={tone === 'bad' || tone === 'watch' ? tone : undefined}
    />
  );
}

function CashFlowsCard({ notice }: { notice: CapitalNoticeDetail }): ReactNode {
  // A payment that was on record already was not created by the notice.
  const title = paidElsewhere(notice) ? 'Cash flows' : 'Cash flows created';
  return (
    <Card testId="notice-cash-flows">
      <SectionHeader>{title}</SectionHeader>
      {notice.cashFlows.length === 0 ? (
        <EmptyLine
          title="No cash flows yet"
          detail="They are created when the ticket is approved and funding is confirmed."
        />
      ) : (
        <TableWrap
          label={title}
          file={tableFile(
            'notice.cash_flows',
            [
              ['Date', 'day', (f) => f.date],
              ['Type', 'text', (f) => labelOf(f.flowType)],
              ['Currency', 'text', () => notice.currency],
              ['Amount', 'money', (f) => f.amount],
              ['Status', 'text', (f) => labelOf(f.status)],
            ],
            notice.cashFlows,
          )}
        >
          <table className="pb-table" aria-label={title}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th className="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {notice.cashFlows.map((f) => (
                <tr key={f.id}>
                  <td className="pb-nowrap">{formatDate(f.date)}</td>
                  <td>{labelOf(f.flowType)}</td>
                  <NumCell>{noticeAmount(f.amount, notice.currency)}</NumCell>
                  <td className="pb-nowrap">
                    <Badge tone={cashFlowTone(f.status)}>{labelOf(f.status)}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/**
 * Whether the ticket can be released now, or every reason it cannot, in words (SEC-12.3): a dot
 * and a sentence a line, with no box (the holds and alerts above carry the page's one band).
 */
function ReleaseStatus({ ticket }: { ticket: TradeTicketRow }): ReactNode {
  if (nothingToRelease(ticket.state)) {
    return (
      <p className="pb-meta pb-cap-release" data-testid="ticket-release">
        Nothing to release: the ticket is {humanizeState(ticket.state)}.
      </p>
    );
  }
  if (ticket.release.allowed) {
    return (
      <p className="pb-cap-release pb-cap-dot-line" data-testid="ticket-release">
        <span className="pb-cap-dot is-good" aria-hidden="true" />
        <span>{RELEASE_ALLOWED}</span>
      </p>
    );
  }
  return (
    <div className="pb-cap-release" data-testid="ticket-release">
      <p className="pb-cap-release-title">Release is blocked:</p>
      <ul className="pb-cap-dot-list" aria-label="Release blockers">
        {ticket.release.blockers.map((b) => (
          <li key={b}>
            <span className="pb-cap-dot is-bad" aria-hidden="true" />
            <span>{BLOCKER_WORDS[b]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function personAt(person: { name: string } | null, at: string | null): string {
  if (person === null || at === null) return MISSING;
  return `${person.name}, ${formatDateTime(at)}`;
}

/**
 * The notice's trade ticket (docs/04 M16): the figures, the people and the release check. The
 * version it was approved against is a register row, so a reader outside the register sees that
 * it is restricted, never the missing placeholder.
 */
function TicketCard({ notice }: { notice: CapitalNoticeDetail }): ReactNode {
  const ticket = notice.ticket;
  const instruction = ticket?.wireInstruction ?? null;
  const absent = ticket !== null && instructionWithheld(ticket) ? REGISTER_RESTRICTED : MISSING;
  return (
    <Card testId="ticket-panel">
      <SectionHeader
        aside={
          ticket === null ? undefined : (
            <Badge tone={ticketTone(ticket.state)}>{humanizeState(ticket.state)}</Badge>
          )
        }
      >
        Trade ticket
      </SectionHeader>
      {ticket === null && paidElsewhere(notice) ? (
        <EmptyLine title="No trade ticket" detail={NONE_NEEDED} />
      ) : ticket === null ? (
        <EmptyLine
          title="No trade ticket yet"
          detail="Draft ticket creates one from the notice's amount and due date. The preparer and the approver must differ."
        />
      ) : (
        <>
          <KeyValueTable
            label="Trade ticket"
            columns={1}
            rows={[
              { label: 'Amount', value: noticeAmount(ticket.amount, ticket.currency) },
              {
                label: 'Funding date',
                value: <span className="pb-nowrap">{formatDate(ticket.fundingDate)}</span>,
              },
              { label: 'Prepared by', value: personAt(ticket.preparedBy, ticket.preparedAt) },
              { label: 'Approved by', value: personAt(ticket.approvedBy, ticket.approvedAt) },
              {
                label: 'Instruction version',
                value:
                  instruction === null ? (
                    absent
                  ) : (
                    <span className="pb-cap-subject">
                      <Link to="/capital-activity/wires/$id" params={{ id: instruction.id }}>
                        Version {instruction.version}
                      </Link>
                      <Badge tone={wireTone(instruction.state)}>
                        {humanizeState(instruction.state)}
                      </Badge>
                    </span>
                  ),
              },
              {
                label: 'Bank details',
                value: instruction === null ? absent : instruction.bankDetailsMasked,
              },
            ]}
          />
          <ReleaseStatus ticket={ticket} />
        </>
      )}
    </Card>
  );
}

/**
 * The counterparty's active Verified instruction, masked, with the way to the register
 * (SEC-12.2). The API hands the row to the register's readers only (operations, approvers,
 * auditors, platform admins); every other reader gets null whether or not one is on file, so
 * the card decides from the alerts: unverified_instruction says none is on file, and without
 * that alert one is on file and the card says the register is restricted.
 */
function WireCard({
  wire,
  alerts,
  needed,
}: {
  wire: WireInstructionRow | null;
  alerts: readonly CapitalNoticeAlert[];
  needed: boolean;
}): ReactNode {
  const restricted = wire === null && !alerts.includes('unverified_instruction');
  return (
    <Card testId="notice-wire">
      <SectionHeader
        aside={restricted ? undefined : <Link to="/capital-activity/wires">Wire register</Link>}
      >
        Wire instruction
      </SectionHeader>
      {restricted ? (
        <EmptyLine
          title="A Verified instruction is on file"
          detail="Its details are kept in the wire register, which operations, approvers, auditors and platform admins read. The alerts and the release check on this page already take it into account."
        />
      ) : wire === null ? (
        <EmptyLine
          title="No Verified instruction on file"
          detail={
            needed
              ? 'The ticket can be approved only against a Verified instruction. Operations propose one in the wire register and a second person verifies it by callback.'
              : NONE_NEEDED
          }
        />
      ) : (
        <KeyValueTable
          label="Active wire instruction"
          columns={1}
          rows={[
            {
              label: 'Counterparty',
              value: `${wire.counterparty.name} (${kindLabel(wire.counterparty.kind)})`,
            },
            {
              label: 'Version',
              value: (
                <span className="pb-cap-subject">
                  <Link to="/capital-activity/wires/$id" params={{ id: wire.id }}>
                    Version {wire.version}
                  </Link>
                  <Badge tone={wireTone(wire.state)}>{humanizeState(wire.state)}</Badge>
                </span>
              ),
            },
            { label: 'Bank details', value: wire.bankDetailsMasked },
            {
              label: 'Verified on',
              value: wire.verifiedAt === null ? MISSING : formatDateTime(wire.verifiedAt),
            },
            {
              label: 'Callback',
              value:
                wire.callback === null
                  ? MISSING
                  : `${wire.callback.by.name} (${NUMBER_SOURCE_WORDS[wire.callback.numberSource]}, ${RESULT_WORDS[wire.callback.result].toLowerCase()})`,
            },
          ]}
        />
      )}
    </Card>
  );
}

/** What a command is about, as a sentence of its own where others follow it. */
const inSentences = (about: string, said: readonly string[]): string =>
  said.length === 0 ? about : [`${about}${about.endsWith('.') ? '' : '.'}`, ...said].join(' ');

/**
 * What there is to do about the notice, directly under the header, with no heading or frame: how
 * it was paid; or the payments on record that could be its own, then the commands, the next thing
 * to do first. Why a command is blocked reads under its button, and the result line, the last-step
 * sentence, the command notes and the bank details rule follow as quiet lines.
 *
 * What comes first follows from what is known. A payment that may be the one is confirmed, and one
 * of another amount put right, before anything else is done; a notice that is due with none on
 * record may well be paid, so its payment is recorded first; and before that it takes its next step.
 */
function CommandBlock({
  notice,
  roles,
  onLog,
}: {
  notice: CapitalNoticeDetail;
  roles: readonly string[];
  onLog: ActionLog;
}): ReactNode {
  const command = useCapitalNoticeCommand();
  const mayEnter = useMay('enter');
  const [reasonFor, setReasonFor] = useState<NoticeOption | null>(null);
  const [drafting, setDrafting] = useState(false);
  // A step takes its button with it, and so does a payment that settles the notice: focus goes to
  // what was done, unless the person is somewhere else by then.
  const stood = useRef(notice.state);
  useEffect(() => {
    if (stood.current === notice.state) return;
    stood.current = notice.state;
    if (document.activeElement === document.body) document.getElementById(STATUS_ID)?.focus();
  }, [notice.state]);

  const all = commandOptions(capitalNoticeMachine, notice.state, roles);
  const steps = all.filter(isStep);
  const forward = steps.find((o) => FORWARD.has(o.command))?.command;
  const settle = all.find((o) => o.command === 'settle');
  const offered = settle !== undefined && notice.payments.length > 0;
  const another = notice.otherAmounts.length > 0;
  const due = settle !== undefined && notice.daysToDue <= 0;
  const recordFirst = mayEnter && !offered && !another && (due || forward === undefined);
  const paid = paidElsewhere(notice) ? paidBy(notice) : null;
  const subject = noticeSubject(notice);
  const send = (body: CapitalNoticeCommandBody): void => {
    command.mutate(
      { id: notice.id, body },
      {
        onSuccess: (updated) =>
          onLog.record(
            'good',
            `${labelOf(updated.noticeType)} for ${noticeSubject(updated)} is now ${noticeState(updated.state).word} ${resultSuffix()}`,
          ),
        onError: (error) =>
          onLog.record('bad', `${noticeCommandLabel(body.command)}: ${describeActionError(error)}`),
      },
    );
  };
  // A person recording a wire change says why, and so does whoever reviews a notice that something
  // stands out about (the API refuses either without a reason).
  const standsOut = thingsStandingOut(notice);
  const asksReason = (o: StepOption): boolean =>
    o.needsReason ||
    o.command === 'wireChanged' ||
    (o.command === 'review' && standsOut.length > 0);
  const draftOption = steps.find((o) => o.command === 'draftTicket');
  const notes = steps.filter((o) => o.note !== undefined);
  const record =
    settle === undefined ? null : (
      <RecordPayment notice={notice} primary={recordFirst} onSaid={onLog.record} />
    );
  return (
    <div className="pb-command-block" data-testid="notice-workflow">
      {paid === null ? null : (
        <PaidLine
          notice={notice}
          paid={paid}
          reopen={all.find((o) => o.command === 'reopen')}
          busy={command.isPending}
          onReopen={setReasonFor}
        />
      )}
      {offered ? (
        <PaymentsOnRecord
          notice={notice}
          settle={settle}
          busy={command.isPending}
          onSettle={({ cashFlows }) =>
            send({ command: 'settle', cashFlowIds: cashFlows.map(({ id }) => id) })
          }
        />
      ) : null}
      {another ? <OtherAmounts notice={notice} onSaid={onLog.record} /> : null}
      {isSettled(notice.state) && steps.length === 0 ? (
        paid === null ? (
          <p className="pb-meta">
            {noticeState(notice.state).word} is the last step; nothing further to do.
          </p>
        ) : null
      ) : (
        <div className="pb-command-row">
          {recordFirst ? record : null}
          {steps.length === 0 ? null : (
            <CommandButtons
              options={steps}
              busy={command.isPending}
              appearance="secondary"
              size="medium"
              primary={recordFirst || another || (offered && settle.allowed) ? undefined : forward}
              showBlockedReason
              notAllowedTitle={(o) =>
                o.command === 'extract' ? 'Service accounts only' : undefined
              }
              onIssue={(o) =>
                o.command === 'draftTicket'
                  ? setDrafting(true)
                  : asksReason(o)
                    ? setReasonFor(o)
                    : send({ command: o.command })
              }
            />
          )}
          {recordFirst ? null : record}
          {steps.length === 0 ? null : <SimulatedBadge />}
        </div>
      )}
      {due && mayEnter && !offered && !another ? <PaidAlready /> : null}
      <ActionStatus latest={onLog.latest} testId="notice-action-status" id={STATUS_ID} />
      {notes.map((o) => (
        <p key={o.command} className="pb-note">
          {commandLabel(o.command)}: {plainWords(o.note ?? '')}
        </p>
      ))}
      {privateMode ? null : (
        <p className="pb-note" data-testid="bank-details-note">
          {BANK_DETAILS}
        </p>
      )}
      {reasonFor !== null ? (
        <ReasonDialog
          title={noticeCommandLabel(reasonFor.command)}
          subject={inSentences(
            `${labelOf(notice.noticeType)} for ${subject}`,
            reasonFor.command === 'reopen'
              ? ['The notice opens again, and the cash flow stays on record.']
              : reasonFor.command === 'review'
                ? [...standsOut, 'Say why it is right as it is.']
                : [],
          )}
          onCancel={() => setReasonFor(null)}
          onSubmit={(reason) => {
            // Of the two that ask for a reason, a notice is only ever offered one.
            if (reasonFor.command === 'reopen') send({ command: 'reopen', reason });
            else if (isStep(reasonFor)) send({ command: reasonFor.command, reason });
            setReasonFor(null);
          }}
        />
      ) : null}
      {drafting && draftOption !== undefined ? (
        <DraftTicketDialog
          notice={notice}
          onCancel={() => setDrafting(false)}
          onSubmit={(values) => {
            send({ command: 'draftTicket', ...values });
            setDrafting(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The ticket and the instruction it pays against, the split, the cash flows and the notes. The
 * private portal has none of them (decision 0041, D11): what is left to say of the payment there
 * is in the line under the header.
 */
function Workings({ notice }: { notice: CapitalNoticeDetail }): ReactNode {
  const splits = Object.entries(notice.split);
  return (
    <>
      <div className="pb-two-col">
        <TicketCard notice={notice} />
        <WireCard
          wire={notice.activeWireInstruction}
          alerts={notice.alerts}
          needed={!paidElsewhere(notice)}
        />
      </div>
      <div className="pb-two-col">
        <Card testId="notice-split">
          <SectionHeader>Split</SectionHeader>
          {splits.length === 0 ? (
            <EmptyLine
              title="No split recorded"
              detail="The notice does not break the amount into investment, fees, expenses or interest."
            />
          ) : (
            <KeyValueTable
              label="Split"
              columns={1}
              rows={splits.map(([key, value]) => ({
                label: labelOf(key),
                value: noticeAmount(value, notice.currency),
              }))}
            />
          )}
        </Card>
        <TablesOf id={notice.id} name={`${labelOf(notice.noticeType)}: ${noticeSubject(notice)}`}>
          <CashFlowsCard notice={notice} />
        </TablesOf>
      </div>
    </>
  );
}

function NoticeBody({
  notice,
  roles,
}: {
  notice: CapitalNoticeDetail;
  roles: readonly string[];
}): ReactNode {
  const log = useActionLog();
  const state = noticeState(notice.state);
  return (
    <>
      <PageHeader
        testId="notice-banner"
        crumbs={TRAIL}
        title={`${labelOf(notice.noticeType)}: ${noticeSubject(notice)}`}
        titleAside={<Badge tone={state.tone}>{state.word}</Badge>}
        meta={
          <span className="pb-meta-list">
            <span>{notice.vehicleName}</span>
            <span>Issued {formatDate(notice.issueDate)}</span>
            <span>Due {formatDate(notice.dueDate)}</span>
            <span>
              {noticeAmount(notice.amount, notice.currency)} {notice.currency}
            </span>
          </span>
        }
      />
      <CommandBlock notice={notice} roles={roles} onLog={log} />
      <StepStrip
        label="Notice progress"
        steps={noticeSteps(notice.state, notice.ticket?.state ?? null)}
      />
      <HoldsAndAlerts notice={notice} />
      <NoticeChecks notice={notice} />
      <div ref={balanceTiles} className="pb-tiles" data-testid="notice-tiles">
        <StatTile
          label="Amount"
          value={noticeAmount(notice.amount, notice.currency)}
          hint={notice.currency}
        />
        <PaymentTile notice={notice} />
        <DueTile notice={notice} />
      </div>
      {privateMode ? (
        log.entries.length === 0 ? null : (
          <ActionLogCard entries={log.entries} />
        )
      ) : (
        <>
          <Workings notice={notice} />
          <div className="pb-two-col">
            <Card testId="notice-notes">
              <SectionHeader>Notes</SectionHeader>
              {notice.notes.length === 0 ? (
                <EmptyLine title="No notes" />
              ) : (
                <ul className="pb-list">
                  {notice.notes.map((note, i) => (
                    <li key={i}>{plainWords(note)}</li>
                  ))}
                </ul>
              )}
            </Card>
            <ActionLogCard entries={log.entries} />
          </div>
        </>
      )}
    </>
  );
}

/**
 * One capital notice through the funding workflow (docs/18 section 3), with its alerts, its
 * trade ticket and release check (SEC-12.3), the counterparty's active instruction (SEC-12.2),
 * its split and cash flows.
 */
export function CapitalNoticePage(): ReactNode {
  const { id } = useParams({ from: '/app/capital-activity/$id' });
  const me = useQuery(meQuery);
  const q = useQuery(capitalNoticeQuery(id));
  if (q.isPending) return <PageSkeleton tiles={4} rows={6} />;
  if (q.isError) {
    const hidden =
      q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403);
    return (
      <>
        <Breadcrumbs items={TRAIL} />
        {hidden ? (
          <ErrorState
            title="Notice not found or not visible to you"
            detail="There is no capital notice with this id in your view of the portfolio."
          />
        ) : (
          <UnavailableState
            card
            error={q.error}
            subject="This capital notice"
            errorTitle="Capital notice unavailable"
            testId="notice-unavailable"
          />
        )}
      </>
    );
  }
  return (
    <>
      <NoticeBody notice={q.data} roles={me.data?.roles ?? []} />
      <RecordComments about={{ entity: 'mon.capital_notice', id }} />
    </>
  );
}
