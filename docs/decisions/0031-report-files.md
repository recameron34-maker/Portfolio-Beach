# 0031: The files a report package becomes, and the rest of Phase 4

- **Status:** Accepted for the prototype. A design: each decision is built by the slice that `docs/handoff/spec-report-files.md` names for it (S1 to S43, in nine groups, A to I). "As built" is added at the close of each group
- **Date:** 2026-12-09
- **Deciders:** repo owner (the roadmap line and the directions of 2026-12-09); the build (every choice below, under the owner's standing instruction of 2026-11-18)

## Context

`docs/09` leaves most of Phase 4 unbuilt: the files a report package becomes, the weekly report's files, what a client package holds, the disclosure library, approved statistics, the distribution log, mover commentary and the reporting views. The specification (`docs/handoff/spec-report-files.md`, section 2) holds the reason and the option set aside for every decision below. This record lists what was decided, one line each. A later group that changes one amends this record in its own record-first slice.

## Decisions

- **D1.** A file is made by deterministic TypeScript writers in the workspace, and one renderer (`packages/report-engine`) serves the API and the static preview.
- **D2.** Python stays the independent check of a produced file, never the renderer.
- **D3.** The first file is the Excel workbook of one approved gross client package.
- **D4.** `@pb/xlsx` gains typed cells, a small closed set of styles, column widths and frozen rows, a layout reader and a second export entry; decision 0011 is amended.
- **D5.** A file is a pure function of the package's stored content, a template version and the lock, and the content gains what a file prints.
- **D6.** A template is typed data in `config/report_templates.json`, bound through a closed list of tokens, and a lint refuses free text; `rpt.template` is not a table.
- **D7.** Until the disclosure library exists, the wording a file prints lives in one config block, by code.
- **D8.** "Layout lock" and "geometry snapshot" mean three tests on every template version: geometry snapshot, layout lock, token-fill snapshot.
- **D9.** The change log lives on the package and never in the file.
- **D10.** A file is made once, at approval, by the system step, and kept in the database (`rpt.report_file`).
- **D11.** A file is read by whoever may read the package and every position in it; anyone else gets 404.
- **D12.** A net package gets no file.
- **D13.** In the static preview the same renderer runs in the browser, and the download is offered two ways.
- **D14.** No mark of decision 0029 is drawn inside a file; the seal's and the postmark's data are printed in words, and the seal joins the package's page (a seventh placement).
- **D15.** A file carries a fixed classification line; who took it and when is the audit event, not a stamp in the bytes.
- **D16.** Money in a workbook is dollars to the cent, as a number; a missing figure is the missing placeholder as text; a date is words.
- **D17.** Walls apply to a package in two places: reading from Group A, preparing in Group B.
- **D18.** "Send back with a reason" is one command, `sendBack`, to Draft.
- **D19.** A review copy lets a person see the file before approving it.
- **D20.** The client package's contents grow by rule first: golden files for the engine, then totals and since-inception figures as `docs/08` section 14.
- **D21.** The change log between periods is its own column on the package, shown on the page.
- **D22.** Word and PowerPoint are two new dependency-free writers on the shared zip and XML layer, each with a layout reader.
- **D23.** A report override changes one marked element of one package, with a reason, and only while the package is being prepared.
- **D24.** Which files a client's package becomes is config.
- **D25.** The disclosure library is `rpt.disclosure`, versioned, with two people.
- **D26.** An approved statistic is a named query from a closed registry, proposed by one person and approved by another, with an expiry judged twice.
- **D27.** The product sends nothing; the distribution log is a person's record.
- **D28.** Mover commentary is drafted by the mock model from approved facts, validated by rule, and decided by a person before a package can be submitted.
- **D29.** The weekly report becomes files through an issue step: PDF and XLSX, from a frozen row.
- **D30.** Reporting views are five views that apply the caller's row-level security, proved by a test per role.
- **D31.** The exit is proved on data that exists: the two missing scenario tags are tags on existing positions, and critical journey 5 runs on the stale valuation case.
- **D32.** Set aside by the owner's direction of 2026-12-09: no direct-loan section, row type or column in any report, no branch of a report by credit vehicle, no credit statistic, and no view built for a credit or portfolio management team.
- **D33.** Asked for by the documents and not built here, each with its reason in the specification: net figures, request routing, the consent workflow, the subline section, the accounting tie-out, editing last period's file, the other Reporting agents, a sensitivity label and a per-reader watermark, the Power BI project, more than one currency, an uploaded Office file as a template.
- **D34.** Two reviews a slice, about 800 changed lines a slice, and the demo first.

## What this changes in earlier records

- **0011:** amended by D4. `writeWorkbook` keeps its signature and its bytes.
- **0024:** "Still open" item 1 (walls, D17), item 2 (the way back, D18) and how content from before a field existed is read (D5) are closed here.
- **0027:** the commitment block of a package (its D22) is not designed (D32).
- **0029:** the Locked seal gains a seventh placement, beside the content hash on the package's page from Approved on (D14).

## Open for the day a tenant exists

A sensitivity label on a generated file and a watermark with the reader and the time (SEC-2.2). Until then: the fixed classification line and the audit event of each download (D15).

## What was read before relying on it

Each slice that the specification's section 4.13 names adds its entry here, with the edition or version it read.

**S2 (`@pb/xlsx`), read on 2026-12-09.** ECMA-376 Office Open XML, 5th edition (Part 1, Fundamentals and Markup Language Reference, December 2016; ISO/IEC 29500), the edition current on the standard's page, read through the element reference published with the Open XML SDK (its 3.0.1 pages for the cell, the column, the pane, the number format, the file version and the application name), and the published page of Excel's specifications and limits.

- A numeric cell is a `c` element with no type (the default is a number) whose `v` holds the number; its `s` is the index of a cell format in the styles part. The writer writes the decimal string as it is, and no `f` element anywhere.
- A number format that SpreadsheetML builds in is used by its id with no `numFmts` entry. The closed styles use ids 3 (`#,##0`), 4 (`#,##0.00`) and 10 (`0.00%`).
- A column width is a `col` element (`min`, `max`, `width` in characters of the default font, `customWidth`), at most 255 characters. The writer takes whole characters only.
- A frozen pane is a `pane` in the sheet view, with `ySplit` as the number of rows in view and `state="frozen"`. A sheet view names a workbook view by its place, so a styled workbook lists one.
- An application name lives in the extended properties part (`Application`) and in the workbook's optional `fileVersion` (`appName`, `lastEdited`). The writer writes no properties part and no `fileVersion`; a test scans every part for those names and for a date. The zip choices of decision 0011 (stored entries, the fixed date of 1980-01-01) carry over unchanged.
- A spreadsheet program keeps 15 digits of a number. Built: a number is refused, with its cell's address, when more than 15 digits remain after the leading zeros of the whole part and the trailing zeros of the fraction are dropped. That covers every number of more than 15 significant digits.

Not confirmed, because nothing here can run one: that a desktop spreadsheet program opens the file. The second reader of D2 is the nearest check, in Group D.

**As built, S20 (`@pb/docx`), read on 2026-12-09.** The same edition as S2 (ECMA-376 5th edition, Part 1, WordprocessingML; ISO/IEC 29500-1:2016), through the Open XML SDK's element reference (its 3.0.1 pages for the document's structure, `pgSz`, `pgMar`, `tblGrid`, `tblLayout`, `tc`, `jc`, `rFonts`, `font`, `pageBreakBefore`, `tblHeader`, `compatSetting`) and the published [MS-DOCX] page for `compatibilityMode`.

- Read: a valid document needs one part, the main part, reached from the root relationships. A page's size and margins are `pgSz` and `pgMar` in the `sectPr` that ends the body, and a table's grid is its `tblGrid`, all in twentieths of a point. The only ids are relationship ids, unique within their part, and style ids. A font is named in `rFonts`, per script; a program that lacks it shows a font of its own (a font table, which this writer leaves out, could only steer that choice), so lines may break elsewhere while the page and the grid stay.
- Written: paragraphs in five styles (title, heading1, heading2, body, note), bold runs, a paragraph that starts a page, one kind of table (fixed layout, the grid given, each cell set left or right, header rows that repeat), one page size with margins, the font named once and never embedded; a settings part with one setting, Word's compatibility mode 15, without which Word opens the file as a document of its 2007 version. No properties part, so no timestamp, author or application name.
- Left out: images, headers and footers, styles outside the list, a tab or a line break inside a run, merged cells. Refused: two tables with nothing between them, which Word joins into one. One written file was opened by python-docx and by LibreOffice (both installed here), which read back the page, the styles, the runs and the grid; a desktop Word could not be run.
- The layout reader (`readDocumentLayout`) gives back the page, the font and the blocks in order, each paragraph with its style and runs, each table with its grid, header rows and cells; for a document this writer made, what was written. It refuses a content control, a table inside a cell and a second section, which it would misread.

**As built, S22 (`@pb/pptx`), read on 2026-12-09.** The same edition as S2 and S20 (ECMA-376 5th edition, Part 1, PresentationML and DrawingML; ISO/IEC 29500-1:2016), through Microsoft Learn's "Structure of a PresentationML document" (its page of 2025-03-26, which quotes the standard on each part) and the schema's ranges as the installed python-pptx 1.0.2 states them.

- Read: a deck needs a presentation part with its properties part, a theme, one slide master and one slide layout; each slide is reached from the presentation and names its layout. The slide size is `sldSz` (a side from 914400 to 51206400) and a notes size is required. A shape's offset and extent are `a:off` and `a:ext` in its `xfrm`, in English Metric Units (914400 to the inch); its id is the `id` of its `cNvPr`, unique on its slide, where 1 is the slide's own group. A slide id is from 256 and unique in the deck; master and layout ids share one range from 2147483648. A font is named in the theme and on a run (`a:latin`); a program that lacks it shows one of its own, and because no box sizes itself to its text every shape stays where it is.
- Written: slides of one size; filled rectangles with no outline, and text boxes (paragraphs set left, centre or right; runs in five sizes, bold or not, black or a colour; anchored top, middle or bottom; fixed insets, no autofit), each at the offset and extent given. A colour is a token of the caller's list: the package holds none beyond the black, white and grey of the theme's required slots. A shape's id is its place on its slide from 2 and its name is the caller's. Ten parts and two for each slide, with no properties part, so no timestamp, author or application name.
- Left out: native charts, images, notes pages, animations, tables (a table is a grid of text boxes), groups, outlines, placeholders. One written file was opened by python-pptx 1.0.2 and by LibreOffice (both installed here): the first read back every shape's id, name, offset, extent and fill and every run's size, weight, colour and font as written, the second drew both slides at 13.333 by 7.5 inches; a desktop PowerPoint could not be run.
- The layout reader (`readDeckLayout`) gives back the slide size, the theme's font and the slides in the presentation's order, each shape with its id, name, kind, offset, extent, fill and text; for a deck this writer made, what was written. A picture, a table, a line or a placeholder comes back as `other` with what frame it states; a group of shapes and a choice of alternative content are refused, since it would misread them. It read a deck python-pptx wrote (a placeholder, a text box, a rectangle, a table) as that library describes it.

**S7 (the kept file), read on 2026-12-09.** The in-process database of the workspace (PGlite 0.6.1), the typed schema layer (drizzle-orm 0.45.4), the server driver (node-postgres 8.23.1), the API framework's own typings (NestJS 12.6.3) and the OpenAPI Specification 3.1.1 (section 4.4.2, "Working with Binary Data", and the Media Type Object's examples).

- The in-process database holds a `bytea` column: a Uint8Array or a Buffer goes in as a parameter and a Uint8Array comes back, byte for byte (run here). The schema layer has no `bytea` column of its own in this version, so the column is a custom type (`bytea` in `packages/db/src/schema/columns.ts`); a test writes 300 bytes through it and reads them back. Base64 text was not needed.
- node-postgres takes a Buffer as a `bytea` parameter and returns one (its type parser for `bytea`), and a Buffer is a Uint8Array. Read from the driver, not run: no server exists in the prototype.
- `sha256(bytea)` is built into the database (no extension), and the in-process build has it: its answer equals the one `node:crypto` gives for the same bytes (run here). So the insert guard compares the row's `sha256` with its bytes.
- The framework answers a byte body from a `StreamableFile` made from a Uint8Array, with the headers set on the response.
- OpenAPI 3.1 describes a raw binary body by its media type alone: the schema leaves out `type` (and may be left out), and `format: binary` of 3.0 has no effect. The route's success answer is the workbook's media type with an empty schema.

As built in S7: the detail's `fileRefusal` is told as soon as a package has content (the renderer's own check, `fileRefusalOf`, with no render); after an approval that kept no file the renderer is asked again with that approval's lock, so the size is told too. A file's name is the quarter, the basis and the version (`2025-q2-gross-v1.xlsx`), with no client name (D11). The lock's day is the UTC date of the approval time (`fileLockOf`, shared with the preview). Telemetry is three log events with no business content: `report_file.made` (format, code, template version, render time), `report_file.refused` (reason) and `report_file.downloaded`.

**S8 (the download in the preview), read on 2026-12-09.** The HTML Living Standard as last updated on 2026-12-09 (the sandboxing flags of a frame and the source snapshot of a navigation), and the reference pages of MDN for the `iframe` element (modified 2026-10-01) and for `URL.createObjectURL` (modified 2025-07-23).

- A page with no server offers generated bytes as a file by wrapping them in a `Blob`, taking an object URL for it, and clicking an `a` element whose `href` is that URL and whose `download` attribute is the file's name. The URL stays valid until it is revoked, so the helper revokes it once the click has been handed over. `apps/web/src/lib/download.ts` (`downloadBytes`) is the one place that does this; the monitoring export's `downloadText` now calls it.
- A sandboxed frame carries the sandboxed downloads flag unless its `sandbox` attribute lists `allow-downloads`; with the flag set a navigation does not allow downloading, whether a person clicked the link or script did, and the page is told nothing. So the page words its result as "Download started", never as a file that arrived, and Look inside (S9) shows the same bytes on the page.
- Not confirmed, because the repository cannot tell: whether the frame the hosted demo runs in lists `allow-downloads`. D13 stands for that reason.

As built in S8: the preview's approval renders the file with the renderer the API is made with (the size limit and the placeholder of config) and holds the bytes with the package in the page's memory; a parity test compares what the session lists and serves with what the shared renderer gives for the same content, templates and lock, by hash. The preview has no separate reporting chunk to measure: the app is one entry chunk and the simulation one shim chunk, and the session log holds both sizes before and after. The simulated package routes now also answer 404 for a package that holds a position behind a wall the reader is outside (the wall half of D11), by the rule the other simulated routes ask a wall with.

As built in S9: Look inside asks the file route for the same bytes Download gets and reads them back on the page with the product's own reader, so it works where a download is not possible, and each such read is on the audit trail as a download. Only the workbook's inflater moved to `apps/web/src/lib/inflate.ts`; the one the simulated PDF reader uses stays in `preview/`. A sheet left open is read anew for whoever takes the page over in the prototype's user switch, under that person's name.

## As built: Group A (2026-12-09)

- Slices S1 to S10 are built: an approved gross package of content version 2 becomes one Excel workbook, made inside the approval's transaction, kept in `rpt.report_file` with its SHA-256, served to whoever reads the package and every position in it, each download audited. The preview keeps and serves the same bytes, and the demo opens on a Released package with its file.
- Numbers used: migrations 0027 (the wall on reading a package) and 0028 (the kept file), not the 0029 and 0030 the specification's section 7 named: 0026 to 0028 were names of other specifications and never written. The two were first written as 0026 and 0027 and renumbered on 2026-12-09, when issue 41's `0026_relationships.sql` landed on `main` first. `docs/18` section 18, `docs/14` section 14, capability row F13.
- D16 as built after the review: a client's share of NAV is rounded half up to the cent once, where the snapshot writes it, so the content, its hash, `QA-CLI-01` and the file hold one figure. A cell the writer refuses ends the approval with a 422 (`report-file-not-writable`) that names the cell and never its value; the package stays In review.
- D6 as built after the review: the lint holds a label to 40 characters whatever the file states, to five words, and refuses the end of a sentence anywhere in it. A short clause with no point is still told from a label only by a person reading the file; the hash of every template version is held by a test, so a change is seen in review.
- D17 as built after the review: the wall also covers the positions a content's prior release is keyed by, in `pb.content_lines_visible` and in the preview.
- Left for Group B: with the way back of D18, a file of an earlier approval must stop being read through the package as it is now (the read rule of `rpt.report_file` passes the file of the current approval only, with a matrix case). Not reachable before a package can be sent back.

## As built: Group G (2026-12-09)

- Slices S35 to S37 are built ahead of groups B to F, for the showing: operations issue the weekly report of a date (`rpt.weekly_issue`, `docs/18` section 23), and an issue keeps a workbook and a PDF (`weekly_workbook` and `weekly_pdf`, version 1), made in the issue's transaction and kept in `rpt.report_file`. S38 (the missing sections) is not built. Nothing here leans on groups B to F: no review copy, no disclosure library (the one note's sentence lives in `reporting.weeklyNotes`), no distribution log.
- Numbers used: migrations 0029 (the issue) and 0030 (a kept file may be a PDF), not those the specification's section 7 named. `docs/18` section 23; sections 19 to 22 stay free for groups B to F.
- D29 as built after the review: beside its lines the content lists every commitment a notice in it is read through (`commitments`), and an issue and its files are read only by whoever reads each one (`pb.content_commitments_visible`, under `core.commitment`'s own row-level security), so a client's separate account follows its client (SEC-5.2, SEC-5.4). The system actor reads every issue, as it reads every package.
- The content carries the word for a pooled IRR that is not meaningful (`words.irrNotMeaningful`, from `irr.displayShortPeriodAs`), and both files print it in that cell: what the page shows and the report's own footnote names. A missing figure stays the placeholder.
- The PDF has no number format, so its binder rounds a figure half up, in decimal arithmetic, to the places the workbook's style of the same kind shows (two; a rate as a percentage to two). The content and the workbook's cells keep every stored digit.
- A name the PDF writer cannot write (its text is WinAnsi and no face is embedded), or a figure wider than its column, ends the issue with a 422 that names the position, as an approval ends on a cell a workbook cannot keep. Open: an issue kept with its workbook when the PDF alone cannot be written needs a stored reason for the Files card; until then one such name blocks every issue that names it.
- As the builders left it: the pooled figures are the one row of a table, never fields (a missing figure would move a fixed cell's style, D8), and a multiple takes the money style (the writer has no other two-place format).

## As built: Group D, S20 to S23 (2026-12-09)

- S20 and S22: two writers with no dependency, `@pb/docx` (measures in twentieths of a point) and `@pb/pptx` (in EMU), each with a layout reader, on the zip and XML layer they share with `@pb/xlsx` (`@pb/xlsx/package`, `@pb/xlsx/opc`). A grid of text boxes stands in for a table on a slide (D22). S21 and S23 are the two parts below.
- Numbers: migration 0031 (`rpt.report_file.vehicle_ref`, and `docx` and `pptx` in the format check). No other number.
- After the review, a figure in a document's table is measured in Helvetica, which has Arial's metrics and is at least as wide as Calibri for every character a figure prints, at the cell's 9 points against its column less the cell margins. One that does not fit on one line refuses the approval with the 422 of Group A, naming the section, the position, the row and the column. A money column of 12 characters holds up to 99,999,999.99 and its negative; a wider one needs a later template version.
- After the review, a line with no End NAV draws neither bar nor frame on the deck (the frame's width joins what the data may move), so a missing figure never reads as zero; a figure of zero draws an empty frame.
- After the review, a read of an approved package that kept no file tells no reason, and never fails, when the templates of today cannot render its content; the API lists file codes in the C collation, as the preview does.
- Open: the deck cuts words by a count of characters, not by measured width, so a long name in capitals can wrap onto the row below. S24 to S26 are not built: no realization boxes, and every client gets the same files.

## As built: Group D, S21 (2026-12-09)

- An approved gross package keeps, beside its workbook, one Word document for each vehicle of its content (`vehicle_quarterly_document`, version 1, `"per": "vehicle"`), each holding only that vehicle's lines, shares, notes and names. One renderer (`packageFilesRenderer`) makes every file of an approval in its one transaction; one table keeps them; one route serves them; one Files card lists them.
- Which vehicle a file is for is the vehicle's place among the content's vehicles, counted from 1 in the order the content's lines first name each (`rpt.report_file.vehicle_ref`, migration 0031, classified internal; the route's `?vehicle=`; the file name's `-vehicle-1`). A place and never a name or an id: the content names a vehicle only by its name, a vehicle held for one client may be named after that client (D11), and the content hash on the row fixes the content, so the place fixes the vehicle. Set aside: a vehicle id in the content, which would change the content's version and its hash for nothing a file prints.
- One file per package, code, vehicle and approval, with "no vehicle" as one value (a unique index that does not tell nulls apart). Migration 0031 also names `pptx`, so the deck of S23 needs no migration.
- Which templates a package gets beside the one its content names: the highest version serving the content's basis of every other package template (the rule the weekly issue already uses). This stands in for the client report specs of D24 (S25, not built): every client gets the same files.
- A name the document writer refuses (a tab, a line break) ends the approval with the 422 of Group A (`report-file-not-writable`), in a sentence that names the section, the row and the position and never the text, as Group A named the cell and Group G the place. The workbook, which would keep such text, is not kept either: the files of an approval are one step. Nothing is cleaned.
- A vehicle named in the query in any way but its place is the route's 400 for a bad query, answered before anything is looked for and the same for a package nobody holds; a well-formed place with no file, a document asked for with no vehicle and the workbook asked for with one are the 404 of every file that is not the reader's.
- A vehicle of any kind the content holds lines for gets the same document: nothing branches on a credit vehicle (D32). The change log, the findings and the people of the gate are in no document (D9, held by the marker test).
- D8 in the document's terms: the geometry snapshot (page, font, each block's style or its table's grid), the layout lock (changed figures, an added and a removed line give the same geometry) and the token-fill snapshot with the committed hash; the same content gives the same bytes twice.
- Look inside draws a document's headings, paragraphs and tables in the file's order from `readDocumentLayout`; the page it would print on is not drawn. Not confirmed here, as for the workbook: that a desktop word processor opens the file; a second reader opened it in the build session.
- Without Groups B, C, E and F: no realization boxes (S24) and no commentary (S34) are in the document, and a file of an earlier approval is still only hidden by the read of the current approval (Group A's note).

## As built: Group D, S23 (2026-12-09)

- An approved gross package also keeps one summary deck (`client_summary_deck`, version 1, format `pptx`), of no vehicle, made by the same renderer in the same transaction, kept in the same table and served by the same route with its own media type. The files are made in the order workbook, documents, deck and listed by code, so the deck stands second on the Files card. No migration.
- A sheet of the template is a slide. Its blocks are laid on rows of one height from the template's `slide` (size, margins, row height, in EMU); a table's lines past the slide's rows continue on a further slide laid out as the first. The lint refuses a deck template whose columns or rows do not fit its slide.
- A bar is drawn for a money column the template names: a track of fixed frame and, over it, a bar whose width is the line's share of the largest positive figure of the column, in decimal arithmetic, rounded half up; a bar of no width for a figure not above zero, and neither bar nor frame for a missing one. Only the widths of the bar and its frame follow the figures (the layout lock holds every other frame).
- A mark's state is a token of the content (`line.markStatus`: no End NAV is "No mark", the stale-mark footnote is "Carried forward", else "Current mark"), drawn as a square of fixed frame in the state's colour before the word. The words are in `words.ts`; nothing is computed that the content does not already say.
- Colours: the template's `colors` maps each role a deck uses (text, muted, panel, track, bar, the three mark states) to a key of `config/brand.json`, a closed list the lint checks; the renderer resolves them at start. No colour is a literal in code.
- One rule for text that does not fit, written in `deck-page.ts`: a box holds a whole number of characters by its width and its text size; a name longer than that is cut to one fewer and ends with an ellipsis; a figure is never cut, and one wider than its column refuses the approval with the 422 of Group A, naming the slide, the row and the column and never the value. Nothing shrinks and no box resizes.
- D8 in the deck's terms: the geometry snapshot (every fixed shape's frame, fill and anchor, and one row's shapes with what may vary), the layout lock (changed figures, one line, no line and twenty lines keep every fixed frame; a bar's frame keeps its offset and height; a marker does not move), the token-fill snapshot with the committed hash, and the same bytes twice. Every figure read back from the slides equals the content's.
- Look inside draws each slide at scale from `readDeckLayout`, a tab per slide: each rectangle with the file's fill and each text box with its text at the file's offset and extent. The deck's font is not loaded, so a box clips its own text on the screen. A second reader opened the deck in the build session; that a desktop program opens it is not confirmed here.
- Departures from the specification, each because a figure in a file must be the content's own decimal string: the bars are by position, not by vehicle, and the summary slide prints no total (the content holds no totals until S16); there is no top-movers slide and no commentary (S34), and no realization boxes (S24). Which files a client gets is still the rule of S21 (S25 not built).

## As built: S38 (2026-12-10)

- The pipeline section is the pipeline as its reader reads it, under their own row-level security on `deal.opportunity` (roles and the wall on a deal), on the as-of date. Set aside: a role gate of the API like the pipeline routes', which would make the page differ from the database's rule; so a platform admin's page holds the section too.
- A deal received after the as-of date is not in it. Its stage is the last move of `deal.opportunity_stage_history` made on or before that day (the move's UTC date, as the pipeline page dates a stage), and before any move the stage it was received in. The history records the first stage as a row from none to Sourced, made when the deal is entered. Set aside: the stage on record now, which shows a deal as it is today in a report of an earlier date.
- Each live stage, Sourced to Closing, has a count, one total of recorded targets per currency (never two currencies added) and a count of deals with none; a target not recorded is the placeholder, never zero. Set aside: one total in one currency, which needs a rate the report does not hold.
- A live deal is one line: name, company, sponsor, the deal type's label, stage, target and currency, days in stage, and aging past `pipeline.stageAgingDays` by the pipeline page's rule (more days than the guide). A missing aging for a live stage is a configuration problem naming it.
- The moves are the closes and passes of the `reporting.pipelineActivityDays` (7) days that end on the as-of date, that day included, so issues a week apart tile the days. Set aside: the seven days before it, which leave a deal settled on the as-of date in no issue.
- A pass shows its reason's label only while the pass is the deal's last move: a reopen clears the reason and the history keeps only a note. Set aside: the reason on record whatever came after, which could print one that is no longer the deal's.
- The schedule of investments is one line per position held, under its vehicle in byVehicle's order, by number, each figure the position's own result as the report computes it once; the lines tie to byVehicle by the calc's rule. Set aside: figures worked out again for the schedule.
- The content (version 2) lists every deal its pipeline names under `opportunities`. Migration 0033 (the next free number after main's 0031 and Group B's 0032) adds `pb.content_opportunities_visible` to the read and insert policies of `rpt.weekly_issue`, and the guard refuses a pipeline that names a deal not listed or a version other than 1 or 2. Files follow their issue, unchanged; version 1 is read as before. Set aside: reading the deals out of the report in SQL, which ties the policy to the report's shape.
- Open: a sponsor's name is kept as the issuer read it ("Not visible" otherwise), as in a package; a wall on a sponsor is not asked of an issue's reader.
- The page (S38b) lays both sections out from the report's own figures, for the live report and an issue alike: nothing is added up, a vehicle's row in the schedule is its byVehicle row, and the total is the summary. A missing figure is the placeholder with the reason the calculation proves (no contribution, no Locked valuation, the IRR flag's words); a gross IRR follows the page's one rule (NM for a short hold or several roots, otherwise the figure or the placeholder). An issue of content version 1 shows what it holds and says in one sentence that the two sections came after it. Set aside: the two sections drawn empty on such an issue, which would claim the issue found no deal and no position.
- The static preview asks an issue's deals of its reader by the pipeline of the reader's own recorded weekly report: the API assembled it under the reader's row-level security, with no role gate, for the one date the preview issues, so it names a listed deal exactly when the database lets the reader read it; no recording reads as no deal. The opening issue is the report of the operator naming the fewest positions, then the fewest deals. Set aside: the recorded answer of a deal's own page, whose role gate refuses a platform admin the database lets read.
- Version 2 of `weekly_workbook` and `weekly_pdf` (S38c) sits beside version 1 at the end of `config/report_templates.json`, each hash on record. An issue keeps the highest version of each, so a new issue (content version 2) keeps version 2, and a kept file is made again by the version `rpt.report_file` records. Version 2 refuses a content of version 1; version 1 makes a version 2 content's files byte for byte as before, printing neither section (both by test). Set aside: one template that branches on the content's version, whose hash would change under every kept file.
- The pipeline section is three sheets, Pipeline, Live deals and Closed or passed, and three sections of the PDF, because a sheet holds one table as its last block (D6, the lint); the schedule is a fourth, Schedule of investments. They follow Capital activity, in the page's order, and version 1's sheets are unchanged inside version 2. Set aside: one Pipeline sheet of three tables, which the lint refuses and a reader cannot filter.
- A stage is a row per currency of its recorded targets, its counts on the first row only, so a column of counts adds up to the deals; a stage with no recorded target is one row with no currency and the placeholder for its total. Set aside: the counts on every row, which counts a deal twice, and one total across currencies.
- A live deal's row adds its currency, its stage's guide in days and Past the guide (Yes or No). Closed or passed prints the days it covers above its table; From stage is empty for a deal recorded straight as passed, and Pass reason is empty for a close and the placeholder for a pass whose reason is no longer the deal's. Set aside: the page's one Moved column of words, which a reader cannot sort or filter.
- The schedule is one row per position, its vehicle's name on each, in byVehicle's order, with no subtotal row; an IRR that is not meaningful (a short hold or several roots) is the content's word, by the Totals sheet's rule, and any other missing IRR the placeholder. Set aside: a subtotal row under each vehicle, a second copy of the Vehicles sheet that a reader adding the column counts twice.
- A refusal of the PDF names a deal's row by its number under the table's header and a schedule line by its investment number, never a value. Set aside: the deal's name, which would put a Restricted value in the sentence.
- Not built: the subline section (no table holds a subline facility or its activity, and new figures need their own staging and approval first, D33), the credit vehicle's block and a direct loan's block (D32, the owner's direction of 2026-12-09). `docs/04` M12 says so, and a test holds all three out of the issue's content and both files.

## SEC IDs affected

SEC-2.1, SEC-2.2, SEC-5.1, SEC-5.2, SEC-5.3, SEC-5.5, SEC-5.6, SEC-8.3, SEC-8.6, SEC-9.1, SEC-9.3, SEC-9.5, SEC-9.6, SEC-10.3, SEC-10.5, SEC-11.1, SEC-11.4, SEC-16.2. The specification's section 4.11 says how each is met.

## Verification

Each slice's tests are named in its entry of the specification's section 6. The session log records the output at the close of each group.
