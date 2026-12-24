import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import { DOUBLES_SHOWN } from '@pb/contracts';
import type { BookRecord, DoubleItem, DoubleKind, Doubles as Listed } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, EmptyLine, PageHeader, PageSkeleton, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { MISSING } from '../../lib/format.js';
import { useActionLog, useFocusOnDone, useOneAtATime } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { doublesQuery, everyRecordQuery, useAreTwo, whyNotDone } from './api.js';
import type { PairIds } from './api.js';
import { canUse, count } from './book.js';
import { CouldNotLoad, UntilKnown } from './CouldNotLoad.js';
import {
  DOUBLE_KINDS,
  DOUBLES_CRUMBS,
  doneWords,
  joinedWords,
  STANDS,
  waitingWords,
} from './doubles.js';
import { SuggestInput } from './FieldInput.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { RecordsForOthers } from './Records.js';
import './book.css';

/*
 * Records that may be one and the same (decision 0041 D39): the pairs whose names are alike, two
 * chosen by hand, what waits for somebody else, and what was joined. "They are two" is kept, and
 * such a pair is not shown again.
 */

const STATUS_ID = 'doubles-status';

const idsOf = ({ kind, stays, leaves }: DoubleItem): PairIds => ({
  kind,
  stays: stays.id,
  leaves: leaves.id,
});

function ToPair({
  item,
  children,
  label,
}: {
  item: DoubleItem;
  children: ReactNode;
  /** Names the two where the line around it does not. */
  label?: string;
}): ReactNode {
  return (
    <Link to="/data/doubles/$kind/$stays/$leaves" params={idsOf(item)} aria-label={label}>
      {children}
    </Link>
  );
}

function Likely({
  listed: { likely, likelyInAll },
  mayJoin,
  log,
}: {
  listed: Listed;
  mayJoin: boolean;
  log: ActionLog;
}): ReactNode {
  const areTwo = useAreTwo();
  const once = useOneAtATime();
  const acted = useFocusOnDone(STATUS_ID, likely);
  const said = (item: DoubleItem): void =>
    once(() =>
      areTwo.mutateAsync(idsOf(item)).then(
        (after) => {
          acted();
          log.record('good', doneWords({ command: 'apart' }, after));
        },
        (error: unknown) => log.record('bad', whyNotDone(error, STANDS.apart)),
      ),
    );
  if (likely.length === 0)
    return (
      <EmptyLine
        title="No two records look like one"
        detail="Two that are one under names that are not alike can be chosen below."
        testId="no-likely"
      />
    );
  return (
    <>
      <TableWrap label="Likely one and the same" file={{ none: 'a form' }}>
        <table className="pb-table" aria-label="Likely one and the same">
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">One</th>
              <th scope="col">The other</th>
              <th scope="col">Sponsor</th>
              <th scope="col">
                <span className="pb-visually-hidden">What to do</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {likely.map((item) => {
              const { kind, stays, leaves } = item;
              return (
                <tr key={`${stays.id} ${leaves.id}`}>
                  <td className="pb-nowrap">{BOOK_KIND_SPECS[kind].label}</td>
                  <td>{stays.name}</td>
                  <td>{leaves.name}</td>
                  <td>{stays.sponsor ?? MISSING}</td>
                  <td className="pb-col-fit">
                    <span className="pb-actions">
                      <ToPair item={item} label={`Look at both: ${stays.name} and ${leaves.name}`}>
                        Look at both
                      </ToPair>
                      {mayJoin ? (
                        <button
                          type="button"
                          className="pb-btn-quiet"
                          disabled={areTwo.isPending}
                          aria-label={`They are two: ${stays.name} and ${leaves.name}`}
                          onClick={() => said(item)}
                        >
                          They are two
                        </button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      {likelyInAll > likely.length ? (
        <p className="pb-note">
          The first {count(DOUBLES_SHOWN)} of {count(likelyInAll)} are shown. The rest follow as
          these are settled.
        </p>
      ) : null}
    </>
  );
}

/** How a record is told from another of its kind: two people may have one name. */
const recordWords = (kind: DoubleKind, { title, values }: BookRecord): string =>
  kind === 'contact' && typeof values.email === 'string' ? `${title}, ${values.email}` : title;

/** Two records that no rule finds alike, chosen by name. */
function ChooseTwo({ kind: begun, record }: { kind?: DoubleKind; record?: string }): ReactNode {
  const navigate = useNavigate();
  const [kind, setKind] = useState<DoubleKind>(begun ?? 'sponsor');
  const [typed, setTyped] = useState<readonly [string | null, string]>([null, '']);
  const [tried, setTried] = useState(false);
  const all = useQuery(everyRecordQuery(kind));
  const known = useMemo(
    () => (all.data ?? []).map((one) => ({ id: one.id, words: recordWords(kind, one) })),
    [all.data, kind],
  );
  const suggestions = useMemo(() => known.map(({ words }) => ({ value: words, words })), [known]);
  const [first, second] = [
    typed[0] ?? known.find(({ id }) => id === record)?.words ?? '',
    typed[1],
  ];
  const idOf = (words: string): string | undefined =>
    known.find((one) => one.words === words.trim())?.id;
  const [stays, leaves] = [idOf(first), idOf(second)];
  const wrong = (id: string | undefined, isLast: boolean): string | null => {
    if (!tried) return null;
    if (id === undefined) return 'Choose one from the list.';
    return isLast && id === stays ? 'Choose two different ones.' : null;
  };
  const input = (
    label: string,
    words: string,
    problem: string | null,
    onTyped: (text: string) => void,
  ): ReactNode => (
    <FluentField
      label={label}
      {...(problem === null
        ? {}
        : { validationState: 'error' as const, validationMessage: problem })}
    >
      <SuggestInput
        placeholder="Type a part of its name"
        typed={words}
        suggestions={suggestions}
        onTyped={onTyped}
        onDone={() => undefined}
      />
    </FluentField>
  );
  return (
    <form
      className="pb-pair-choose"
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (stays !== undefined && leaves !== undefined && stays !== leaves)
          void navigate({
            to: '/data/doubles/$kind/$stays/$leaves',
            params: { kind, stays, leaves },
          });
      }}
    >
      <FluentField label="Kind">
        <Dropdown
          value={BOOK_KIND_SPECS[kind].label}
          selectedOptions={[kind]}
          onOptionSelect={(_e, data) => {
            const next = DOUBLE_KINDS.find((one) => one === data.optionValue);
            if (next === undefined) return;
            setKind(next);
            setTyped(['', '']);
            setTried(false);
          }}
        >
          {DOUBLE_KINDS.map((one) => (
            <Option key={one} value={one} text={BOOK_KIND_SPECS[one].label}>
              {BOOK_KIND_SPECS[one].label}
            </Option>
          ))}
        </Dropdown>
      </FluentField>
      {input('One of them', first, wrong(stays, false), (text) => setTyped([text, second]))}
      {input('The other', second, wrong(leaves, true), (text) => setTyped([first, text]))}
      <span className="pb-actions">
        <Button type="submit" disabledFocusable={all.isPending}>
          Look at both
        </Button>
      </span>
    </form>
  );
}

function Listing({ mayJoin }: { mayJoin: boolean }): ReactNode {
  const query = useQuery(doublesQuery);
  const log = useActionLog();
  const search = useSearch({ from: '/app/data/doubles' });
  const header = (
    <>
      <PageHeader
        crumbs={DOUBLES_CRUMBS}
        title="Entered twice"
        meta="Two sponsors, funds, companies, clients or people that are really one. Look at both, choose what stays, and join them."
      />
      <ActionStatus latest={log.latest} testId={STATUS_ID} id={STATUS_ID} />
    </>
  );
  const listed = query.data;
  if (listed === undefined)
    return query.isPending ? (
      <PageSkeleton rows={6} />
    ) : (
      <>
        {header}
        <CouldNotLoad query={query} subject="The records that may be one" />
      </>
    );
  const { waiting, joined, joinedInAll } = listed;
  return (
    <>
      {header}
      {waiting.length === 0 ? null : (
        <Card testId="doubles-waiting">
          <SectionHeader>Waits for a decision</SectionHeader>
          <ul className="pb-item-list" aria-label="Waits for a decision">
            {waiting.map((item) => (
              <li key={`${item.stays.id} ${item.leaves.id}`}>
                {waitingWords(item)} <ToPair item={item}>Look at both</ToPair>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card testId="doubles-likely">
        <SectionHeader>Likely one and the same</SectionHeader>
        <Likely listed={listed} mayJoin={mayJoin} log={log} />
      </Card>
      <Card testId="doubles-choose">
        <SectionHeader>Choose two yourself</SectionHeader>
        <ChooseTwo {...search} />
      </Card>
      {joined.length === 0 ? null : (
        <Card testId="doubles-joined">
          <SectionHeader>Joined before</SectionHeader>
          <ul className="pb-item-list" aria-label="Joined before">
            {joined.map((item) => (
              <li key={`${item.stays.id} ${item.leaves.id}`}>
                {joinedWords(item)} <ToPair item={item}>Open the two</ToPair>
              </li>
            ))}
          </ul>
          {joinedInAll > joined.length ? (
            <p className="pb-note">
              The last {count(joined.length)} of {count(joinedInAll)} are shown. The audit trail
              names every one.
            </p>
          ) : null}
        </Card>
      )}
    </>
  );
}

function Doubles(): ReactNode {
  const me = useQuery(meQuery);
  if (me.data === undefined) return <UntilKnown me={me} rows={6} />;
  const { roles } = me.data;
  if (canUse(roles, 'doubles')) return <Listing mayJoin={canUse(roles, 'join')} />;
  return (
    <>
      <PageHeader crumbs={DOUBLES_CRUMBS} title="Entered twice" />
      <RecordsForOthers />
    </>
  );
}

/** Records that were entered twice (decision 0041 D39). */
export function DoublesPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="Entered twice" /> : <Doubles />;
}
