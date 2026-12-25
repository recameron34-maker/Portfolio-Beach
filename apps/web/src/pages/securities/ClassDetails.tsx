import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PositionSecurities, SecurityHolding, SecurityRight } from '@pb/contracts';
import { taxonomyQuery } from '../../app/queries.js';
import { KeyValueTable, Subhead } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { formatDate, joinList, labelOf } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { ofInvestment } from '../book/of-investment.js';
import { EditRecordButton, RecordButton, RecordResult } from '../book/RecordButton.js';
import { ClassHistory } from './ClassHistory.js';
import { SourceLine } from './SourceLine.js';
import { gapWords, termGroups } from './terms.js';
import type { TermRow } from './terms.js';
import { changedOnWords, movementWords, notYetWords, unsaidWords, worthWords } from './words.js';

type OnSaid = (tone: 'good' | 'bad', words: string) => void;

/** The lists of a class's terms as the taxonomy holds them: what a value means, and its place. */
interface ListWords {
  says: (code: string | undefined) => string | undefined;
  placeOf: (code: string) => number;
}

function useListWords(): ListWords {
  const { data } = useQuery(taxonomyQuery);
  return useMemo(() => {
    const terms = (data?.domains ?? []).flatMap((domain) => domain.terms);
    const known = new Map(terms.map((term) => [term.code, term]));
    return {
      says: (code) => (code === undefined ? undefined : known.get(code)?.plainWords),
      placeOf: (code) => known.get(code)?.sortOrder ?? Number.MAX_SAFE_INTEGER,
    };
  }, [data]);
}

/** A term's value, with why it is known where nobody gave it, or that nobody has. */
function TermValue({ row, says }: { row: TermRow; says: ListWords['says'] }): ReactNode {
  const { words } = useAmounts();
  if (row.isMissing) {
    const why = unsaidWords(row.field);
    return (
      <span className="pb-sec-missing" title={why}>
        {row.text}
        <span className="pb-visually-hidden"> {why}</span>
      </span>
    );
  }
  return (
    <>
      <span title={says(row.code)}>{words(row.text)}</span>
      {row.note === undefined ? null : <span className="pb-cell-sub">{row.note}</span>}
    </>
  );
}

const effectWords = (right: SecurityRight): string =>
  right.affectsWaterfall === null
    ? 'Nobody has said whether it changes who is paid what'
    : right.affectsWaterfall
      ? 'Changes who is paid what'
      : 'Does not change who is paid what';

/** The rights of a class in the words of their paper, each with what it does to a sale. */
function Rights({
  cls,
  words,
  investmentNumber,
  onSaid,
}: {
  cls: SecurityHolding;
  words: ListWords;
  investmentNumber: string;
  onSaid: OnSaid;
}): ReactNode {
  const rights = [...cls.rights].sort(
    (a, b) =>
      words.placeOf(a.rightType) - words.placeOf(b.rightType) || a.summary.localeCompare(b.summary),
  );
  return (
    <>
      <div className="pb-sec-head">
        <Subhead>Rights</Subhead>
        <RecordButton
          kind="security_right"
          fixed={{
            ...ofInvestment('security_right', investmentNumber),
            securityClass: cls.shortName,
          }}
          label={`Add right to ${cls.shortName}`}
          title={`Add a right of ${cls.shortName}`}
          quiet
          onSaid={onSaid}
        />
      </div>
      {rights.length === 0 ? (
        <p className="pb-meta">No right of this class is on record.</p>
      ) : (
        <ul className="pb-item-list" aria-label={`Rights of ${cls.shortName}`}>
          {rights.map((right) => (
            <li key={right.id} className="pb-sec-right">
              <div>
                <p>
                  <strong title={words.says(right.rightType)}>{labelOf(right.rightType)}</strong>
                  <span className="pb-meta"> · {effectWords(right)}</span>
                </p>
                <p className="pb-sec-text">{right.summary}</p>
                <SourceLine source={right.source} note={right.note} />
              </div>
              <EditRecordButton
                kind="security_right"
                id={right.id}
                name={investmentNumber}
                label={`Edit ${labelOf(right.rightType)} of ${cls.shortName}`}
                quiet
                onSaid={onSaid}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** How what we hold came to us, and what a share of it is worth at the value on record. */
function Holding({ cls, answer }: { cls: SecurityHolding; answer: PositionSecurities }): ReactNode {
  const { words } = useAmounts();
  const moved = answer.movements.filter(({ classId }) => classId === cls.classId);
  const worth = worthWords(cls, answer);
  if (moved.length === 0 && worth === null) return null;
  return (
    <>
      <Subhead>What we hold</Subhead>
      {moved.length === 0 ? null : (
        <ul className="pb-item-list" aria-label={`How we came to hold ${cls.shortName}`}>
          {moved.map((one) => (
            <li key={one.id}>
              <p>
                {formatDate(one.movementDate)}: {words(movementWords(one, cls))}
              </p>
              <SourceLine source={one.source} />
            </li>
          ))}
        </ul>
      )}
      {worth === null ? null : <p className="pb-deal-note">{words(worth)}</p>}
    </>
  );
}

/**
 * Everything on record of one class (docs/04, decision 0041 D21): its terms part by part with what
 * nobody gave, its rights in plain words, what we bought and what it is worth, where it all comes
 * from, and every earlier version. The buttons open the book's own forms.
 */
export function ClassDetails({
  cls,
  answer,
  investmentNumber,
  startsOpen,
}: {
  cls: SecurityHolding;
  answer: PositionSecurities;
  investmentNumber: string;
  /** Unfolded from the start, where it is the only class. */
  startsOpen: boolean;
}): ReactNode {
  const words = useListWords();
  const log = useActionLog();
  const [isOpen, setIsOpen] = useState(startsOpen);
  const groups = termGroups(cls, answer.classes);
  const unsaid = groups.flatMap(({ rows }) =>
    rows.filter(({ isMissing }) => isMissing).map(({ field }) => field),
  );
  // A term holds from the day it is stated on, so one that is missing is given where the terms
  // start; a count is of its own day.
  const [missingTerm] = unsaid.filter((field) => field !== 'sharesOutstanding');
  const current = cls.versionId ?? cls.firstVersionId;
  return (
    <details
      className="pb-details pb-sec-class"
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
      data-testid="securities-class"
    >
      <summary>
        {cls.shortName}
        <span className="pb-meta"> · {labelOf(cls.securityType)}</span>
      </summary>
      <div className="pb-sec-class-body">
        <div className="pb-actions">
          <EditRecordButton
            kind="security"
            id={current}
            name={investmentNumber}
            label={`Edit ${cls.shortName}`}
            onSaid={log.record}
          />
          <RecordButton
            kind="security"
            fixed={{
              ...ofInvestment('security', investmentNumber),
              securityClass: cls.shortName,
              securityType: cls.securityType,
            }}
            asks={{ termsFrom: changedOnWords(cls) }}
            beginAt="termsFrom"
            about="For terms that changed on a later date. Give that date and only what changed: what you leave out stays as it was."
            label="Add new terms"
            title={`Add new terms of ${cls.shortName}`}
            onSaid={log.record}
          />
        </div>
        <RecordResult log={log} />
        {cls.terms === null ? <p className="pb-meta">{notYetWords(answer.asOf)}</p> : null}
        {groups.map(({ label, rows }) => (
          <div key={label}>
            <Subhead>{label}</Subhead>
            <KeyValueTable
              label={`${cls.shortName}: ${label}`}
              rows={rows.map((row) => ({
                label: row.label,
                value: <TermValue row={row} says={words.says} />,
              }))}
            />
          </div>
        ))}
        {unsaid.length === 0 ? null : (
          <div className="pb-sec-gap" data-testid="securities-unsaid">
            <p>Not on record: {joinList(unsaid.map(gapWords))}.</p>
            <EditRecordButton
              kind="security"
              id={missingTerm === undefined ? current : cls.firstVersionId}
              name={investmentNumber}
              beginAt={missingTerm ?? 'sharesOutstanding'}
              words="Add what is missing"
              label={`Add what is missing of ${cls.shortName}`}
              onSaid={log.record}
            />
          </div>
        )}
        <Rights cls={cls} words={words} investmentNumber={investmentNumber} onSaid={log.record} />
        <Holding cls={cls} answer={answer} />
        {cls.source === null ? null : (
          <>
            <Subhead>Where its terms stand</Subhead>
            <SourceLine source={cls.source} note={cls.note} />
          </>
        )}
        <ClassHistory investmentId={answer.investmentId} cls={cls} all={answer.classes} />
      </div>
    </details>
  );
}
