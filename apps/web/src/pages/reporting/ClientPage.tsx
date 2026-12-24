import type { ReactNode } from 'react';
import { useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { clientsQuery } from '../../app/queries.js';
import { ClientCard, ReportingWords } from '../../components/ClientLookThrough.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Breadcrumbs, ErrorState, PageHeader, PageSkeleton } from '../../components/ui.js';
import { formatDate, labelOf } from '../../lib/format.js';
import { WHO_READS_EVERY_CLIENT } from '../../lib/roles.js';
import { useMay } from '../book/may.js';
import { RecordComments } from '../work/Comments.js';
import { RecordTasks } from '../work/Tasks.js';
import { ClientRelations } from './ClientRelations.js';
import { hasNoFigures } from './relations.js';

const TRAIL = [
  { label: 'Reporting', to: '/reporting' },
  { label: 'Clients', to: '/reporting/clients' },
];

/**
 * One client (decision 0041 D32): what it holds with us, what it asked and by when, and what the
 * team says about it. The figures are those of the Clients list, of the same answer; the questions
 * are tasks that name who there asked. What investor relations keeps of it stands between them
 * (D40); a prospect has that and no figures.
 */
export function ClientPage(): ReactNode {
  const { id } = useParams({ from: '/app/reporting/clients/$id' });
  const q = useQuery(clientsQuery);
  /** What a client asked is a record of its own (D40) for whoever reads those, and a task otherwise. */
  const keepsRequests = useMay('records');
  if (q.isPending) return <PageSkeleton tiles={5} rows={4} />;
  if (q.isError)
    return (
      <>
        <Breadcrumbs items={TRAIL} />
        <UnavailableState
          card
          error={q.error}
          subject="This client"
          errorTitle="Client unavailable"
          testId="client-unavailable"
        />
      </>
    );
  const client = q.data.items.find((one) => one.id === id);
  if (client === undefined)
    return (
      <>
        <Breadcrumbs items={TRAIL} />
        <ErrorState
          title="Client not found or not visible to you"
          detail={`There is no client with this id in your view. A client is visible to ${WHO_READS_EVERY_CLIENT}, and to the investor relations users entitled to it.`}
        />
      </>
    );
  const about = { entity: 'core.client', id, name: client.name, under: null } as const;
  const isWithoutFigures = hasNoFigures(client);
  return (
    <>
      <PageHeader
        testId="client-banner"
        crumbs={TRAIL}
        title={client.name}
        meta={
          <span className="pb-meta-list">
            {client.status === null ? null : <span>{labelOf(client.status)}</span>}
            {isWithoutFigures ? null : (
              <>
                <span>
                  <ReportingWords client={client} />
                </span>
                <span>As of {formatDate(q.data.asOf)}</span>
              </>
            )}
          </span>
        }
      />
      <TablesOf id={id} name={client.name}>
        {isWithoutFigures ? null : (
          <ClientCard client={client} asOf={q.data.asOf} heading="Commitments and shares" />
        )}
        <ClientRelations client={client} />
      </TablesOf>
      {keepsRequests ? (
        <RecordTasks
          about={about}
          title="Tasks"
          empty="What we have to do for this client. What they asked for stands under Requests."
        />
      ) : (
        <RecordTasks
          about={about}
          title="Questions and tasks"
          empty="What this client asked, with who asked and by when an answer is due, stands here until it is answered."
        />
      )}
      <RecordComments about={about} />
    </>
  );
}
