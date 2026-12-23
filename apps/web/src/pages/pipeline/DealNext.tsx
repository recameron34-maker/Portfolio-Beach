import { useState } from 'react';
import type { ReactNode } from 'react';
import type { DealDossier, DealDueAnswer, OpportunityDetail } from '@pb/contracts';
import { closesByClosing } from '@pb/workflows';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, KeyValueTable, SectionHeader } from '../../components/ui.js';
import { formatDate, formatMoneyMIn, MISSING, plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { ActionLog } from '../../lib/workflow.js';
import { useMay } from '../book/may.js';
import { closedTo, dealCommand, useSay } from './deal-api.js';
import { FOLLOW_UPS } from './deal-files.js';
import { answerWords, dueWords, isOffered, offerLines } from './deal-words.js';
import { DealForm, LongField, TextField } from './DealForm.js';
import { isIsoDate, personName } from './pipeline.js';

/** What a deal is due first, in words with a dot; nothing where nobody is asked for anything. */
export function DueLine({ due }: { due: DealDueAnswer | null }): ReactNode {
  if (due === null) return null;
  const { text, tone } = dueWords(due);
  return <Badge tone={tone}>{text}</Badge>;
}

/**
 * What comes next on a live deal: the dates it is due on, the next step in words, and who leads it.
 * Once it closes by its closing, the day is the one that says, and no longer what was expected.
 */
export function NextCard({ detail }: { detail: OpportunityDetail }): ReactNode {
  const { due, nextStep, answerBy, expectedClose, parkedUntil } = detail;
  const closing = closesByClosing(detail.stage) ? detail.closing : null;
  const close = closing?.closeDate ?? expectedClose;
  const none = [nextStep, answerBy, close, parkedUntil].every((v) => v === null);
  const mayEnter = useMay('enter');
  return (
    <Card testId="deal-next">
      <SectionHeader aside={due === null ? undefined : <DueLine due={due} />}>
        What comes next
      </SectionHeader>
      {none ? (
        <EmptyLine
          title="No next step and no date is on record"
          detail={
            mayEnter
              ? 'Edit the deal to say by when the sponsor wants an answer and what we do next. The board then puts the deal in its place.'
              : 'By when the sponsor wants an answer and what we do next stand here once somebody records them.'
          }
          testId="deal-next-empty"
        />
      ) : (
        <KeyValueTable
          label="What comes next"
          columns={1}
          rows={[
            { label: 'Next step', value: nextStep ?? MISSING },
            { label: 'Answer by', value: formatDate(answerBy) },
            {
              label: closing === null ? 'Expected close' : 'Close date',
              value: formatDate(close),
            },
            ...(parkedUntil === null
              ? []
              : [{ label: 'Parked until', value: formatDate(parkedUntil) }]),
            { label: 'Deal lead', value: personName(detail.owner) },
          ]}
        />
      )}
    </Card>
  );
}

/** What the sponsor offered, each term with the paper it was read in. */
export function OfferCard({
  detail,
  dossier: { offer },
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
}): ReactNode {
  const mayEnter = useMay('enter');
  return (
    <Card testId="deal-offer">
      <SectionHeader>What we are offered</SectionHeader>
      {isOffered(offer) ? (
        <TableWrap label="What we are offered" file={{ none: 'the facts of one record' }}>
          <table className="pb-table" aria-label="What we are offered">
            <thead>
              <tr>
                <th>Term</th>
                <th className="num">Offered</th>
                <th>Where it was read</th>
              </tr>
            </thead>
            <tbody>
              {offerLines(offer, detail.currency).map(({ term, name, value, from }) => (
                <tr key={term}>
                  <th scope="row">{name}</th>
                  <td className={value === MISSING ? 'num is-missing' : 'num'}>{value}</td>
                  <td className="pb-col-text">{from ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : (
        <EmptyLine
          title="No term of the offer is on record"
          detail={
            mayEnter
              ? 'Edit the deal, or fill in the Deals sheet, to say how large the round is, what is offered to us and at what fee and carry.'
              : 'How large the round is, what is offered to us and at what fee and carry stand here once somebody records them.'
          }
          testId="deal-offer-empty"
        />
      )}
    </Card>
  );
}

const PATH = '/opportunities/{id}/follow-ups';

function FollowUpForm({
  id,
  roles,
  log,
}: {
  id: string;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const { say, isBusy } = useSay(log);
  const [knownOn, setKnownOn] = useState('');
  const [what, setWhat] = useState('');
  const [source, setSource] = useState('');
  const [isTried, setTried] = useState(false);
  const missing = (isMissing: boolean, words: string): string | null =>
    isTried && isMissing ? words : null;
  const isReady = isIsoDate(knownOn) && what.trim() !== '' && source.trim() !== '';
  return (
    <DealForm
      label="Say what became of the deal"
      testId="deal-follow-up-form"
      command="Record it"
      closed={closedTo(roles, 'POST', PATH)}
      isBusy={isBusy}
      onSend={() => {
        setTried(true);
        if (!isReady) return;
        say(
          dealCommand.followUp(id, { knownOn, what: what.trim(), source: source.trim() }),
          'What became of the deal is on record',
          'Record what became of the deal',
          () => {
            setKnownOn('');
            setWhat('');
            setSource('');
            setTried(false);
          },
        );
      }}
    >
      <LongField
        label="What became of it"
        isRequired
        hint="One line, such as who bought the company and at what price."
        wrong={missing(what.trim() === '', 'Say what became of it.')}
        value={what}
        onChange={setWhat}
      />
      <TextField
        label="Where you read it"
        isRequired
        wrong={missing(source.trim() === '', 'Name the source.')}
        value={source}
        onChange={setSource}
      />
      <TextField
        type="date"
        label="Known on"
        isRequired
        wrong={missing(!isIsoDate(knownOn), 'Give the day.')}
        value={knownOn}
        onChange={setKnownOn}
      />
    </DealForm>
  );
}

/** How a deal ended, and for one we passed on what became of it once somebody knows. */
export function EndedCard({
  detail,
  dossier,
  roles,
  log,
}: {
  detail: OpportunityDetail;
  dossier: DealDossier;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const { followUps, askedAmount, receivedAmount } = dossier;
  const isPassed = detail.stage === 'Passed';
  const amounts = [
    ...(askedAmount === null
      ? []
      : [{ label: 'We asked for', value: formatMoneyMIn(askedAmount, detail.currency) }]),
    ...(receivedAmount === null
      ? []
      : [{ label: 'We received', value: formatMoneyMIn(receivedAmount, detail.currency) }]),
  ];
  // A deal that was moved through its stages here says how it ended in its history.
  const stated =
    detail.outcome === null
      ? []
      : [
          {
            label: 'Answer',
            value: answerWords(
              detail.outcome === 'deal_outcome.taken' ? 'taken' : 'passed',
              detail.decidedOn,
            ),
          },
        ];
  if (!isPassed && stated.length === 0 && amounts.length === 0) return null;
  return (
    <Card testId="deal-ended">
      <SectionHeader aside={followUps.length === 0 ? undefined : plural(followUps.length, 'line')}>
        {isPassed ? 'What became of it' : 'How it ended'}
      </SectionHeader>
      {stated.length + amounts.length === 0 ? null : (
        <KeyValueTable label="How it ended" columns={1} rows={[...stated, ...amounts]} />
      )}
      {!isPassed ? null : followUps.length === 0 ? (
        <EmptyLine
          title="Nobody has said what became of this deal yet"
          detail="Once you read who took it and how it went, record it here: the log of offers and the next deal of this sponsor show it."
          testId="deal-follow-ups-empty"
        />
      ) : (
        <TableWrap
          label="What became of it"
          file={tableFile('opportunity.follow_ups', FOLLOW_UPS, followUps)}
        >
          <table className="pb-table" aria-label="What became of it">
            <thead>
              <tr>
                <th className="pb-col-fit">Known on</th>
                <th>What became of it</th>
                <th>Source</th>
                <th className="pb-col-fit">Recorded by</th>
              </tr>
            </thead>
            <tbody>
              {followUps.map((f) => (
                <tr key={f.id}>
                  <td className="pb-col-fit">{formatDate(f.knownOn)}</td>
                  <td className="pb-col-text">{f.what}</td>
                  <td className="pb-col-text">{f.source}</td>
                  <td className="pb-col-fit">{f.recordedBy.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {isPassed ? <FollowUpForm id={detail.id} roles={roles} log={log} /> : null}
    </Card>
  );
}
