import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { BookChoices, BookSheet } from '@pb/contracts';
import { D } from '@pb/calc';
import { Badge, Card, EmptyLine, SectionHeader, Subhead } from '../../components/ui.js';
import {
  amountText,
  columnFinding,
  count,
  isSheetLeftOut,
  sentence,
  sheetCurrency,
  sheetFindings,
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
function LongList({ label, lines }: { label: string; lines: readonly ReactNode[] }): ReactNode {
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

/** A stated total beside what its rows add up to, and by how much the two differ. */
function TotalLine({
  where,
  currency,
  total,
}: {
  where: string;
  currency: string | null;
  total: BookSheet['totals'][number];
}): ReactNode {
  const [stated, added] = [total.stated, total.added].map((value) => amountText(value, currency));
  const apart = amountText(D(total.stated).minus(total.added).abs().toFixed(), currency);
  return (
    <li className="pb-book-left">
      <span className="pb-book-left-where">{where}</span>
      <span>
        {total.label}: the file says {stated}, the rows read from it add up to {added}.
      </span>
      {total.agrees ? (
        <Badge tone="good">They agree</Badge>
      ) : (
        <Badge tone="watch">{apart} apart</Badge>
      )}
    </li>
  );
}

/**
 * Everything of a file that is not read, with the reason: whole sheets, columns, rows. Then each
 * total the file states, against the rows it covers. A person who compares the page with the file
 * finds nothing missing that is not said here (decision 0041, D7).
 */
export function LeftOutSection({
  sheets,
  choices,
  onSay,
}: {
  sheets: readonly BookSheet[];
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
          : sheet.findings.length === 0
            ? 'It was left out.'
            : sheetFindings(sheet)
                .map((finding) => finding.message)
                .join(' '),
      })),
    ...read.flatMap((sheet) =>
      sheet.columns
        .filter((column) => column.field === null && column.samples.length > 0)
        .map((column) => ({
          key: `column|${sheet.name}|${column.letter}`,
          where: at(sheet, `column ${column.letter}`),
          why: columnFinding(sheet, column.letter)?.message ?? 'It matches no field.',
          what: [column.heading.trim(), ...column.samples].filter((text) => text !== '').join(', '),
        })),
    ),
    ...read.flatMap((sheet) =>
      sheet.skipped.map((skipped) => ({
        key: `row|${sheet.name}|${skipped.row}`,
        where: at(sheet, `row ${count(skipped.row)}`),
        why: sentence(skipped.reason),
        what: skipped.text,
        action:
          onSay !== undefined && isRowLeftOut(choices, sheet.name, skipped.row) ? (
            <Button
              size="small"
              appearance="outline"
              aria-label={`Read row ${skipped.row} again`}
              onClick={() => onSay((c) => sayRowLeftOut(c, sheet, skipped.row, false))}
            >
              Read it again
            </Button>
          ) : undefined,
      })),
    ),
  ];
  const totals = read.flatMap((sheet) =>
    sheet.totals.map((total) => (
      <TotalLine
        key={`${sheet.name}|${total.row}|${total.field}`}
        where={at(sheet, `row ${count(total.row)}`)}
        currency={sheetCurrency(sheet)}
        total={total}
      />
    )),
  );
  return (
    <Card testId="left-out" id="left-out">
      <SectionHeader>Left out</SectionHeader>
      {left.length === 0 ? (
        <EmptyLine title="Nothing: everything in the file was read" />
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
