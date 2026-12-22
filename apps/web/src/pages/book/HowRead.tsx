import { useState } from 'react';
import type { ReactNode } from 'react';
import { Dropdown, Field as FluentField, Input, Option } from '@fluentui/react-components';
import { bookScale } from '@pb/contracts';
import type { BookChoices, BookKind, BookReading, BookSheet } from '@pb/contracts';
import { BOOK_KIND_SPECS, bookField, bookFieldsOf } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { Badge, Card, SectionHeader, TableWrap } from '../../components/ui.js';
import { answersTo } from './answers.js';
import { columnFindings, count, lowerFirst, rowsText, SCALE_WORDS, sheetFindings } from './book.js';
import { sayColumn, sayFact, sayHeaderRow, sayScale } from './choices.js';
import { FieldInput } from './FieldInput.js';
import { asTyped, readTyped } from './form-values.js';
import { say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { KindChoice } from './KindChoice.js';
import { nameOf, useKnownRecords } from './names.js';
import { FindingLine } from './Rows.js';
import './book.css';

type Say = (next: (choices: BookChoices) => BookChoices) => void;

const isMoney = (type: BookField['type'] | undefined): boolean =>
  type === 'amount' || type === 'signed';

/** The row the headings are in, as the spreadsheet counts rows. */
function HeaderRowChoice({ sheet, onSay }: { sheet: BookSheet; onSay: Say }): ReactNode {
  const read = sheet.headerRow === null ? '' : String(sheet.headerRow);
  // What is typed until the person is done; after that the field follows what was read.
  const [typed, setTyped] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const done = (): void => {
    if (typed === null) return;
    const row = typed.trim();
    const good = /^[1-9]\d{0,6}$/.test(row) && Number(row) <= 1_048_576;
    setRefused(!good);
    if (!good) return;
    setTyped(null);
    if (row !== read) onSay((c) => sayHeaderRow(c, sheet, Number(row)));
  };
  return (
    <FluentField
      label="Headings are in row"
      {...(refused
        ? { validationState: 'error' as const, validationMessage: 'Type a row number, such as 4.' }
        : {})}
    >
      <Input
        inputMode="numeric"
        autoComplete="off"
        value={typed ?? read}
        onChange={(_e, data) => setTyped(data.value)}
        onBlur={done}
        onKeyDown={(event) => {
          if (event.key === 'Enter') done();
        }}
      />
    </FluentField>
  );
}

function ScaleChoice({ sheet, onSay }: { sheet: BookSheet; onSay: Say }): ReactNode {
  return (
    <FluentField label="Amounts are">
      <Dropdown
        value={SCALE_WORDS[sheet.scale]}
        selectedOptions={[sheet.scale]}
        onOptionSelect={(_e, data) => {
          const scale = bookScale.safeParse(data.optionValue);
          if (scale.success && scale.data !== sheet.scale)
            onSay((c) => sayScale(c, sheet, scale.data));
        }}
      >
        {bookScale.options.map((scale) => (
          <Option key={scale} value={scale}>
            {SCALE_WORDS[scale]}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}

/** A fact taken for every row of the sheet, with where it came from. It can be typed over. */
function FactChoice({
  sheet,
  fact,
  onSay,
}: {
  sheet: BookSheet;
  fact: BookSheet['fixed'][number];
  onSay: Say;
}): ReactNode {
  const field =
    (sheet.kind === null ? undefined : bookField(sheet.kind, fact.field)) ??
    ({ key: fact.field, label: fact.field, type: 'text' } satisfies BookField);
  const [typed, setTyped] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { records } = useKnownRecords(field.party);
  const party = field.party;
  const shown = typed ?? asTyped(field, fact.value);
  const read = readTyped(field, shown);
  return (
    <FluentField
      label={field.label}
      hint={`From ${fact.from}`}
      {...(done && 'problem' in read
        ? { validationState: 'error' as const, validationMessage: read.problem }
        : {})}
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
          const now = readTyped(field, text);
          if ('problem' in now) return;
          setTyped(null);
          if (now.value !== fact.value) onSay((c) => sayFact(c, sheet, fact.field, now.value));
        }}
      />
    </FluentField>
  );
}

/** What one column holds: its field, or that it is left out. */
function ColumnChoice({
  sheet,
  kind,
  column,
  onSay,
}: {
  sheet: BookSheet;
  kind: BookKind;
  column: BookSheet['columns'][number];
  onSay: Say;
}): ReactNode {
  const heading = column.heading.trim();
  const fields = bookFieldsOf(kind);
  const now = column.field === null ? undefined : bookField(kind, column.field);
  return (
    <Dropdown
      size="small"
      aria-label={`What column ${column.letter}${heading === '' ? '' : `, ${heading},`} holds`}
      value={now?.label ?? 'Left out'}
      selectedOptions={[column.field ?? '']}
      onOptionSelect={(_e, data) => {
        const field = data.optionValue === '' ? null : (data.optionValue ?? null);
        if (field !== column.field) onSay((c) => sayColumn(c, sheet, column.letter, field));
      }}
    >
      <Option value="" text="Left out">
        Left out
      </Option>
      {fields.map((field) => {
        const holder = sheet.columns.find((one) => one.field === field.key);
        const elsewhere = holder !== undefined && holder.letter !== column.letter;
        return (
          <Option key={field.key} value={field.key} text={field.label}>
            {elsewhere ? `${field.label} (now column ${holder.letter})` : field.label}
          </Option>
        );
      })}
    </Dropdown>
  );
}

function ColumnsTable({ sheet, onSay }: { sheet: BookSheet; onSay: Say }): ReactNode {
  const { kind } = sheet;
  const label = `Columns of ${sheet.name}`;
  return (
    <TableWrap label={label}>
      <table className="pb-table pb-book-columns" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Column</th>
            {kind === null || !sheet.use ? null : <th scope="col">Holds</th>}
            <th scope="col">In the file</th>
          </tr>
        </thead>
        <tbody>
          {sheet.columns.map((column) => {
            const type =
              kind === null || column.field === null
                ? undefined
                : bookField(kind, column.field)?.type;
            // Why it is left out, or that its heading only comes close to what it is read as.
            const said = columnFindings(sheet, column.letter);
            return (
              <tr key={column.letter}>
                <td>
                  <span className="pb-key">{column.letter}</span>{' '}
                  {column.heading.trim() === '' ? (
                    <span className="pb-meta">No heading</span>
                  ) : (
                    column.heading
                  )}
                </td>
                {kind === null || !sheet.use ? null : (
                  <td className="pb-book-holds">
                    <ColumnChoice sheet={sheet} kind={kind} column={column} onSay={onSay} />
                    {said.map((finding, at) => (
                      <span key={at} className="pb-cell-sub">
                        {column.field !== null && finding.severity !== 'note' ? (
                          <FindingLine finding={{ ...finding, cell: null }} />
                        ) : (
                          finding.message
                        )}
                      </span>
                    ))}
                  </td>
                )}
                <td className="pb-book-samples">
                  {column.samples.length === 0 ? (
                    <span className="pb-meta">Empty</span>
                  ) : (
                    column.samples.map((sample, at) => <span key={at}>{sample}</span>)
                  )}
                  {/* Said only where it differs from the sheet: a heading can carry its own unit. */}
                  {isMoney(type) && column.scale !== sheet.scale ? (
                    <span className="pb-meta">{SCALE_WORDS[column.scale]}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** What a sheet was read as, in the line that folds it: "Read as holdings, 42 rows, headings in row 4". */
function sheetLine(sheet: BookSheet): string {
  if (!sheet.use || sheet.kind === null) return 'Left out';
  const row = sheet.headerRow === null ? '' : `, headings in row ${count(sheet.headerRow)}`;
  return `Read as ${lowerFirst(BOOK_KIND_SPECS[sheet.kind].plural)}, ${rowsText(sheet.rowCount)}${row}`;
}

function SheetRead({
  sheet,
  choices,
  onSay,
}: {
  sheet: BookSheet;
  choices: BookChoices;
  onSay: Say;
}): ReactNode {
  const said = sheetFindings(sheet);
  const pointed = said.some((finding) => finding.severity !== 'note');
  const check = sheet.confidence !== 'sure' || pointed;
  // Folded away when there is nothing to check. Once open it stays, so an answer never folds it.
  const [open, setOpen] = useState(check);
  // How the sheet is written is asked, and answered, under "To settle".
  const facts = sheet.fixed.filter((fact) => answersTo(fact.field) === undefined);
  const hasMoney =
    sheet.kind !== null &&
    sheet.columns.some((column) => {
      const field =
        column.field === null ? undefined : bookField(sheet.kind ?? 'holding', column.field);
      return isMoney(field?.type);
    });
  return (
    <details
      className="pb-details pb-book-sheet"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="pb-book-sheet-name">{sheet.name}</span>
        <span className="pb-meta">{sheetLine(sheet)}</span>
        {check ? <Badge tone="watch">Check this</Badge> : null}
      </summary>
      {open ? (
        <div className="pb-book-sheet-body">
          {said.map((finding, at) => (
            <p key={at} className="pb-book-said">
              <FindingLine finding={finding} />
            </p>
          ))}
          {sheet.confidence === 'likely' && !pointed ? (
            <p className="pb-book-said pb-meta">
              This is the likeliest reading of its headings. See that each column holds what it
              says.
            </p>
          ) : null}
          <div className="pb-form-grid">
            <KindChoice sheet={sheet} choices={choices} onSay={onSay} />
            {sheet.use ? (
              <>
                <HeaderRowChoice sheet={sheet} onSay={onSay} />
                {hasMoney ? <ScaleChoice sheet={sheet} onSay={onSay} /> : null}
                {facts.map((fact) => (
                  <FactChoice key={fact.field} sheet={sheet} fact={fact} onSay={onSay} />
                ))}
              </>
            ) : null}
          </div>
          {sheet.columns.length === 0 ? null : <ColumnsTable sheet={sheet} onSay={onSay} />}
        </div>
      ) : null}
    </details>
  );
}

/** How each sheet was read. Every part of it can be changed, and the file is read again. */
export function HowReadSection({
  file,
  reading,
}: {
  file: HeldFile;
  reading: BookReading;
}): ReactNode {
  const onSay: Say = (next) => say(file.key, next);
  return (
    <Card testId="how-read">
      <SectionHeader>How it was read</SectionHeader>
      {reading.sheets.map((sheet) => (
        <SheetRead key={sheet.name} sheet={sheet} choices={file.choices} onSay={onSay} />
      ))}
    </Card>
  );
}
