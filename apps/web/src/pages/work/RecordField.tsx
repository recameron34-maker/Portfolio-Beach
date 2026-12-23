import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Combobox, Field, Option } from '@fluentui/react-components';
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
import { NEVER_TYPED } from '../../lib/never-typed.js';
import { everyOpportunityQuery } from '../pipeline/api.js';
import { mayUse } from '../pipeline/pipeline.js';
import { matching, recordChoices } from './records.js';
import type { RecordChoice } from './records.js';

/** What a task is about, found by its name in the lists the reader opens anyway, each to its end. */
export function RecordField({
  value,
  onChange,
}: {
  value: RecordChoice | null;
  onChange: (value: RecordChoice | null) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  /** The lists are asked for once somebody looks for a record. */
  const [asked, setAsked] = useState(false);
  /** What stands in the field while it is typed in; null while it shows the one chosen. */
  const [typed, setTyped] = useState<string | null>(null);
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
  const offered = matching(choices, typed ?? '');
  const settled = asked && lists.every((list) => !list.isLoading);
  const said = !open || !settled || offered.length > 0 ? null : 'Nothing on record goes by that.';
  const choose = (choice: RecordChoice | null): void => {
    setTyped(null);
    onChange(choice);
  };
  return (
    <Field
      label="About"
      {...(said === null
        ? {
            hint: 'A deal, an investment, a fund, a company, a sponsor, a client or a vehicle. Leave it empty when it is about none.',
          }
        : { validationState: 'none' as const, validationMessage: said })}
    >
      <Combobox
        freeform
        disableAutoFocus
        inlinePopup
        placeholder="Search by name"
        value={typed ?? value?.name ?? ''}
        selectedOptions={typed === null && value !== null ? [value.id] : []}
        open={open && offered.length > 0}
        onFocus={() => setAsked(true)}
        onOpenChange={(_e, data) => {
          setAsked(true);
          setOpen(data.open);
        }}
        onChange={(event) => {
          setOpen(true);
          setTyped(event.target.value);
        }}
        onBlur={() => {
          setOpen(false);
          if (typed?.trim() === '') choose(null);
          else setTyped(null);
        }}
        onOptionSelect={(_e, data) => {
          const choice = offered.find(({ id }) => id === data.optionValue);
          if (choice !== undefined) choose(choice);
        }}
        autoComplete="off"
        expandIcon={{ tabIndex: -1 }}
      >
        {offered.map((one) => (
          <Option key={one.id} value={one.id} text={`${NEVER_TYPED}${one.name}`}>
            <span className="pb-work-option">
              {one.name}
              <span className="pb-cell-sub">{one.what}</span>
            </span>
          </Option>
        ))}
      </Combobox>
    </Field>
  );
}
