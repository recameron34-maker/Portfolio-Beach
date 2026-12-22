import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Input, Label } from '@fluentui/react-components';
import { ChevronDown20Regular, ChevronUp20Regular } from '@fluentui/react-icons';
import type { BookFinding, BookKind, BookLink, BookRow, BookSheet } from '@pb/contracts';
import { BOOK_KIND_SPECS, bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { Badge, Card, EmptyLine, SectionHeader, TableWrap, Toolbar } from '../../components/ui.js';
import { groupThousands, MISSING, plural } from '../../lib/format.js';
import { useNarrowScreen } from '../../lib/media.js';
import {
  cellOf,
  changeText,
  currencyOf,
  EFFECT_TONES,
  EFFECT_WORDS,
  findingsInOrder,
  findingTone,
  fixedFrom,
  isAskedAbove,
  isNearInFile,
  lowerFirst,
  matchesText,
  partyWord,
  sheetOf,
  STANDING_TONES,
  STANDING_WORDS,
  standingOf,
  TOLD_BY,
  valueText,
} from './book.js';
import { saidOnce, waitsFor } from './row-views.js';
import type { RowView, SaidOnce } from './row-views.js';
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

const isFigure = (field: Pick<BookField, 'type'>): boolean =>
  ['amount', 'signed', 'percent', 'multiple', 'count'].includes(field.type);

/** The columns of a sheet: what its kind is told by, each only when some row of it has something there. */
function columnsFor(kind: BookKind, rows: readonly BookRow[]): BookField[] {
  return TOLD_BY[kind].flatMap((key) => {
    const field = bookField(kind, key);
    const used = rows.some(
      (row) =>
        typeof row.values[key] === 'string' ||
        row.findings.some((finding) => finding.field === key && finding.severity === 'error'),
    );
    return field === undefined || !used ? [] : [field];
  });
}

/** One thing said about a row, with the cell it is about. */
export function FindingLine({ finding }: { finding: BookFinding }): ReactNode {
  return (
    <span className="pb-book-finding" data-tone={findingTone(finding.severity)}>
      {finding.cell === null ? null : <span className="pb-key">{finding.cell}</span>}
      {finding.message}
    </span>
  );
}

/** A changed value: what it is now and what it was, said in words and not by position alone. */
function Change({ before, after }: { before: string; after: string }): ReactNode {
  return (
    <>
      {after} <span className="pb-book-was">was {before === MISSING ? 'not given' : before}</span>
    </>
  );
}

/** One figure or date of a row in the list. */
function FactCell({ row, field }: { row: BookRow; field: BookField }): ReactNode {
  const change = row.changes.find((one) => one.field === field.key);
  const text = valueText(field, row.values[field.key], currencyOf(row));
  if (change === undefined) return text;
  const { before, after } = changeText(change, row);
  return <Change before={before} after={after} />;
}

/** What a sheet needs and does not say. */
type Needs = BookSheet['needs'];
const NO_NEEDS: Needs = [];

/** What a sheet's rows are read with: what it needs, and what is said once over all of them. */
interface Said {
  needs: Needs;
  once: readonly SaidOnce[];
}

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
      !(finding.severity === 'error' && isAskedAbove(finding, needs)) &&
      !(row.status === 'new' && isNearInFile(finding)),
  );
  const wait = waitsFor(row, needs);
  const waits = once.some((one) => one.about === wait) ? null : wait;
  if (changes.length + findings.length === 0 && waits === null) return null;
  return (
    <span className="pb-book-under">
      {changes.map((change) => (
        <span key={`${change.field}|${change.label}`}>
          {change.label}: <Change {...changeText(change, row)} />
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
  by: By;
  selected: boolean;
  onOpen: (key: string) => void;
}

/** A row's name, which opens everything it holds. */
function RowName({ entry, onOpen }: Pick<LineProps, 'entry' | 'onOpen'>): ReactNode {
  return (
    <button
      type="button"
      className="pb-book-row-name"
      aria-haspopup="dialog"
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
  by,
  selected,
  onOpen,
}: LineProps): ReactNode {
  const { row } = entry;
  return (
    <tr className={selected ? 'is-selected' : undefined}>
      <td className="num pb-book-row-number">{row.row}</td>
      <td className="pb-book-row-what">
        <RowName entry={entry} onOpen={onOpen} />
        <UnderName row={row} columns={columns} said={said} />
      </td>
      {columns.map((field) => (
        <td key={field.key} className={isFigure(field) ? 'num' : 'pb-nowrap'}>
          <FactCell row={row} field={field} />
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
  by,
  onOpen,
}: LineProps): ReactNode {
  const { row } = entry;
  const told = columns.filter((field) => typeof row.values[field.key] === 'string');
  return (
    <li className="pb-book-row-card">
      <span className="pb-book-row-card-head">
        <span className="pb-meta">Row {row.row}</span>
        <RowState row={row} by={by} />
      </span>
      <RowName entry={entry} onOpen={onOpen} />
      {told.length === 0 ? null : (
        <dl className="pb-book-row-facts">
          {told.map((field) => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd>
                <FactCell row={row} field={field} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <UnderName row={row} columns={columns} said={said} />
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
  kind: BookKind;
  columns: BookField[];
  said: Said;
  rows: NamedRow[];
}

function GroupRows({
  group,
  heading,
  by,
  open,
  onOpen,
}: {
  group: Group;
  /** The sheet's name over its rows, when the file has rows on more than one. */
  heading: boolean;
  by: By;
  open: string | null;
  onOpen: (key: string) => void;
}): ReactNode {
  const narrow = useNarrowScreen();
  const { rows, columns, said } = group;
  const { shown, grow, end } = useGrowing(rows.length, narrow ? CARD_STEPS : TABLE_STEPS);
  const visible = rows.slice(0, shown);
  const label = `${group.sheet}: ${lowerFirst(BOOK_KIND_SPECS[group.kind].plural)}`;
  const line = (entry: NamedRow): LineProps => ({
    entry,
    columns,
    said,
    by,
    selected: entry.key === open,
    onOpen,
  });
  return (
    <div className="pb-book-group">
      {heading ? (
        <h3 className="pb-subhead">
          {group.sheet} <span className="pb-meta">{plural(rows.length, 'row')}</span>
        </h3>
      ) : null}
      {said.once.map((one) => (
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
        <TableWrap label={label} tall>
          <table className="pb-table" aria-label={label}>
            <thead>
              <tr>
                <th scope="col" className="num">
                  Row
                </th>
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
      {shown < rows.length ? (
        <p className="pb-note pb-actions">
          <span>
            {groupThousands(String(shown))} of {groupThousands(String(rows.length))} rows are shown.
          </span>
          <button type="button" className="pb-btn-quiet" onClick={grow}>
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

/** Everything a row holds: what is wrong first, then each value with its cell and what it names. */
function RowDetails({
  row,
  sheet,
  taken,
}: {
  row: BookRow;
  sheet: BookSheet | undefined;
  taken: boolean;
}): ReactNode {
  const currency = currencyOf(row);
  const findings = findingsInOrder(row);
  // A name the row links that is no value of its own (an investment found by its number).
  const otherLinks = row.links.filter(
    (link) =>
      !BOOK_KIND_SPECS[row.kind].fields.some(
        (field) => field.party === link.party && row.values[field.key] === link.name,
      ),
  );
  return (
    <>
      {findings.length === 0 ? null : (
        <ul className="pb-item-list pb-book-panel-findings" aria-label="What to look at">
          {findings.map((finding, at) => (
            <li key={at}>
              <FindingLine finding={finding} />
            </li>
          ))}
        </ul>
      )}
      <TableWrap label="Every value of the row">
        <table className="pb-table pb-book-values" aria-label="Every value of the row">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Value</th>
              <th scope="col">Cell</th>
            </tr>
          </thead>
          <tbody>
            {BOOK_KIND_SPECS[row.kind].fields.flatMap((field) => {
              const value = row.values[field.key];
              if (value === undefined) return [];
              const change = row.changes.find((one) => one.field === field.key);
              const link = row.links.find((one) => one.party === field.party && one.name === value);
              const cell = cellOf(sheet, row, field.key);
              return (
                <tr key={field.key}>
                  <th scope="row">{field.label}</th>
                  <td>
                    {change === undefined ? (
                      valueText(field, value, currency)
                    ) : (
                      <Change {...changeText(change, row)} />
                    )}
                    {link === undefined ? null : (
                      <span className="pb-cell-sub">{linkWords(link, taken)}</span>
                    )}
                  </td>
                  <td className="pb-book-values-cell">
                    {cell ?? fixedFrom(sheet, field.key) ?? (taken ? MISSING : 'Worked out')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      {otherLinks.length === 0 ? null : (
        <ul className="pb-item-list" aria-label="Other records it is about">
          {otherLinks.map((link) => (
            <li key={`${link.party}|${link.name}`}>
              {link.name} <span className="pb-meta">{linkWords(link, taken)}</span>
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
  rows,
  sheets,
  by,
  views,
  view,
  onView,
  empty,
  foot,
}: {
  title: string;
  rows: readonly BookRow[];
  sheets: readonly BookSheet[];
  by: By;
  views: readonly RowView[];
  /** The view that is on, or 'all'. */
  view: string;
  onView: (view: string) => void;
  /** What a view with nothing in it says, by its key. */
  empty: Readonly<Record<string, string>>;
  /** The commands for one row, at the foot of its panel. They close it with usePanelClose. */
  foot?: ((row: BookRow) => ReactNode) | undefined;
}): ReactNode {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const sought = useDeferredValue(search);
  const section = useRef<HTMLDivElement>(null);
  const all = useMemo(() => named(rows), [rows]);
  const groups = useMemo(() => {
    const bySheet = new Map<string, NamedRow[]>();
    for (const entry of all) {
      const key = `${entry.row.sheet}|${entry.row.kind}`;
      const list = bySheet.get(key);
      if (list === undefined) bySheet.set(key, [entry]);
      else list.push(entry);
    }
    return [...bySheet].flatMap(([key, entries]): Group[] => {
      const first = entries[0];
      if (first === undefined) return [];
      const { sheet, kind } = first.row;
      const own = entries.map((entry) => entry.row);
      const needs = by === 'effect' ? (sheetOf(sheets, first.row)?.needs ?? NO_NEEDS) : NO_NEEDS;
      const said = { needs, once: saidOnce(own, needs) };
      return [{ key, sheet, kind, columns: columnsFor(kind, own), said, rows: entries }];
    });
  }, [all, by, sheets]);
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
  return (
    <Card testId="rows">
      <SectionHeader>{title}</SectionHeader>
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
              All {rows.length}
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
                  {one.label} {one.count}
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
                {BOOK_KIND_SPECS[current.row.kind].label}, row {current.row.row}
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
          onClosed={() => setOpen(null)}
          onFocusLost={() => section.current?.focus()}
        >
          <RowDetails
            row={current.row}
            sheet={sheetOf(sheets, current.row)}
            taken={by === 'standing'}
          />
        </SidePanel>
      )}
    </Card>
  );
}
