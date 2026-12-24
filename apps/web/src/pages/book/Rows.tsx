import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Checkbox, Input, Label } from '@fluentui/react-components';
import { ChevronDown20Regular, ChevronUp20Regular } from '@fluentui/react-icons';
import type {
  BookChange,
  BookFinding,
  BookKind,
  BookLink,
  BookRow,
  BookSheet,
} from '@pb/contracts';
import { BOOK_KIND_SPECS, bookField, pageOfPlace } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyLine, SectionHeader, Toolbar } from '../../components/ui.js';
import { joinList, MISSING } from '../../lib/format.js';
import { useNarrowScreen } from '../../lib/media.js';
import {
  cellOf,
  changeText,
  count,
  currencyOf,
  EFFECT_TONES,
  EFFECT_WORDS,
  findingsInOrder,
  findingTone,
  fixedFrom,
  isAskedAbove,
  isFigure,
  isFromAnswer,
  isNearInFile,
  isReadByWords,
  isUnplaced,
  isWordAsked,
  lowerFirst,
  matchesText,
  needsOver,
  pageOfFigures,
  papersWord,
  paperWord,
  partyWord,
  placeOnPaper,
  rowsText,
  sheetOf,
  STANDING_TONES,
  STANDING_WORDS,
  standingOf,
  toldColumns,
  valueText,
  wasWords,
} from './book.js';
import type { Checks } from './checked.js';
import { PageOf } from './Paper.js';
import { useFollowPage, usePaper } from './paper-at-hand.js';
import { isPictures } from './pointing.js';
import { usePointing } from './pointing-at-hand.js';
import { useRowKeys } from './row-keys.js';
import { saidOnce, waitsFor } from './row-views.js';
import type { RowView, SaidOnce } from './row-views.js';
import { RowKeysHint } from './RowKeysHint.js';
import { SidePanel } from './SidePanel.js';
import './book.css';

/*
 * The rows of a file, as the page that reads it and the page of a file taken in both show them: a
 * table for each sheet, with the figures a row of its kind is told by, and a panel for one row
 * with everything it holds.
 */

/** What a row's state says: what adding it would do, or what has become of it. */
type By = 'effect' | 'standing';

/** A row with a name of its own on the page: two rows of a sheet can come from one line of it. */
interface NamedRow {
  key: string;
  row: BookRow;
}

function named(rows: readonly BookRow[]): NamedRow[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = `${row.sheet}|${row.kind}|${row.row}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { key: n === 0 ? base : `${base}|${n}`, row };
  });
}

/** The state of a row: what adding it would do, or what has become of it. */
function RowState({ row, by }: { row: BookRow; by: By }): ReactNode {
  if (by === 'effect')
    return <Badge tone={EFFECT_TONES[row.effect]}>{EFFECT_WORDS[row.effect]}</Badge>;
  const standing = standingOf(row);
  return <Badge tone={STANDING_TONES[standing]}>{STANDING_WORDS[standing]}</Badge>;
}

/** The columns of a sheet, with one for what a row should have had there and has not. */
const columnsFor = (kind: BookKind, rows: readonly BookRow[]): BookField[] =>
  toldColumns(kind, (key) =>
    rows.some(
      (row) =>
        typeof row.values[key] === 'string' ||
        row.findings.some((finding) => finding.field === key && finding.severity === 'error'),
    ),
  );

/** One thing said about a row, with the cell it is about, or the page of the paper beside it. */
export function FindingLine({ finding }: { finding: BookFinding }): ReactNode {
  const paper = usePaper();
  const { cell } = finding;
  const page = cell === null || paper === null ? null : pageOfPlace(cell);
  return (
    <span className="pb-book-finding" data-tone={findingTone(finding.severity)}>
      {page !== null ? (
        <>
          <PageOf page={page} />{' '}
        </>
      ) : cell === null ? null : (
        <span className="pb-key">{cell}</span>
      )}
      {finding.message}
    </span>
  );
}

/** A value in words. A figure stays on one line: broken over two, it reads as another figure. */
function ValueText({ field, text }: { field: BookField | undefined; text: string }): ReactNode {
  return field !== undefined && isFigure(field) ? <span className="pb-nowrap">{text}</span> : text;
}

/** A changed value: what it is now and what it was, said in words and not by position alone. */
function Change({ change, row }: { change: BookChange; row: BookRow }): ReactNode {
  const field = bookField(row.kind, change.field);
  const { before, after } = changeText(change, row);
  return (
    <>
      <ValueText field={field} text={after} />{' '}
      <span className={field?.type === 'text' ? 'pb-book-was is-text' : 'pb-book-was'}>
        <ValueText field={field} text={wasWords(before)} />
      </span>
    </>
  );
}

/** One value of a row, with what it was when it changes. */
function Value({ row, field }: { row: BookRow; field: BookField }): ReactNode {
  const change = row.changes.find((one) => one.field === field.key);
  if (change !== undefined) return <Change change={change} row={row} />;
  return (
    <ValueText field={field} text={valueText(field, row.values[field.key], currencyOf(row))} />
  );
}

/** What a sheet needs and does not say. */
type Needs = BookSheet['needs'];
const NO_NEEDS: Needs = [];

/** What a row is read with: what its sheet needs, and what is said once over all of the table. */
interface Said {
  needs: Needs;
  once: readonly SaidOnce[];
}
const NOTHING_SAID: Said = { needs: NO_NEEDS, once: [] };

/**
 * What is said under a row's name: changes that have no column, and what is wrong or worth a look.
 * What is asked once over the rows, or said there of many of them, is not said again here.
 */
function UnderName({
  row,
  columns,
  said,
}: {
  row: BookRow;
  columns: readonly BookField[];
  said: Said;
}): ReactNode {
  const { needs, once } = said;
  const changes = row.changes.filter(
    (change) => !columns.some((column) => column.key === change.field),
  );
  const findings = findingsInOrder(row).filter(
    (finding) =>
      finding.severity !== 'note' &&
      // A lock is behind it once the row is added.
      !(row.status === 'promoted' && finding.code.includes('locked')) &&
      !(finding.severity === 'warning' && once.some((one) => one.about === finding.code)) &&
      !(finding.severity === 'error' && isAskedAbove(finding, needs, row)) &&
      !isWordAsked(finding, needs, row) &&
      !(row.status === 'new' && isNearInFile(finding)),
  );
  const wait = waitsFor(row, needs);
  const waits = once.some((one) => one.about === wait) ? null : wait;
  if (changes.length + findings.length === 0 && waits === null) return null;
  return (
    <span className="pb-book-under">
      {changes.map((change) => (
        <span key={`${change.field}|${change.label}`}>
          {change.label}: <Change change={change} row={row} />
        </span>
      ))}
      {waits === null ? null : (
        <span className="pb-book-finding" data-tone="bad">
          Waits for {waits}, asked above.
        </span>
      )}
      {findings.map((finding, at) => (
        <FindingLine key={at} finding={finding} />
      ))}
    </span>
  );
}

interface LineProps {
  entry: NamedRow;
  columns: readonly BookField[];
  said: Said;
  /** Its row in the file is said: the one record of a paper has none. */
  numbered: boolean;
  /** The page of the paper its figures stand on is said. */
  paged: boolean;
  by: By;
  selected: boolean;
  /** Tab stops at this row: the arrow keys go to the others. */
  stop: boolean;
  onOpen: (key: string) => void;
  /** Each paper of the file is ticked once it was checked; null for one with nothing to add. */
  check?: Check | null | undefined;
}

/** Whether a paper is ticked as checked, and what a press on its tick does. */
interface Check {
  isChecked: boolean;
  onCheck: (isChecked: boolean) => void;
}
const checkOf = (checks: Checks | null, sheet: string): Check | null | undefined => {
  if (checks === null) return undefined;
  if (!checks.mayCheck(sheet)) return null;
  return {
    isChecked: checks.isChecked(sheet),
    onCheck: (isChecked) => checks.onCheck(sheet, isChecked),
  };
};

/** The tick that says a person held the figures of a paper against its page. */
export function CheckedBox({
  check: { isChecked, onCheck },
  label,
  about,
}: {
  check: Check;
  /** The words beside it; without them it is named by what it is about. */
  label?: string;
  about: string;
}): ReactNode {
  return (
    <Checkbox
      {...(label === undefined ? {} : { label })}
      aria-label={`${label ?? 'Checked'}: ${about}`}
      checked={isChecked}
      onChange={(_e, { checked }) => onCheck(checked === true)}
    />
  );
}

/** The number of a row in the file. A payment made from an answer has that of its holding. */
const numberWords = (row: BookRow): string =>
  isFromAnswer(row) ? `From row ${row.row}` : `Row ${row.row}`;

/** A row's name, which opens everything it holds. */
function RowName({ entry, stop, onOpen }: Pick<LineProps, 'entry' | 'stop' | 'onOpen'>): ReactNode {
  return (
    <button
      type="button"
      className="pb-book-row-name"
      aria-haspopup="dialog"
      tabIndex={stop ? 0 : -1}
      onClick={() => onOpen(entry.key)}
    >
      {entry.row.title}
    </button>
  );
}

const TableLine = memo(function TableLine({
  entry,
  columns,
  said,
  numbered,
  paged,
  by,
  selected,
  stop,
  onOpen,
  check,
}: LineProps): ReactNode {
  const { row } = entry;
  return (
    <tr className={selected ? 'is-selected' : undefined}>
      {check === undefined ? null : (
        <td className="pb-col-fit pb-book-row-check">
          {check === null ? null : <CheckedBox check={check} about={row.title} />}
        </td>
      )}
      {numbered ? <td className="num pb-book-row-number">{row.row}</td> : null}
      {paged ? <td className="num pb-book-row-number">{pageOfFigures(row) ?? MISSING}</td> : null}
      <td className="pb-book-row-what">
        <RowName entry={entry} stop={stop} onOpen={onOpen} />
        <UnderName row={row} columns={columns} said={said} />
      </td>
      {columns.map((field) => (
        <td key={field.key} className={isFigure(field) ? 'num' : 'pb-nowrap'}>
          <Value row={row} field={field} />
        </td>
      ))}
      <td className="pb-col-fit">
        <RowState row={row} by={by} />
      </td>
    </tr>
  );
});

const CardLine = memo(function CardLine({
  entry,
  columns,
  said,
  numbered,
  paged,
  by,
  stop,
  onOpen,
  check,
}: LineProps): ReactNode {
  const { row } = entry;
  const told = columns.filter((field) => typeof row.values[field.key] === 'string');
  const page = paged ? pageOfFigures(row) : null;
  return (
    <li className="pb-book-row-card">
      <span className="pb-book-row-card-head">
        <span className="pb-meta">
          {numbered ? numberWords(row) : paperWord(row.kind)}
          {page === null ? null : `, page ${page}`}
        </span>
        <RowState row={row} by={by} />
      </span>
      <RowName entry={entry} stop={stop} onOpen={onOpen} />
      {told.length === 0 ? null : (
        <dl className="pb-book-row-facts">
          {told.map((field) => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd>
                <Value row={row} field={field} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <UnderName row={row} columns={columns} said={said} />
      {check === undefined || check === null ? null : (
        <span className="pb-book-row-check">
          <CheckedBox check={check} label="Checked" about={row.title} />
        </span>
      )}
    </li>
  );
});

/** Rows shown at first, and with each step further down: enough to fill the frame twice over. */
const TABLE_STEPS = { first: 100, more: 200 };
/** On a phone the rows are cards in the page itself, so what stands below them stays in reach. */
const CARD_STEPS = { first: 20, more: 40 };

/**
 * How many rows of a long list are in the page: more follow as the reader nears the end, so two
 * thousand rows open as fast as fifty, and a button adds them where nothing watches the scroll.
 */
function useGrowing(
  total: number,
  { first, more }: { first: number; more: number },
): {
  shown: number;
  grow: () => void;
  end: (el: HTMLElement | null) => (() => void) | undefined;
} {
  const [steps, setSteps] = useState(0);
  const grow = useCallback(() => setSteps((n) => n + 1), []);
  const end = useCallback(
    (el: HTMLElement | null) => {
      if (el === null || typeof IntersectionObserver === 'undefined') return undefined;
      const watch = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) grow();
        },
        { root: el.closest('.pb-table-wrap'), rootMargin: '0px 0px 1200px 0px' },
      );
      watch.observe(el);
      return () => watch.disconnect();
    },
    [grow],
  );
  return { shown: Math.min(first + steps * more, total), grow, end };
}

interface Group {
  key: string;
  sheet: string;
  /** How a person says that they checked all of it, where that is asked. */
  checked: string;
  kind: BookKind;
  columns: BookField[];
  /** What is said once over its rows, and what each of its sheets needs. */
  once: readonly SaidOnce[];
  said: ReadonlyMap<string, Said>;
  /** Papers with one record each, which stand in one table and not in one for each. */
  papers: number | null;
  numbered: boolean;
  /** Payments an answer made: they have the numbers of their holdings. */
  made: boolean;
  paged: boolean;
  rows: NamedRow[];
}

/** What a tick for several rows at once says, by where they stand. */
const wholeChecked = (paper: boolean, sheet: BookSheet | undefined): string =>
  paper
    ? 'Every figure of it is checked against its page'
    : `Every ${isReadByWords(paper, sheet) ? 'figure' : 'row'} of it is checked against the workbook`;

/** What stands over payments that no line of the file holds. */
const madeWords = (by: By): string =>
  by === 'effect' ? 'Payments from your answer' : 'Payments from an answer';

function GroupRows({
  group,
  heading,
  by,
  open,
  onOpen,
  checks,
}: {
  group: Group;
  /** The sheet's name over its rows, when the file has rows on more than one. */
  heading: boolean;
  by: By;
  open: string | null;
  onOpen: (key: string) => void;
  checks: Checks | null;
}): ReactNode {
  const narrow = useNarrowScreen();
  const { rows, columns, once, said, papers, numbered, made, paged } = group;
  const { shown, grow, end } = useGrowing(rows.length, narrow ? CARD_STEPS : TABLE_STEPS);
  const visible = rows.slice(0, shown);
  const { list, onFocus, onKeyDown, stop, goOn } = useRowKeys(visible.map((entry) => entry.key));
  const label = made
    ? `${madeWords(by)}: ${group.sheet}`
    : papers !== null && papers > 1
      ? papersWord(group.kind)
      : `${group.sheet}: ${lowerFirst(BOOK_KIND_SPECS[group.kind].plural)}`;
  // A report lists several records and is still one paper: it is checked as a whole.
  const whole = papers === null && !made ? checkOf(checks, group.sheet) : undefined;
  const line = (entry: NamedRow): LineProps => ({
    entry,
    columns,
    said: said.get(entry.row.sheet) ?? NOTHING_SAID,
    check: papers === null ? undefined : checkOf(checks, entry.row.sheet),
    numbered,
    paged,
    by,
    selected: entry.key === open,
    stop: entry.key === stop,
    onOpen,
  });
  return (
    <div className="pb-book-group" ref={list} onFocus={onFocus} onKeyDown={onKeyDown}>
      {heading ? (
        <h3 className="pb-subhead">
          {made
            ? madeWords(by)
            : papers !== null && papers > 1
              ? papersWord(group.kind)
              : group.sheet}{' '}
          <span className="pb-meta">
            {made
              ? `${count(rows.length)} for rows of ${group.sheet}`
              : papers === null
                ? rowsText(rows.length)
                : papers > 1
                  ? count(rows.length)
                  : paperWord(group.kind)}
          </span>
        </h3>
      ) : null}
      {whole === undefined || whole === null ? null : (
        <p className="pb-book-row-check">
          <CheckedBox check={whole} label={group.checked} about={group.sheet} />
        </p>
      )}
      {once.map((one) => (
        <p key={one.about} className="pb-book-said">
          <span className="pb-book-finding" data-tone={one.tone}>
            {one.words}
          </span>
        </p>
      ))}
      {narrow ? (
        <ul className="pb-item-list" aria-label={label}>
          {visible.map((entry) => (
            <CardLine key={entry.key} {...line(entry)} />
          ))}
        </ul>
      ) : (
        <TableWrap label={label} tall file={{ none: 'a file shown on the page' }}>
          <table className="pb-table" aria-label={label}>
            <thead>
              <tr>
                {papers === null || checks === null ? null : <th scope="col">Checked</th>}
                {numbered ? (
                  <th scope="col" className="num">
                    {made ? 'From row' : 'Row'}
                  </th>
                ) : null}
                {paged ? (
                  <th scope="col" className="num">
                    Page
                  </th>
                ) : null}
                <th scope="col">{BOOK_KIND_SPECS[group.kind].label}</th>
                {columns.map((field) => (
                  <th key={field.key} scope="col" className={isFigure(field) ? 'num' : undefined}>
                    {field.label}
                  </th>
                ))}
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => (
                <TableLine key={entry.key} {...line(entry)} />
              ))}
            </tbody>
          </table>
          {/* A new mark at each length, so that one still in sight is seen again. */}
          {shown < rows.length ? <div key={shown} ref={end} aria-hidden="true" /> : null}
        </TableWrap>
      )}
      {rows.length > 1 ? <RowKeysHint /> : null}
      {shown < rows.length ? (
        <p className="pb-note pb-actions">
          <span>
            {count(shown)} of {count(rows.length)} rows are shown.
          </span>
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => {
              goOn();
              grow();
            }}
          >
            Show more
          </button>
        </p>
      ) : null}
    </div>
  );
}

/** What a name in a row stands for: a record found, one that will be opened, or a question. */
function linkWords(link: BookLink, taken: boolean): string {
  switch (link.state) {
    case 'found':
      return link.recordName === null || link.recordName === link.name
        ? 'On record'
        : `On record as ${link.recordName}`;
    case 'new':
      return taken ? `A new ${partyWord(link.party)}` : `New: a ${partyWord(link.party)} is opened`;
    case 'near':
      return `Close to ${link.candidates.map((candidate) => candidate.name).join(' and ')}`;
    case 'missing':
      return 'Not on record';
  }
}

/**
 * One paper is one record, and so is a sheet of a workbook that is laid out as one; unless it
 * lists several: then its rows are counted as a sheet's are.
 */
const isOneRecord = (paper: boolean, sheet: BookSheet | undefined): boolean =>
  isReadByWords(paper, sheet) && sheet?.rowCount === 1;

/**
 * Where a payment made from an answer has a value from: the field of its holding that gives it, or
 * null for what only the answer says.
 */
function givenAs(field: string, holding: BookRow | undefined): string | null {
  if (field === 'flowType' || field === 'note') return null;
  if (field === 'date') return 'entryDate';
  if (field !== 'amount') return field;
  return typeof holding?.values.paidIn === 'string' ? 'paidIn' : 'cost';
}

/** Everything a row holds: what is wrong first, then each value with its place and what it names. */
function RowDetails({
  row,
  sheets,
  paper,
  by,
  holding,
  isChosen = true,
}: {
  row: BookRow;
  sheets: readonly BookSheet[];
  paper: boolean;
  by: By;
  /** The row that a payment made from an answer is of. */
  holding?: BookRow | undefined;
  /** The person chose it: the only row of a paper is shown before anybody chooses. */
  isChosen?: boolean;
}): ReactNode {
  const sheet = sheetOf(sheets, row);
  const taken = by === 'standing';
  const needs = taken ? NO_NEEDS : needsOver(sheets, sheet);
  // What a question asks is named by it, and what a paper gives besides stands under Left out.
  const waits = waitsFor(row, needs);
  const findings = findingsInOrder(row).filter(
    (finding) =>
      !(finding.severity === 'error' && isAskedAbove(finding, needs, row)) &&
      !(isReadByWords(paper, sheet) && isUnplaced(finding)),
  );
  const cameForPage = usePaper()?.cameForPage === true;
  const pointing = usePointing();
  useFollowPage(paper && (isChosen || !cameForPage) ? pageOfFigures(row) : null);
  const answered = taken ? 'An answer' : 'Your answer';
  const isMade = isFromAnswer(row);
  const placeOf = (field: string): string | null => {
    if (findings.some((one) => one.code === 'from_answer' && one.field === field)) return answered;
    if (!isMade)
      return (
        (paper ? placeOnPaper(sheet, row, field).words : cellOf(sheet, row, field)) ??
        fixedFrom(sheet, field)
      );
    const own = givenAs(field, holding);
    if (own === null) return answered;
    // What its row leaves empty is known from the record.
    return typeof holding?.values[own] === 'string'
      ? (cellOf(sheet, row, own) ?? fixedFrom(sheet, own))
      : 'On record';
  };
  const fields = BOOK_KIND_SPECS[row.kind].fields.filter(({ key }) => key in row.values);
  const isGiven = ({ key }: BookField): boolean =>
    typeof row.values[key] === 'string' ||
    placeOf(key) !== null ||
    row.changes.some((change) => change.field === key);
  const given = fields.filter(isGiven);
  // Only named: a line for each would bury what the file does give.
  const nothingFor = isMade ? [] : fields.filter((field) => !isGiven(field));
  // What was typed into a form has no place in a file to point at.
  const placed = given.some(({ key }) => placeOf(key) !== null);
  const noPlace = taken
    ? MISSING
    : paper && !isOneRecord(paper, sheet)
      ? 'In its list of companies'
      : 'Worked out';
  // A name the row links that is no value of its own (an investment found by its number).
  const otherLinks = row.links.filter(
    (link) =>
      !BOOK_KIND_SPECS[row.kind].fields.some(
        (field) => field.party === link.party && row.values[field.key] === link.name,
      ),
  );
  return (
    <>
      {findings.length === 0 && waits === null ? null : (
        <ul className="pb-item-list pb-book-panel-findings" aria-label="What to look at">
          {waits === null ? null : (
            <li>
              <span className="pb-book-finding" data-tone="bad">
                Waits for {waits}, asked under To settle.
              </span>
            </li>
          )}
          {findings.map((finding, at) => (
            <li key={at}>
              <FindingLine finding={finding} />
            </li>
          ))}
        </ul>
      )}
      {given.length === 0 ? null : (
        <TableWrap label="Every value of the row" file={{ none: 'the facts of one record' }}>
          <table
            className={paper ? 'pb-table pb-book-values is-paper' : 'pb-table pb-book-values'}
            aria-label="Every value of the row"
          >
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Value</th>
                {placed ? <th scope="col">{paper ? 'On the paper' : 'Cell'}</th> : null}
              </tr>
            </thead>
            <tbody>
              {given.map((field) => {
                const link = row.links.find(
                  (one) => one.party === field.party && one.name === row.values[field.key],
                );
                const place = placeOf(field.key);
                const { page, hand } = paper
                  ? placeOnPaper(sheet, row, field.key)
                  : { page: null, hand: null };
                return (
                  <tr key={field.key}>
                    <th scope="row">{field.label}</th>
                    <td>
                      <Value row={row} field={field} />
                      {link === undefined ? null : (
                        <span className="pb-cell-sub">{linkWords(link, taken)}</span>
                      )}
                    </td>
                    {placed ? (
                      <td className="pb-book-values-cell">
                        {place ?? noPlace}
                        {page === null ? null : (
                          <>
                            {'\u00a0 '}
                            <PageOf page={page} words={place} />
                          </>
                        )}
                        {hand === null || hand === place ? null : (
                          <span className="pb-cell-sub">{hand}</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {nothingFor.length === 0 ? null : (
        <p className="pb-note">
          {sheet === undefined
            ? 'Nothing was given for'
            : `Nothing ${paper ? 'on the paper' : 'in the file'} for`}{' '}
          {joinList(nothingFor.map((field) => lowerFirst(field.label)))}.
          {row.effect === 'changed' ? ' What is on record for them stays.' : null}
          {pointing === null || sheet === undefined ? null : (
            <>
              {' '}
              <button
                type="button"
                className="pb-btn-quiet"
                onClick={() => pointing.open({ sheet: sheet.name })}
              >
                {isPictures(sheet) ? 'Type what the paper says' : 'Point at what it says'}
              </button>
            </>
          )}
        </p>
      )}
      {otherLinks.length === 0 ? null : (
        <ul className="pb-item-list pb-book-panel-links" aria-label="Other records it is about">
          {otherLinks.map((link) => (
            <li key={`${link.party}|${link.name}`}>
              Its {partyWord(link.party)}: {link.name}{' '}
              <span className="pb-meta">{linkWords(link, taken)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The rows of a file: how many of each sort, a way to find one, a table a sheet, and a panel for one. */
export function RowsSection({
  title,
  titleOfOne = 'What it says',
  about,
  rows,
  sheets,
  paper,
  by,
  views,
  view,
  onView,
  empty,
  foot,
  checks = null,
}: {
  title: string;
  /** What a paper with one record on it is headed by. */
  titleOfOne?: string;
  /** Said under the heading, before the rows. */
  about?: ReactNode;
  rows: readonly BookRow[];
  sheets: readonly BookSheet[];
  /** The file is a PDF: its figures stand in words and not in cells. */
  paper: boolean;
  by: By;
  views: readonly RowView[];
  /** The view that is on, or 'all'. */
  view: string;
  onView: (view: string) => void;
  /** What a view with nothing in it says, by its key. */
  empty: Readonly<Record<string, string>>;
  /** The commands for one row, at the foot of its panel. They close it with usePanelClose. */
  foot?: ((row: BookRow) => ReactNode) | undefined;
  /** The ticks of a file with several papers in it, each of which is checked by itself. */
  checks?: Checks | null;
}): ReactNode {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const isBesidePaper = usePaper()?.isBeside === true;
  const sought = useDeferredValue(search);
  const section = useRef<HTMLDivElement>(null);
  const all = useMemo(() => named(rows), [rows]);
  const groups = useMemo(() => {
    const together = new Map<string, NamedRow[]>();
    for (const entry of all) {
      const { row } = entry;
      // The papers of a pack are one table: each has one line, and a table a line says nothing.
      const key = isOneRecord(paper, sheetOf(sheets, row))
        ? `|${row.kind}`
        : `${row.sheet}|${row.kind}|${isFromAnswer(row)}`;
      const list = together.get(key);
      if (list === undefined) together.set(key, [entry]);
      else list.push(entry);
    }
    return [...together].flatMap(([key, entries]): Group[] => {
      const first = entries[0];
      if (first === undefined) return [];
      const { sheet: name, kind } = first.row;
      const own = entries.map((entry) => entry.row);
      const names = new Set(own.map((row) => row.sheet));
      const needs = new Map(
        [...names].map((one) => [
          one,
          by === 'effect'
            ? needsOver(
                sheets,
                sheets.find((sheet) => sheet.name === one),
              )
            : NO_NEEDS,
        ]),
      );
      const papers = isOneRecord(paper, sheetOf(sheets, first.row)) ? names.size : null;
      const once = saidOnce(own, (row) => needs.get(row.sheet) ?? NO_NEEDS, papers !== null);
      return [
        {
          key,
          sheet: name,
          checked: wholeChecked(paper, sheetOf(sheets, first.row)),
          kind,
          columns: columnsFor(kind, own),
          once,
          said: new Map([...needs].map(([one, asked]) => [one, { needs: asked, once }])),
          papers,
          numbered: papers === null,
          made: isFromAnswer(first.row),
          paged: paper && own.some((row) => pageOfFigures(row) !== null),
          rows: entries,
        },
      ];
    });
  }, [all, by, paper, sheets]);
  const counted = useMemo(
    () => views.map((one) => ({ ...one, count: rows.filter(one.of).length })),
    [rows, views],
  );
  const shown = useMemo(() => {
    const test = views.find((one) => one.key === view)?.of ?? (() => true);
    return groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter(({ row }) => test(row) && matchesText(row, sought)),
      }))
      .filter((group) => group.rows.length > 0);
  }, [groups, views, view, sought]);
  const list = shown.flatMap((group) => group.rows);
  const at = list.findIndex((entry) => entry.key === open);
  // The row that is open stays open when the view behind it no longer lists it.
  const current = open === null ? undefined : all.find((entry) => entry.key === open);
  const step = (by: number): void => setOpen(list[at + by]?.key ?? open);
  const [only] = rows;
  // A paper with one record on it shows all of that at once: there is nothing to choose from.
  if (only !== undefined && rows.length === 1 && isOneRecord(paper, sheetOf(sheets, only)))
    return (
      <Card testId="rows">
        <SectionHeader>{titleOfOne}</SectionHeader>
        {about}
        <div ref={section} tabIndex={-1} className="pb-book-rows">
          <p className="pb-marker-row pb-book-only">
            <strong>{only.title}</strong>
            <RowState row={only} by={by} />
          </p>
          <RowDetails row={only} sheets={sheets} paper={paper} by={by} isChosen={false} />
        </div>
      </Card>
    );
  return (
    <Card testId="rows">
      <SectionHeader>{title}</SectionHeader>
      {about}
      <div ref={section} tabIndex={-1} className="pb-book-rows">
        <Toolbar
          end={
            rows.length > 10 ? (
              <div className="pb-field">
                <Label htmlFor="book-row-search">Find a row</Label>
                <Input
                  id="book-row-search"
                  className="pb-w-m"
                  type="search"
                  value={search}
                  autoComplete="off"
                  onChange={(_e, data) => setSearch(data.value)}
                />
              </div>
            ) : undefined
          }
        >
          <div className="pb-segmented" role="group" aria-label="Which rows">
            <button type="button" aria-pressed={view === 'all'} onClick={() => onView('all')}>
              All {count(rows.length)}
            </button>
            {counted
              // A sort with no rows says nothing, unless it is the one being looked at.
              .filter((one) => one.count > 0 || one.key === view)
              .map((one) => (
                <button
                  key={one.key}
                  type="button"
                  aria-pressed={view === one.key}
                  onClick={() => onView(one.key)}
                >
                  {one.label} {count(one.count)}
                </button>
              ))}
          </div>
        </Toolbar>
        {shown.length === 0 ? (
          <EmptyLine
            title={
              sought.trim() !== ''
                ? `No row holds "${sought.trim()}"`
                : (empty[view] ?? 'There are no rows')
            }
          />
        ) : (
          shown.map((group) => (
            <GroupRows
              // A new view starts at its first rows.
              key={`${group.key}|${view}|${sought}`}
              group={group}
              heading={groups.length > 1}
              by={by}
              open={open}
              onOpen={setOpen}
              checks={checks}
            />
          ))
        )}
      </div>
      {current === undefined ? null : (
        <SidePanel
          title={current.row.title}
          meta={
            <span className="pb-marker-row">
              <span>
                {isOneRecord(paper, sheetOf(sheets, current.row))
                  ? paperWord(current.row.kind)
                  : `${BOOK_KIND_SPECS[current.row.kind].label}, ${lowerFirst(numberWords(current.row))}`}
                {current.row.sheet === '' ? '' : ` of ${current.row.sheet}`}
              </span>
              <RowState row={current.row} by={by} />
            </span>
          }
          head={
            <>
              <Button
                appearance="subtle"
                icon={<ChevronUp20Regular />}
                aria-label="Previous row"
                title="Previous row"
                disabledFocusable={at <= 0}
                onClick={() => step(-1)}
              />
              <Button
                appearance="subtle"
                icon={<ChevronDown20Regular />}
                aria-label="Next row"
                title="Next row"
                disabledFocusable={at < 0 || at >= list.length - 1}
                onClick={() => step(1)}
              />
            </>
          }
          foot={foot?.(current.row)}
          beside={isBesidePaper}
          onClosed={() => setOpen(null)}
          onFocusLost={() => section.current?.focus()}
        >
          <RowDetails
            row={current.row}
            sheets={sheets}
            paper={paper}
            by={by}
            holding={rows.find(
              (one) =>
                one.sheet === current.row.sheet &&
                one.row === current.row.row &&
                !isFromAnswer(one),
            )}
          />
        </SidePanel>
      )}
    </Card>
  );
}
