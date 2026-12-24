import type { AuditEntry } from '../db/db.service.js';
import { QUARTERLY_FIGURE_KEYS, promoteQuarters } from '../intake/promote.js';
import type { QuarterToPromote, QuarterlyFigures } from '../intake/promote.js';
import { holderName } from './model.js';
import type { Facts, QuarterWrite } from './model.js';
import { cameFrom, placeOf } from './staged.js';
import { openSuggestionsOf } from './stated-value.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * The company quarters of an approval, all of them through the one promotion that writes quarters
 * (intake/promote.ts), inside the system step. Rows of a file that speak of one quarter add up to
 * it: each writes what no row before it gave, so the trail says which row a figure came from.
 */

/** What one row writes of a quarter. */
interface Turn {
  row: ApprovedRow;
  write: QuarterWrite;
  /** The fields that no row before it gave. */
  left: string[];
  atEntry: boolean;
}

/** What the rows so far have said of a quarter, and how often it is written for them. */
interface Said {
  fields: ReadonlySet<string>;
  atEntry: boolean;
  times: number;
}

const quarterOf = (write: QuarterWrite): string => `${write.position.id}|${write.periodEnd}`;

export async function writeQuarters(work: Work): Promise<void> {
  const all = work.approval.rows.flatMap((row) =>
    row.writes.flatMap((write) => (write.what === 'quarter' ? { row, write } : [])),
  );
  const said = new Map<string, Said>();
  const turns: Turn[] = [];
  // The quarters are written together, and one that several rows add to once more for each of them.
  const rounds: Turn[][] = [];
  for (const { row, write } of all) {
    const mine = said.get(quarterOf(write));
    const left = Object.keys(write.figures).filter((field) => mine?.fields.has(field) !== true);
    // A row of the file that says it is the quarter at entry says so for every other one.
    const atEntry = write.atEntry || mine?.atEntry === true;
    if (mine !== undefined && left.length === 0 && atEntry === mine.atEntry) continue;
    const turn: Turn = { row, write, left, atEntry };
    const times = mine?.times ?? 0;
    turns.push(turn);
    (rounds[times] ??= []).push(turn);
    said.set(quarterOf(write), {
      fields: new Set([...(mine?.fields ?? []), ...left]),
      atEntry,
      times: times + 1,
    });
  }

  const ids = new Map<string, string>();
  const events = new Map<Turn, AuditEntry>();
  for (const round of rounds) {
    const promoted = await promoteQuarters(
      work.approval.tx,
      round.map((turn) =>
        toPromote(work, turn, ids.get(quarterOf(turn.write)) ?? turn.write.existing?.id ?? null),
      ),
    );
    round.forEach((turn, i) => {
      const one = promoted[i];
      if (one === undefined) return;
      ids.set(quarterOf(turn.write), one.id);
      events.set(turn, one.event);
    });
  }
  // In the order of the rows, whichever round wrote them.
  await work.audit(turns.flatMap((turn) => events.get(turn) ?? []));
  for (const { row, write } of all) {
    const id = ids.get(quarterOf(write));
    // The first quarter a row is recorded as stands for it: a company may be held by several vehicles.
    if (id !== undefined && !work.figures.has(row)) work.figures.set(row, id);
  }
}

function toPromote(work: Work, turn: Turn, onRecord: string | null): QuarterToPromote {
  const { currency, principal, at, reason, file } = work.approval;
  const { row, left, atEntry } = turn;
  const { position, periodEnd, figures, currency: putRight, putsRight } = turn.write;
  const said = left.includes('commentary');
  return {
    label: cameFrom(file, placeOf(row)),
    investmentId: position.id,
    periodEnd,
    targetId: onRecord,
    figures: amountsOf(figures, left),
    currency: row.currency ?? currency,
    putsCurrencyRight: putRight !== null,
    approval: { approvedBy: principal.userId, approvedAt: at, approvalReason: reason },
    // The whole lineage is named, so a figure put right never keeps the citation of another document.
    lineage: {
      ...work.lineage(row),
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
  };
}

function amountsOf(figures: Facts, fields: readonly string[]): QuarterlyFigures {
  const out: QuarterlyFigures = {};
  for (const key of QUARTERLY_FIGURE_KEYS)
    if (fields.includes(key)) out[key] = figures[key] ?? null;
  return out;
}

/**
 * The value suggestions that rest on these quarters are worked out again (docs/18 section 14):
 * once for each position, after every quarter is written.
 */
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
