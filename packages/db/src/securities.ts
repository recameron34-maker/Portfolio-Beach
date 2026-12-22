import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from './context.js';
import * as schema from './schema/index.js';

/*
 * The queries of the securities a position holds in its company (decision 0035, slice S9). They
 * run inside the caller's transaction, so row-level security decides what they return: a reader
 * outside a position's wall, or a role that reads no securities record, gets nothing (the policies
 * of migrations 0060 to 0062). Every query is of one position: records are entered through a
 * position and walled by it (D21), and none is read across positions. The rules read Current
 * versions only (docs/18 section 24); the history of a class reads every version.
 */

export type SecurityClassRow = typeof schema.securityClass.$inferSelect;
export type SecurityClassVersionRow = typeof schema.securityClassVersion.$inferSelect;
export type SecurityRightRow = typeof schema.securityRight.$inferSelect;
export type CapitalTableRow = typeof schema.capitalTable.$inferSelect;
export type CapitalTableLineRow = typeof schema.capitalTableLine.$inferSelect;
export type CapitalEventRow = typeof schema.capitalEvent.$inferSelect;
export type HoldingMovementRow = typeof schema.holdingMovement.$inferSelect;
export type VehicleInterestRow = typeof schema.vehicleInterest.$inferSelect;
export type ClassListStatementRow = typeof schema.classListStatement.$inferSelect;

/** A Current capitalization table with its lines. */
export interface CapitalTableRecord {
  table: CapitalTableRow;
  lines: CapitalTableLineRow[];
}

/** Every record entered through one position that its rules read: Current versions only. */
export interface PositionSecurityRecords {
  /** Every class entered through the position, by short name and then id. */
  classes: SecurityClassRow[];
  /** The Current versions of those classes, by class and then effective date. */
  versions: SecurityClassVersionRow[];
  /** The Current rights of those classes, by class, type and then record. */
  rights: SecurityRightRow[];
  /** The Current tables, earliest first, each with its lines. */
  tables: CapitalTableRecord[];
  events: CapitalEventRow[];
  movements: HoldingMovementRow[];
  vehicleInterests: VehicleInterestRow[];
  /** The latest word on whether those classes are all the company has; null when nobody has said. */
  classList: ClassListStatementRow | null;
}

const CURRENT = 'Current';

/** The Current records of a position's securities, as the caller may read them. */
export async function loadPositionSecurities(
  tx: Tx,
  investmentId: string,
): Promise<PositionSecurityRecords> {
  const s = schema;
  const classes = await tx
    .select()
    .from(s.securityClass)
    .where(eq(s.securityClass.investmentId, investmentId))
    .orderBy(asc(s.securityClass.shortName), asc(s.securityClass.id));
  const versions = await tx
    .select()
    .from(s.securityClassVersion)
    .where(
      and(
        eq(s.securityClassVersion.investmentId, investmentId),
        eq(s.securityClassVersion.state, CURRENT),
      ),
    )
    .orderBy(
      asc(s.securityClassVersion.classId),
      asc(s.securityClassVersion.effectiveFrom),
      asc(s.securityClassVersion.version),
    );
  const rights = await tx
    .select()
    .from(s.securityRight)
    .where(and(eq(s.securityRight.investmentId, investmentId), eq(s.securityRight.state, CURRENT)))
    .orderBy(
      asc(s.securityRight.securityClassId),
      asc(s.securityRight.rightType),
      asc(s.securityRight.recordKey),
    );
  const tableRows = await tx
    .select()
    .from(s.capitalTable)
    .where(and(eq(s.capitalTable.investmentId, investmentId), eq(s.capitalTable.state, CURRENT)))
    .orderBy(asc(s.capitalTable.asOfDate), asc(s.capitalTable.recordKey));
  const lines =
    tableRows.length === 0
      ? []
      : await tx
          .select()
          .from(s.capitalTableLine)
          .where(
            inArray(
              s.capitalTableLine.capitalTableId,
              tableRows.map((t) => t.id),
            ),
          )
          .orderBy(asc(s.capitalTableLine.securityClassId));
  const events = await tx
    .select()
    .from(s.capitalEvent)
    .where(and(eq(s.capitalEvent.investmentId, investmentId), eq(s.capitalEvent.state, CURRENT)))
    .orderBy(asc(s.capitalEvent.eventDate), asc(s.capitalEvent.recordKey));
  const movements = await tx
    .select()
    .from(s.holdingMovement)
    .where(
      and(eq(s.holdingMovement.investmentId, investmentId), eq(s.holdingMovement.state, CURRENT)),
    )
    .orderBy(asc(s.holdingMovement.movementDate), asc(s.holdingMovement.recordKey));
  const vehicleInterests = await tx
    .select()
    .from(s.vehicleInterest)
    .where(
      and(eq(s.vehicleInterest.investmentId, investmentId), eq(s.vehicleInterest.state, CURRENT)),
    )
    .orderBy(asc(s.vehicleInterest.asOfDate), asc(s.vehicleInterest.recordKey));
  const [classList] = await tx
    .select()
    .from(s.classListStatement)
    .where(eq(s.classListStatement.investmentId, investmentId))
    .orderBy(desc(s.classListStatement.sequence))
    .limit(1);
  return {
    classes,
    versions,
    rights,
    tables: tableRows.map((table) => ({
      table,
      lines: lines.filter((line) => line.capitalTableId === table.id),
    })),
    events,
    movements,
    vehicleInterests,
    classList: classList ?? null,
  };
}

/** A class with every version of its terms and of its rights, oldest first. */
export interface SecurityClassHistory {
  cls: SecurityClassRow;
  versions: SecurityClassVersionRow[];
  rights: SecurityRightRow[];
}

/** A class and its whole history, or null when the caller cannot read it. */
export async function loadSecurityClassHistory(
  tx: Tx,
  classId: string,
): Promise<SecurityClassHistory | null> {
  const s = schema;
  const [cls] = await tx.select().from(s.securityClass).where(eq(s.securityClass.id, classId));
  if (cls === undefined) return null;
  const versions = await tx
    .select()
    .from(s.securityClassVersion)
    .where(eq(s.securityClassVersion.classId, classId))
    .orderBy(asc(s.securityClassVersion.version));
  const rights = await tx
    .select()
    .from(s.securityRight)
    .where(eq(s.securityRight.securityClassId, classId))
    .orderBy(
      asc(s.securityRight.rightType),
      asc(s.securityRight.recordKey),
      asc(s.securityRight.version),
    );
  return { cls, versions, rights };
}

/** The names of the people named, read once; a person the caller cannot read is left out. */
export async function loadPeopleNames(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const people = await tx
    .select({ id: schema.appUser.id, name: schema.appUser.displayName })
    .from(schema.appUser)
    .where(inArray(schema.appUser.id, wanted));
  return new Map(people.map((p) => [p.id, p.name]));
}
