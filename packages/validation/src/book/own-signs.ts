import type { BookFinding, BookKind } from '@pb/contracts';
import { D } from '@pb/calc';
import { columnWords } from './columns.js';
import { bookField } from './kinds.js';
import type { Filled } from './positions.js';
import { say, upper } from './say.js';
import { signsOfHeading } from './sign-words.js';
import type { SignsSaid } from './sign-words.js';
import type { TableColumn } from './table.js';

/*
 * The type of each amount of a list that says itself what its signs mean (decision 0041, D51;
 * `sign-words.ts` reads the words). The amounts stay as they are written, so a total under them
 * still adds up, and the type goes with each.
 */

const TYPES = { paid: 'flow_type.contribution', back: 'flow_type.distribution' } as const;
const NAMES = { paid: 'contributions', back: 'distributions' } as const;

interface Row {
  values: Map<string, Filled>;
}

/** Gives each amount of a list without types the one its sign says, and what is to be said of it. */
export function takeOwnSigns(
  kind: BookKind,
  rows: readonly Row[],
  column: TableColumn | null,
  around: SignsSaid | undefined,
): BookFinding | null {
  const type = bookField(kind, 'flowType');
  if (kind !== 'cash_flow' || type === undefined || column === null) return null;
  const own = signsOfHeading(column.heading.text);
  const signs = own ?? around;
  if (signs === undefined) return null;
  const amounts = rows.flatMap(({ values }) => {
    const { value = null, cell = null } = values.get('amount') ?? {};
    return value === null ? [] : [{ values, cell, isBelow: D(value).isNegative() }];
  });
  const [first] = amounts;
  if (first === undefined) return null;
  for (const { values, cell, isBelow } of amounts)
    values.set('flowType', {
      field: type,
      value: TYPES[isBelow ? signs.below : signs.above],
      cell,
    });
  const says =
    own === null && around !== undefined
      ? `${upper(around.from)} says "${around.value}", so`
      : `${upper(columnWords(column))} says which way the money went:`;
  return say(
    'signs_said',
    'note',
    `${says} amounts above zero are read as ${NAMES[signs.above]}, and amounts in brackets or with a minus as ${NAMES[signs.below]}.`,
    'flowType',
    first.cell,
  );
}
