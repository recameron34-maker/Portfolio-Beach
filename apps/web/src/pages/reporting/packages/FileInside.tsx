import { useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import type { ReportFile } from '@pb/contracts';
import { DocumentError, readDocumentLayout } from '@pb/docx';
import type { DocumentLayout, LayoutParagraph, LayoutTable } from '@pb/docx';
import { PdfError, readPdf } from '@pb/pdf';
import type { PdfDocument, PdfPage } from '@pb/pdf';
import { DeckError, EMU_PER_POINT, readDeckLayout, TEXT_INSET, textSizeOf } from '@pb/pptx';
import type { DeckLayout, Extent, LayoutShape, LayoutSlide } from '@pb/pptx';
import { columnLetters, readWorkbook, WorkbookError } from '@pb/xlsx';
import type { Workbook, WorkbookSheet } from '@pb/xlsx';
import { describeActionError } from '../../../app/mutations.js';
import { TableWrap } from '../../../components/TableWrap.js';
import { EmptyLine, Notice } from '../../../components/ui.js';
import { browserInflate, browserInflateRaw } from '../../../lib/inflate.js';

/*
 * Look inside (decision 0031, D13): the sheets of a kept workbook, the pages of a kept PDF or
 * the headings, paragraphs and tables of a kept Word document,
 * read back from the file's bytes with its reader and shown as they are stored. Nothing here
 * reads the content of the file's owner (a package or a weekly issue), so what the panel shows
 * is the file, whether or not the browser would let it be downloaded. A workbook's figure shows
 * as the decimal string the file holds: the reader gives every cell as text, and the number
 * format a spreadsheet program would apply is not applied here. A PDF's page is drawn from the
 * runs of text the reader gives, each at the place and size the file gives it; the rules a PDF
 * reader draws between them are not read back. A Word document's blocks are shown in the file's
 * order, each cell and paragraph as the text the file holds; the page it would print on is not
 * drawn. A deck's slide is drawn at scale from the shapes the reader gives: each rectangle with
 * the fill the file states and each text box with its text, at the offset and with the extent
 * the file gives it; the font the deck names is not loaded, so a box keeps its text inside its
 * own frame whatever font the screen has.
 */

/** Words a reader meets in the panel. */
export const READ_BACK_NOTE =
  "Read back from the file. Figures show as the file stores them; a spreadsheet program applies each cell's number format.";
export const PAGES_READ_BACK_NOTE =
  'Read back from the file: the text of each page, where the file places it.';
export const UNREADABLE_FILE = 'This file could not be read back, so its sheets cannot be shown.';
export const UNREADABLE_PDF = 'This file could not be read back, so its pages cannot be shown.';
export const DOCUMENT_READ_BACK_NOTE =
  'Read back from the file: its headings, paragraphs and tables, in the order the file holds them.';
export const UNREADABLE_DOCUMENT = 'This file could not be read back, so its text cannot be shown.';
export const SLIDES_READ_BACK_NOTE =
  'Read back from the file: the shapes and the text of each slide, where the file places them.';
export const UNREADABLE_DECK = 'This file could not be read back, so its slides cannot be shown.';

/** What a kept file holds, by its format. */
type Inside =
  | { kind: 'workbook'; workbook: Workbook }
  | { kind: 'pdf'; document: PdfDocument }
  | { kind: 'document'; layout: DocumentLayout }
  | { kind: 'deck'; layout: DeckLayout };

/**
 * The file's sheets, read from the bytes the file route answers. What tells the bytes apart is in
 * the key: a kept file's hash, which never changes, or a review copy's package version and name,
 * which change with its content, so one read serves the page for as long as the bytes stand.
 */
function fileInsideQuery(
  ownerId: string,
  file: Pick<ReportFile, 'code' | 'format'>,
  bytesKey: string,
  read: () => Promise<Uint8Array>,
) {
  return queryOptions({
    queryKey: ['report-file', ownerId, file.code, bytesKey],
    queryFn: async (): Promise<Inside> => {
      const bytes = await read();
      const zip = { inflateRaw: browserInflateRaw };
      if (file.format === 'pdf')
        return { kind: 'pdf', document: await readPdf(bytes, { inflate: browserInflate }) };
      if (file.format === 'docx')
        return { kind: 'document', layout: await readDocumentLayout(bytes, zip) };
      if (file.format === 'pptx') return { kind: 'deck', layout: await readDeckLayout(bytes, zip) };
      return { kind: 'workbook', workbook: await readWorkbook(bytes, zip) };
    },
    staleTime: Infinity,
    retry: false,
  });
}

/** Why the panel has nothing to show: the file would not read, or it could not be fetched. */
function insideProblemWords(error: unknown): string {
  if (error instanceof DocumentError) return `${UNREADABLE_DOCUMENT} Reason: ${error.message}`;
  if (error instanceof WorkbookError) return `${UNREADABLE_FILE} Reason: ${error.message}`;
  if (error instanceof PdfError) return `${UNREADABLE_PDF} Reason: ${error.message}`;
  if (error instanceof DeckError) return `${UNREADABLE_DECK} Reason: ${error.message}`;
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
    <TableWrap label={sheet.name} file={{ none: 'a file shown on the page' }}>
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

/** A place on a page, to the thousandth of a point: the reader's arithmetic leaves no tail in the markup. */
const place = (value: number): number => Math.round(value * 1000) / 1000;

/** CSS pixels to the point: a page drawn at its full size is as wide as it prints. */
const PX_PER_POINT = 4 / 3;

/**
 * One page as the file holds it: every run of text at its own place and size, on a sheet of the
 * page's proportions. A run keeps the width the file gives it whatever font the screen has, so
 * the columns stand where the file sets them; a narrow screen draws the page at its full size
 * (the stylesheet reads it from the page) and scrolls it sideways.
 */
function PageSheet({ page, fileName }: { page: PdfPage; fileName: string }): ReactNode {
  const label = `Page ${page.number} of ${fileName}`;
  return (
    <TableWrap label={`Page ${page.number}`} file={{ none: 'a file shown on the page' }}>
      <svg
        className="pb-pkg-page"
        role="group"
        aria-label={label}
        viewBox={`0 0 ${place(page.width)} ${place(page.height)}`}
        style={{ '--pb-page-full': `${place(page.width * PX_PER_POINT)}px` } as CSSProperties}
      >
        {page.runs.map((run, i) =>
          run.text === '' ? null : (
            <text
              // A page's runs never move: the run's place in the drawing order is its key.
              key={i}
              x={place(run.x)}
              y={place(page.height - run.y)}
              fontSize={place(run.size)}
              fontWeight={run.font.includes('Bold') ? 600 : 400}
              fontStyle={run.font.includes('Oblique') ? 'italic' : 'normal'}
              textLength={run.width > 0 && run.text.length > 1 ? place(run.width) : undefined}
              lengthAdjust="spacingAndGlyphs"
            >
              {run.text}
            </text>
          ),
        )}
      </svg>
    </TableWrap>
  );
}

/** A measure of a slide in points, the unit the page draws in: the file stores English Metric Units. */
const points = (emu: number): number => place(emu / EMU_PER_POINT);

/** A colour the file states, as the page writes one. */
const colourOf = (hex: string | null): string | undefined => (hex === null ? undefined : `#${hex}`);

/** The size body text has in a deck, for a paragraph that names none of the closed list. */
const BODY_POINTS = textSizeOf('body') / 100;
/** A line of a text box takes its size and a fifth; its baseline sits four fifths down the line. */
const LINE = 1.2;
const BASELINE = 0.8;
const INSET = { x: TEXT_INSET.x / EMU_PER_POINT, y: TEXT_INSET.y / EMU_PER_POINT };

/** Where a shape stands on its slide, in points. */
interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The text of one box: a line per paragraph, set left, centred or right as the file says and
 * top, middle or bottom in the box's height. The box is a frame of its own, so text wider than
 * it on this screen's font stops at the box's edge and never runs over the shape beside it.
 */
function SlideText({ shape, frame }: { shape: LayoutShape; frame: Frame }): ReactNode {
  // A line is as tall as its largest run asks; a paragraph that names no size reads as body text.
  const sizes = shape.paragraphs.map((paragraph) => {
    const named = paragraph.runs.map((run) => (run.size === null ? 0 : textSizeOf(run.size) / 100));
    return Math.max(0, ...named) || BODY_POINTS;
  });
  const height = sizes.reduce((sum, size) => sum + size * LINE, 0);
  const first =
    shape.anchor === 'middle'
      ? (frame.height - height) / 2
      : shape.anchor === 'bottom'
        ? frame.height - INSET.y - height
        : INSET.y;
  return (
    <svg data-shape={shape.name} {...frame}>
      {shape.paragraphs.map((paragraph, i) => {
        if (paragraph.text === '') return null;
        const size = sizes[i] ?? BODY_POINTS;
        const above = sizes.slice(0, i).reduce((sum, each) => sum + each * LINE, 0);
        const y = first + above + size * LINE * BASELINE;
        const [x, anchor] =
          paragraph.align === 'right'
            ? ([frame.width - INSET.x, 'end'] as const)
            : paragraph.align === 'center'
              ? ([frame.width / 2, 'middle'] as const)
              : ([INSET.x, 'start'] as const);
        return (
          // A box's paragraphs never move: the paragraph's place is its key, and a run's its own.
          <text key={i} x={place(x)} y={place(y)} fontSize={size} textAnchor={anchor}>
            {paragraph.runs.map((run, r) => (
              <tspan key={r} fontWeight={run.bold ? 600 : 400} fill={colourOf(run.color)}>
                {run.text}
              </tspan>
            ))}
          </text>
        );
      })}
    </svg>
  );
}

/**
 * One slide as the file holds it, at scale: every rectangle and text box at its own offset and
 * with its own extent, in drawing order, on a sheet of the slide's proportions. A shape that
 * states no frame, or is neither of the two, is not drawn. A narrow screen scrolls the slide
 * sideways (the frame around it does) instead of shrinking its text past reading.
 */
function SlideSheet({
  slide,
  size,
  number,
  fileName,
}: {
  slide: LayoutSlide;
  size: Extent;
  number: number;
  fileName: string;
}): ReactNode {
  return (
    <TableWrap label={`Slide ${number}`} file={{ none: 'a file shown on the page' }}>
      <svg
        className="pb-pkg-page pb-pkg-slide"
        role="group"
        aria-label={`Slide ${number} of ${fileName}`}
        viewBox={`0 0 ${points(size.width)} ${points(size.height)}`}
      >
        {slide.shapes.map((shape) => {
          if (shape.offset === null || shape.extent === null) return null;
          const frame: Frame = {
            x: points(shape.offset.x),
            y: points(shape.offset.y),
            width: points(shape.extent.width),
            height: points(shape.extent.height),
          };
          // A shape's id is unique on its slide.
          if (shape.kind === 'rectangle')
            return (
              <rect
                key={shape.id}
                data-shape={shape.name}
                {...frame}
                fill={colourOf(shape.fill) ?? 'none'}
              />
            );
          if (shape.kind === 'textBox')
            return <SlideText key={shape.id} shape={shape} frame={frame} />;
          return null;
        })}
      </svg>
    </TableWrap>
  );
}

/** The level a document's heading takes under the Files card's own (h2): its title, then its sections. */
const HEADING_TAGS = { title: 'h3', heading1: 'h4', heading2: 'h5' } as const;

/** A paragraph of a document: a heading by its style, else a line of prose; bold runs stay bold. */
function DocumentParagraph({ block }: { block: LayoutParagraph }): ReactNode {
  // The empty paragraph a document spaces its blocks with draws nothing: the page spaces them.
  if (block.text === '') return null;
  const runs = block.runs.map((run, i) =>
    // A paragraph's runs never move: the run's place is its key.
    run.bold ? <strong key={i}>{run.text}</strong> : run.text,
  );
  if (block.style === 'title' || block.style === 'heading1' || block.style === 'heading2') {
    const Tag = HEADING_TAGS[block.style];
    return <Tag className={`pb-pkg-doc-${block.style}`}>{block.text}</Tag>;
  }
  return (
    <p className={block.style === 'note' ? 'pb-meta pb-pkg-doc-text' : 'pb-pkg-doc-text'}>{runs}</p>
  );
}

/**
 * A table of a document under the name the panel gives it: the rows the file repeats on each
 * page are its column headings; in a table with none, a bold first cell names its row. A cell
 * the file sets right sits right, as figures do in every table.
 */
function DocumentTable({ block, name }: { block: LayoutTable; name: string }): ReactNode {
  const head = block.rows.slice(0, block.headerRows);
  const body = block.rows.slice(block.headerRows);
  const side = (align: string): string | undefined => (align === 'right' ? 'num' : undefined);
  return (
    <TableWrap label={name} file={{ none: 'a file shown on the page' }}>
      <table className="pb-table pb-pkg-doc-table" aria-label={name}>
        {head.length === 0 ? null : (
          <thead>
            {head.map((row, r) => (
              // A table's rows and cells never move: the place is the key.
              <tr key={r}>
                {row.map((cell, c) => (
                  <th scope="col" key={c} className={side(cell.align)}>
                    {cell.text}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
        )}
        <tbody>
          {body.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) =>
                c === 0 && cell.bold && head.length === 0 ? (
                  <th scope="row" key={c}>
                    {cell.text}
                  </th>
                ) : (
                  <td key={c} className={side(cell.align)}>
                    {cell.bold ? <strong>{cell.text}</strong> : cell.text}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The name each table of a document takes, by the block's place: the heading it stands under
 * (the file's name before the first heading), and its count there when the heading has more
 * than one, so each can be told from the others by name. Null for a block that is no table.
 */
function documentTableNames(blocks: DocumentLayout['blocks'], fileName: string): (string | null)[] {
  let heading = fileName;
  let under = 0;
  return blocks.map((block) => {
    if (block.kind === 'table') {
      under += 1;
      return under === 1 ? heading : `${heading}, table ${under}`;
    }
    if (block.style !== 'body' && block.style !== 'note' && block.text !== '') {
      heading = block.text;
      under = 0;
    }
    return null;
  });
}

/** The blocks of a Word document in the file's order, each table under its name. */
function DocumentBlocks({
  layout,
  fileName,
}: {
  layout: DocumentLayout;
  fileName: string;
}): ReactNode {
  const names = documentTableNames(layout.blocks, fileName);
  return (
    <div className="pb-pkg-inside pb-pkg-doc" data-testid="file-inside">
      <p className="pb-meta pb-pkg-note">{DOCUMENT_READ_BACK_NOTE}</p>
      {layout.blocks.length === 0 ? (
        <EmptyLine title="The file holds no text" />
      ) : (
        layout.blocks.map((block, i) =>
          // A document's blocks never move: the block's place is its key.
          block.kind === 'table' ? (
            <DocumentTable key={i} block={block} name={names[i] ?? fileName} />
          ) : (
            <DocumentParagraph key={i} block={block} />
          ),
        )
      )}
    </div>
  );
}

/** A tab per part of the file (a sheet, a page), in the file's order, and the part the reader chose under them. */
function Parts({
  label,
  note,
  names,
  none,
  children,
}: {
  label: string;
  note: string;
  names: readonly string[];
  /** Said when the file holds no part. */
  none: string;
  children: (index: number) => ReactNode;
}): ReactNode {
  const [chosen, setChosen] = useState(0);
  const base = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const current = Math.min(chosen, names.length - 1);
  // The arrow keys, Home and End move along the tabs and take the focus with them.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = names.length - 1;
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
      <p className="pb-meta pb-pkg-note">{note}</p>
      {names.length === 0 ? (
        <EmptyLine title={none} />
      ) : (
        <>
          <div
            role="tablist"
            aria-label={label}
            className="pb-pkg-sheets"
            ref={tabs}
            onKeyDown={onKeyDown}
          >
            {names.map((name, i) => (
              <button
                // The names are unique in a file (a sheet's name, a page's number), and the order is the file's.
                key={name}
                type="button"
                role="tab"
                id={`${base}-tab-${i}`}
                aria-selected={i === current}
                aria-controls={`${base}-panel`}
                tabIndex={i === current ? 0 : -1}
                onClick={() => setChosen(i)}
              >
                {name}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${current}`}>
            {children(current)}
          </div>
        </>
      )}
    </div>
  );
}

/** The sheets of a workbook, the pages of a PDF or the slides of a deck, a tab each; the blocks of a Word document, one after another. */
function InsideParts({ inside, fileName }: { inside: Inside; fileName: string }): ReactNode {
  if (inside.kind === 'document')
    return <DocumentBlocks layout={inside.layout} fileName={fileName} />;
  if (inside.kind === 'deck') {
    const { slides, size } = inside.layout;
    return (
      <Parts
        label={`Slides of ${fileName}`}
        note={SLIDES_READ_BACK_NOTE}
        // A deck that states no size has no slide that can be drawn at scale.
        names={size === null ? [] : slides.map((_, i) => `Slide ${i + 1}`)}
        none={size === null ? 'The file states no size for its slides' : 'The file holds no slide'}
      >
        {(index) => {
          const slide = slides[index];
          return slide === undefined || size === null ? null : (
            <SlideSheet slide={slide} size={size} number={index + 1} fileName={fileName} />
          );
        }}
      </Parts>
    );
  }
  if (inside.kind === 'pdf') {
    const { pages } = inside.document;
    return (
      <Parts
        label={`Pages of ${fileName}`}
        note={PAGES_READ_BACK_NOTE}
        names={pages.map((page) => `Page ${page.number}`)}
        none="The file holds no page"
      >
        {(index) => {
          const page = pages[index];
          return page === undefined ? null : <PageSheet page={page} fileName={fileName} />;
        }}
      </Parts>
    );
  }
  const { sheets } = inside.workbook;
  return (
    <Parts
      label={`Sheets of ${fileName}`}
      note={READ_BACK_NOTE}
      names={sheets.map((sheet) => sheet.name)}
      none="The file holds no sheet"
    >
      {(index) => {
        const sheet = sheets[index];
        return sheet === undefined ? null : <SheetTable sheet={sheet} />;
      }}
    </Parts>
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
  bytesKey,
  read,
}: {
  ownerId: string;
  file: Pick<ReportFile, 'code' | 'fileName' | 'format'>;
  /** What tells the file's bytes apart: a kept file's SHA-256, or a review copy's version and name. */
  bytesKey: string;
  read: () => Promise<Uint8Array>;
}): ReactNode {
  const q = useQuery(fileInsideQuery(ownerId, file, bytesKey, read));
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
  return <InsideParts inside={q.data} fileName={file.fileName} />;
}
