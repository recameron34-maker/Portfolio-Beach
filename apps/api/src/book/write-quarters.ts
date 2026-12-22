import { QUARTERLY_FIGURE_KEYS, promoteQuarterlyPerformance } from '../intake/promote.js';
import type { QuarterlyFigures } from '../intake/promote.js';
import { holderName } from './model.js';
import type { Facts, QuarterWrite } from './model.js';
import { cameFrom } from './staged.js';
import { openSuggestionsOf } from './stated-value.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * The company quarters of an approval, each through the one promotion that writes them
 * (intake/promote.ts), inside the system step. Rows of a file that speak of one quarter add up to
 * it: each writes what no row before it gave, so the trail says which row a figure came from.
 */

/** A quarter this approval has written, with what its rows have said of it. */
interface Written {
  id: string;
  said: Set<string>;
  atEntry: boolean;
}

export async function writeQuarters(work: Work): Promise<void> {
  const written = new Map<string, Written>();
  for (const row of work.approval.rows)
    for (const write of row.writes)
      if (write.what === 'quarter') await writeQuarter(work, row, write, written);
}

async function writeQuarter(
  work: Work,
  row: ApprovedRow,
  { position, periodEnd, figures, existing, atEntry: saysEntry, putsRight }: QuarterWrite,
  written: Map<string, Written>,
): Promise<void> {
  const { tx, currency, principal, at, reason, file } = work.approval;
  const key = `${position.id}|${periodEnd}`;
  const mine = written.get(key);
  const left = Object.keys(figures).filter((field) => mine?.said.has(field) !== true);
  // A row of the file that says it is the quarter at entry says so for every other one.
  const atEntry = saysEntry || mine?.atEntry === true;
  if (mine !== undefined && left.length === 0 && atEntry === mine.atEntry)
    return stands(work, row, mine.id);
  const onRecord = mine?.id ?? existing?.id ?? null;
  const said = left.includes('commentary');
  const { id } = await promoteQuarterlyPerformance(tx, work.audit, {
    label: cameFrom(file, row.sheet, row.row),
    investmentId: position.id,
    periodEnd,
    targetId: onRecord,
    figures: amountsOf(figures, left),
    currency,
    approval: { approvedBy: principal.userId, approvedAt: at, approvalReason: reason },
    // The whole lineage is named, so a figure put right never keeps the citation of a document.
    lineage: {
      sourceDocumentId: null,
      sourcePage: null,
      sourceLocator: work.locator(row),
      extractionRunId: null,
      promptVersion: null,
      modelId: null,
    },
    ...(said ? { narrative: { commentary: figures.commentary ?? null } } : {}),
    ...(atEntry || putsRight ? { atEntry: { is: atEntry, putsRight } } : {}),
    check: (found) => {
      if ((found?.id ?? null) !== onRecord) throw notWritten('A quarter');
    },
    details: {
      about: holderName(position),
      periodEnd,
      ...(said ? { narrative: ['commentary'] } : {}),
      ...work.source(row),
    },
    // Once for each position, after every quarter is written.
    suggestions: null,
  });
  written.set(key, { id, said: new Set([...(mine?.said ?? []), ...left]), atEntry });
  stands(work, row, id);
}

/** The first quarter a row is recorded as stands for it: a company may be held by several vehicles. */
function stands(work: Work, row: ApprovedRow, id: string): void {
  if (!work.figures.has(row)) work.figures.set(row, id);
}

function amountsOf(figures: Facts, fields: readonly string[]): QuarterlyFigures {
  const out: QuarterlyFigures = {};
  for (const key of QUARTERLY_FIGURE_KEYS)
    if (fields.includes(key)) out[key] = figures[key] ?? null;
  return out;
}

/** The value suggestions that rest on these quarters are worked out again (docs/18 section 14). */
export async function refreshAfterQuarters(work: Work): Promise<void> {
  const { tx, suggestions, rows } = work.approval;
  const positions = new Set(
    rows.flatMap((row) =>
      row.writes.flatMap((write) => (write.what === 'quarter' ? write.position.id : [])),
    ),
  );
  for (const id of await openSuggestionsOf(tx, [...positions]))
    await suggestions.refreshPosition(tx, work.audit, id);
}
