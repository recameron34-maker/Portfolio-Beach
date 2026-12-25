import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { icVoteChoice } from '@pb/contracts';
import type { DealDossier, IcVoteChoice, OpportunityDetail } from '@pb/contracts';
import { VOTE_WORDS } from '@pb/report-engine';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, SectionHeader } from '../../components/ui.js';
import type { Tone } from '../../components/ui.js';
import { formatDateTime, plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { ActionLog } from '../../lib/workflow.js';
import { dealCommand, useSay } from './deal-api.js';
import { VOTES } from './deal-files.js';
import { voteCounts, waitingWords } from './deal-words.js';
import { ChoiceField, DealForm, LongField } from './DealForm.js';

const CHOICES = icVoteChoice.options.map((value) => ({
  value,
  text: value === 'aside' ? 'I stand aside from this deal' : VOTE_WORDS[value],
}));
const isChoice = (value: string): value is IcVoteChoice =>
  (icVoteChoice.options as readonly string[]).includes(value);
const TONES: Readonly<Record<IcVoteChoice, Tone>> = {
  for: 'good',
  against: 'bad',
  abstain: 'neutral',
  aside: 'neutral',
};

function VoteForm({
  id,
  hasVoted,
  log,
}: {
  id: string;
  hasVoted: boolean;
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [vote, setVote] = useState('');
  const [comment, setComment] = useState('');
  const [isTried, setTried] = useState(false);
  return (
    <DealForm
      label="Vote on this deal"
      testId="vote-form"
      command={hasVoted ? 'Vote again' : 'Vote'}
      isBusy={isBusy}
      onSend={() => {
        setTried(true);
        if (!isChoice(vote) || comment.trim() === '') return;
        say(
          dealCommand.vote(id, { vote, comment: comment.trim() }),
          `Your vote is on record: ${VOTE_WORDS[vote]}`,
          'Vote on this deal',
          () => {
            setVote('');
            setComment('');
            setTried(false);
          },
        );
      }}
    >
      <ChoiceField
        label="Your vote"
        isRequired
        hint={
          hasVoted
            ? 'Your earlier vote stays on record, and this one counts in its place.'
            : 'A vote is never changed: a second one is put beside it and counts in its place.'
        }
        wrong={isTried && vote === '' ? 'Choose your vote.' : null}
        options={CHOICES}
        value={vote}
        onChange={setVote}
      />
      <LongField
        label="Why"
        isRequired
        hint="It stands in the minute under your name."
        wrong={isTried && comment.trim() === '' ? 'Say why in a line or more.' : null}
        value={comment}
        onChange={setComment}
      />
    </DealForm>
  );
}

/**
 * The committee's votes on a deal (docs/18 section 4.2): where the votes stand and what they allow,
 * who voted how and why, and the reader's own vote. Without a committee there is nothing to vote on.
 */
export function VotesCard({
  detail,
  dossier: { committee, votes },
  userId,
  log,
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
  userId: string | null;
  log: ActionLog;
}): ReactNode {
  const { tally, mayVote } = votes;
  if (committee.members.length === 0 && votes.votes.length === 0) return null;
  const hasVoted = votes.votes.some((v) => v.counts && v.member.id === userId);
  const onlyReads = tally !== null && !mayVote && committee.members.some((m) => m.id === userId);
  return (
    <Card testId="deal-votes">
      <SectionHeader
        aside={
          committee.members.length === 0
            ? undefined
            : `${plural(committee.members.length, 'member')}, ${committee.quorum} needed to decide`
        }
      >
        Votes of the committee
      </SectionHeader>
      {tally === null ? (
        <p className="pb-meta">
          {detail.stage === 'IC'
            ? 'This round is decided.'
            : 'The committee votes while the deal is at IC.'}
        </p>
      ) : (
        <p className="pb-pipe-said" data-testid="vote-tally">
          <Badge
            tone={tally.carries === null ? 'watch' : tally.carries === 'approved' ? 'good' : 'bad'}
          >
            {voteCounts(tally)}
          </Badge>{' '}
          {[tally.says, ...waitingWords(tally.waiting)].join(' ')}
        </p>
      )}
      {votes.votes.length === 0 ? (
        <EmptyLine
          title="Nobody has voted yet"
          detail="Each member votes here with a line on why. The votes stand in the minute."
          testId="votes-empty"
        />
      ) : (
        <TableWrap
          label="Votes of the committee"
          file={tableFile('opportunity.votes', VOTES, votes.votes)}
        >
          <table className="pb-table" aria-label="Votes of the committee">
            <thead>
              <tr>
                <th className="pb-col-fit">Member</th>
                <th className="pb-col-fit">Vote</th>
                <th>Why</th>
                <th className="pb-col-fit">Paper</th>
                <th className="pb-col-fit">When</th>
              </tr>
            </thead>
            <tbody>
              {votes.votes.map((v) => (
                <tr key={v.id}>
                  <td className="pb-col-fit">{v.member.name}</td>
                  <td className="pb-col-fit">
                    <Badge tone={v.counts ? TONES[v.vote] : 'neutral'}>{VOTE_WORDS[v.vote]}</Badge>
                    {v.counts ? null : (
                      <span className="pb-cell-sub">Earlier, no longer counted</span>
                    )}
                  </td>
                  <td className="pb-col-text">{v.comment}</td>
                  <td className="pb-col-fit">
                    {v.paperVersion === null ? 'None sent' : `Version ${v.paperVersion}`}
                  </td>
                  <td className="pb-col-fit">{formatDateTime(v.votedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {mayVote ? <VoteForm id={detail.id} hasVoted={hasVoted} log={log} /> : null}
      {onlyReads ? (
        <p className="pb-note">
          You are named as a member, and your seat can only read. Ask an approver to name somebody
          else.
        </p>
      ) : null}
      <p className="pb-note">
        Who votes, and how many are needed, is set on the page{' '}
        <Link to="/pipeline/decisions">Decisions</Link>.
      </p>
    </Card>
  );
}
