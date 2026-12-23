import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { BookNeed, MissingItem } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { lowerFirst } from './book.js';
import { formOf } from './gaps.js';
import { useMayEnter } from './may.js';
import { aboutWords, NEED_WORDS } from './missing-words.js';
import { EditRecordButton, RecordButton } from './RecordButton.js';
import './book.css';

export type OnSaid = (tone: 'good' | 'bad', words: string) => void;

/** Where a gap that no form closes is settled: the valuation's approvals, or the team's own cases. */
const SETTLED_ON = {
  value: '/portfolio/$id/valuations',
  base_case: '/portfolio/$id/performance',
  entry_quarter: '/portfolio/$id/performance',
} as const;

/** What is added, where the name of its kind does not say it. */
const TITLES: Readonly<Partial<Record<BookNeed, string>>> = {
  // An investment is on record already: what is added is what its schedule left out.
  received: 'Add what was received',
  securities: 'Add class',
};

const placeOf = (need: BookNeed): (typeof SETTLED_ON)[keyof typeof SETTLED_ON] | undefined =>
  need in SETTLED_ON ? SETTLED_ON[need as keyof typeof SETTLED_ON] : undefined;

/** The form of the record that closes it, with what is known filled in, or the page where it is settled. */
function MissingAction({
  need,
  item,
  onSaid,
}: {
  need: BookNeed;
  item: MissingItem;
  onSaid: OnSaid;
}): ReactNode {
  const { investmentId, record } = item;
  const who =
    need === 'exchange_rate' ? item.name : `${item.name}, ${item.number ?? item.vehicleName}`;
  const mayAdd = useMayEnter(record?.kind ?? 'base_case');
  // Someone who may not add a base case here still reads what the page of the position has of it.
  if (record === null || (need === 'base_case' && !mayAdd)) {
    const to = placeOf(need);
    return investmentId === null || to === undefined ? null : (
      <Link to={to} params={{ id: investmentId }}>
        Open{' '}
        <span className="pb-visually-hidden">
          {who}: {NEED_WORDS[need]}
        </span>
      </Link>
    );
  }
  const { kind, id, values, missing } = record;
  const about = aboutWords(item);
  const beginAt = missing[0];
  if (id !== null)
    return (
      <EditRecordButton
        kind={kind}
        id={id}
        name={
          values.investmentNumber ??
          values.company ??
          values.fund ??
          values.client ??
          values.vehicle ??
          item.name
        }
        about={about}
        beginAt={beginAt}
        label={`Edit ${lowerFirst(BOOK_KIND_SPECS[kind].label)} for ${who}`}
        quiet
        onSaid={onSaid}
      />
    );
  const title = TITLES[need] ?? `Add ${lowerFirst(BOOK_KIND_SPECS[kind].label)}`;
  return (
    <RecordButton
      kind={kind}
      {...formOf(record)}
      beginAt={beginAt}
      about={about}
      title={title}
      label={`${title} for ${who}`}
      quiet
      onSaid={onSaid}
    />
  );
}

/** One thing that is missing, in a list whose lines are told apart by `what`. */
export function MissingLine({
  what,
  need,
  item,
  held,
  onSaid,
}: {
  what: ReactNode;
  need: BookNeed;
  item: MissingItem;
  /** What it holds back in words, where the list has not said it of every line. */
  held: string | null;
  onSaid: OnSaid;
}): ReactNode {
  return (
    <li className="pb-gap-line">
      <div className="pb-gap-what">{what}</div>
      <div className="pb-gap-why">
        {item.why}
        {held === null ? null : <span className="pb-meta pb-gap-held">{held}</span>}
      </div>
      <div className="pb-gap-action">
        <MissingAction need={need} item={item} onSaid={onSaid} />
      </div>
    </li>
  );
}
