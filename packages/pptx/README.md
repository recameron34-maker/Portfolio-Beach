# @pb/pptx

A dependency-free PowerPoint deck writer and layout reader for Portfolio Beach (docs/04 M14, report files; decision 0031, D22). Pure TypeScript on the zip and XML layer of `@pb/xlsx` (`@pb/xlsx/package` and `@pb/xlsx/opc`): the entry imports no runtime module, and the package never reads the wall clock, uses randomness or parses a float (it is listed with the domain packages in the lint config).

## What it does

- `writeDeck({ size, font, colors, slides })` writes a .pptx. Every measure is a whole number of English Metric Units, the unit the file stores: `EMU_PER_INCH` is 914400 and `EMU_PER_POINT` is 12700 (12192000 by 6858000 is the 16 to 9 screen).
  - `size`: `{ width, height }`, the one size of every slide.
  - `font`: the one font the deck names (1 to 31 characters), in the theme and on every run. None is embedded; a program without the font shows one of its own.
  - `colors`: the closed list of colours, token to `RRGGBB` in capitals. A fill or a run names a token; the package holds no colour of its own beyond the black, white and grey the theme's required slots are filled with.
  - `slides`: `[{ shapes }]`, at least one slide; a later shape lies over an earlier one. Every shape has `name` (the caller's handle, used once on a slide, shown in PowerPoint's selection pane), `offset: { x, y }` and `extent: { width, height }`, and lies wholly on the slide. A side of the extent may be 0.
  - A rectangle: `{ kind: 'rectangle', name, offset, extent, fill }`. A solid fill, no outline, no text. A bar of a chart is a rectangle over the rectangle that is its frame.
  - A text box: `{ kind: 'textBox', name, offset, extent, paragraphs: [{ runs: [{ text, size, bold?, color? }], align? }], anchor? }`. `size` comes from the closed list `TEXT_SIZES` (`title`, `heading`, `figure`, `body`, `small`; `textSizeOf` gives hundredths of a point); `align` is `left` (the default), `center` or `right`; `anchor` is `top` (the default), `middle` or `bottom`. Text wraps at the box's width inside `TEXT_INSET` and never resizes the box. A table is a grid of text boxes the caller lays out.
- A shape's id in the file is its place on its slide counted from `FIRST_SHAPE_ID` (2; the slide's own group is 1), so a template that keeps its order keeps its ids.
- Output is deterministic: the same input gives the same bytes. The file holds ten parts and two for each slide (content types, root relationships, the presentation, its relationships and properties, a theme, one master and one blank layout with their relationships, then each slide with its relationships) and no document properties, so no timestamp, no author and no application name.
- `DeckError` (with a `code`, the codes of `WorkbookError`) is the one error thrown. A refusal of the writer is `invalid_input`, carries `at: { slide, shape? }` (zero-based) and never repeats the text it refuses.

## What it refuses, and what it does not write

Text is one line: a tab, a line break, another control character, a lone surrogate or a character XML does not allow is refused, as is an empty run (a paragraph of no runs is an empty line). Also refused: a slide side outside 1 to 56 inches, a deck with no slide, a colour that is not six hexadecimal digits in capitals, a fill or a text colour that is not a token of the deck, a size, alignment or anchor outside its list, a text box with no paragraph, a shape with no name or with the name of another on its slide, and an offset or extent that is not a whole number or takes the shape off the slide.

Not written: native charts, images, notes pages, animations, tables, groups, outlines, placeholders, a slide background other than white.
