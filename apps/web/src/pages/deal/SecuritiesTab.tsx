import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { InvestmentDetail, PositionSecurities } from '@pb/contracts';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Card, EmptyState, Notice, PageSkeleton, SectionHeader } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { formatDate } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { useMay } from '../book/may.js';
import { inCurrency, ofInvestment } from '../book/of-investment.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import { canReadClasses, canSayAllClasses, classesQuery, holdsClasses } from '../securities/api.js';
import { ClassDetails } from '../securities/ClassDetails.js';
import { ClassTable } from '../securities/ClassTable.js';
import { SaleCard } from '../securities/SaleCard.js';
import { WholeCompany } from '../securities/WholeCompany.js';
import {
  behindWords,
  costWords,
  findingWords,
  inOrder,
  isHeld,
  leadOf,
  unpaidWords,
} from '../securities/words.js';
import { useDealDetail } from './data.js';
import { JumpLinks } from './parts.js';
import '../securities/securities.css';
import './deal.css';

type OnSaid = (tone: 'good' | 'bad', words: string) => void;

/** What we hold in one look: a sentence or two of each class of ours, then every class side by side. */
function HeldCard({
  answer,
  investmentNumber,
  maySay,
  onSaid,
}: {
  answer: PositionSecurities;
  investmentNumber: string;
  maySay: boolean;
  onSaid: OnSaid;
}): ReactNode {
  const { words: inWords, currency } = useAmounts();
  const held = inOrder(answer.classes).filter(isHeld);
  return (
    <Card id="securities-held" testId="securities-held">
      <SectionHeader
        aside={`As of ${formatDate(answer.asOf)}`}
        actions={
          <RecordButton
            kind="security"
            fixed={ofInvestment('security', investmentNumber)}
            begin={inCurrency(currency)}
            label="Add class"
            onSaid={onSaid}
          />
        }
      >
        What we hold
      </SectionHeader>
      {held.length === 0 ? (
        <p className="pb-deal-narrative">We hold none of the classes on record.</p>
      ) : (
        held.map((cls) => (
          <p key={cls.classId} className="pb-deal-narrative" data-testid="securities-lead">
            {inWords(leadOf(cls, answer).join(' '))}
          </p>
        ))
      )}
      <ClassTable answer={answer} />
      {[...findingWords(answer), ...costWords(answer), ...behindWords(answer)].map((words) => (
        <Notice key={words} tone="watch">
          {inWords(words)}
        </Notice>
      ))}
      <WholeCompany
        investmentId={answer.investmentId}
        company={answer.company}
        classes={answer.classes}
        maySay={maySay}
        onSaid={onSaid}
      />
    </Card>
  );
}

/** Before any class is recorded: what this tab will say, and the two ways to fill it. */
function NoClass({
  investmentNumber,
  onSaid,
}: {
  investmentNumber: string;
  onSaid: OnSaid;
}): ReactNode {
  const { currency } = useAmounts();
  return (
    <Card testId="securities-empty">
      <SectionHeader
        actions={
          <RecordButton
            kind="security"
            fixed={ofInvestment('security', investmentNumber)}
            begin={inCurrency(currency)}
            label="Add class"
            primary
            onSaid={onSaid}
          />
        }
      >
        Securities
      </SectionHeader>
      <EmptyState
        title="No class of shares or notes of this company is on record"
        detail="Once one is, this tab says what we hold, what it cost a share, what it entitles us to and what we would receive in a sale."
      />
      <AddFilesLine purpose="with the sheet Securities" />
    </Card>
  );
}

function Securities({
  detail,
  roles,
}: {
  detail: InvestmentDetail;
  roles: readonly string[];
}): ReactNode {
  // A position that was sold is shown as it stood on the day of its exit.
  const sold = detail.isActive ? null : detail.exitDate;
  const read = useQuery(classesQuery(detail.id, sold ?? undefined));
  // Nobody's word is taken in the demo, which keeps nobody's records.
  const maySay = useMay('enter') && canSayAllClasses(roles);
  const log = useActionLog();
  if (read.isPending) return <PageSkeleton rows={6} />;
  if (read.data === undefined)
    return <UnavailableState error={read.error} subject="The classes of this company" card />;
  const answer = read.data;
  const { investmentNumber } = detail;
  const classes = inOrder(answer.classes);
  return (
    <>
      {/* Above the empty tab and the full one alike: the first class turns one into the other. */}
      <RecordResult log={log} />
      {classes.length === 0 ? (
        <NoClass investmentNumber={investmentNumber} onSaid={log.record} />
      ) : (
        <>
          <JumpLinks
            items={[
              { id: 'securities-held', label: 'What we hold' },
              { id: 'securities-terms', label: 'Terms and rights' },
              ...(sold === null ? [{ id: 'securities-sale', label: 'In a sale' }] : []),
            ]}
          />
          {sold === null ? null : (
            <Notice>
              This position was realized on {formatDate(sold)}. What is here is how it stood that
              day.
            </Notice>
          )}
          <HeldCard
            answer={answer}
            investmentNumber={investmentNumber}
            maySay={maySay}
            onSaid={log.record}
          />
          <Card id="securities-terms" testId="securities-terms">
            <SectionHeader aside={classes.length === 1 ? 'One class' : `${classes.length} classes`}>
              Terms and rights
            </SectionHeader>
            {classes.map((cls) => (
              <ClassDetails
                key={cls.classId}
                cls={cls}
                answer={answer}
                investmentNumber={investmentNumber}
                startsOpen={classes.length === 1}
              />
            ))}
          </Card>
          {sold === null ? (
            <SaleCard
              investmentId={detail.id}
              investmentNumber={investmentNumber}
              classes={classes}
              doubts={[...costWords(answer), ...unpaidWords(answer), ...behindWords(answer)]}
              maySay={maySay}
            />
          ) : null}
        </>
      )}
    </>
  );
}

/**
 * Securities tab (docs/04, docs/06 section 2, decision 0041 D21): the classes of shares and notes
 * of the company, what we hold of each and what it entitles us to, for a co-investment or a
 * continuation vehicle. The workspace leaves the tab out for every other position.
 */
export function SecuritiesTab(): ReactNode {
  const detail = useDealDetail();
  const me = useQuery(meQuery);
  if (detail.data === undefined || me.isPending) return <PageSkeleton rows={6} />;
  if (!holdsClasses(detail.data))
    return (
      <Card>
        <EmptyState
          title="No classes of shares belong to this position"
          detail="They are recorded for co-investments and continuation vehicles, which hold a company of their own."
        />
      </Card>
    );
  const roles = me.data?.roles ?? [];
  if (!canReadClasses(roles))
    return (
      <Card>
        <EmptyState
          title="Your role does not see the classes of a company"
          detail="Operations, the deal team, approvers and auditors do."
        />
      </Card>
    );
  return <Securities detail={detail.data} roles={roles} />;
}
