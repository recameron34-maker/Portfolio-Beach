import { recognizeCases } from './base-cases.js';
import { ofTwelveMonths } from './how-long.js';
import { recognize } from './recognize.js';
import type { Recognition, SheetContext } from './recognize.js';
import { withSecurities } from './securities.js';
import { withEndsOfYears } from './single-quarters.js';
import type { GridTable } from './table.js';
import { withTermsApart } from './terms-in-words.js';
import { underItsTitle } from './titled-figure.js';
import { notRead, recognizeWide } from './wide.js';

/**
 * What a table with a row for each thing holds, whichever way its figures are laid out and
 * wherever they are named (decision 0041, D7 and D51). A table that was put together from one laid
 * out another way is read by the same rules.
 */
export function recognizeTable(table: GridTable, context: SheetContext): Recognition {
  const titled = underItsTitle(table, context);
  if (titled !== null && titled.ofNobody !== null && context.kind === undefined)
    return notRead(table, null, titled.ofNobody);
  const read = titled?.table ?? table;
  const found = withEndsOfYears(
    withTermsApart(
      withSecurities(
        recognizeCases(read, context) ??
          recognizeWide(read, context) ??
          ofTwelveMonths(recognize(read, context), read, context),
        read,
      ),
      read,
      context,
    ),
    read,
  );
  return titled === null ? found : { ...found, notes: [titled.note, ...(found.notes ?? [])] };
}
