import { contentsOf, isCompanyLike, isFundLike } from './contents.js';
import { bookField } from './kinds.js';
import type { FileNames } from './names.js';
import type { Recognition } from './recognize.js';
import { IDENTITY } from './sections.js';
import type { GridTable } from './table.js';

/**
 * The column that names what each row is of, when no heading says so: "Description" over the
 * names of companies another sheet lists, or over names with the form of a fund. It is taken
 * only when most of its cells bear it out; anything else is left for the person to say.
 */
export function nameByContents(
  table: GridTable,
  recognition: Recognition,
  names: FileNames,
): Recognition {
  const { kind, columns } = recognition;
  if (kind === null) return recognition;
  const identity = IDENTITY[kind];
  const isInvestment = identity.includes('company') || identity.includes('fund');
  if (!isInvestment || columns.some(({ field }) => field !== null && identity.includes(field)))
    return recognition;
  const contents = contentsOf(table);
  for (const use of columns) {
    if (use.strength === 'given' || (use.field !== null && use.field !== 'note')) continue;
    const texts = [...(contents.get(use.column.index)?.texts ?? [])];
    const count = (is: (name: string) => boolean): number => texts.filter(is).length;
    const known = count((name) => names.has('company', name) || names.has('fund', name));
    const formed = count((name) => isCompanyLike(name) || isFundLike(name));
    if (texts.length === 0 || Math.max(known, formed) * 2 < texts.length) continue;
    const funds = count((name) => names.has('fund', name) || (known === 0 && isFundLike(name)));
    const wanted = funds * 2 > texts.length ? ['fund', 'company'] : ['company', 'fund'];
    const field = wanted.find((key) => bookField(kind, key) !== undefined);
    if (field === undefined) return recognition;
    const { unknown: _known, ...rest } = use;
    const read = { ...rest, field, strength: 'weak' as const, reason: null, either: true as const };
    return {
      ...recognition,
      loose: [...recognition.loose, field],
      missing: recognition.missing.filter((key) => !identity.includes(key)),
      columns: columns.map((other) => (other === use ? read : other)),
    };
  }
  return recognition;
}
