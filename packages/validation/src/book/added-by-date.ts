import type { BookFinding } from '@pb/contracts';
import { fieldsOfHeading } from './headings.js';
import { bookField } from './kinds.js';
import { inSentence, say } from './say.js';
import type { TableColumn } from './table.js';

/*
 * A chart's figures (decision 0041, D51): "Fair value by sector", a row for each sector and a
 * column for each quarter. Each of them is a sum over investments, and no record of one.
 */

/** What investments are added up by, and what no record with a value is named by. */
const GROUPS: ReadonlySet<string> = new Set(['sponsor', 'sector', 'geography', 'dealType']);
const NAMES: readonly string[] = ['company', 'fund', 'vehicle', 'investmentNumber'];

/** Says that a table with a column for each date only adds up, by what its other columns give. */
export function addedByDate(plain: readonly TableColumn[]): BookFinding | null {
  const fields = plain.flatMap(({ heading }) => {
    const found = [...fieldsOfHeading('holding', heading), ...fieldsOfHeading('mark', heading)];
    return found.filter(({ strength }) => strength === 'strong').map(({ field }) => field ?? '');
  });
  const group = fields.find((field) => GROUPS.has(field));
  if (group === undefined || fields.some((field) => NAMES.includes(field))) return null;
  // "Sponsor | Name | Q1-26" has the names in a column that does not say of what they are.
  if (plain.length > 1) return null;
  const by = inSentence(bookField('holding', group)?.label ?? group);
  return say(
    'added_up',
    'note',
    `It adds the figures up by ${by} at each date, without a line for each investment, so there is nothing to record from it.`,
  );
}
