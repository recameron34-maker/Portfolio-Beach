import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { BookChoices, BookRow, BookSheet } from '@pb/contracts';
import { D } from '@pb/calc';
import { bookField } from '@pb/validation';
import { Badge, Card, EmptyLine, Notice, SectionHeader, Subhead } from '../../components/ui.js';
import { withoutOtherAccounts } from './accounts.js';
import {
  amountText,
  columnFindings,
  columnPlace,
  count,
  isApart,
  isReadByWords,
  isSheetLeftOut,
  isUnknown,
  isUnplaced,
  lowerFirst,
  rowsNamed,
  sentence,
  sheetCurrency,
  sheetFindings,
  totalFinding,
  totalsApart,
} from './book.js';
import { isRowLeftOut, sayRowLeftOut } from './choices.js';
import { useGoOn } from './go-on.js';
import { goTo } from './row-views.js';
import './book.css';

/** One thing of a file that was not read: where it stands, why, and what is there. */
interface Left {
  key: string;
  where: string;
  why: string;
  what?: string;
  action?: ReactNode;
}

const FIRST_LINES = 10;

/** A list that shows its first lines, and the rest when asked. */
export function LongList({
  label,
  lines,
}: {
  label: string;
  lines: readonly ReactNode[];
}): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, FIRST_LINES);
  const list = useRef<HTMLUListElement>(null);
  const goOn = useGoOn(shown.length, (at) => list.current?.children[at]);
  return (
    <>
      <ul ref={list} className="pb-item-list" aria-label={label}>
        {shown}
      </ul>
      {shown.length < lines.length ? (
        <p className="pb-note">
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => {
              goOn();
              setAll(true);
            }}
          >
            Show {count(lines.length - shown.length)} more
          </button>
        </p>
      ) : null}
    </>
  );
}

/** What a total is of: the words of its own row and the column it stands in. */
function totalOf(sheet: BookSheet, { label, field }: BookSheet['totals'][number]): string {
  const column = (sheet.kind === null ? undefined : bookField(sheet.kind, field)?.label) ?? field;
  const words = label.trim();
  return words === '' || words === column ? column : `${words}, ${lowerFirst(column)}`;
}

/** A total of a paper has a page. The lines of a page have no numbers a person could count by. */
const whereItStands = ({ row, page }: BookSheet['totals'][number]): string =>
  page === undefined ? `row ${count(row)}` : `page ${count(page)}`;

/** A stated total beside what its rows add up to, and by how much the two differ. */
function TotalLine({
  where,
  sheet,
  total,
}: {
  where: string;
  sheet: BookSheet;
  total: BookSheet['totals'][number];
}): ReactNode {
  const currency = sheetCurrency(sheet);
  const [stated, added] = [total.stated, total.added].map((value) => amountText(value, currency));
  const apart = amountText(D(total.stated).minus(total.added).abs().toFixed(), currency);
  const mixed = totalFinding(sheet, total)?.code === 'total_mixed';
  return (
    <li className="pb-book-left">
      <span className="pb-book-left-where">{where}</span>
      <span>
        {totalOf(sheet, total)}: the {total.page === undefined ? 'file' : 'paper'} says {stated}
        {mixed
          ? '. Its rows are in more than one currency, so there is no one sum to hold it against.'
          : `, the rows read from it add up to ${added}.`}
      </span>
      {total.agrees ? (
        <Badge tone="good">They agree</Badge>
      ) : isApart(sheet, total) ? (
        <Badge tone="watch">{apart} apart</Badge>
      ) : (
        <Badge tone="neutral">
          {mixed ? 'Not compared' : `${apart} apart, which rounding can explain`}
        </Badge>
      )}
    </li>
  );
}

const TOTALS_ID = 'file-totals';

/** A total that does not match its rows is worth a look before anything is added. */
export function TotalsNotice({ sheets }: { sheets: readonly BookSheet[] }): ReactNode {
  const apart = totalsApart(sheets);
  if (apart === 0) return null;
  return (
    <Notice tone="watch" testId="totals-apart">
      {apart === 1
        ? 'A total in the file is not what its rows add up to.'
        : `${count(apart)} totals in the file are not what their rows add up to.`}{' '}
      <button
        type="button"
        className="pb-btn-quiet pb-notice-action"
        onClick={() => goTo(document.getElementById(TOTALS_ID))}
      >
        See {apart === 1 ? 'it' : 'them'} under Left out
      </button>
    </Notice>
  );
}

type Skipped = BookSheet['skipped'][number];

/** Rows with nothing in them are named together; every other row has its own words to be known by. */
function skippedTogether(
  skipped: readonly Skipped[],
  isAlone: (row: Skipped) => boolean,
): Skipped[][] {
  const together = new Map<string, Skipped[]>();
  const lines: Skipped[][] = [];
  for (const row of skipped) {
    const empty = row.text.trim() === '' && !isAlone(row);
    const known = empty ? together.get(row.reason) : undefined;
    if (known !== undefined) {
      known.push(row);
      continue;
    }
    const line = [row];
    lines.push(line);
    if (empty) together.set(row.reason, line);
  }
  return lines;
}

/** The accounts of a paper that are not read: they are counted here, and named in the list of them. */
function accountsLeft(
  sheets: readonly BookSheet[],
  { named, paper }: { named: boolean; paper: boolean },
): Left[] {
  const whole = paper ? 'paper' : 'sheet';
  const papers = new Map<string, number>();
  for (const { use, account } of sheets)
    if (!use && account !== undefined) papers.set(account.of, (papers.get(account.of) ?? 0) + 1);
  return [...papers].map(([paper, n]) => ({
    key: `accounts|${paper}`,
    where: named && papers.size > 1 ? paper : 'Other accounts',
    why: `${n === 1 ? `1 account of the ${whole} is` : `${count(n)} accounts of the ${whole} are`} not read. The list above names ${n === 1 ? 'it' : 'them'}.`,
  }));
}

/** What a paper says besides: figures the book has no field for, and lines left for a person. */
function leftOnPaper(
  sheet: BookSheet,
  rows: readonly BookRow[],
  { named, paper }: { named: boolean; paper: boolean },
): Left[] {
  const own = rows.filter((row) => row.sheet === sheet.name).flatMap((row) => row.findings);
  const where = (what: string): string => (named ? sheet.name : what);
  return [
    ...[...sheet.findings, ...own]
      .filter(isUnplaced)
      .map(({ message }) => ({ where: where('Other figures'), why: message })),
    ...sheet.findings
      .filter(({ code }) => code === 'paper_note')
      .map(({ message }) => ({
        where: where(paper ? 'On the paper' : 'On the sheet'),
        why: message,
      })),
  ].map((left, at) => ({ key: `paper|${sheet.name}|${at}`, ...left }));
}

/**
 * Everything of a file that is not read, with the reason: whole sheets, columns, rows. Then each
 * total the file states, against the rows it covers. A person who compares the page with the file
 * finds nothing missing that is not said here (decision 0041, D7).
 */
export function LeftOutSection({
  sheets,
  rows,
  paper,
  choices,
  onSay,
}: {
  sheets: readonly BookSheet[];
  rows: readonly BookRow[];
  /** The file is a PDF. What is left of a paper is said by its reader and not column by column. */
  paper: boolean;
  choices: BookChoices;
  /** Set where what was left out can still be read. */
  onSay?: ((next: (choices: BookChoices) => BookChoices) => void) | undefined;
}): ReactNode {
  const named = sheets.length > 1;
  const at = (sheet: BookSheet, place: string): string =>
    named ? `${sheet.name}, ${place}` : place.charAt(0).toUpperCase() + place.slice(1);
  const read = sheets.filter((sheet) => sheet.use);
  const byWords = read.filter((sheet) => isReadByWords(paper, sheet));
  const inColumns = read.filter((sheet) => !isReadByWords(paper, sheet));
  const left: Left[] = [
    ...withoutOtherAccounts(sheets)
      .filter((sheet) => !sheet.use)
      .map((sheet) => ({
        key: `sheet|${sheet.name}`,
        where: sheet.name,
        why: isSheetLeftOut(choices, sheet.name)
          ? 'You left it out.'
          : paper && isUnknown(sheet)
            ? 'It waits until you say what it is.'
            : sheet.findings.length === 0
              ? 'It was left out.'
              : sheetFindings(sheet)
                  .map((finding) => finding.message)
                  .join(' '),
      })),
    ...accountsLeft(sheets, { named, paper }),
    ...byWords.flatMap((sheet) => leftOnPaper(sheet, rows, { named, paper })),
    ...inColumns.flatMap((sheet) =>
      sheet.columns
        .filter((column) => column.field === null && column.samples.length > 0)
        .map((column) => ({
          key: `column|${sheet.name}|${column.letter}`,
          where: at(sheet, columnPlace(column.letter)),
          why:
            columnFindings(sheet, column.letter)
              .map((finding) => finding.message)
              .join(' ') || 'It matches no field.',
          what: [column.heading.trim(), ...column.samples].filter((text) => text !== '').join(', '),
        })),
    ),
    ...read.flatMap((sheet) =>
      // A row the person left out can be read again, so it has a line of its own.
      skippedTogether(sheet.skipped, ({ row }) => isRowLeftOut(choices, sheet.name, row)).flatMap(
        (rows): Left[] => {
          const [first] = rows;
          if (first === undefined) return [];
          const left = {
            key: `row|${sheet.name}|${first.row}`,
            where: at(sheet, rowsNamed(rows.map((one) => one.row))),
            why: sentence(first.reason),
            what: first.text,
          };
          return onSay === undefined || !isRowLeftOut(choices, sheet.name, first.row)
            ? [left]
            : [
                {
                  ...left,
                  action: (
                    <Button
                      size="small"
                      appearance="outline"
                      aria-label={`Read row ${first.row} again`}
                      onClick={() => onSay((c) => sayRowLeftOut(c, sheet, first.row, false))}
                    >
                      Read it again
                    </Button>
                  ),
                },
              ];
        },
      ),
    ),
  ];
  const stated = read.flatMap((sheet) => sheet.totals.map((total) => ({ sheet, total })));
  const isOff = ({ sheet, total }: (typeof stated)[number]): boolean => isApart(sheet, total);
  // The ones to look at come first: a long list shows its first lines only.
  const totals = [...stated.filter(isOff), ...stated.filter((one) => !isOff(one))].map(
    ({ sheet, total }) => (
      <TotalLine
        key={`${sheet.name}|${total.row}|${total.field}`}
        where={at(sheet, whereItStands(total))}
        sheet={sheet}
        total={total}
      />
    ),
  );
  return (
    <Card testId="left-out">
      <SectionHeader>Left out</SectionHeader>
      {left.length === 0 ? (
        <EmptyLine
          title={
            byWords.length > 0
              ? 'Nothing: every figure found on it has its place'
              : 'Nothing: everything in the file was read'
          }
        />
      ) : (
        <LongList
          label="Left out"
          lines={left.map((one) => (
            <li key={one.key} className="pb-book-left">
              <span className="pb-book-left-where">{one.where}</span>
              <span>
                {one.why}
                {one.what === undefined || one.what === '' ? null : (
                  <span className="pb-meta pb-book-left-what">{one.what}</span>
                )}
              </span>
              {one.action}
            </li>
          ))}
        />
      )}
      {totals.length === 0 ? null : (
        <div id={TOTALS_ID} tabIndex={-1} className="pb-book-part">
          <Subhead>Totals in the file</Subhead>
          <LongList label="Totals in the file" lines={totals} />
        </div>
      )}
    </Card>
  );
}
