import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field as FluentField,
  Option,
} from '@fluentui/react-components';
import {
  ChevronLeft16Regular,
  ChevronRight16Regular,
  Open16Regular,
  ZoomIn16Regular,
  ZoomOut16Regular,
} from '@fluentui/react-icons';
import type { BookChoices, BookFinding, BookPointed, BookReading, BookSheet } from '@pb/contracts';
import { fieldsFromPage, takesPiece } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { Notice } from '../../components/ui.js';
import { joinList } from '../../lib/format.js';
import { useNarrowScreen, useWideScreen } from '../../lib/media.js';
import { calledAs, sharesAnswer } from './accounts.js';
import { whyNotDone } from './api.js';
import { isUnknown } from './book.js';
import {
  leaveFieldOut,
  saidFact,
  saidPointed,
  sayColumn,
  sayFact,
  sayOfEach,
  sayPointed,
  takePointedBack,
} from './choices.js';
import { FieldInput } from './FieldInput.js';
import { asTyped, readTyped } from './form-values.js';
import { pagesQuery, say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { KindChoice } from './KindChoice.js';
import { nameOf, useKnownRecords } from './names.js';
import { PageToPoint } from './PageToPoint.js';
import { PaperFrame } from './Paper.js';
import { showsPdf, useInTab } from './paper-tab.js';
import {
  fieldAfter,
  firstPageOf,
  givenWords,
  isPictures,
  marksOn,
  paperAt,
  pointedAt,
  takenOn,
  wantedBy,
  wordsFrom,
} from './pointing.js';
import { PointingAtHand } from './pointing-at-hand.js';
import type { PointStart } from './pointing-at-hand.js';
import './book.css';

/*
 * Pointing at a page of a paper (decision 0041, D41): the page as it is, the same page drawn from
 * its text, and the fields of the record. What is pressed goes to the field in hand and keeps its
 * page and its place; what is typed keeps the page in sight. Each answer reads the file again, as
 * an answer under "To settle" does, so what comes of it stands here and on the page behind.
 */

type Say = (next: (choices: BookChoices) => BookChoices) => void;

/** How large the page is drawn, as a share of the room there is. */
const SIZES = [1, 1.5, 2, 3] as const;
/** Put away once, the original stays so until the tab is closed. */
let isOriginalAway = false;

/** Where what stands in a field is from, in words, and the way to take that back. */
interface Standing {
  says: ReactNode;
  page?: number | undefined;
  back?: { label: string; onBack: () => void };
}

/** One field of the record: what stands in it, where that is from, and the way to give it another. */
function FieldOfPaper({
  field,
  value,
  from,
  problem,
  isInHand,
  onReach,
  onType,
  onEmpty,
  onPage,
}: {
  field: BookField;
  /** What it holds now, as it was typed or as the record takes it. */
  value: string | null;
  from: Standing;
  problem: BookFinding | undefined;
  isInHand: boolean;
  onReach: () => void;
  onType: (value: string) => void;
  onEmpty: () => void;
  onPage: (page: number) => void;
}): ReactNode {
  // What is typed until the person is done; after that the field follows what was read.
  const [typed, setTyped] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { party } = field;
  const { records } = useKnownRecords(party);
  const shown = typed ?? asTyped(field, value);
  const given = readTyped(field, shown);
  const wrong = done && 'problem' in given ? given.problem : problem?.message;
  const { says, page, back } = from;
  return (
    <li
      className="pb-point-field"
      {...(isInHand ? { 'aria-current': true } : {})}
      onFocus={onReach}
    >
      <FluentField
        label={field.label}
        {...(wrong === undefined
          ? {}
          : { validationState: 'error' as const, validationMessage: wrong })}
      >
        <FieldInput
          field={field}
          typed={shown}
          names={party === undefined ? undefined : records.map((record) => nameOf(party, record))}
          onTyped={(text) => {
            setTyped(text);
            setDone(false);
          }}
          onDone={(text) => {
            setDone(true);
            const answer = readTyped(field, text);
            if ('problem' in answer) return;
            setTyped(null);
            if (answer.value === value) return;
            if (answer.value === null) onEmpty();
            else onType(answer.value);
          }}
        />
      </FluentField>
      <p className="pb-meta">
        {says}
        {back === undefined ? null : (
          <>
            {' '}
            <button type="button" className="pb-btn-quiet" onClick={back.onBack}>
              {back.label}
            </button>
          </>
        )}
        {page === undefined ? null : (
          <>
            {' '}
            <button
              type="button"
              className="pb-btn-quiet pb-paper-page"
              aria-label={`Page ${page}: ${field.label}`}
              onClick={() => onPage(page)}
            >
              Page {page}
            </button>
          </>
        )}
      </p>
    </li>
  );
}

/** What is said over the page: what to press, what was given, or why a press gave nothing. */
function sayOverPage(
  field: BookField | undefined,
  said: BookPointed | null,
  isPicture: boolean,
  canShow: boolean,
): string {
  if (field === undefined) return 'Say what this paper is first: its fields go by that.';
  if (isPicture)
    return `This page is a picture: nothing on it can be pressed. ${canShow ? '' : 'Open it in a tab. '}Type its figures ${canShow ? 'beside it' : 'here'}, and the page is kept with them.`;
  if (said !== null) return givenWords(said);
  return wantedBy(field) === 'words'
    ? `Press the words for ${field.label}: the first of them, and then the last.`
    : `Press ${wantedBy(field)} for ${field.label}.`;
}

function PointAtPage({
  file,
  reading,
  settled,
  read,
  start,
  onClose,
}: {
  file: HeldFile;
  reading: BookReading;
  /** The reading holds everything that was said. */
  settled: boolean;
  /** The bytes of the file, for the page as it is. */
  read: () => Promise<Blob>;
  start: PointStart;
  onClose: () => void;
}): ReactNode {
  const { choices } = file;
  const papers = reading.sheets.filter((sheet) => sheet.use || isUnknown(sheet));
  const [name, setName] = useState(start.sheet ?? paperAt(papers, start.page ?? 1)?.name);
  const sheet = papers.find((one) => one.name === name) ?? papers[0];
  const row = reading.rows.find((one) => one.sheet === sheet?.name);
  const fields = sheet === undefined || sheet.kind === null ? [] : fieldsFromPage(sheet.kind);
  const isAsked = (key: string): boolean =>
    sheet?.needs.some((need) => need.field === key) === true;
  const columnOf = (key: string): BookSheet['columns'][number] | undefined =>
    sheet?.columns.find((column) => column.field === key);
  const saidOf = (key: string): BookPointed | null =>
    sheet === undefined ? null : saidPointed(choices, sheet.name, key);
  const valueOf = (key: string): string | null => row?.values[key] ?? null;
  const isGiven = (key: string): boolean => saidOf(key) !== null || valueOf(key) !== null;
  const [chosen, setChosen] = useState<string | null>(start.field ?? null);
  const fieldBehind = (key: string | null): BookField | null =>
    sheet === undefined || sheet.kind === null
      ? null
      : fieldAfter(sheet.kind, fields, key, isAsked, isGiven);
  // Until the person chooses, what the paper has to give and does not comes first.
  const inHand = fields.find((field) => field.key === chosen) ?? fieldBehind(null) ?? fields[0];
  const next = inHand === undefined ? null : fieldBehind(inHand.key);
  const [page, setPage] = useState(
    start.page ??
      columnOf(start.field ?? '')?.page ??
      (sheet === undefined ? 1 : firstPageOf(sheet)),
  );
  const [refused, setRefused] = useState<string | null>(null);
  /** The figures of the reader that a person emptied a field of, by their paper and their field. */
  const [leftOut, setLeftOut] = useState<Readonly<Record<string, BookSheet['columns']>>>({});
  const [away, setAway] = useState(isOriginalAway);
  const [tries, setTries] = useState(0);
  const isWide = useWideScreen();
  const isPhone = useNarrowScreen();
  // A whole page on a phone has letters no finger can press.
  const [size, setSize] = useState(isPhone ? SIZES.indexOf(2) : 0);
  const pages = useQuery(pagesQuery(file, page));
  const drawn = pages.data?.pages.find((one) => one.page === page);
  const pageCount = pages.data?.pageCount ?? page;
  const isPicture = drawn?.state === 'picture';
  const canShow = showsPdf() && !isPhone;
  const { inTab, notOpened } = useInTab(file.name, read);
  // A picture is typed from: then the page as it is stands in the place of the drawn one.
  const showsOriginal = canShow && (isPicture || (isWide && !away));
  const onSay: Say = (change) => say(file.key, change);
  /** The other accounts of the paper that lack the same, or were given the same: they are said it too. */
  const othersFor = (paper: BookSheet, key: string): BookSheet[] =>
    sharesAnswer(reading.sheets, choices, paper, key);
  const sayEach = (
    paper: BookSheet,
    key: string,
    change: (choices: BookChoices, one: BookSheet) => BookChoices,
  ): void => onSay((c) => sayOfEach(c, [paper, ...othersFor(paper, key)], change));
  const said = inHand === undefined ? null : saidOf(inHand.key);
  const taken = drawn === undefined ? [] : takenOn(drawn, said);
  const marks =
    drawn === undefined || sheet === undefined
      ? new Map<number, string>()
      : marksOn(drawn, sheet, choices);
  const markOfField =
    inHand === undefined
      ? undefined
      : [...marks].find(([index, label]) => label === inHand.label && !taken.includes(index))?.[0];
  const turnTo = (to: number): void => {
    setRefused(null);
    setPage(Math.min(Math.max(to, 1), pageCount));
  };
  const take = (key: string): void => {
    setRefused(null);
    setChosen(key);
  };
  const press = (index: number): void => {
    const piece = drawn?.pieces[index];
    if (drawn === undefined || sheet === undefined || piece === undefined) return;
    if (inHand === undefined) return;
    if (!takesPiece(inHand, piece)) {
      setRefused(
        `${inHand.label} takes ${wantedBy(inHand)}, and "${piece.text}" is not. Press another, or choose where it goes.`,
      );
      return;
    }
    // It stays in hand once it was given, so a wrong press is put right with the next one.
    take(inHand.key);
    const pressed = piece.kind === 'words' ? wordsFrom(drawn.pieces, taken, index) : [index];
    const pointed = pointedAt(inHand.key, drawn, pressed);
    sayEach(sheet, inHand.key, (c, one) => sayPointed(c, one, pointed));
  };
  const motion = dialogSurfaceMotion(useReducedMotion());
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );
  const problemOf = (key: string): BookFinding | undefined =>
    !settled
      ? undefined
      : [...(row?.findings ?? []), ...(sheet?.findings ?? [])].find(
          ({ code, field }) => code === 'pointed_unread' && field === key,
        );
  const unread = inHand === undefined ? undefined : problemOf(inHand.key)?.message;
  /** Where a field has its value from: a person's hand before the reader's eye. */
  const standingOf = (paper: BookSheet, { key }: BookField): Standing => {
    const by = saidOf(key);
    const takeBack = (onBack: () => void) => ({ back: { label: 'Take back', onBack } });
    const others = othersFor(paper, key);
    const also = others.length === 0 ? '' : ` It holds for ${joinList(others.map(calledAs))} too.`;
    if (by !== null)
      return {
        says: `${givenWords(by)}${also}`,
        page: by.page,
        ...takeBack(() => sayEach(paper, key, (c, one) => takePointedBack(c, one, key))),
      };
    if (saidFact(choices, paper.name, key) !== null)
      return {
        says: `You typed it.${also}`,
        ...takeBack(() => sayEach(paper, key, (c, one) => sayFact(c, one, key, null))),
      };
    const read = columnOf(key);
    if (read !== undefined)
      return {
        says: read.samples[0] === undefined ? null : <q>{read.samples[0]}</q>,
        page: read.page,
      };
    const left = leftOut[`${paper.name}|${key}`] ?? [];
    if (left.length > 0)
      return {
        says: `You left out ${left.map(({ samples, heading }) => `"${samples[0] ?? heading}"`).join(' and ')}.`,
        back: {
          label: 'Put it back',
          onBack: () =>
            sayEach(paper, key, (c, one) =>
              left.reduce((said, { letter }) => sayColumn(said, one, letter, key, true), c),
            ),
        },
      };
    return { says: isAsked(key) ? 'It was not found on the paper.' : null };
  };
  const empty = (paper: BookSheet, key: string): void => {
    if (saidOf(key) !== null) sayEach(paper, key, (c, one) => takePointedBack(c, one, key));
    else if (saidFact(choices, paper.name, key) !== null)
      sayEach(paper, key, (c, one) => sayFact(c, one, key, null));
    else {
      const left = paper.columns.filter((column) => column.field === key);
      setLeftOut((before) => ({ ...before, [`${paper.name}|${key}`]: left }));
      sayEach(paper, key, (c, one) => leaveFieldOut(c, one, key));
    }
  };
  const scale = SIZES[size] ?? 1;
  const list = useRef<HTMLElement>(null);
  const held = `${sheet?.name ?? ''}|${inHand?.key ?? ''}`;
  // The field in hand is brought in sight, unless the person is in the list already.
  useLayoutEffect(() => {
    const own = list.current?.querySelector('[aria-current]');
    if (list.current === null || own === null || own === undefined) return;
    if (list.current.contains(document.activeElement)) return;
    const [frame, { top, bottom }] = [
      list.current.getBoundingClientRect(),
      own.getBoundingClientRect(),
    ];
    if (top < frame.top || bottom > frame.bottom) list.current.scrollTop += top - frame.top;
  }, [held]);
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_e, data) => {
        if (!data.open) onClose();
      }}
    >
      <DialogSurface className="pb-dialog pb-point" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <header className="pb-point-head">
          <div>
            <DialogTitle>
              {sheet !== undefined && isPictures(sheet)
                ? 'Type the figures of the paper'
                : 'Point at figures on the paper'}
            </DialogTitle>
            <p className="pb-meta">{file.name}</p>
          </div>
          <span className="pb-actions">
            {canShow && isWide && !isPicture ? (
              <Button
                appearance="subtle"
                onClick={() => {
                  isOriginalAway = !away;
                  setAway(!away);
                }}
              >
                {away ? 'Show the original beside it' : 'Hide the original'}
              </Button>
            ) : null}
            {showsOriginal || (canShow && isWide) ? null : (
              <Button appearance="subtle" icon={<Open16Regular />} onClick={() => inTab(page)}>
                {`Open page ${page} in a tab`}
              </Button>
            )}
            <Button appearance="primary" onClick={onClose}>
              Done
            </Button>
          </span>
        </header>
        {notOpened === '' ? null : <Notice tone="bad">{notOpened}</Notice>}
        <div
          className={showsOriginal && !isPicture ? 'pb-point-body has-original' : 'pb-point-body'}
        >
          {showsOriginal ? (
            <section className="pb-point-original" aria-label="The page as it is">
              <PaperFrame
                key={tries}
                name={file.name}
                page={page}
                read={read}
                onAgain={() => setTries((n) => n + 1)}
              />
            </section>
          ) : null}
          <section
            className={isPicture ? 'pb-point-drawn is-picture' : 'pb-point-drawn'}
            aria-label="The page to point at"
          >
            <div className="pb-point-bar">
              {isPicture || inHand === undefined ? null : (
                <span className="pb-point-goes">
                  <FluentField label="Goes to" orientation="horizontal">
                    <Dropdown
                      size="small"
                      value={inHand.label}
                      selectedOptions={[inHand.key]}
                      onOptionSelect={(_e, data) => {
                        if (data.optionValue !== undefined) take(data.optionValue);
                      }}
                    >
                      {fields.map((field) => (
                        <Option key={field.key} value={field.key} text={field.label}>
                          {field.label}
                          {isGiven(field.key) ? null : (
                            <span className="pb-meta">
                              {isAsked(field.key) ? 'Not found' : 'Empty'}
                            </span>
                          )}
                        </Option>
                      ))}
                    </Dropdown>
                  </FluentField>
                  {next === null ? null : (
                    <Button size="small" appearance="subtle" onClick={() => take(next.key)}>
                      Next: {next.label}
                    </Button>
                  )}
                </span>
              )}
              <span className="pb-actions">
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ChevronLeft16Regular />}
                  aria-label="The page before"
                  disabledFocusable={page <= 1}
                  onClick={() => turnTo(page - 1)}
                />
                <span className="pb-meta" aria-live="polite">
                  Page {page} of {pageCount}
                </span>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ChevronRight16Regular />}
                  aria-label="The next page"
                  disabledFocusable={page >= pageCount}
                  onClick={() => turnTo(page + 1)}
                />
                {isPicture ? null : (
                  <>
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<ZoomOut16Regular />}
                      aria-label="Smaller"
                      disabledFocusable={size === 0}
                      onClick={() => setSize((n) => Math.max(n - 1, 0))}
                    />
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<ZoomIn16Regular />}
                      aria-label="Larger"
                      disabledFocusable={size === SIZES.length - 1}
                      onClick={() => setSize((n) => Math.min(n + 1, SIZES.length - 1))}
                    />
                  </>
                )}
              </span>
            </div>
            <p
              className="pb-point-says"
              role="status"
              {...(refused === null && unread === undefined ? {} : { 'data-tone': 'bad' })}
            >
              {refused ?? unread ?? sayOverPage(inHand, said, isPicture, canShow)}
              {drawn?.state === 'recognized'
                ? ' The words on this page were read by a machine from a picture: check them against the page.'
                : null}
            </p>
            {pages.isError ? (
              <Notice tone="bad">
                {whyNotDone(pages.error, 'The page could not be drawn.')}{' '}
                <button
                  type="button"
                  className="pb-btn-quiet pb-notice-action"
                  onClick={() => void pages.refetch()}
                >
                  Try again
                </button>
              </Notice>
            ) : drawn === undefined ? (
              <p className="pb-point-pane pb-paper-waits pb-meta">Drawing the page.</p>
            ) : isPicture ? null : (
              <div className="pb-point-pane">
                <div style={{ width: `${scale * 100}%` }}>
                  <PageToPoint
                    key={page}
                    page={drawn}
                    label={`Page ${page} of ${file.name}`}
                    marks={marks}
                    taken={taken}
                    isWanted={(piece) =>
                      piece.kind !== 'words' && inHand !== undefined && takesPiece(inHand, piece)
                    }
                    showsAt={{
                      index: taken[0] ?? markOfField ?? null,
                      why: `${sheet?.name ?? ''}|${inHand?.key ?? ''}|${scale}`,
                    }}
                    onPress={press}
                  />
                </div>
              </div>
            )}
          </section>
          <section ref={list} className="pb-point-fields" aria-label="The figures of the paper">
            {papers.length < 2 || sheet === undefined ? null : (
              <FluentField label="Paper of the file">
                <Dropdown
                  value={sheet.name}
                  selectedOptions={[sheet.name]}
                  onOptionSelect={(_e, data) => {
                    const other = papers.find((one) => one.name === data.optionValue);
                    if (other === undefined) return;
                    setName(other.name);
                    setChosen(null);
                    turnTo(firstPageOf(other));
                  }}
                >
                  {papers.map((paper) => (
                    <Option key={paper.name} value={paper.name}>
                      {paper.name}
                    </Option>
                  ))}
                </Dropdown>
              </FluentField>
            )}
            {sheet !== undefined && (sheet.kind === null || isUnknown(sheet)) ? (
              <KindChoice sheet={sheet} paper choices={choices} onSay={onSay} />
            ) : null}
            {sheet === undefined || fields.length === 0 ? null : (
              <ul className="pb-point-list">
                {fields.map((field) => (
                  <FieldOfPaper
                    key={`${sheet.name}|${field.key}`}
                    field={field}
                    value={saidOf(field.key)?.typed ?? valueOf(field.key)}
                    from={standingOf(sheet, field)}
                    problem={problemOf(field.key)}
                    isInHand={field.key === inHand?.key}
                    onReach={() => take(field.key)}
                    onType={(typed) =>
                      sayEach(sheet, field.key, (c, one) =>
                        sayPointed(c, one, { field: field.key, page, typed }),
                      )
                    }
                    onEmpty={() => empty(sheet, field.key)}
                    onPage={turnTo}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </DialogSurface>
    </Dialog>
  );
}

/** Lets what stands inside lead to the pages of the paper, for a file that waits on Add files. */
export function PointingHere({
  file,
  reading,
  settled,
  read,
  isOpenTo,
  children,
}: {
  file: HeldFile;
  reading: BookReading;
  settled: boolean;
  read: () => Promise<Blob>;
  /** Whether this person may say anything of the file now. */
  isOpenTo: boolean;
  children: ReactNode;
}): ReactNode {
  const [start, setStart] = useState<PointStart | null>(null);
  const way = reading.sheets.some(isPictures) ? 'Type its figures' : 'Point at figures';
  const pointing = useMemo(() => (isOpenTo ? { open: setStart, way } : null), [isOpenTo, way]);
  return (
    <PointingAtHand value={pointing}>
      {children}
      {start === null ? null : (
        <PointAtPage
          file={file}
          reading={reading}
          settled={settled}
          read={read}
          start={start}
          onClose={() => setStart(null)}
        />
      )}
    </PointingAtHand>
  );
}
