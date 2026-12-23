import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { Card, EmptyLine, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { ComingBackTable } from '../pipeline/ComingBack.js';
import { comingBackQuery, offerLogQuery } from '../pipeline/deal-api.js';
import { offerColumns } from '../pipeline/deal-files.js';
import { answerSentence, daysNote } from '../pipeline/deal-words.js';
import { OfferRows } from '../pipeline/OfferLog.js';
import '../pipeline/pipeline.css';

/** What this sponsor offered us and what we answered (docs/04 M5), newest first. */
export function SponsorOffersCard({ id, name }: { id: string; name: string }): ReactNode {
  const offers = useQuery(offerLogQuery({ sponsorId: id }));
  const note = offers.data === undefined ? null : daysNote(offers.data.total);
  return (
    <Card testId="sponsor-offers">
      <SectionHeader
        aside={
          offers.data === undefined || offers.data.items.length === 0
            ? undefined
            : answerSentence(offers.data.total)
        }
      >
        Offers and answers
      </SectionHeader>
      {offers.isPending ? (
        <RowsSkeleton rows={3} label="Reading the offers" />
      ) : offers.isError ? (
        <UnavailableState inline error={offers.error} subject="The offers of this sponsor" />
      ) : offers.data.items.length === 0 ? (
        <EmptyLine
          title={`No offer of ${name} is on record`}
          detail="Its deals stand here once they are logged in the pipeline, or loaded with their answers from the Deals sheet."
          testId="sponsor-offers-empty"
        />
      ) : (
        <>
          <OfferRows
            rows={offers.data.items}
            withSponsor={false}
            file={tableFile('sponsor.offers', offerColumns(false), offers.data.items)}
          />
          {note === null ? null : <p className="pb-note">{note}</p>}
        </>
      )}
    </Card>
  );
}

/** When this sponsor is expected to raise again; nothing for one we committed to no fund of. */
export function SponsorComingBackCard({ id }: { id: string }): ReactNode {
  const list = useQuery(comingBackQuery);
  const log = useActionLog();
  if (list.data === undefined) return null;
  const rows = list.data.items.filter((r) => r.sponsor.id === id);
  if (rows.length === 0) return null;
  return (
    <Card testId="sponsor-coming-back">
      <SectionHeader>Its next fund</SectionHeader>
      <ActionStatus latest={log.latest} testId="sponsor-coming-back-status" />
      <ComingBackTable
        rows={rows}
        asOf={list.data.asOf}
        list="sponsor.coming_back"
        onSaid={log.record}
      />
    </Card>
  );
}
