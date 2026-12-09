import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import type { ReportFile } from '@pb/contracts';
import { columnLetters, readWorkbook, WorkbookError } from '@pb/xlsx';
import type { Workbook, WorkbookSheet } from '@pb/xlsx';
import { describeActionError } from '../../../app/mutations.js';
import { EmptyLine, Notice, TableWrap } from '../../../components/ui.js';
import { browserInflateRaw } from '../../../lib/inflate.js';

/*
 * Look inside (decision 0031, D13): the sheets of a kept file, read back from its bytes with the
 * workbook reader and shown as they are stored. Nothing here reads the content of the file's
 * owner (a package or a weekly issue), so what the panel shows is the file, whether or not the
 * browser would let it be downloaded. A
 * figure shows as the decimal string the file holds: the reader gives every cell as text, and
 * the number format a spreadsheet program would apply is not applied here.
 */

/** Words a reader meets in the panel. */
export const READ_BACK_NOTE =
  "Read back from the file. Figures show as the file stores them; a spreadsheet program applies each cell's number format.";
export const UNREADABLE_FILE = 'This file could not be read back, so its sheets cannot be shown.';

/**
 * The file's sheets, read from the bytes the file route answers. A kept file never changes, and
 * its hash is in the key, so one read serves the page for as long as it is open.
 */
function fileInsideQuery(
  ownerId: string,
  file: Pick<ReportFile, 'code' | 'sha256'>,
  read: () => Promise<Uint8Array>,
) {
  return queryOptions({
    queryKey: ['report-file', ownerId, file.code, file.sha256],
    queryFn: async (): Promise<Workbook> =>
      readWorkbook(await read(), { inflateRaw: browserInflateRaw }),
    staleTime: Infinity,
    retry: false,
  });
}

/** Why the panel has no sheet to show: the file would not read, or it could not be fetched. */
function insideProblemWords(error: unknown): string {
  if (error instanceof WorkbookError) return `${UNREADABLE_FILE} Reason: ${error.message}`;
  return `The file could not be fetched. ${describeActionError(error)}`;
}

/** A cell that holds a plain number sits right, as figures do in every table. */
const NUMBER = /^-?\d+(\.\d+)?$/;

/** One sheet as a table: the letters of its columns, the numbers of its rows, every cell as text. */
function SheetTable({ sheet }: { sheet: WorkbookSheet }): ReactNode {
  const width = Math.max(0, ...sheet.rows.map((row) => row.length));
  if (width === 0) return <EmptyLine title="This sheet holds no cell" />;
  const columns = Array.from({ length: width }, (_, c) => c);
  return (
    <TableWrap label={sheet.name}>
      <table className="pb-table pb-pkg-grid" aria-label={sheet.name}>
        <thead>
          <tr>
            <th scope="col">
              <span className="pb-visually-hidden">Row</span>
            </th>
            {columns.map((c) => (
              <th scope="col" key={c}>
                {columnLetters(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row, r) => (
            // A sheet's rows never move: the row's place is its number.
            <tr key={r}>
              <th scope="row">{r + 1}</th>
              {columns.map((c) => {
                const text = row[c] ?? '';
                return (
                  <td key={c} className={NUMBER.test(text) ? 'num' : undefined}>
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** A tab per sheet, in the file's order, and the sheet the reader chose under them. */
function Sheets({ workbook, fileName }: { workbook: Workbook; fileName: string }): ReactNode {
  const [chosen, setChosen] = useState(0);
  const base = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const { sheets } = workbook;
  const current = Math.min(chosen, sheets.length - 1);
  const sheet = sheets[current];
  // The arrow keys, Home and End move along the tabs and take the focus with them.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = sheets.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? current === last
          ? 0
          : current + 1
        : event.key === 'ArrowLeft'
          ? current === 0
            ? last
            : current - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setChosen(next);
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="pb-pkg-inside" data-testid="file-inside">
      <p className="pb-meta pb-pkg-note">{READ_BACK_NOTE}</p>
      {sheet === undefined ? (
        <EmptyLine title="The file holds no sheet" />
      ) : (
        <>
          <div
            role="tablist"
            aria-label={`Sheets of ${fileName}`}
            className="pb-pkg-sheets"
            ref={tabs}
            onKeyDown={onKeyDown}
          >
            {sheets.map((s, i) => (
              <button
                // Sheet names are unique in a workbook, and the order is the file's.
                key={s.name}
                type="button"
                role="tab"
                id={`${base}-tab-${i}`}
                aria-selected={i === current}
                aria-controls={`${base}-panel`}
                tabIndex={i === current ? 0 : -1}
                onClick={() => setChosen(i)}
              >
                {s.name}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${current}`}>
            <SheetTable sheet={sheet} />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The inside of one kept file of the package or the issue `ownerId` names. The bytes are read
 * through `read`, with the reader's own credential, when the panel opens, and a file that will
 * not read, or is not the reader's, is said in a sentence.
 */
export function FileInside({
  ownerId,
  file,
  read,
}: {
  ownerId: string;
  file: Pick<ReportFile, 'code' | 'sha256' | 'fileName'>;
  read: () => Promise<Uint8Array>;
}): ReactNode {
  const q = useQuery(fileInsideQuery(ownerId, file, read));
  if (q.isPending)
    return (
      <p className="pb-meta" role="status" data-testid="file-inside-reading">
        Reading the file
      </p>
    );
  if (q.isError)
    return (
      <Notice tone="bad" testId="file-inside-problem">
        {insideProblemWords(q.error)}
      </Notice>
    );
  return <Sheets workbook={q.data} fileName={file.fileName} />;
}
