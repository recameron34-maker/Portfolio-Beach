# @pb/docx

A dependency-free Word document writer and layout reader for Portfolio Beach (docs/04 M14, report files; decision 0031, D22). Pure TypeScript on the zip and XML layer of `@pb/xlsx` (`@pb/xlsx/package` and `@pb/xlsx/opc`): the entry imports no runtime module, and the package never reads the wall clock, uses randomness or parses a float (it is listed with the domain packages in the lint config).

## What it does

- `writeDocument({ page, font, blocks })` writes a .docx. Every measure is a whole number of twentieths of a point, the unit the file stores (12240 by 15840 is US Letter).
  - `page`: `{ width, height, margins: { top, right, bottom, left } }`. A page wider than it is tall is marked landscape.
  - `font`: the one font the document names (1 to 31 characters). None is embedded and no font table is written; a program without the font shows one of its own.
  - A paragraph block: `{ kind: 'paragraph', style, runs: [{ text, bold? }], breakBefore? }`. `style` comes from the closed list `PARAGRAPH_STYLES` (`title`, `heading1`, `heading2`, `body`, `note`); `breakBefore` starts the paragraph on a new page; no runs gives an empty paragraph.
  - A table block: `{ kind: 'table', columnWidths, headerRows?, rows: [[{ text, align?, bold? }]] }`. One kind of table: a fixed layout on the grid given, a thin rule above, below and between rows, each cell's text set `left` (the default) or `right`, and the first `headerRows` rows repeated on each page the table runs onto. Every row holds one cell per column, and the grid is no wider than the text.
- Output is deterministic: the same input gives the same bytes. The file holds six parts (content types, root relationships, the main part, its relationships, the styles, and a settings part whose one setting keeps Word out of compatibility mode) and no properties part, so no timestamp, no author, no application name and no revision id.
- `readDocumentLayout(bytes, { inflateRaw, maxDepth?, maxNodes?, maxPartBytes?, maxTotalPartBytes? })` reads the layout back (decision 0031, D8): `{ page, font, blocks }`. `page` is the size and margins of the document's one section (null when the file states none); `font` is the font the document defaults name. A paragraph is `{ kind: 'paragraph', style, breakBefore, text, runs: [{ text, bold }] }`, with `style` null when it is none of the closed list; a table is `{ kind: 'table', columnWidths, headerRows, rows: [[{ text, align, bold, width }]] }`. For a document this package wrote, what comes back is what went in. `inflateRaw` is the one `@pb/xlsx` takes (`nodeInflateRaw` from `@pb/xlsx/node` in the API, a DecompressionStream wrapper in a browser); the limits default to `READ_LIMITS` and a caller passes its own from configuration.
- `DocumentError` (with a `code`, the codes of `WorkbookError`) is the one error thrown. A refusal of the writer is `invalid_input`, carries `at: { block, row?, column? }` (zero-based) and never repeats the text it refuses.

## What it refuses, and what it does not write

Text is one line: a tab, a line break, another control character, a lone surrogate or a character XML does not allow is refused, as is an empty run (an empty cell is fine). Also refused: a style outside the list, a row that is not the grid's width, a grid wider than the text, a table with no rows, a page side outside 0.1 to 22 inches, margins that leave no room, and two tables with nothing between them (Word joins them into one).

The reader refuses a file that is not a zip, an encrypted or old binary file, a file with no main document part, anything past a read limit, a measure that is not a whole number of twentieths of a point, and what it would misread: a content control, a table inside a cell, a second section.

Not written: images, headers and footers, styles beyond the closed list, merged cells, lists, links, fields.
