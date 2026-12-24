import { useState } from 'react';
import type { ReactNode } from 'react';
import { Dropdown, Field as FluentField, Input, Option } from '@fluentui/react-components';
import { bookScale } from '@pb/contracts';
import type { BookChoices, BookReading, BookSheet } from '@pb/contracts';
import { BOOK_KIND_SPECS, bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, SectionHeader } from '../../components/ui.js';
import {
  accountsBeside,
  saysTheSameAgain,
  sharesAnswer,
  withoutOtherAccounts,
} from './accounts.js';
import { answersTo } from './answers.js';
import {
  byHand,
  columnFindings,
  columnName,
  count,
  factFrom,
  isPaper,
  isReadByWords,
  isUnknown,
  lowerFirst,
  paperWord,
  rowsText,
  SCALE_WORDS,
  sheetFindings,
  valueText,
} from './book.js';
import { sayFact, sayHeaderRow, sayOfEach, sayScale, takePointedBack } from './choices.js';
import { ColumnChoice } from './ColumnChoice.js';
import { FieldInput } from './FieldInput.js';
import { asTyped, readTyped } from './form-values.js';
import { say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { KindChoice } from './KindChoice.js';
import { nameOf, useKnownRecords } from './names.js';
import { PageOf } from './Paper.js';
import { usePointing } from './pointing-at-hand.js';
import { FindingLine } from './Rows.js';
import './book.css';

type Say = (next: (choices: BookChoices) => BookChoices) => void;

const isMoney = (type: BookField['type'] | undefined): boolean =>
  type === 'amount' || type === 'signed';

/** What is wrong with what was typed, and what the file is read with for as long as it is. */
const stillUsed = (problem: string, used: string | null): string =>
  used === null ? problem : `${problem} Until then ${used} is used.`;

/**
 * The row the headings are in, as the spreadsheet counts rows. A sheet that is laid out as a page
 * has none; a list that was taken for one is read as a list once a person says where they are.
 */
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
      {...(isReadByWords(false, sheet)
        ? { hint: 'None: each figure has its words beside it' }
        : {})}
      {...(refused
        ? {
            validationState: 'error' as const,
            validationMessage: stillUsed(
              'Type a row number, such as 4.',
              read === '' ? null : `row ${read}`,
            ),
          }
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

function ScaleChoice({
  sheet,
  others,
  onSay,
}: {
  sheet: BookSheet;
  others: readonly BookSheet[];
  onSay: Say;
}): ReactNode {
  return (
    <FluentField label="Amounts are">
      <Dropdown
        value={SCALE_WORDS[sheet.scale]}
        selectedOptions={[sheet.scale]}
        onOptionSelect={(_e, data) => {
          const scale = bookScale.safeParse(data.optionValue);
          if (scale.success && scale.data !== sheet.scale)
            onSay((c) =>
              sayOfEach(c, [sheet, ...others], (now, one) => sayScale(now, one, scale.data)),
            );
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
  others,
  fact,
  onSay,
}: {
  sheet: BookSheet;
  /** The other accounts of the paper it was taken for as well. */
  others: readonly BookSheet[];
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
      hint={`From ${factFrom(fact)}`}
      {...(done && 'problem' in read
        ? {
            validationState: 'error' as const,
            validationMessage: stillUsed(read.problem, valueText(field, fact.value, null)),
          }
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
          const { value } = now;
          if (value !== fact.value)
            onSay((c) =>
              sayOfEach(c, [sheet, ...others], (all, one) => sayFact(all, one, fact.field, value)),
            );
        }}
      />
    </FluentField>
  );
}

/** A figure a person gave from the page: it goes where they said, until they take it back. */
function GivenByHand({
  sheet,
  column,
  onSay,
}: {
  sheet: BookSheet;
  column: BookSheet['columns'][number];
  onSay: Say;
}): ReactNode {
  const { field } = column;
  if (field === null) return null;
  return (
    <span className="pb-meta">
      {byHand(true, column.samples[0] ?? null)}.{' '}
      <button
        type="button"
        className="pb-btn-quiet"
        aria-label={`Take back ${column.heading}`}
        onClick={() => onSay((c) => takePointedBack(c, sheet, field))}
      >
        Take back
      </button>
    </span>
  );
}

function ColumnsTable({
  sheet,
  paper,
  onSay,
}: {
  sheet: BookSheet;
  paper: boolean;
  onSay: Say;
}): ReactNode {
  const { kind } = sheet;
  const byWords = isReadByWords(paper, sheet);
  const label = `${byWords ? 'Figures' : 'Columns'} of ${sheet.name}`;
  return (
    <TableWrap label={label} file={{ none: 'a form' }}>
      <table className="pb-table pb-book-columns" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">{byWords ? 'Figure' : 'Column'}</th>
            {kind === null || !sheet.use ? null : (
              <th scope="col">{byWords ? 'Goes to' : 'Holds'}</th>
            )}
            <th scope="col">{paper ? 'On the paper' : 'In the file'}</th>
          </tr>
        </thead>
        <tbody>
          {sheet.columns.map((column) => {
            const field =
              kind === null || column.field === null ? undefined : bookField(kind, column.field);
            // Why it is left out, or that its heading only comes close to what it is read as.
            const said = columnFindings(sheet, columnName(column));
            return (
              <tr key={column.letter}>
                <td>
                  {paper ? null : <span className="pb-key">{columnName(column)}</span>}{' '}
                  {column.heading.trim() === '' ? (
                    <span className="pb-meta">No heading</span>
                  ) : (
                    column.heading
                  )}
                </td>
                {kind === null || !sheet.use ? null : (
                  <td className="pb-book-holds">
                    {column.pointed === true && column.field !== null ? (
                      <GivenByHand sheet={sheet} column={column} onSay={onSay} />
                    ) : (
                      <ColumnChoice
                        sheet={sheet}
                        kind={kind}
                        column={column}
                        paper={byWords}
                        onSay={onSay}
                      />
                    )}
                    {said.map((finding, at) => (
                      <span key={at} className="pb-cell-sub">
                        {column.field !== null && finding.severity !== 'note' ? (
                          <FindingLine finding={{ ...finding, cell: null }} />
                        ) : (
                          finding.message
                        )}
                      </span>
                    ))}
                    {field?.inFile === undefined || byWords ? null : (
                      <span className="pb-cell-sub">{field.inFile}</span>
                    )}
                  </td>
                )}
                <td className="pb-book-samples">
                  {column.samples.length === 0 ? (
                    column.pointed === true ? null : (
                      <span className="pb-meta">Empty</span>
                    )
                  ) : (
                    column.samples.map((sample, at) => <span key={at}>{sample}</span>)
                  )}
                  {column.page === undefined ? null : (
                    <span className="pb-cell-sub">
                      <PageOf page={column.page} words={column.samples[0] ?? column.heading} />
                    </span>
                  )}
                  {/* Said only where it differs from the sheet: a heading can carry its own unit. */}
                  {isMoney(field?.type) && column.scale !== sheet.scale ? (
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
function sheetLine(sheet: BookSheet, paper: boolean): string {
  if (!sheet.use || sheet.kind === null) return 'Left out';
  if (isReadByWords(paper, sheet)) {
    const rows = sheet.rowCount === 1 ? '' : `, ${rowsText(sheet.rowCount)}`;
    return `Read as a ${lowerFirst(paperWord(sheet.kind))}${rows}`;
  }
  const row = sheet.headerRow === null ? '' : `, headings in row ${count(sheet.headerRow)}`;
  return `Read as ${lowerFirst(BOOK_KIND_SPECS[sheet.kind].plural)}, ${rowsText(sheet.rowCount)}${row}`;
}

function SheetRead({
  sheet,
  sheets,
  paper,
  choices,
  onSay,
}: {
  sheet: BookSheet;
  sheets: readonly BookSheet[];
  paper: boolean;
  choices: BookChoices;
  onSay: Say;
}): ReactNode {
  // What a paper could not be told for is said where it is asked, under "To settle".
  const said = paper && isUnknown(sheet) ? [] : sheetFindings(sheet);
  const doubted = said.some((finding) => finding.severity !== 'note');
  const check = sheet.confidence !== 'sure' || doubted;
  const pointing = usePointing();
  // Folded away when there is nothing to check, or when the account before it says what there is.
  // Once open it stays, so an answer never folds it.
  const [open, setOpen] = useState(check && !saysTheSameAgain(sheets, sheet));
  // Its kind and how it writes its amounts are the paper's, whichever of its accounts they are said at.
  const others = accountsBeside(sheets, sheet);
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
        <span className="pb-meta">{sheetLine(sheet, paper)}</span>
        {check ? <Badge tone="watch">Check this</Badge> : null}
      </summary>
      {open ? (
        <div className="pb-book-sheet-body">
          {said.map((finding, at) => (
            <p key={at} className="pb-book-said">
              <FindingLine finding={finding} />
            </p>
          ))}
          {sheet.confidence === 'likely' && !doubted ? (
            <p className="pb-book-said pb-meta">
              {isReadByWords(paper, sheet)
                ? 'This is the likeliest reading of its words. See that each figure goes where it should.'
                : 'This is the likeliest reading of its headings. See that each column holds what it says.'}
            </p>
          ) : null}
          <div className="pb-form-grid">
            <KindChoice
              sheet={sheet}
              others={others}
              paper={paper}
              choices={choices}
              onSay={onSay}
            />
            {sheet.use ? (
              <>
                {paper ? null : <HeaderRowChoice sheet={sheet} onSay={onSay} />}
                {hasMoney ? <ScaleChoice sheet={sheet} others={others} onSay={onSay} /> : null}
                {facts.map((fact) => (
                  <FactChoice
                    key={fact.field}
                    sheet={sheet}
                    others={sharesAnswer(sheets, choices, sheet, fact.field)}
                    fact={fact}
                    onSay={onSay}
                  />
                ))}
              </>
            ) : null}
          </div>
          {sheet.columns.length === 0 ? null : (
            <ColumnsTable sheet={sheet} paper={paper} onSay={onSay} />
          )}
          {pointing === null || !sheet.use ? null : (
            <p className="pb-note">
              A figure it lacks can be given from the page:{' '}
              <button
                type="button"
                className="pb-btn-quiet"
                onClick={() => pointing.open({ sheet: sheet.name })}
              >
                {pointing.way}
              </button>
            </p>
          )}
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
  const paper = isPaper(reading);
  // Which accounts of a paper are read is said in the list of them.
  const sheets = withoutOtherAccounts(reading.sheets);
  if (sheets.length === 0) return null;
  return (
    <Card testId="how-read">
      <SectionHeader>How it was read</SectionHeader>
      {sheets.map((sheet) => (
        <SheetRead
          key={sheet.name}
          sheet={sheet}
          sheets={sheets}
          paper={paper}
          choices={file.choices}
          onSay={onSay}
        />
      ))}
    </Card>
  );
}
