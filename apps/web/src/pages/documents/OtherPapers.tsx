import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { DocumentDetail, OtherPaper } from '@pb/contracts';
import { describeActionError, useClassifyDocument } from '../../app/mutations.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, Notice, NumCell, SectionHeader } from '../../components/ui.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AnswerChoice } from '../book/AnswerButtons.js';
import { dayOf, mayClassify } from './documents.js';
import {
  PAPER_ANSWERS,
  answeredWords,
  changeWords,
  givenAnswer,
  isPaperAnswer,
  mayBeSaid,
  saidByWords,
  standsBadge,
  standsWords,
} from './other-papers.js';

/*
 * The other papers about the same as one (decision 0041 D39): a statement, a report or a notice
 * that came again. Both are kept; how the two stand is said by their figures, or by a person where
 * the figures do not say it, and what changed is shown figure by figure.
 */

const toPaper = ({ id, title }: Pick<OtherPaper, 'id' | 'title'>): ReactNode => (
  <Link to="/documents/$id" params={{ id }}>
    {title}
  </Link>
);

/** What the later of the two gives otherwise or in addition, with the value of each. */
function Changes({ other }: { other: OtherPaper }): ReactNode {
  const { changes, figures, isLater, title } = other;
  if (figures === null || changes.length === 0) return null;
  const isOfMany = new Set(changes.map(({ about }) => about)).size > 1;
  const label = `What changed between this one and ${title}`;
  return (
    <>
      <TableWrap label={label} file={{ none: 'the facts of one record' }}>
        <table className="pb-table" aria-label={label}>
          <thead>
            <tr>
              {isOfMany ? <th>About</th> : null}
              <th>Figure</th>
              <th className="num">{isLater ? 'This one' : 'The earlier one'}</th>
              <th className="num">{isLater ? 'The later one' : 'This one'}</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((change) => {
              const { label: figure, earlier, later } = changeWords(change);
              return (
                <tr key={`${change.about} ${change.field}`}>
                  {isOfMany ? <td>{change.about}</td> : null}
                  <th scope="row">{figure}</th>
                  <NumCell>{earlier}</NumCell>
                  <NumCell>{later}</NumCell>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      {figures.changed > changes.length ? (
        <p className="pb-meta">
          The first {changes.length} of {figures.changed} are shown.
        </p>
      ) : null}
    </>
  );
}

/** Which of the two counts, for the people who say what a document is. */
function WhichCounts({
  id,
  other,
  log,
}: {
  id: string;
  other: OtherPaper;
  log: ActionLog;
}): ReactNode {
  const say = useClassifyDocument();
  return (
    <AnswerChoice
      label="Which one counts?"
      answers={PAPER_ANSWERS}
      given={givenAnswer(other)}
      onAnswer={(answer) => {
        if (!isPaperAnswer(answer) || say.isPending || answer === givenAnswer(other)) return;
        say.mutate(
          { id, body: { command: 'compare', otherId: other.id, answer } },
          {
            onSuccess: () => log.record('good', answeredWords(other.title, answer)),
            onError: (error) => log.record('bad', describeActionError(error)),
          },
        );
      }}
    />
  );
}

/** On the page of a document: how each other paper about the same stands with it, and what changed. */
export function OtherPapers({
  doc,
  roles,
  log,
}: {
  doc: DocumentDetail;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const others = doc.otherPapers ?? [];
  if (others.length === 0) return null;
  return (
    <Card testId="other-papers">
      <SectionHeader>
        {others.length === 1 ? 'Another paper' : 'Other papers'} about the same
      </SectionHeader>
      <ul className="pb-documents-others">
        {others.map((other) => {
          const badge = standsBadge(other);
          const saidBy = saidByWords(other);
          return (
            <li key={other.id}>
              <p className="pb-documents-links">
                {toPaper(other)}
                <span className="pb-meta">Added {dayOf(other.addedAt)}</span>
                {badge === null ? null : (
                  <Badge tone={other.isLater ? 'watch' : 'neutral'}>{badge}</Badge>
                )}
              </p>
              <p className="pb-meta">
                {standsWords(other)}
                {other.stands === 'open' ? ' Nobody has said yet which one counts.' : ''}
                {saidBy === null ? '' : ` ${saidBy}`}
              </p>
              <Changes other={other} />
              {mayBeSaid(other) && mayClassify(roles) ? (
                <WhichCounts id={doc.id} other={other} log={log} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** More of them than this are on the page of the document alone. */
const IN_A_LINE = 3;

/** On the page of a file: the papers its own one stands beside, with the way to what changed. */
export function OtherPapersLine({
  documentId,
  others,
}: {
  documentId: string | undefined;
  others: readonly OtherPaper[] | undefined;
}): ReactNode {
  if (documentId === undefined || others === undefined || others.length === 0) return null;
  return (
    <Notice testId="other-papers">
      {others.slice(0, IN_A_LINE).map((other) => (
        <Fragment key={other.id}>
          {toPaper(other)} is about the same. {standsWords(other)}{' '}
        </Fragment>
      ))}
      <Link to="/documents/$id" params={{ id: documentId }}>
        See what changed
      </Link>
    </Notice>
  );
}
