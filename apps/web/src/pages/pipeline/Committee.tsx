import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Checkbox } from '@fluentui/react-components';
import type { Committee } from '@pb/contracts';
import { quorumAbove } from '@pb/workflows';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { Card, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, joinList, plural } from '../../lib/format.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { peopleQuery } from '../work/api.js';
import { closedTo, committeeQuery, useSetCommittee } from './deal-api.js';
import { DealForm, TextField } from './DealForm.js';

const votes = (members: number): string => (members === 1 ? 'votes' : 'vote');

/** What the team decided about deciding, in one or two sentences. */
function committeeWords({ members, quorum, setBy, setAt }: Committee): string {
  if (members.length === 0)
    return 'No committee is set. An approver records the decision on a deal, and that one record is enough.';
  const by =
    setBy === null || setAt === null ? '' : ` Set by ${setBy.name} on ${formatDate(dayOf(setAt))}.`;
  return `${joinList(members.map((m) => m.name))} ${votes(members.length)} on a deal at IC, and ${quorum} of ${members.length} must be there. A decision is recorded once more are for it than against, or more against than for.${by}`;
}

function CommitteeForm({
  committee,
  roles,
  log,
  onDone,
}: {
  committee: Committee;
  roles: readonly string[];
  log: ActionLog;
  onDone: () => void;
}): ReactNode {
  const team = useQuery(peopleQuery);
  const save = useSetCommittee();
  const [chosen, setChosen] = useState<readonly string[]>(() => committee.members.map((m) => m.id));
  // Empty while the rule in config says how many are needed.
  const [quorum, setQuorum] = useState(() =>
    committee.members.length > 0 &&
    committee.quorum !== quorumAbove(committee.members.length, committee.quorumAbove)
      ? String(committee.quorum)
      : '',
  );
  const usual = quorumAbove(chosen.length, committee.quorumAbove);
  const asked = quorum.trim() === '' ? null : Number(quorum.trim());
  const wrong =
    asked === null || (Number.isInteger(asked) && asked >= 1 && asked <= chosen.length)
      ? null
      : chosen.length === 0
        ? 'Choose who votes first.'
        : `A whole number from 1 to ${chosen.length}.`;
  const people = team.data?.items ?? [];
  return (
    <DealForm
      label="Say who votes"
      testId="committee-form"
      command={chosen.length === 0 ? 'Save: no committee' : 'Save'}
      closed={closedTo(roles, 'PUT', '/committee')}
      waits={team.isError ? 'The people of the team could not be read' : null}
      isBusy={save.isPending}
      onSend={() => {
        if (wrong !== null) return;
        save.mutate(
          { memberIds: [...chosen], ...(asked === null ? {} : { quorum: asked }) },
          {
            onSuccess: (set) => {
              log.record(
                'good',
                `${set.members.length === 0 ? 'No committee is set' : `${plural(set.members.length, 'member')} ${votes(set.members.length)}`} ${resultSuffix()}`,
              );
              onDone();
            },
            onError: (error) => log.record('bad', `Say who votes: ${describeActionError(error)}`),
          },
        );
      }}
      beside={
        <Button appearance="subtle" onClick={onDone}>
          Close
        </Button>
      }
    >
      <fieldset className="pb-pipe-span-2 pb-pipe-members">
        <legend>Who votes</legend>
        <p className="pb-note">Leave out anybody who can only read here: they cannot vote.</p>
        {people.map((p) => (
          <Checkbox
            key={p.id}
            label={p.name}
            checked={chosen.includes(p.id)}
            onChange={(_e, d) =>
              setChosen((all) =>
                d.checked === true ? [...all, p.id] : all.filter((id) => id !== p.id),
              )
            }
          />
        ))}
      </fieldset>
      <TextField
        label="How many must be there"
        hint={
          chosen.length === 0
            ? 'With nobody chosen, one recorded decision is enough, as before.'
            : `Left empty it is ${usual} of ${chosen.length}. Whoever stands aside from a deal is not counted as there.`
        }
        wrong={wrong}
        value={quorum}
        onChange={setQuorum}
      />
    </DealForm>
  );
}

/** Who decides together on a deal (docs/18 section 4.2): the one place where the team says it. */
export function CommitteeCard(): ReactNode {
  const me = useQuery(meQuery);
  const committee = useQuery(committeeQuery);
  const log = useActionLog();
  const [isOpen, setOpen] = useState(false);
  const roles = me.data?.roles ?? [];
  const mayChange = closedTo(roles, 'PUT', '/committee') === null;
  return (
    <Card testId="committee-card">
      <SectionHeader>Who decides on a deal</SectionHeader>
      <ActionStatus latest={log.latest} testId="committee-status" />
      {committee.isPending ? (
        <RowsSkeleton rows={1} label="Reading who decides" />
      ) : committee.isError ? (
        <UnavailableState inline error={committee.error} subject="Who decides on a deal" />
      ) : (
        <>
          <p data-testid="committee-words">{committeeWords(committee.data)}</p>
          {isOpen ? (
            <CommitteeForm
              committee={committee.data}
              roles={roles}
              log={log}
              onDone={() => setOpen(false)}
            />
          ) : mayChange ? (
            <div className="pb-actions">
              <Button appearance="secondary" onClick={() => setOpen(true)}>
                {committee.data.members.length === 0 ? 'Set a committee' : 'Change who votes'}
              </Button>
            </div>
          ) : (
            <p className="pb-meta">An approver sets it.</p>
          )}
        </>
      )}
    </Card>
  );
}
