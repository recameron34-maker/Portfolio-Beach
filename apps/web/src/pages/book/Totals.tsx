import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Button, Field, Input, Textarea } from '@fluentui/react-components';
import type { BookSheet } from '@pb/contracts';
import { placeOfTotal, readTotal, readTotalsList, ROW_COUNT, totalKey } from '@pb/validation';
import type { TotalLine, TotalPart, TotalsList } from '@pb/validation';
import { Badge, Card, Notice, NumCell, SectionHeader, TableWrap } from '../../components/ui.js';
import { useNarrowScreen } from '../../lib/media.js';
import { count, paymentsText } from './book.js';
import { LongList } from './LeftOut.js';
import {
  countHeld,
  cutsOf,
  figureText,
  givenWords,
  groupsShown,
  heldCountWords,
  heldTone,
  heldWords,
  isShort,
  moreWords,
  PART_WORDS,
  partsHeld,
  placeWords,
  sheetViews,
  unreadWords,
  whyWords,
  wholeWords,
} from './totals.js';
import type { Cut, Held, LineView, SheetView, TotalsNow, TotalsSaid } from './totals.js';
import './book.css';

/*
 * The control totals of a file (decision 0041, D23): how many rows each sheet has and what its
 * amounts add up to, and beside each what the person's own source says it should be. The same card
 * stands on the page of a reading, before anything is added, and on the page of the file after.
 */

const CUT_WORDS: Readonly<Record<Cut, string>> = {
  whole: 'Whole sheets',
  date: 'By date',
  vehicle: 'By vehicle',
};

/** What every line of the card is drawn with. */
interface Look {
  sheets: readonly BookSheet[];
  /** The parts a sum is split into: none when every row fares the same. */
  parts: readonly TotalPart[];
  /** Some of it is not added, so what goes into the book is a sum of its own. */
  short: boolean;
  /** What each line should be has a place: something was given, or this reader may give it. */
  held: boolean;
  onGive: ((said: TotalsSaid) => void) | null;
  why: (held: Held) => string[];
  /** How many columns the table has. */
  columns: number;
}

/* ---- What a line should be ---- */

const NOT_A_NUMBER = 'Write a number: 412,000,000 or 412m.';

/** The next field of the card, so that a list is typed from top to bottom without the mouse. */
function goOn(field: HTMLInputElement): void {
  const all = [...(field.closest('[data-totals]')?.querySelectorAll('input') ?? [])];
  const next = all[all.indexOf(field) + 1];
  if (next === undefined) field.blur();
  else {
    next.focus();
    next.select();
  }
}

/** One total as a person types it: kept when they leave the field or press Enter. */
function TotalField({
  label,
  given,
  onGive,
}: {
  /** What is asked, in full: the field stands under no words of its own. */
  label: string;
  given: string;
  onGive: (given: string | null) => void;
}): ReactNode {
  const [text, setText] = useState(given);
  const [known, setKnown] = useState(given);
  const [wrong, setWrong] = useState(false);
  // A list that was pasted, or a colleague, gave it meanwhile.
  if (known !== given) {
    setKnown(given);
    setText(given);
    setWrong(false);
  }
  const said = text.trim();
  const isNumber = said === '' || readTotal(said) !== null;
  const keep = (): void => {
    setWrong(!isNumber);
    if (isNumber && said !== given) onGive(said === '' ? null : said);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      setText(given);
      setWrong(false);
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    // It is kept as the keyboard leaves it.
    if (isNumber) goOn(event.currentTarget);
    else setWrong(true);
  };
  return (
    <>
      <Input
        size="small"
        autoComplete="off"
        aria-label={label}
        aria-invalid={wrong ? true : undefined}
        value={text}
        onChange={(_event, data) => {
          setText(data.value);
          setWrong(false);
        }}
        onBlur={keep}
        onKeyDown={onKeyDown}
      />
      {wrong ? (
        <span className="pb-total-wrong" role="alert">
          {NOT_A_NUMBER}
        </span>
      ) : null}
    </>
  );
}

/** What a line should be, with whether it is. */
function ShouldBe({ view, look }: { view: LineView; look: Look }): ReactNode {
  const { held, line } = view;
  const { onGive, sheets } = look;
  const { place } = line;
  return (
    <span className="pb-total-field">
      {onGive === null ? (
        (held?.given.given ?? '')
      ) : (
        <TotalField
          label={`${placeWords(sheets, place)} should be`}
          given={held?.given.given ?? ''}
          onGive={(given) => onGive([{ ...placeOfTotal(place), given }])}
        />
      )}
      {held === null ? null : <Badge tone={heldTone(held)}>{heldWords(held)}</Badge>}
    </span>
  );
}

/** Why a line could differ, who gave its total, and why it was added all the same. */
function WhyApart({ held, look }: { held: Held; look: Look }): ReactNode {
  return (
    <span className="pb-book-under pb-total-why">
      {look.why(held).map((words) => (
        <span
          key={words}
          className="pb-book-finding"
          data-tone={held.answered ? undefined : 'watch'}
        >
          {words}
        </span>
      ))}
      {givenWords(held).map((words) => (
        <span key={words}>{words}</span>
      ))}
    </span>
  );
}

const isApart = (held: Held | null): held is Held => held !== null && !held.compared.agrees;

/* ---- On a wide screen: one table, so that the columns of every sheet line up ---- */

function TableLine({
  view,
  look,
  depth,
  children,
}: {
  view: LineView;
  look: Look;
  /** 0 for the line that opens a sheet, 1 for what stands under it, 2 under a date or a vehicle. */
  depth: 0 | 1 | 2;
  children: ReactNode;
}): ReactNode {
  const { line, held } = view;
  const figure = (value: string): string => figureText(line.place, value);
  const unread = unreadWords(line);
  const isIn = depth === 0 ? null : `is-in-${depth}`;
  return (
    <>
      <tr className={isIn ?? 'pb-group-row'} data-total={view.key}>
        <th scope="row">
          {children} {unread === null ? null : <span className="pb-book-under">{unread}</span>}
        </th>
        <NumCell>{figure(line.all)}</NumCell>
        {look.parts.map((part) => (
          <NumCell key={part}>{figure(line.parts[part])}</NumCell>
        ))}
        {look.short ? <NumCell>{figure(line.inBook)}</NumCell> : null}
        {look.held ? (
          <td className="num">
            <ShouldBe view={view} look={look} />
          </td>
        ) : null}
      </tr>
      {isApart(held) ? (
        <tr className={isIn === null ? 'pb-total-why-row' : `pb-total-why-row ${isIn}`}>
          <td colSpan={look.columns}>
            <WhyApart held={held} look={look} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function LineName({ view }: { view: LineView }): ReactNode {
  return (
    <>
      {view.name} {view.of === null ? null : <span className="pb-group-count">{view.of}</span>}
    </>
  );
}

/** A sheet: the count of its rows opens it, its amounts stand under that, then its dates or vehicles. */
function SheetRows({ view, cut, look }: { view: SheetView; cut: Cut; look: Look }): ReactNode {
  const [all, setAll] = useState(false);
  const [rows, ...amounts] = view.lines;
  const groups = all ? view.groups : groupsShown(view, cut);
  return (
    <tbody>
      {rows === undefined ? null : (
        <TableLine view={rows} look={look} depth={0}>
          <span className="pb-group-name">{view.sheet}</span>{' '}
          <span className="pb-group-count">
            rows{view.scope === null ? null : ` ${view.scope}`}
          </span>
        </TableLine>
      )}
      {amounts.map((line) => (
        <TableLine key={line.key} view={line} look={look} depth={1}>
          <LineName view={line} />
        </TableLine>
      ))}
      {groups.flatMap(({ value, title, lines: [first, ...own] }) => [
        ...(first === undefined
          ? []
          : [
              <TableLine key={first.key} view={first} look={look} depth={1}>
                <span className="pb-group-name">{title}</span>{' '}
                <span className="pb-group-count">rows</span>
              </TableLine>,
            ]),
        ...own.map((line) => (
          <TableLine key={`${value}|${line.key}`} view={line} look={look} depth={2}>
            <LineName view={line} />
          </TableLine>
        )),
      ])}
      {groups.length < view.groups.length ? (
        <tr className="is-in-1">
          <td colSpan={look.columns}>
            <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
              {moreWords(cut, view.groups, groups.length)}
            </button>
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}

function TotalsTable({
  views,
  cut,
  look,
}: {
  views: readonly SheetView[];
  cut: Cut;
  look: Look;
}): ReactNode {
  return (
    <TableWrap label="Control totals" tall>
      <table
        className={`pb-table is-dense pb-totals${look.parts.length === 0 ? ' is-short' : ''}`}
        aria-label="Control totals"
      >
        <thead>
          <tr>
            <th scope="col">Sheet</th>
            <th scope="col" className="num">
              In the file
            </th>
            {look.parts.map((part) => (
              <th key={part} scope="col" className="num">
                {PART_WORDS[part]}
              </th>
            ))}
            {look.short ? (
              <th scope="col" className="num">
                Into the book
              </th>
            ) : null}
            {look.held ? (
              <th scope="col" className="num">
                Should be
              </th>
            ) : null}
          </tr>
        </thead>
        {views.map((view) => (
          <SheetRows key={view.sheet} view={view} cut={cut} look={look} />
        ))}
      </table>
    </TableWrap>
  );
}

/* ---- On a phone: a sheet opens to its lines, each with its own figures ---- */

function CardLine({ view, look }: { view: LineView; look: Look }): ReactNode {
  const { line, held } = view;
  const figure = (value: string): string => figureText(line.place, value);
  const unread = unreadWords(line);
  const isSplit = (part: TotalPart): boolean => line.parts[part] !== zeroOf(line);
  return (
    <li className="pb-book-row-card" data-total={view.key}>
      <span className="pb-book-row-card-head">
        <span>
          <LineName view={view} />
        </span>
        <span className="pb-total-figure">{figure(line.all)}</span>
      </span>
      {look.parts.length === 0 ? null : (
        <dl className="pb-book-row-facts">
          {look.parts.filter(isSplit).map((part) => (
            <div key={part}>
              <dt>{PART_WORDS[part]}</dt>
              <dd>{figure(line.parts[part])}</dd>
            </div>
          ))}
          {line.inBook === line.all ? null : (
            <div>
              <dt>Into the book</dt>
              <dd>{figure(line.inBook)}</dd>
            </div>
          )}
        </dl>
      )}
      {unread === null ? null : <span className="pb-book-under">{unread}</span>}
      {look.held ? (
        <span className="pb-total-card-field">
          <span className="pb-meta">Should be</span>
          <ShouldBe view={view} look={look} />
        </span>
      ) : null}
      {isApart(held) ? <WhyApart held={held} look={look} /> : null}
    </li>
  );
}
const zeroOf = ({ place }: TotalLine): string => (place.measure === ROW_COUNT ? '0' : '0.00');

function SheetCard({
  view,
  cut,
  look,
  open,
}: {
  view: SheetView;
  cut: Cut;
  look: Look;
  open: boolean;
}): ReactNode {
  const [all, setAll] = useState(false);
  const groups = all ? view.groups : groupsShown(view, cut);
  const lines = [...view.lines, ...groups.flatMap((group) => group.lines)];
  const held = countHeld(lines.flatMap((line) => line.held ?? []));
  return (
    <details className="pb-details pb-book-sheet" open={open}>
      <summary>
        {view.sheet}{' '}
        <span className="pb-meta">
          {view.about}
          {view.scope === null ? null : ` ${view.scope}`}
        </span>
        {held.differ.length > 0 ? (
          <Badge tone="watch">
            {count(held.differ.length)} {held.differ.length === 1 ? 'differs' : 'differ'}
          </Badge>
        ) : held.agree > 0 ? (
          <Badge tone="good">Agrees</Badge>
        ) : null}
      </summary>
      <ul className="pb-item-list" aria-label={view.sheet}>
        {view.lines.map((line) => (
          <CardLine key={line.key} view={line} look={look} />
        ))}
      </ul>
      {groups.map(({ value, title, lines: own }) => (
        <div key={value}>
          <h3 className="pb-subhead">{title}</h3>
          <ul className="pb-item-list" aria-label={`${view.sheet}, ${title}`}>
            {own.map((line) => (
              <CardLine key={line.key} view={line} look={look} />
            ))}
          </ul>
        </div>
      ))}
      {groups.length < view.groups.length ? (
        <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
          {moreWords(cut, view.groups, groups.length)}
        </button>
      ) : null}
    </details>
  );
}

/* ---- A list that is pasted ---- */

/** Opened to be typed in, so that is where the keyboard is. */
const takeFocus = (field: HTMLTextAreaElement | null): void => field?.focus();

/** Takes the list a person's own assistant gave with its last answer, and reads it line by line. */
function PasteList({
  onRead,
  onCancel,
}: {
  onRead: (text: string) => void;
  onCancel: () => void;
}): ReactNode {
  const [text, setText] = useState('');
  return (
    <form
      className="pb-totals-paste"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() !== '') onRead(text);
      }}
    >
      <Field
        label="The list of totals"
        hint="The table your AI gave with its last answer, or a line for each total: the sheet, the column, the currency and what it should be."
      >
        <Textarea
          ref={takeFocus}
          rows={6}
          resize="vertical"
          value={text}
          onChange={(_event, data) => setText(data.value)}
        />
      </Field>
      <span className="pb-actions">
        <Button type="submit" appearance="primary" disabledFocusable={text.trim() === ''}>
          Compare
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </span>
    </form>
  );
}

/** What was read of a list, and each line of it that has no place here. */
function ListRead({ list, onClose }: { list: TotalsList; onClose: () => void }): ReactNode {
  const [read, left] = [list.given.length, list.unplaced.length];
  const said = useRef<HTMLDivElement>(null);
  // The form it came from has gone: the keyboard goes to what came of it.
  useEffect(() => said.current?.focus(), [list]);
  return (
    <div ref={said} tabIndex={-1} className="pb-totals-read" data-testid="totals-read">
      <Notice tone={left > 0 || read === 0 ? 'watch' : 'info'}>
        {read === 0
          ? 'No total was found in the list.'
          : `${count(read)} ${read === 1 ? 'total was' : 'totals were'} read from the list.`}
        {left === 0
          ? null
          : ` ${count(left)} ${left === 1 ? 'line has' : 'lines have'} no place here: type ${left === 1 ? 'it' : 'them'} beside the line ${left === 1 ? 'it is' : 'they are'} of.`}{' '}
        <button type="button" className="pb-btn-quiet pb-notice-action" onClick={onClose}>
          Close
        </button>
      </Notice>
      {left === 0 ? null : (
        <LongList
          label="Lines with no place"
          lines={list.unplaced.map(({ line, why }, at) => (
            <li key={at}>
              {line} <span className="pb-meta">{why}</span>
            </li>
          ))}
        />
      )}
    </div>
  );
}

/* ---- The card ---- */

/** The most totals that differ that a button is offered for; the card shows every one. */
const MOST_NAMED = 3;

/** How many of the totals agree, with a way to each that does not. */
function HeldSummary({
  held,
  sheets,
  onGoTo,
}: {
  held: readonly Held[];
  sheets: readonly BookSheet[];
  onGoTo: (held: Held) => void;
}): ReactNode {
  const counted = countHeld(held);
  const { differ } = counted;
  const named = differ.slice(0, MOST_NAMED);
  return (
    <p className="pb-totals-held" aria-live="polite" data-testid="totals-held">
      {held.length === 0 ? null : (
        <>
          <Badge
            tone={
              differ.length === 0
                ? 'good'
                : differ.every((one) => one.answered)
                  ? 'neutral'
                  : 'watch'
            }
          >
            {heldCountWords(counted)}
          </Badge>
          {named.map((one) => {
            const words = placeWords(sheets, one.given);
            return (
              <button
                key={words}
                type="button"
                className="pb-btn-quiet"
                onClick={() => onGoTo(one)}
              >
                {words}
              </button>
            );
          })}
          {differ.length > named.length ? (
            <span className="pb-meta">and {count(differ.length - named.length)} more</span>
          ) : null}
        </>
      )}
    </p>
  );
}

/** What the card is, said under its title. */
function leadOf(partial: boolean, mayGive: boolean, whole: string | null, made: number): string {
  if (partial)
    return 'These are the sums of the rows you see: some rows of the file are not shown to you.';
  return [
    'What each sheet holds, as it was read.',
    ...(whole === null ? [] : [whole]),
    ...(made === 0
      ? []
      : [
          `${paymentsText(made)} made from an answer ${made === 1 ? 'is' : 'are'} not in these sums: the file does not hold ${made === 1 ? 'it' : 'them'}.`,
        ]),
    ...(mayGive
      ? ['Type what your own source says beside any line, or paste the list your AI gave.']
      : []),
  ].join(' ');
}

export function TotalsSection({
  now,
  sheets,
  where,
  partial,
  made,
  done = false,
  failed = null,
  onGive,
  actions,
}: {
  now: TotalsNow;
  sheets: readonly BookSheet[];
  /** Whether the file can still be read another way, which some differences are put right by. */
  where: 'reading' | 'file';
  /** The reader is not shown every row, so no total is theirs to give. */
  partial: boolean;
  /** Payments that an answer made, and no line of the file. */
  made: number;
  /** Nothing of the file waits any more. */
  done?: boolean;
  /** Why the last total that was typed is not kept. */
  failed?: string | null;
  /** Says what lines should be; null where this reader may not. */
  onGive: ((said: TotalsSaid) => void) | null;
  /** What else can be done with the totals. */
  actions?: ReactNode;
}): ReactNode {
  const { control, held } = now;
  const cuts = useMemo(() => cutsOf(control), [control]);
  const [said, setCut] = useState<Cut | null>(null);
  // The newest date says how the book stands, so a sheet with several opens parted by them.
  const cut =
    said !== null && cuts.includes(said) ? said : cuts.includes('date') ? 'date' : 'whole';
  const views = useMemo(() => sheetViews(now, cut), [now, cut]);
  const [pasting, setPasting] = useState(false);
  const [list, setList] = useState<TotalsList | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const narrow = useNarrowScreen();
  const paste = useRef<HTMLButtonElement | null>(null);
  const parts = partsHeld(views);
  const split = parts.length > 1 ? parts : [];
  const short = isShort(parts);
  const give = partial ? null : onGive;
  const hasPlace = give !== null || held.length > 0;
  const look: Look = {
    sheets,
    parts: split,
    short,
    held: hasPlace,
    onGive: give,
    why: (one) => whyWords(control, one, { where, cut }),
    columns: 2 + split.length + (short ? 1 : 0) + (hasPlace ? 1 : 0),
  };
  const goTo = ({ given }: Held): void => {
    const key = totalKey(given);
    const line = [...(card.current?.querySelectorAll<HTMLElement>('[data-total]') ?? [])].find(
      (one) => one.dataset.total === key,
    );
    if (line === undefined) return;
    // On a phone its sheet may be closed.
    const sheet = line.closest('details');
    if (sheet !== null) sheet.open = true;
    line.scrollIntoView({ block: 'center' });
    line.querySelector('input')?.focus({ preventScroll: true });
  };
  return (
    <Card testId="control-totals" id="control-totals">
      <SectionHeader
        actions={
          <>
            {give === null ? null : (
              <Button
                ref={(button: HTMLButtonElement | null) => {
                  paste.current = button;
                }}
                aria-expanded={pasting}
                onClick={() => setPasting(!pasting)}
              >
                Paste a list
              </Button>
            )}
            {actions}
          </>
        }
      >
        Control totals
      </SectionHeader>
      <p className="pb-meta pb-totals-lead">
        {leadOf(partial, give !== null, wholeWords(parts, done), made)}
      </p>
      <div ref={card} data-totals="">
        {pasting ? (
          <PasteList
            onCancel={() => {
              setPasting(false);
              paste.current?.focus();
            }}
            onRead={(text) => {
              const read = readTotalsList(text, control);
              setList(read);
              if (read.given.length === 0) return;
              setPasting(false);
              give?.(read.given);
            }}
          />
        ) : null}
        {list === null ? null : <ListRead list={list} onClose={() => setList(null)} />}
        {failed === null ? null : (
          <Notice tone="bad" testId="totals-not-kept">
            {failed}
          </Notice>
        )}
        <HeldSummary held={held} sheets={sheets} onGoTo={goTo} />
        {cuts.length < 2 ? null : (
          <div
            className="pb-segmented pb-totals-cuts"
            role="group"
            aria-label="How they are added up"
          >
            {cuts.map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={one === cut}
                onClick={() => setCut(one)}
              >
                {CUT_WORDS[one]}
              </button>
            ))}
          </div>
        )}
        {narrow ? (
          views.map((view) => (
            <SheetCard
              key={`${cut}|${view.sheet}`}
              view={view}
              cut={cut}
              look={look}
              open={views.length === 1}
            />
          ))
        ) : (
          <TotalsTable key={cut} views={views} cut={cut} look={look} />
        )}
      </div>
    </Card>
  );
}
