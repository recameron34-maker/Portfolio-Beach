import { normalizeName } from '../linking.js';
import type { GridTable } from './table.js';
import { footnoteMark } from './values.js';

/*
 * The mark of a footnote behind the name of a deal or a person (decision 0041, D51): "Demo Heron
 * (1)" over a line "(1) Ticket could go to 50". Such a name is free text, in which "(1)" can as
 * well be part of it, so the mark goes only where the sheet has the note to it.
 */

/** A mark at the beginning of a line that says something behind it. */
const NOTE =
  /^(\((?:1?\d|20|[a-z])\)|\[(?:1?\d|20|[a-z])\]|[*\u2020\u2021\u00b9\u00b2\u00b3\u2070-\u2079])\s*[^\s*]/i;

/** The marks the notes around a table begin with. */
function marksOfNotes({ grid, top, end }: GridTable): ReadonlySet<string> {
  const marks = new Set<string>();
  for (const row of grid.rows.slice(top, end)) {
    const first = row.find(({ kind }) => kind !== 'empty');
    const mark = NOTE.exec(first?.text.trim() ?? '')?.[1];
    if (mark !== undefined) marks.add(mark.toLowerCase());
  }
  return marks;
}

/**
 * The marks behind the names of a column that are only those of notes. None where a name without
 * its mark is the name of another row too: then the mark tells the two apart.
 */
export function marksOfNames(table: GridTable, names: Iterable<string>): ReadonlySet<string> {
  const marks = marksOfNotes(table);
  if (marks.size === 0) return marks;
  const seen = new Map<string, string>();
  for (const text of names) {
    const whole = text.trim();
    const name = normalizeName(whole.slice(0, whole.length - (footnoteMark(whole)?.length ?? 0)));
    const other = seen.get(name);
    if (other !== undefined && other !== whole) return new Set();
    seen.set(name, whole);
  }
  return marks;
}
