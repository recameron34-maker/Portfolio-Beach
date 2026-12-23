# @pb/xlsx

A dependency-free XLSX reader and writer for Portfolio Beach (docs/04 M2: the ops-drop import parses operations workbooks by template signature; the preview reads the same workbooks in the browser). Pure TypeScript: the zip inflater is injected, the main entry imports no runtime module, and the package never reads the wall clock, uses randomness or parses a float (it is listed with the domain packages in the lint config).

## What it does

- `readWorkbook(bytes, { inflateRaw, maxCells?, maxTotalCells?, maxSheets?, maxDepth?, maxPartBytes?, maxTotalPartBytes? })` reads an .xlsx into `{ sheets: [{ name, rows: string[][] }] }`, in workbook order (hidden sheets included; a chart sheet has no rows). Every cell is the text the file holds: a number is the number text exactly as stored (never through a float), a boolean is `TRUE` or `FALSE`, a formula cell gives its cached value, an error cell its error text (`#N/A`). Shared strings, inline strings and rich text runs are joined; Excel's `_xHHHH_` escapes are decoded within each run on its own (as Excel does), never across runs. Raw `\r\n` and lone `\r` in a part fold to `\n` as any XML reader does (a carriage return a cell really holds arrives as `_x000D_`). Sparse rows and columns are filled with empty text up to the last cell; a row element with no cells is an empty row. Relationship targets are URIs, so `worksheets/sheet%201.xml` names `sheet 1.xml`.
- `writeWorkbook(sheets)` writes every cell as an inline string (`t="inlineStr"`), so a number given as text comes back as exactly that text. Output is deterministic: the same sheets give the same bytes (the zip timestamps are fixed to 1980-01-01, never the wall clock). Sheet names are checked the way Excel checks them (1 to 31 characters, none of `\ / ? * [ ] :`, no apostrophe at either end, not `History`, unique ignoring case, no control character, no lone surrogate and nothing XML cannot carry).
- `writeStyledWorkbook({ sheets })` (decision 0031, D4) writes typed cells: `{ t: 'text', v, style? }`, `{ t: 'number', v, style }` and `{ t: 'empty' }`, with `columnWidths` (whole characters, 1 to 255) and `frozenRows` per sheet. A number is written from its canonical decimal string (an optional minus sign, digits, an optional point and digits) and read back as the same string; anything else, or a number of more than 15 digits once the zeros that carry no value are dropped, is refused with the cell's address. A style comes from a closed list: `text`, `label`, `title`, `header`, `note` for text and `money`, `percent`, `integer` for numbers; a style outside it, or of the wrong kind for the cell, is refused. No formula, date serial, merged cell, fill, border, image or chart is written, and no properties part, so the file holds no timestamp and no application name. `writeWorkbook` gives the bytes it always gave (a test holds their hash).
- `writeTableWorkbook({ sheets })` (decision 0041, D31) writes a table that is taken away: everything the styled writer takes and, beside it, a year (`year`, no thousands sign), a multiple (`multiple`, two places and an x), a day (`{ t: 'day', v: '2025-06-30' }`) and a moment in UTC (`{ t: 'moment', v: '2025-06-30T14:05:09.250Z' }`), the last two as the day number a spreadsheet counts and sorts by. A heading over figures (`over_figures`) and words among them (`among_figures`) stand on the side of the figures, and the facts of a sheet in front (`fact_name`, `fact`, `fact_count`, and a day or a moment with `style: 'fact'`) stand one below the other. A sheet that says how its paper lies (`paper: 'portrait' | 'landscape'`) is printed with every column on the page, its frozen rows at the top of each page, and its name and the page number at the foot. Its styles are a second list beside the closed one, so no report file changes. A text is an inline string whatever it begins with, so "=1+1" is the words "=1+1" and nothing is worked out. `decimalProblem` and `sheetNameProblem` say why a number or a name could not be written, for a caller that has another way to say it.
- `readLayout(bytes, { inflateRaw, ... })` reads the layout back: sheet order and names, column widths (as the text the file stores), the frozen pane, and each written cell with its kind, the style of the closed list its format matches (or null) and its number format code. Three facts are there only when a file has them (decision 0041, D7): `hidden` (the sheet itself, and its hidden rows and columns by zero-based place), `merged` (the merged ranges, by their corners) and, on a cell, `unsaved` (a formula whose result the file does not hold, as a program that writes formulas without working them out leaves one). A cell or a row that carries no reference is placed where `readWorkbook` places it.
- `readWorkbookAndLayout(bytes, { inflateRaw, ... })` gives `{ workbook, layout }`, what the two readers above give, from one reading of each part: use it when both are needed, because a large sheet takes about a second to parse twice.
- `@pb/xlsx/package` is the zip and XML layer beneath: `writeZip`, `readZipDirectory`, `readZipEntry`, `parseXml`, `escapeText`, `escapeAttribute`, `encodeUtf8`, `concatBytes`.
- `@pb/xlsx/opc` is what another Office package shares beside that layer (decision 0031, D22): `partReader` (the parts of a file under one byte budget), `readRelationships`, `relationshipsPathOf`, `resolvePartPath`, the helpers that walk a parsed part, `isXmlChar`, `decodeUtf8` and `XML_DECLARATION`, and what a writer shares: `contentTypesXml` and `relationshipsXml` (the two parts every Office file holds; the workbook writer uses them too), `oneLineProblem` (why a value is not one line of text) and the checks `isRecord` and `isWhole`. `@pb/docx` and `@pb/pptx` are built on the two.
- `templateKey(workbook, headerSheet)` gives `{ sheets, header, canonical }`, where `canonical` is the sheet names joined by the record separator (U+001E), then the unit separator (U+001F), then the header sheet's first row joined by the unit separator. Trailing empty cells of the header row are dropped first (Excel writes an empty cell for a formatted but blank column, which would otherwise give one template two signatures); empty cells inside the header stay. The caller hashes it (`node:crypto` in the API, `SubtleCrypto` in the browser); the package itself does no hashing.
- `WorkbookError` (with a `code`: `not_zip`, `encrypted`, `unsupported`, `corrupt`, `missing_part`, `malformed`, `too_large`, `invalid_input`) is the one error thrown. Messages are plain language for the intake page.
- Cell reference helpers for lineage locators: `cellReference({ row, column })` gives `C7`, `parseCellReference('C7')` gives `{ row: 6, column: 2 }` (zero-based).

## What it refuses

The reader is a small hand-written parser for the subset Excel writes, not a general XML library, and it refuses what it does not understand rather than guessing: input that is not a zip, an encrypted workbook (an OLE container) or an encrypted entry, zip64 (by its end of central directory locator) or multi-part archives, any compression method other than stored (0) or deflate (8), a missing workbook, relationships, sheet or shared strings part, a relationship target with a bad percent escape, a document type declaration, an unknown entity, a character XML does not allow (a raw NUL, another control character, a lone surrogate, U+FFFE, U+FFFF) in text or an attribute, a cell type it does not know, a shared string index the workbook does not have, a row listed twice, a cell placed past column XFD or a row past 1,048,576, and anything past the read limits.

The limits (`READ_LIMITS`) stop a hostile file from running the parser forever or filling memory; a caller passes its own from configuration:

| Limit               | Default       | Guards                                                                                                     |
| ------------------- | ------------- | ---------------------------------------------------------------------------------------------------------- |
| `maxCells`          | 200,000       | Cells on one sheet once sparse cells are filled (rows are not counted); a row numbered past it is refused too |
| `maxTotalCells`     | `maxCells`    | Cells across every sheet of the workbook, counted in one running total                                      |
| `maxSheets`         | 64            | Sheets the workbook lists                                                                                   |
| `maxDepth`          | 64            | Element nesting in any part                                                                                 |
| `maxPartBytes`      | 16 MiB        | The declared uncompressed size of one part, checked before it is inflated                                   |
| `maxTotalPartBytes` | 64 MiB        | The declared sizes of every part one read opens, summed and checked before each is inflated                 |

The XML parser also works to a node budget of `5 * maxCells + 1024` elements and text nodes per part, counted as each node is created, so a small upload whose sheet part inflates to millions of cells is refused while its tree is still small rather than after it has been built. The inflated bytes of a part must match the declared size and CRC-32.

Macros are never run and their parts are never opened; an .xlsm reads like an .xlsx.

## Inflater

`readWorkbook` takes `inflateRaw(data, uncompressedSize)` for raw deflate streams (no zlib or gzip wrapper).

Node (the API):

```ts
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';

const workbook = await readWorkbook(bytes, { inflateRaw: nodeInflateRaw });
```

`nodeInflateRaw` passes the declared size to zlib as `maxOutputLength`, so a stream that inflates past what the archive declares is refused before it fills memory.

Browser (the preview), with `DecompressionStream`:

```ts
const inflateRaw = async (data: Uint8Array): Promise<Uint8Array> => {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};
```

The main entry (`@pb/xlsx`) has no Node import, so a browser bundle never sees zlib; only `@pb/xlsx/node` does.

## Layout

| File           | Covers                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `zip.ts`       | Central directory reader, entry reader (methods 0 and 8, size and CRC checks), stored-entry writer   |
| `xml.ts`       | The XML subset parser (elements, attributes, text, CDATA, entities, depth cap) and escaping         |
| `cells.ts`     | A1 references, column letters, Excel's `_xHHHH_` escapes                                            |
| `read.ts`      | `readWorkbook`: relationships, workbook, shared strings, sheet data, the read limits                 |
| `layout.ts`    | `readLayout` and `readWorkbookAndLayout`                                                            |
| `write.ts`     | `writeWorkbook`: the six parts Excel needs, inline strings, sheet name validation                    |
| `template.ts`  | `templateKey`                                                                                       |
| `node.ts`      | `nodeInflateRaw` (the `@pb/xlsx/node` entry)                                                        |
| `crc32.ts`     | CRC-32 in TypeScript                                                                                |

## Commands

```bash
pnpm vitest run --project xlsx     # round trips, Excel-like fixtures (deflated), refusals, determinism
pnpm --filter @pb/xlsx build       # emits dist/
```
