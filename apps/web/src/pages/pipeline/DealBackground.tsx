import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { backgroundOutcome } from '@pb/contracts';
import type {
  BackgroundCheck,
  BackgroundCheckBody,
  BackgroundOutcome,
  DealBackground,
  OpportunityDetail,
} from '@pb/contracts';
import { isLiveStage } from '@pb/workflows';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, SectionHeader } from '../../components/ui.js';
import { formatDate, MISSING } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { ActionLog } from '../../lib/workflow.js';
import { closedTo, dealCommand, useSay } from './deal-api.js';
import { BACKGROUND_CHECKS } from './deal-files.js';
import { BACKGROUND_OUTCOME, checkWords, SUBJECT } from './deal-words.js';
import { ChoiceField, DealForm, TextField } from './DealForm.js';
import { isIsoDate } from './pipeline.js';

const PATH = '/opportunities/{id}/background-checks';
const OUTCOMES = backgroundOutcome.options.map((value) => ({
  value,
  text: BACKGROUND_OUTCOME[value].text,
}));
const isOutcome = (value: string): value is BackgroundOutcome =>
  (backgroundOutcome.options as readonly string[]).includes(value);

type Subject = DealBackground['subjects'][number];
/** The deal has one sponsor and one company, and any number of people. */
const keyOf = (subject: Subject): string => subject.contactId ?? subject.kind;
const bodyOf = ({ kind, contactId }: Subject): BackgroundCheckBody =>
  contactId === null ? { subject: kind } : { subject: kind, contactId };

function AskForm({
  id,
  subjects,
  roles,
  log,
}: {
  id: string;
  subjects: readonly Subject[];
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [key, setKey] = useState('');
  const [isTried, setTried] = useState(false);
  const subject = subjects.find((s) => keyOf(s) === key);
  return (
    <DealForm
      label="Ask for a background check"
      testId="background-ask-form"
      command="Ask for a check"
      closed={closedTo(roles, 'POST', PATH)}
      isBusy={isBusy}
      onSend={() => {
        setTried(true);
        if (subject === undefined) return;
        say(
          dealCommand.backgroundCheck(id, bodyOf(subject)),
          `Background check on ${subject.name} asked for`,
          'Ask for a background check',
          () => {
            setKey('');
            setTried(false);
          },
        );
      }}
    >
      <ChoiceField
        label="On whom"
        isRequired
        hint="The sponsor, one of its people on record, or the company. A fund has no company to check."
        wrong={isTried && subject === undefined ? 'Choose who it is about.' : null}
        options={subjects.map((s) => ({
          value: keyOf(s),
          text: `${s.name} (${SUBJECT[s.kind].toLowerCase()})`,
        }))}
        value={key}
        onChange={setKey}
      />
    </DealForm>
  );
}

function RecordForm({
  id,
  check,
  roles,
  userId,
  log,
  onDone,
}: {
  id: string;
  check: BackgroundCheck;
  roles: readonly string[];
  userId: string | null;
  log: ActionLog;
  onDone: () => void;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [madeBy, setMadeBy] = useState('');
  const [madeOn, setMadeOn] = useState('');
  const [outcome, setOutcome] = useState('');
  const [isTried, setTried] = useState(false);
  const missing = (isMissing: boolean, words: string): string | null =>
    isTried && isMissing ? words : null;
  return (
    <DealForm
      label={`Record the background check on ${check.name}`}
      testId="background-record-form"
      command="Record it"
      closed={closedTo(roles, 'POST', `${PATH}/{checkId}/commands`)}
      waits={
        check.requestedBy.id === userId
          ? 'You asked for this check: somebody else records what came of it'
          : null
      }
      own="You asked for this check. To record yourself what came of it, take a second look: the audit trail says that you did."
      isBusy={isBusy}
      onSend={() => {
        setTried(true);
        if (madeBy.trim() === '' || !isIsoDate(madeOn) || !isOutcome(outcome)) return;
        say(
          dealCommand.answerBackgroundCheck(id, check.id, {
            command: 'record',
            madeBy: madeBy.trim(),
            madeOn,
            outcome,
          }),
          `Background check on ${check.name} recorded: ${BACKGROUND_OUTCOME[outcome].text}`,
          `Record the background check on ${check.name}`,
          onDone,
        );
      }}
      beside={
        <Button appearance="subtle" onClick={onDone}>
          Close
        </Button>
      }
    >
      <TextField
        label="Made by"
        isRequired
        hint="The firm that made it."
        wrong={missing(madeBy.trim() === '', 'Name who made it.')}
        value={madeBy}
        onChange={setMadeBy}
      />
      <TextField
        type="date"
        label="Made on"
        isRequired
        wrong={missing(!isIsoDate(madeOn), 'Give the day.')}
        value={madeOn}
        onChange={setMadeOn}
      />
      <ChoiceField
        label="Outcome"
        isRequired
        hint="Not accepted keeps the deal from the committee until an approver takes it on with a reason."
        wrong={missing(outcome === '', 'Choose the outcome.')}
        options={OUTCOMES}
        value={outcome}
        onChange={setOutcome}
      />
    </DealForm>
  );
}

/**
 * That a background check was made (docs/18 section 4.4): on whom, by whom, when, and its outcome
 * in one word. There is no field for what it found, and no file.
 */
export function BackgroundCard({
  detail,
  background: { isRequired, subjects, checks },
  roles,
  userId,
  log,
}: {
  detail: OpportunityDetail;
  background: DealBackground;
  roles: readonly string[];
  userId: string | null;
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = checks.find((c) => c.id === openId && c.state === 'Open');
  const mayAnswer = closedTo(roles, 'POST', `${PATH}/{checkId}/commands`) === null;
  return (
    <Card testId="deal-background" id="deal-background">
      <SectionHeader aside={isRequired ? 'Asked for before the committee' : undefined}>
        Background checks
      </SectionHeader>
      <p className="pb-note pb-pipe-lead">
        Only that a check was made is kept: by whom, when and its outcome. What it found stays with
        whoever made it, so write no finding here.
      </p>
      {checks.length === 0 ? (
        <EmptyLine
          title="No background check was asked for on this deal"
          detail="Ask for one below. Its answer is recorded here by somebody else than who asked."
          testId="background-empty"
        />
      ) : (
        <TableWrap
          label="Background checks"
          file={tableFile('opportunity.background_checks', BACKGROUND_CHECKS, checks)}
        >
          <table className="pb-table" aria-label="Background checks">
            <thead>
              <tr>
                <th>On</th>
                <th className="pb-col-fit">Kind</th>
                <th className="pb-col-fit">Outcome</th>
                <th>Made by</th>
                <th className="pb-col-fit">Made on</th>
                <th className="pb-col-fit">Asked for by</th>
                <th className="pb-col-fit">Recorded by</th>
                {mayAnswer ? <th className="pb-col-fit">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.id}>
                  <td className="pb-col-text">{c.name}</td>
                  <td className="pb-col-fit">{SUBJECT[c.subject]}</td>
                  <td className="pb-col-fit">
                    <Badge
                      tone={
                        c.outcome !== null
                          ? BACKGROUND_OUTCOME[c.outcome].tone
                          : c.state === 'Open' && isRequired
                            ? 'watch'
                            : 'neutral'
                      }
                    >
                      {checkWords(c)}
                    </Badge>
                  </td>
                  <td className="pb-col-text">{c.madeBy ?? MISSING}</td>
                  <td className="pb-col-fit">{formatDate(c.madeOn)}</td>
                  <td className="pb-col-fit">{c.requestedBy.name}</td>
                  <td className="pb-col-fit">{c.reviewedBy?.name ?? MISSING}</td>
                  {mayAnswer ? (
                    <td className="pb-col-fit">
                      {c.state === 'Open' ? (
                        <span className="pb-command-buttons">
                          <Button
                            size="small"
                            appearance="outline"
                            aria-label={`Record, ${c.name}`}
                            onClick={() => setOpenId(c.id)}
                          >
                            Record
                          </Button>
                          <Button
                            size="small"
                            appearance="subtle"
                            aria-label={`Cancel, ${c.name}`}
                            disabled={isBusy}
                            onClick={() =>
                              say(
                                dealCommand.answerBackgroundCheck(detail.id, c.id, {
                                  command: 'cancel',
                                }),
                                `Background check on ${c.name} cancelled`,
                                `Cancel the background check on ${c.name}`,
                              )
                            }
                          >
                            Cancel
                          </Button>
                        </span>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {open === undefined ? (
        isLiveStage(detail.stage) ? (
          <AskForm id={detail.id} subjects={subjects} roles={roles} log={log} />
        ) : null
      ) : (
        <RecordForm
          key={open.id}
          id={detail.id}
          check={open}
          roles={roles}
          userId={userId}
          log={log}
          onDone={() => setOpenId(null)}
        />
      )}
    </Card>
  );
}
