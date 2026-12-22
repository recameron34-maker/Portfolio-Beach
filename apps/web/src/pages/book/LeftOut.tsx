import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { BookChoices, BookRow, BookSheet } from '@pb/contracts';
import { D } from '@pb/calc';
import { bookField } from '@pb/validation';
import { Badge, Card, EmptyLine, SectionHeader, Subhead } from '../../components/ui.js';
import {
  amountText,
  columnFindings,
  count,
  isApart,
  isSheetLeftOut,
  isUnknown,
  isUnplaced,
  lowerFirst,
  rowsNamed,
  sentence,
  sheetCurrency,
  sheetFindings,
  totalFinding,
} from './book.js';
import { isRowLeftOut, sayRowLeftOut } from './choices.js';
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
  return (
    <>
      <ul className="pb-item-list" aria-label={label}>
        {shown}
      </ul>
      {shown.length < lines.length ? (
        <p className="pb-note">
          <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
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
        {totalOf(sheet, total)}: the file says {stated}, the rows read from it add up to {added}.
      </span>
      {total.agrees ? (
        <Badge tone="good">They agree</Badge>
      ) : isApart(sheet, total) ? (
        <Badge tone="watch">{apart} apart</Badge>
      ) : (
        <Badge tone="neutral">
          {mixed ? 'Its rows are in more than one currency' : `${apart} apart, by rounding`}
        </Badge>
      )}
    </li>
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

/** What a paper says besides: figures the book has no field for, and lines left for a person. */
function leftOnPaper(sheet: BookSheet, rows: readonly BookRow[], named: boolean): Left[] {
  const own = rows.filter((row) => row.sheet === sheet.name).flatMap((row) => row.findings);
  const where = (what: string): string => (named ? sheet.name : what);
  return [
    ...[...sheet.findings, ...own]
      .filter(isUnplaced)
      .map(({ message }) => ({ where: where('Other figures'), why: message })),
    ...sheet.findings
      .filter(({ code }) => code === 'paper_note')
      .map(({ message }) => ({ where: where('On the paper'), why: message })),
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
  /** The file is a PDF: what is left of it is said by its reader and not column by column. */
  paper: boolean;
  choices: BookChoices;
  /** Set where what was left out can still be read. */
  onSay?: ((next: (choices: BookChoices) => BookChoices) => void) | undefined;
}): ReactNode {
  const named = sheets.length > 1;
  const at = (sheet: BookSheet, place: string): string =>
    named ? `${sheet.name}, ${place}` : place.charAt(0).toUpperCase() + place.slice(1);
  const read = sheets.filter((sheet) => sheet.use);
  const left: Left[] = [
    ...sheets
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
    ...(paper ? read : []).flatMap((sheet) => leftOnPaper(sheet, rows, named)),
    ...(paper ? [] : read).flatMap((sheet) =>
      sheet.columns
        .filter((column) => column.field === null && column.samples.length > 0)
        .map((column) => ({
          key: `column|${sheet.name}|${column.letter}`,
          where: at(sheet, `column ${column.letter}`),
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
  const totals = read.flatMap((sheet) =>
    sheet.totals.map((total) => (
      <TotalLine
        key={`${sheet.name}|${total.row}|${total.field}`}
        where={at(sheet, `row ${count(total.row)}`)}
        sheet={sheet}
        total={total}
      />
    )),
  );
  return (
    <Card testId="left-out" id="left-out">
      <SectionHeader>Left out</SectionHeader>
      {left.length === 0 ? (
        <EmptyLine
          title={
            paper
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
        <>
          <Subhead>Totals in the file</Subhead>
          <LongList label="Totals in the file" lines={totals} />
        </>
      )}
    </Card>
  );
}
