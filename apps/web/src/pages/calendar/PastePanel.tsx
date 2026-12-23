import { useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Field, Textarea } from '@fluentui/react-components';
import type { Person } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { TableWrap } from '../../components/TableWrap.js';
import { formatDate, MISSING } from '../../lib/format.js';
import type { ActionLog } from '../../lib/workflow.js';
import { sentence } from '../book/book.js';
import { useFormStart } from '../book/form-start.js';
import { useIsHere } from '../book/is-here.js';
import { useLeaveQuestion } from '../book/leave-question.js';
import { usePanelClose } from '../book/panel-close.js';
import { FormCommands, LeaveQuestion } from '../book/RecordPanel.js';
import { PanelRefusal, SidePanel } from '../book/SidePanel.js';
import { calendarQuery } from './api.js';
import { useAddEntries } from './entry-api.js';
import { bodyOf, daysWords, kindChoice, MONTHS_ASKED, whomWords } from './entry.js';
import type { EntryDraft } from './entry.js';
import {
  addedWords,
  entriesCount,
  isRight,
  monthsPasted,
  notYetThere,
  pastedWords,
  readPasted,
} from './pasted.js';
import type { PastedRow } from './pasted.js';

const HOW =
  'Copy the cells in Excel, with the line of headings, and paste them here. The columns can stand in any order: First day, Last day, Who, What, Kind, Place, Time and Note. Only the first day and what it is are needed.';

/** When a pasted row is, as far as it could be read. */
const whenOf = ({ firstDay, lastDay, startsAt, endsAt }: EntryDraft): string =>
  firstDay === ''
    ? MISSING
    : lastDay < firstDay
      ? formatDate(firstDay)
      : daysWords({
          on: firstDay,
          until: lastDay,
          startsAt: startsAt === '' ? null : startsAt,
          endsAt: endsAt === '' ? null : endsAt,
        });

/**
 * How each row was read, and what keeps one from being added. Until the schedule was looked at,
 * nobody knows whether a row is on it already, so nothing is said of adding it.
 */
function RowsRead({
  rows,
  team,
  isLooking,
}: {
  rows: readonly PastedRow[];
  team: readonly Person[];
  isLooking: boolean;
}): ReactNode {
  return (
    <TableWrap
      label="How each row is read"
      tall
      testId="pasted-rows"
      file={{ none: 'a file shown on the page' }}
    >
      <table className="pb-table is-dense pb-pasted" aria-label="How each row is read">
        <thead>
          <tr>
            <th scope="col" className="num">
              Row
            </th>
            <th scope="col">What comes of it</th>
            <th scope="col">When</th>
            <th scope="col">What</th>
            <th scope="col">For whom</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, draft, wrong, again }) => {
            const { whom, title, kind, place } = draft;
            const named = whom === 'team' ? [] : team.filter(({ id }) => whom.includes(id));
            const more = `${kindChoice(kind)}${place === '' ? '' : `, ${place}`}`;
            return (
              <tr key={row}>
                <th scope="row" className="num">
                  {row}
                </th>
                <td>
                  {wrong.length === 0
                    ? isLooking
                      ? 'Looking at the schedule'
                      : (again ?? 'Will be added')
                    : wrong.map((one) => (
                        <span key={one} className="pb-pasted-wrong">
                          {one}
                        </span>
                      ))}
                </td>
                <td className="pb-pasted-when">{whenOf(draft)}</td>
                <td className="pb-pasted-what">
                  {title === '' ? (
                    more
                  ) : (
                    <>
                      {title}
                      <span className="pb-meta">{more}</span>
                    </>
                  )}
                </td>
                <td>{whom === 'team' || named.length > 0 ? whomWords(named, null) : MISSING}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** What the API would not take of the rows that were sent, each by its row in the sheet. */
function refusalOf(error: unknown, sent: readonly PastedRow[]): string[] {
  const issues =
    error instanceof ApiError && error.status === 400 ? (error.problem.errors ?? []) : [];
  const words = issues.map(({ path, message }) => {
    const row = sent[Number(/^entries\.(\d+)/.exec(path)?.[1] ?? NaN)];
    return row === undefined ? sentence(message) : `Row ${String(row.row)}: ${sentence(message)}`;
  });
  return words.length > 0 ? words : [describeActionError(error)];
}

/** The box itself, which sends what was read of it with the panel's own button. */
function Box({
  id,
  text,
  onText,
  onSubmit,
}: {
  id: string;
  text: string;
  onText: (text: string) => void;
  onSubmit: (close: () => void) => void;
}): ReactNode {
  const form = useRef<HTMLFormElement>(null);
  const close = usePanelClose();
  useFormStart(form);
  return (
    <form
      ref={form}
      id={id}
      tabIndex={-1}
      aria-label="Paste from Excel"
      className="pb-paste"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(close);
      }}
    >
      <Field label="Rows from your sheet" hint={HOW}>
        <Textarea
          rows={text === '' ? 8 : 4}
          resize="vertical"
          value={text}
          onChange={(_event, data) => onText(data.value)}
        />
      </Field>
    </form>
  );
}

/**
 * Rows of a sheet brought onto the schedule in one go (decision 0041 D50), for a team that keeps
 * its days in Excel. How each row is read stands in a table before anything is added; the right
 * ones are added in one request, all or none; and what is on the schedule already is not added
 * twice, so that a sheet can be put right and pasted again as a whole.
 */
export function PastePanel({
  team,
  today,
  onSaid,
  onClosed,
}: {
  team: readonly Person[];
  /** The day of the portal, which a day without a year is nearest to. */
  today: string;
  onSaid: ActionLog['record'];
  onClosed: () => void;
}): ReactNode {
  const formId = useId();
  const [text, setText] = useState('');
  const [refused, setRefused] = useState<string[]>([]);
  const add = useAddEntries();
  const isHere = useIsHere();
  const pasted = useMemo(() => readPasted(text, { team, today }), [text, team, today]);
  const asked = monthsPasted(pasted.rows);
  const there = useQueries({
    queries: asked.map((month) =>
      calendarQuery({ month, months: MONTHS_ASKED, on: today, kind: 'team' }),
    ),
  });
  const isLooking = there.some(({ isPending }) => isPending);
  const rows = notYetThere(
    pasted.rows,
    there.flatMap(({ data }) => data?.entries ?? []),
  );
  const right = rows.filter(isRight);
  const { leaving, mayClose, stay, goOn } = useLeaveQuestion(
    () => !add.isPending && text.trim() !== '',
  );

  const save = (close: () => void): void => {
    if (add.isPending || isLooking) return;
    if (right.length === 0) {
      setRefused([
        rows.length === 0
          ? 'Nothing was added: paste the rows first.'
          : 'Nothing was added: none of these rows can be added as it stands.',
      ]);
      return;
    }
    setRefused([]);
    add
      .mutateAsync({ entries: right.map(({ draft }) => ({ ...bodyOf(draft), about: null })) })
      .then(
        ({ ids }) => {
          onSaid('good', addedWords(ids.length, rows));
          close();
        },
        (error: unknown) => {
          const words = ['Nothing was added.', ...refusalOf(error, right)];
          if (isHere.current) setRefused(words);
          else onSaid('bad', words.join(' '));
        },
      );
  };

  return (
    <SidePanel
      title="Paste from Excel"
      wide
      mayClose={mayClose}
      onClosed={onClosed}
      foot={
        <>
          <PanelRefusal words={leaving ? ['What you pasted is not added.'] : refused} />
          {leaving ? (
            <LeaveQuestion onStay={stay} />
          ) : (
            <FormCommands
              formId={formId}
              label={
                right.length === 0 ? 'Add to the schedule' : `Add ${entriesCount(right.length)}`
              }
              pending={add.isPending || isLooking}
              mayClose={mayClose}
            />
          )}
        </>
      }
    >
      <Box
        id={formId}
        text={text}
        onText={(next) => {
          setText(next);
          setRefused([]);
          goOn();
        }}
        onSubmit={save}
      />
      <div aria-live="polite" className="pb-pasted-words">
        {pasted.says === null ? null : <p>{pasted.says}</p>}
        {rows.length === 0 ? null : isLooking ? (
          <p>Looking at what is on the schedule already.</p>
        ) : (
          pastedWords(pasted, rows).map((words) => <p key={words}>{words}</p>)
        )}
        {there.some(({ isError, data }) => isError || (data?.more ?? 0) > 0) ? (
          <p>
            What is on the schedule already could not all be read: a row that is there may be added
            again.
          </p>
        ) : null}
      </div>
      {rows.length === 0 ? null : <RowsRead rows={rows} team={team} isLooking={isLooking} />}
    </SidePanel>
  );
}
