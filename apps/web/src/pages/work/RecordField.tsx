import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rolesOfRoute } from '@pb/contracts';
import {
  clientsQuery,
  commitmentsQuery,
  everyInvestmentQuery,
  LIST_LIMIT,
  meQuery,
  sponsorsQuery,
  vehiclesQuery,
} from '../../app/queries.js';
import { everyOpportunityQuery } from '../pipeline/api.js';
import { mayUse } from '../pipeline/pipeline.js';
import { NamedRecordField } from './NamedRecordField.js';
import { recordChoices } from './records.js';
import type { RecordChoice } from './records.js';

/** What a task is about, found by its name in the lists the reader opens anyway, each to its end. */
export function RecordField({
  value,
  onChange,
}: {
  value: RecordChoice | null;
  onChange: (value: RecordChoice | null) => void;
}): ReactNode {
  /** The lists are asked for once somebody looks for a record. */
  const [asked, setAsked] = useState(false);
  const roles = useQuery(meQuery).data?.roles ?? [];
  const vehicles = useQuery({ ...vehiclesQuery, enabled: asked });
  const sponsors = useQuery({ ...sponsorsQuery, enabled: asked });
  const clients = useQuery({ ...clientsQuery, enabled: asked });
  const commitments = useQuery({ ...commitmentsQuery, enabled: asked });
  const investments = useQuery({ ...everyInvestmentQuery({ limit: LIST_LIMIT }), enabled: asked });
  const deals = useQuery({
    ...everyOpportunityQuery,
    enabled: asked && mayUse(roles, rolesOfRoute('GET', '/opportunities')),
  });
  const lists = [vehicles, sponsors, clients, commitments, investments, deals];
  const [v, s, c, k, i, d] = [
    vehicles.data?.items,
    sponsors.data?.items,
    clients.data?.items,
    commitments.data?.items,
    investments.data?.items,
    deals.data?.items,
  ];
  const choices = useMemo(
    () =>
      recordChoices({
        vehicles: v,
        sponsors: s,
        clients: c,
        commitments: k,
        investments: i,
        deals: d,
      }),
    [v, s, c, k, i, d],
  );
  return (
    <NamedRecordField
      label="About"
      hint="A deal, an investment, a fund, a company, a sponsor, a client or a vehicle. Leave it empty when it is about none."
      placeholder="Search by name"
      choices={choices}
      settled={asked && lists.every((list) => !list.isLoading)}
      value={value}
      onAsk={() => setAsked(true)}
      onChange={onChange}
    />
  );
}
