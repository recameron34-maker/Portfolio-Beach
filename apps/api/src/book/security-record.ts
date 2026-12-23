import type { schema, SecurityRecords, SecurityRightRow } from '@pb/db';
import { grouped } from '../common/grouped.js';
import { wordOnClasses } from '../securities/records.js';
import type {
  ClassOnRecord,
  CountOnRecord,
  Facts,
  MovementOnRecord,
  RightOnRecord,
  SecuritiesOnRecord,
  TermsOnRecord,
} from './model.js';
import { plain } from './record.js';
import { factsOfTerms } from './security-terms.js';

/* The classes of shares on record as the rows of the book are compared with them, by investment. */

/** What a right says, by the field that gives it. */
export const factsOfRight = (
  right: Pick<SecurityRightRow, 'rightType' | 'summary' | 'affectsWaterfall' | 'note'>,
): Facts => ({
  rightType: right.rightType,
  summary: right.summary,
  affectsWaterfall: right.affectsWaterfall === null ? null : String(right.affectsWaterfall),
  note: right.note,
});

/** The columns those facts fill. The type and the words are never empty; the rest a form may take out. */
export const columnsOfRight = ({
  rightType = null,
  summary = null,
  affectsWaterfall,
  note,
}: Facts): Partial<typeof schema.securityRight.$inferInsert> => ({
  ...(rightType === null ? {} : { rightType }),
  ...(summary === null ? {} : { summary }),
  ...(affectsWaterfall === undefined
    ? {}
    : { affectsWaterfall: affectsWaterfall === null ? null : affectsWaterfall === 'true' }),
  ...(note === undefined ? {} : { note }),
});

export function securitiesOnRecord(records: SecurityRecords): Map<string, SecuritiesOnRecord> {
  const terms = grouped(
    records.versions,
    (version) => version.classId,
    (version): TermsOnRecord => ({
      id: version.id,
      from: version.effectiveFrom,
      terms: factsOfTerms(version),
    }),
  );
  const movements = grouped(
    records.movements,
    (movement) => movement.securityClassId,
    (movement): MovementOnRecord => ({
      id: movement.id,
      recordKey: movement.recordKey,
      version: movement.version,
      date: movement.movementDate,
      kind: movement.movementKind,
      shares: plain(movement.shares) ?? '0',
      cost: movement.cost,
    }),
  );
  const counts = grouped(
    records.tables.flatMap(({ table, lines }) =>
      lines.map((line) => ({
        table,
        line,
        alone: lines.length === 1 && !table.isComplete,
      })),
    ),
    ({ line }) => line.securityClassId,
    ({ table, line, alone }): CountOnRecord => ({
      id: table.id,
      recordKey: table.recordKey,
      version: table.version,
      asOf: table.asOfDate,
      outstanding: plain(line.outstanding) ?? '0',
      alone,
    }),
  );
  const rights = grouped(
    records.rights,
    (right) => right.securityClassId,
    (right): RightOnRecord => ({
      id: right.id,
      recordKey: right.recordKey,
      version: right.version,
      right: factsOfRight(right),
    }),
  );
  const same = <T>(row: T): T => row;
  const versionsOf = grouped(records.versions, (version) => version.investmentId, same);
  const lists = new Map(records.classLists.map((list) => [list.investmentId, list]));
  const out = new Map<string, SecuritiesOnRecord>();
  for (const [investmentId, classes] of grouped(records.classes, (cls) => cls.investmentId, same))
    out.set(investmentId, {
      saidToBeAll: wordOnClasses({
        classes,
        versions: versionsOf.get(investmentId) ?? [],
        classList: lists.get(investmentId) ?? null,
      }).complete,
      classes: classes.map((cls): ClassOnRecord => ({
        id: cls.id,
        name: cls.shortName,
        securityType: cls.securityType,
        terms: terms.get(cls.id) ?? [],
        movements: movements.get(cls.id) ?? [],
        counts: counts.get(cls.id) ?? [],
        rights: rights.get(cls.id) ?? [],
      })),
    });
  return out;
}
