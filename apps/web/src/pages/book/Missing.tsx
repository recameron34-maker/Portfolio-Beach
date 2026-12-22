import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type {
  BookLine,
  BookNeed,
  HeldBack,
  MissingData,
  MissingGap,
  MissingItem,
} from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery, missingQuery } from '../../app/queries.js';
import {
  Card,
  CheckList,
  EmptyLine,
  EmptyState,
  PageHeader,
  PageSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import type { CheckRow } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import { lowerFirst } from './book.js';
import { DownloadButton } from './DownloadButton.js';
import { downloadGaps } from './downloads.js';
import { gapRows, keyOf } from './gaps.js';
import { LongList } from './LeftOut.js';
import { useMay } from './may.js';
import {
  heldBackWords,
  HOW_TO,
  isNeeded,
  NEED_WORDS,
  onRecordWords,
  USEFUL_WORDS,
  whoWords,
} from './missing-words.js';
import { MissingLine } from './MissingLine.js';
import type { OnSaid } from './MissingLine.js';
import { useNextPlace } from './next-place.js';
import './book.css';

const TITLE = 'What is missing';

/** Whose it is: its name, then its number, its vehicle, its client and since when, as far as known. */
function Who({ item }: { item: MissingItem }): ReactNode {
  const { investmentId, name, number, vehicleName, clientName, since } = item;
  return (
    <>
      {investmentId === null ? (
        <span className="pb-gap-name">{name}</span>
      ) : (
        <Link to="/portfolio/$id" params={{ id: investmentId }}>
          {name}
        </Link>
      )}
      <span className="pb-meta-list">
        {number === null ? null : <span>{number}</span>}
        <span>{vehicleName}</span>
        {clientName === null ? null : <span>{clientName}</span>}
        {since === null ? null : <span>Since {formatDate(since)}</span>}
      </span>
    </>
  );
}

/* ---- The page ---- */

/** One of them on its line. What is useful only is said to be that, and stands in no tone. */
function rowOf(line: BookLine, holdsBack: readonly HeldBack[] | undefined): CheckRow {
  const row = { check: NEED_WORDS[line.need], result: onRecordWords(line) };
  if (holdsBack === undefined) return { ...row, tone: 'good' };
  const detail = heldBackWords(holdsBack);
  return isNeeded(line.need)
    ? { ...row, tone: 'watch', detail }
    : { ...row, detail: `${USEFUL_WORDS}: ${lowerFirst(detail)}` };
}

/** What each needs, and how many have it: the count and what is not worked out for the others. */
function WhatTheBookHolds({ lines, gaps }: Pick<MissingData, 'lines' | 'gaps'>): ReactNode {
  const holdsBack = new Map<BookNeed, readonly HeldBack[]>(
    gaps.map((gap) => [gap.need, gap.holdsBack]),
  );
  return (
    <Card testId="book-holds">
      <SectionHeader aside="How many have it, of those that need it">
        What the book holds
      </SectionHeader>
      <CheckList
        label="What the book holds"
        heads={['What each needs', 'Have it', 'Without it']}
        rows={lines.map((line) => rowOf(line, holdsBack.get(line.need)))}
      />
    </Card>
  );
}

/** How it is added by whoever reads this, and by whom where that is somebody else. */
function HowToAdd({ asWorkbook }: { asWorkbook: boolean }): ReactNode {
  const [mayEnter, mayTake] = [useMay('enter'), useMay('take')];
  const words = previewMode ? (
    'This demo shows made-up data only, so nothing is added to it here.'
  ) : !mayEnter ? (
    'Operations, the deal team and approvers add what is missing.'
  ) : !asWorkbook ? null : (
    <>
      Add them here one at a time, or download them as a workbook: fill in its empty cells, then{' '}
      {mayTake ? (
        <>
          add it under <Link to="/data/add">Add files</Link>.
        </>
      ) : (
        'give it to operations to add.'
      )}
    </>
  );
  return words === null ? null : (
    <p className="pb-meta" data-testid="how-to-add">
      {words}
    </p>
  );
}

const summaryId = (id: string, need: BookNeed): string => `${id}-${need}`;

/** The positions that lack one thing, folded under its name. */
function GapGroup({
  id,
  gap,
  open,
  status,
  onSaid,
}: {
  id: string;
  gap: MissingGap;
  open: boolean;
  /** What came of the last form that was opened from here. */
  status: ReactNode;
  onSaid: OnSaid;
}): ReactNode {
  const { need, items } = gap;
  const held = heldBackWords(gap.holdsBack);
  return (
    <details className="pb-details pb-book-sheet" open={open} data-testid={`gap-${need}`}>
      <summary id={summaryId(id, need)}>
        <span>{NEED_WORDS[need]}</span>{' '}
        <span className="pb-meta">
          {isNeeded(need) ? whoWords(gap) : `${whoWords(gap)}. ${USEFUL_WORDS}`}
        </span>
      </summary>
      <div className="pb-book-sheet-body">
        {HOW_TO[need] === undefined ? null : <p className="pb-book-said">{HOW_TO[need]}</p>}
        <div>
          {status}
          <LongList
            label={NEED_WORDS[need]}
            lines={items.map((item) => {
              const own = heldBackWords(item.holdsBack);
              return (
                <MissingLine
                  key={keyOf(item)}
                  what={<Who item={item} />}
                  need={need}
                  item={item}
                  held={own === held ? null : own}
                  onSaid={onSaid}
                />
              );
            })}
          />
        </div>
      </div>
    </details>
  );
}

function WhatToAdd({ asOf, gaps }: Pick<MissingData, 'asOf' | 'gaps'>): ReactNode {
  const id = useId();
  const log = useActionLog();
  const mayEnter = useMay('enter');
  const needed = gaps.filter(({ need }) => isNeeded(need));
  /** Set once, so that nothing the person has folded or opened moves as the gaps close. */
  const [first] = useState(needed[0]?.need);
  const [from, setFrom] = useState<BookNeed | null>(null);
  const lines = gaps.reduce((sum, { items }) => sum + items.length, 0);
  useNextPlace(lines, [...(from === null ? [] : [summaryId(id, from)]), id]);
  const isThere = gaps.some(({ need }) => need === from);
  const asWorkbook = gapRows(gaps).length > 0;
  return (
    <Card testId="what-to-add">
      <SectionHeader
        actions={
          mayEnter && asWorkbook ? (
            <DownloadButton
              label="Download these as a workbook"
              make={() => downloadGaps(gaps)}
              onSaid={(tone, words) => {
                setFrom(null);
                log.record(tone, words);
              }}
            />
          ) : undefined
        }
      >
        What to add
      </SectionHeader>
      <ActionStatus latest={isThere ? null : log.latest} testId="missing-status" id={id} />
      {needed.length === 0 ? (
        <EmptyLine
          title="Nothing is missing"
          detail={
            gaps.length === 0
              ? `All of the above is on record for each position, commitment and client share that needs it, as of ${formatDate(asOf)}.`
              : `All that is needed is on record for each position, commitment and client share, as of ${formatDate(asOf)}. What stands below is useful and not needed.`
          }
          testId="nothing-missing"
        />
      ) : (
        <HowToAdd asWorkbook={asWorkbook} />
      )}
      {gaps.map((gap) => (
        <GapGroup
          key={gap.need}
          id={id}
          gap={gap}
          open={gap.need === first}
          status={
            <ActionStatus
              latest={gap.need === from ? log.latest : null}
              testId={`missing-status-${gap.need}`}
            />
          }
          onSaid={(tone, words) => {
            setFrom(gap.need);
            log.record(tone, words);
          }}
        />
      ))}
    </Card>
  );
}

/**
 * What is missing (docs/04 M1, decision 0041 D17): how much of what the figures need is on record,
 * then every gap with whom it is about and the form that closes it, one at a time or as a workbook.
 * What is missing, and what it holds back, is the API's to say, by the rules the figures go by.
 */
export function MissingPage(): ReactNode {
  // Who adds what is missing goes by the roles of the person who reads it.
  const me = useQuery(meQuery);
  const missing = useQuery(missingQuery);
  if (me.isPending || missing.isPending) return <PageSkeleton rows={8} />;
  if (missing.isError)
    return (
      <>
        <PageHeader title={TITLE} />
        <UnavailableState error={missing.error} subject={TITLE} />
      </>
    );
  const { asOf, lines, gaps } = missing.data;
  return (
    <>
      <PageHeader title={TITLE} meta={`As of ${formatDate(asOf)}`} />
      {lines.length === 0 ? (
        <>
          <EmptyState
            title="No positions, commitments or client shares"
            detail="Once they are on record, this page says what each of them still lacks."
            testId="missing-empty"
          />
          <AddFilesLine />
        </>
      ) : (
        <>
          <WhatTheBookHolds lines={lines} gaps={gaps} />
          <WhatToAdd asOf={asOf} gaps={gaps} />
        </>
      )}
    </>
  );
}
