import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { conflictResult } from '@pb/contracts';
import type {
  ConflictCheckBody,
  ConflictMatch,
  ConflictResult,
  DealDossier,
  OpportunityDetail,
} from '@pb/contracts';
import { isLiveStage, newNames } from '@pb/workflows';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, SectionHeader } from '../../components/ui.js';
import { formatDateTime, plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { ActionLog } from '../../lib/workflow.js';
import { closedTo, dealCommand, useSay } from './deal-api.js';
import { CONFLICT_LOOKS } from './deal-files.js';
import {
  CONFLICT_ENTITY,
  CONFLICT_RESULT,
  matchedOn,
  matchedWords,
  sentences,
} from './deal-words.js';
import { ChoiceField, DealForm, LongField } from './DealForm.js';

const PATH = '/opportunities/{id}/conflict-checks';
const RESULTS = conflictResult.options.map((value) => ({
  value,
  text: CONFLICT_RESULT[value].text,
}));
const isResult = (value: string): value is ConflictResult =>
  (conflictResult.options as readonly string[]).includes(value);

function NameOf({ match }: { match: ConflictMatch }): ReactNode {
  if (match.recordId === null) return match.name;
  return match.entity === 'opportunity' ? (
    <Link to="/pipeline/$id" params={{ id: match.recordId }}>
      {match.name}
    </Link>
  ) : (
    <Link to="/portfolio/$id" params={{ id: match.recordId }}>
      {match.name}
    </Link>
  );
}

function Matches({
  matches,
  added,
}: {
  matches: readonly ConflictMatch[];
  /** Those that were not before whoever answered last. */
  added: readonly ConflictMatch[];
}): ReactNode {
  return (
    // The trail keeps how many rows were taken, and would tell a reader of it that a name is restricted.
    <TableWrap
      label="Names on record that are the same"
      file={{ none: 'how many there are is not for every reader' }}
    >
      <table className="pb-table" aria-label="Names on record that are the same">
        <thead>
          <tr>
            <th>Name on record</th>
            <th>What it is</th>
            <th>Where it stands</th>
            <th className="pb-col-fit">Day</th>
            <th>The same as</th>
          </tr>
        </thead>
        <tbody>
          {matches.map((m) => (
            <tr key={`${m.entity}-${m.entityId}-${m.matched}`}>
              <td>
                <NameOf match={m} />
                {added.includes(m) ? (
                  <span className="pb-cell-sub">New since the last answer</span>
                ) : null}
              </td>
              <td>{CONFLICT_ENTITY[m.entity]}</td>
              <td className="pb-col-text">{m.where}</td>
              <td className="pb-col-fit">{matchedOn(m)}</td>
              <td className="pb-col-text">{matchedWords(m)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function CheckForm({
  detail,
  matches,
  roles,
  userId,
  log,
}: {
  detail: OpportunityDetail;
  /** The names above the form: the answer is of these, and of none that came since. */
  matches: readonly ConflictMatch[];
  roles: readonly string[];
  userId: string | null;
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [result, setResult] = useState('');
  const [conditions, setConditions] = useState('');
  const [note, setNote] = useState('');
  const [isTried, setTried] = useState(false);
  const isConditional = result === 'cleared_with_conditions';
  const isRefused = result === 'not_cleared';
  const wrong = {
    result: result === '' ? 'Say whether there is a conflict.' : null,
    conditions:
      isConditional && conditions.trim() === ''
        ? 'Say under which conditions it is cleared.'
        : null,
    note: isRefused && note.trim() === '' ? 'Say why it is not cleared.' : null,
  };
  const send = (): void => {
    setTried(true);
    if (!isResult(result) || Object.values(wrong).some((w) => w !== null)) return;
    const body: ConflictCheckBody = {
      result,
      ...(isConditional ? { conditions: conditions.trim() } : {}),
      ...(note.trim() === '' ? {} : { note: note.trim() }),
      seen: matches.map(({ entity, entityId }) => ({ entity, entityId })),
    };
    say(
      dealCommand.conflictCheck(detail.id, body),
      `Conflict check recorded: ${CONFLICT_RESULT[result].text}`,
      'Record the conflict check',
      () => {
        setResult('');
        setConditions('');
        setNote('');
        setTried(false);
      },
    );
  };
  return (
    <DealForm
      label="Say whether there is a conflict"
      testId="conflict-form"
      command="Record it"
      closed={closedTo(roles, 'POST', PATH)}
      waits={
        detail.owner !== null && detail.owner.id === userId
          ? 'You lead this deal: somebody else says whether there is a conflict'
          : null
      }
      own="You lead this deal. To say yourself whether there is a conflict, take a second look: the audit trail says that you did."
      isBusy={isBusy}
      onSend={send}
    >
      <ChoiceField
        label="Is there a conflict?"
        isRequired
        wrong={isTried ? wrong.result : null}
        options={RESULTS}
        value={result}
        onChange={setResult}
      />
      {isConditional ? (
        <LongField
          label="Conditions"
          isRequired
          wrong={isTried ? wrong.conditions : null}
          value={conditions}
          onChange={setConditions}
        />
      ) : null}
      <LongField
        label="Note"
        isRequired={isRefused}
        hint="Everybody who can open this deal reads it, so name no restricted name here."
        wrong={isTried ? wrong.note : null}
        value={note}
        onChange={setNote}
      />
    </DealForm>
  );
}

/**
 * Is there a conflict (docs/18 section 4.1): the names of the deal that are on record elsewhere,
 * what was said of them, and the form for somebody other than the deal's lead. On a deal that is
 * over only what was said stands: nobody is asked any more. What is said to a reader who does not
 * read the restricted names is the same whether one matches or not.
 */
export function ConflictCard({
  detail,
  dossier: { conflicts },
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
  const { matches, checks, readsRestrictedNames } = conflicts;
  const isLive = isLiveStage(detail.stage);
  const inForce = detail.gates.conflict.result === null ? null : (checks[0] ?? null);
  const added = inForce === null ? [] : newNames(matches, inForce.matches);
  const compared = `Compared with our positions, the other deals and what the funds we follow hold${readsRestrictedNames ? ', and with the restricted names' : ''}, by the record, the name and every other name on record. A name that is written otherwise, as a short name or with another legal form, is found only once the company or the fund on record is also known by it.`;
  return (
    <Card testId="deal-conflict" id="deal-conflict">
      <SectionHeader
        aside={
          inForce === null ? undefined : (
            <Badge tone={CONFLICT_RESULT[inForce.result].tone}>
              {CONFLICT_RESULT[inForce.result].text}
            </Badge>
          )
        }
      >
        Is there a conflict?
      </SectionHeader>
      {!isLive ? null : matches.length === 0 ? (
        <EmptyLine
          title="No name of this deal is on record elsewhere"
          detail={compared}
          testId="conflict-none"
        />
      ) : (
        <>
          <Matches matches={matches} added={added} />
          {inForce === null || added.length === 0 ? null : (
            <p className="pb-note pb-pipe-lead" data-testid="conflict-new-names">
              {plural(added.length, 'name')} {added.length === 1 ? 'was' : 'were'} not before{' '}
              {inForce.checkedBy.name}, who answered last. Somebody other than the deal lead looks
              at {added.length === 1 ? 'it' : 'them'} and answers again.
            </p>
          )}
          <p className="pb-note pb-pipe-lead">{compared}</p>
        </>
      )}
      {readsRestrictedNames || !isLive ? null : (
        <p className="pb-note pb-pipe-lead" data-testid="conflict-restricted">
          There is also a list of restricted names. An approver compares it before saying whether
          there is a conflict.
        </p>
      )}
      {checks.length === 0 ? null : (
        <TableWrap
          label="What was said of it"
          file={tableFile('opportunity.conflict_looks', CONFLICT_LOOKS, checks)}
        >
          <table className="pb-table" aria-label="What was said of it">
            <thead>
              <tr>
                <th className="pb-col-fit">When</th>
                <th className="pb-col-fit">Answer</th>
                <th>Conditions and note</th>
                <th className="pb-col-fit">By</th>
              </tr>
            </thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.id}>
                  <td className="pb-col-fit">{formatDateTime(c.checkedAt)}</td>
                  <td className="pb-col-fit">
                    <Badge tone={c.id === inForce?.id ? CONFLICT_RESULT[c.result].tone : 'neutral'}>
                      {CONFLICT_RESULT[c.result].text}
                    </Badge>
                  </td>
                  <td className="pb-col-text">{sentences([c.conditions, c.note])}</td>
                  <td className="pb-col-fit">{c.checkedBy.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {isLive && checks.length > 0 && inForce === null ? (
        <p className="pb-note" data-testid="conflict-asked-again">
          The last answer is from before the deal was reopened, or before its company or fund was
          changed, so it is asked again.
        </p>
      ) : null}
      {isLive ? (
        <CheckForm detail={detail} matches={matches} roles={roles} userId={userId} log={log} />
      ) : null}
    </Card>
  );
}
