import { randomUUID } from 'node:crypto';
import { eq, inArray, max, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { schema } from '@pb/db';
import type {
  CapitalTableLineRow,
  CapitalTableRow,
  HoldingMovementRow,
  SecurityClassVersionRow,
  SecurityRightRow,
} from '@pb/db';
import { inChunks } from '../common/batch.js';
import { compareText } from '../common/order.js';
import type {
  CountWrite,
  Facts,
  HeldWrite,
  RightWrite,
  SecurityClass,
  SecurityWrite,
  TermsWrite,
  Text,
} from './model.js';
import { rightKey } from './plan-security-rights.js';
import { columnsOfRight } from './security-record.js';
import { columnsOfTerms } from './security-terms.js';
import { cameFrom, placeOf } from './staged.js';
import { asNew, notWritten } from './work.js';
import type { ApprovedRow, NewFact, Work } from './work.js';
import { columnsOf, patchOf, sure } from './write-parties.js';
import type { To } from './write-parties.js';

/*
 * What rows say of the classes of a company (decision 0041, D21). The classes come first, because
 * the terms of one may name another; then the terms, what is held, the counts and the rights. All
 * but the class itself are kept as versions (docs/18 section 24): a correction is the next version
 * of the record it puts right, with everything the row does not speak of carried over, and the one
 * it replaces stays as it was. Nothing is deleted: a figure that a form takes out is withdrawn.
 */
export async function writeSecurities(work: Work): Promise<void> {
  const { tx, file, rows } = work.approval;
  if (!rows.some(({ kind }) => kind === 'security' || kind === 'security_right')) return;
  const f = schema.intakeFile;
  const [received] = await tx.select({ by: f.receivedBy }).from(f).where(eq(f.id, file.id));
  if (received === undefined) throw notWritten('The file');
  const writer = new Writer(work, received.by ?? work.approval.principal.userId);
  await writer.classes();
  await writer.terms();
  await writer.holdings();
  await writer.counts();
  await writer.rights();
}

const CLASS: To<typeof schema.securityClass> = {
  securityClass: (v) => ({ shortName: sure(v) }),
  securityType: (v) => ({ securityType: sure(v) }),
};
/** How the facts of a class fill the columns of its table (write-parties.ts). */
export const CLASS_FACTS = { 'mon.security_class': CLASS };

/** A table of versions, as far as the versions of all four are alike. */
type Versioned = PgTable & { id: PgColumn };
type VersionRow = SecurityClassVersionRow | HoldingMovementRow | CapitalTableRow | SecurityRightRow;

/** What each version has of its own: who wrote it, where it came from and what became of it. */
const ITS_OWN = [
  'id',
  'version',
  'state',
  'revisionReason',
  'withdrawnReason',
  'sourceDocumentId',
  'sourcePage',
  'sourceLocator',
  'sourceNote',
  'intakeRowId',
  'extractionRunId',
  'promptVersion',
  'modelId',
  'enteredBy',
  'changedBy',
  'approvedBy',
  'approvedAt',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
  'rowVersion',
] as const;

/** What a version hands on to the one that takes its place. */
function carried<R extends VersionRow>(row: R): Omit<R, (typeof ITS_OWN)[number]> {
  const out: Partial<R> = { ...row };
  for (const column of ITS_OWN) delete out[column as keyof R];
  return out as Omit<R, (typeof ITS_OWN)[number]>;
}

interface By<W> {
  row: ApprovedRow;
  write: W;
}
/** A version of the terms or of a right: what one row, or several of one file, say of it together. */
interface Together<W> {
  first: By<W>;
  /** Each row with what no row before it said. */
  said: { row: ApprovedRow; facts: Facts }[];
  facts: Facts;
}

/** The shortest reason a withdrawal is kept with (migration 0060). */
const SHORTEST_REASON = 3;
const LONGEST_REASON = 500;

class Writer {
  constructor(
    private readonly work: Work,
    private readonly enteredBy: string,
  ) {}

  private writesOf<K extends SecurityWrite['what']>(
    what: K,
  ): By<Extract<SecurityWrite, { what: K }>>[] {
    const out: By<Extract<SecurityWrite, { what: K }>>[] = [];
    for (const row of this.work.approval.rows)
      for (const write of row.writes)
        if (write.what === what)
          out.push({ row, write: write as Extract<SecurityWrite, { what: K }> });
    return out;
  }

  /* ---- What every version of a record is kept with ---- */

  /** Where it came from and who let it in (SEC-9.4, SEC-5.6). */
  private from(row: ApprovedRow) {
    const { file, principal, at } = this.work.approval;
    return {
      ...this.work.lineage(row),
      sourceNote: cameFrom(file, placeOf(row)),
      intakeRowId: row.stagedId,
      enteredBy: this.enteredBy,
      approvedBy: principal.userId,
      approvedAt: at,
    };
  }

  /** Prices and costs of a class are in the currency of the investment, which its rows agree with. */
  private currencyOf(row: ApprovedRow): string {
    return row.currency ?? this.work.approval.currency;
  }

  private at(cls: SecurityClass) {
    return { investmentId: cls.position.id, portfolioCompanyId: cls.position.company.id };
  }

  /** Why the record has another version now: what the person said, else the row that says so. */
  private reason(row: ApprovedRow, shortest = 1): string {
    const { given, file } = this.work.approval;
    const said = given?.trim() ?? '';
    return (said.length >= shortest ? said : cameFrom(file, placeOf(row))).slice(0, LONGEST_REASON);
  }

  /** The version of a record that a row writes: its first, or the one after the version it replaces. */
  private next(row: ApprovedRow, replaces: { recordKey: string; version: number } | null) {
    const id = randomUUID();
    return {
      id,
      recordKey: replaces?.recordKey ?? id,
      version: (replaces?.version ?? 0) + 1,
      revisionReason: replaces === null ? null : this.reason(row),
      ...this.from(row),
    };
  }

  /** The versions that are replaced, in full, set aside for the ones that follow them. */
  private async setAside<R extends VersionRow>(
    table: Versioned,
    ids: readonly string[],
    what: string,
  ): Promise<ReadonlyMap<string, R>> {
    const { tx } = this.work.approval;
    const out = new Map<string, R>();
    for (const batch of inChunks(ids)) {
      const rows = (await tx
        .select()
        .from(table)
        .where(inArray(table.id, batch))) as unknown as R[];
      for (const row of rows) out.set(row.id, row);
      const done = await tx.execute(
        sql`update ${table} set state = 'Superseded' where ${inArray(table.id, batch)} and state = 'Current' returning id`,
      );
      if (done.rows.length !== batch.length) throw notWritten(what);
    }
    return out;
  }

  /** A figure its form takes out: withdrawn with the reason, and nothing takes its place. */
  private async takeOut(table: Versioned, id: string, row: ApprovedRow, what: string) {
    const done = await this.work.approval.tx.execute(
      sql`update ${table} set state = 'Withdrawn', withdrawn_reason = ${this.reason(row, SHORTEST_REASON)}
           where ${table.id} = ${id}::uuid and state = 'Current' returning id`,
    );
    if (done.rows.length !== 1) throw notWritten(what);
  }

  /** The record a row became, and with it every row that spoke of the version it replaces. */
  private became(said: readonly { row: ApprovedRow }[], id: string, replaced: Text): void {
    const { figures, approval } = this.work;
    for (const { row } of said) figures.set(row, id);
    if (replaced === null) return;
    for (const row of approval.rows)
      if (row.figure === replaced && !figures.has(row)) figures.set(row, id);
  }

  /** Rows of one file that speak of one record, as the one version they make. */
  private together<W extends TermsWrite | RightWrite>(
    writes: readonly By<W>[],
    keyOf: (write: W) => string,
    factsOf: (write: W) => Facts,
  ): Together<W>[] {
    const out = new Map<string, Together<W>>();
    for (const by of writes) {
      const key = keyOf(by.write);
      const one = out.get(key) ?? { first: by, said: [], facts: {} };
      out.set(key, one);
      const facts: Facts = {};
      for (const [field, value] of Object.entries(factsOf(by.write)))
        if (!(field in one.facts)) facts[field] = one.facts[field] = value;
      one.said.push({ row: by.row, facts });
    }
    return [...out.values()];
  }

  /* ---- The classes ---- */

  async classes(): Promise<void> {
    const { tx } = this.work.approval;
    const c = schema.securityClass;
    // A class comes from the row its first version comes from (migration 0060).
    const from = new Map<SecurityClass, ApprovedRow>();
    for (const { first } of this.versionsSaid())
      if (!from.has(first.write.cls)) from.set(first.write.cls, first.row);
    const opened = this.work
      .newOf('security_class')
      .map(({ entity, row }) => ({ entity, row: from.get(entity) ?? row }));
    for (const batch of inChunks(opened))
      await tx.insert(c).values(
        batch.map(({ entity, row }) => ({
          shortName: entity.name,
          securityType: '',
          ...columnsOf(CLASS, entity.facts),
          id: entity.id,
          ...this.at(entity),
          intakeRowId: row.stagedId,
        })),
      );
    for (const { entity, row } of opened)
      this.work.event('security_class.create', 'mon.security_class', entity.id, row, {
        ...asNew(entity.facts),
        ...this.at(entity),
      });
    for (const { entity, facts } of this.work.changesOf('security_class'))
      await this.correctClass(entity, facts);
  }

  private async correctClass(cls: SecurityClass, facts: readonly NewFact[]): Promise<void> {
    const c = schema.securityClass;
    const written = await this.work.approval.tx
      .update(c)
      .set(patchOf(CLASS, facts))
      .where(eq(c.id, cls.id))
      .returning();
    if (written.length !== 1) throw notWritten('A class of shares');
    this.work.changeEvents('security_class.update', 'mon.security_class', cls.id, facts);
  }

  /* ---- Its terms ---- */

  /** One version for each class and day the rows speak of: the earlier day is the earlier version. */
  private versionsSaid(): Together<TermsWrite>[] {
    return this.together(
      this.writesOf('terms'),
      ({ cls, from, replaces }) => replaces?.id ?? `${cls.id}|${from}`,
      ({ terms }) => terms,
    ).sort((a, b) => compareText(a.first.write.from, b.first.write.from));
  }

  async terms(): Promise<void> {
    const { tx } = this.work.approval;
    const v = schema.securityClassVersion;
    const versions = this.versionsSaid();
    const old = await this.setAside<SecurityClassVersionRow>(
      v,
      versions.flatMap(({ first }) => first.write.replaces?.id ?? []),
      'A class of shares',
    );
    const last = await this.lastVersions([...new Set(versions.map((x) => x.first.write.cls.id))]);
    const names = await this.namesOf(
      versions.flatMap(({ facts, first }) => [
        facts.convertsInto ?? null,
        first.write.replaces?.terms.convertsInto ?? null,
      ]),
    );
    const rows: (typeof v.$inferInsert)[] = [];
    for (const { first, facts, said } of versions) {
      const { row, write } = first;
      const { cls, from, replaces } = write;
      const before = old.get(replaces?.id ?? '');
      const version = (last.get(cls.id) ?? 0) + 1;
      last.set(cls.id, version);
      const id = randomUUID();
      this.became(said, id, replaces?.id ?? null);
      for (const by of said) this.termsEvent(id, by, { write, isFirst: by.row === row, names });
      rows.push({
        ...(before === undefined ? {} : carried(before)),
        ...columnsOfTerms(facts),
        id,
        classId: cls.id,
        version,
        revisionReason: version === 1 ? null : this.reason(row),
        ...this.at(cls),
        effectiveFrom: from,
        nameInDocuments: write.nameInDocuments ?? before?.nameInDocuments ?? cls.name,
        currency: this.currencyOf(row),
        ...this.from(row),
      });
    }
    for (const batch of inChunks(rows)) await tx.insert(v).values(batch);
  }

  /** What a row says of the terms, each before and after; a class that one names is written by its name. */
  private termsEvent(
    id: string,
    { row, facts }: { row: ApprovedRow; facts: Facts },
    {
      write: { from, replaces },
      isFirst,
      names,
    }: { write: TermsWrite; isFirst: boolean; names: ReadonlyMap<string, string> },
  ): void {
    const details: Record<string, { before: Text; after: Text }> = {};
    const add = (field: string, before: Text, after: Text): void => {
      if (before !== after) details[field] = { before, after };
    };
    if (isFirst) add('termsFrom', replaces?.from ?? null, from);
    for (const [field, value] of Object.entries(facts)) {
      const before = replaces?.terms[field] ?? null;
      const named = (held: Text): Text =>
        field === 'convertsInto' && held !== null ? (names.get(held) ?? null) : held;
      add(field, named(before), named(value));
    }
    if (Object.keys(details).length === 0) return;
    const action = isFirst && replaces === null ? 'create' : 'update';
    this.work.event(`security_terms.${action}`, 'mon.security_class_version', id, row, details);
  }

  /** The highest version each class has, those set aside and withdrawn among them. */
  private async lastVersions(classIds: readonly string[]): Promise<Map<string, number>> {
    const v = schema.securityClassVersion;
    const out = new Map<string, number>();
    for (const batch of inChunks(classIds)) {
      const rows = await this.work.approval.tx
        .select({ classId: v.classId, last: max(v.version) })
        .from(v)
        .where(inArray(v.classId, batch))
        .groupBy(v.classId);
      for (const { classId, last } of rows) out.set(classId, last ?? 0);
    }
    return out;
  }

  private async namesOf(ids: readonly Text[]): Promise<ReadonlyMap<string, string>> {
    const c = schema.securityClass;
    const out = new Map<string, string>();
    for (const batch of inChunks([...new Set(ids.filter((id) => id !== null))])) {
      const rows = await this.work.approval.tx
        .select({ id: c.id, name: c.shortName })
        .from(c)
        .where(inArray(c.id, batch));
      for (const { id, name } of rows) out.set(id, name);
    }
    return out;
  }

  /* ---- What is held, and how many there are ---- */

  async holdings(): Promise<void> {
    const { tx } = this.work.approval;
    const t = schema.holdingMovement;
    const writes = this.writesOf('held');
    const old = await this.setAside<HoldingMovementRow>(
      t,
      writes.flatMap(({ write }) => (write.moved === null ? [] : (write.replaces?.id ?? []))),
      'What is held of a class',
    );
    const rows: (typeof t.$inferInsert)[] = [];
    for (const { row, write } of writes) {
      const { cls, date, moved, opening, replaces } = write;
      if (moved === null) {
        if (replaces !== null) await this.takeOut(t, replaces.id, row, 'What is held of a class');
        this.heldEvent(replaces?.id ?? null, row, write);
        continue;
      }
      const before = old.get(replaces?.id ?? '');
      const version = this.next(row, replaces);
      rows.push({
        heldVia: 'held_via.direct',
        ...(before === undefined ? {} : carried(before)),
        ...version,
        sourceNote: opening ? `Opening balance. ${version.sourceNote}` : version.sourceNote,
        ...this.at(cls),
        securityClassId: cls.id,
        movementDate: date,
        movementKind: moved.kind,
        shares: moved.shares,
        cost: moved.cost,
        currency: this.currencyOf(row),
      });
      this.heldEvent(version.id, row, write);
    }
    for (const batch of inChunks(rows)) await tx.insert(t).values(batch);
  }

  private heldEvent(id: Text, row: ApprovedRow, { date, moved, replaces }: HeldWrite): void {
    if (id === null) return;
    const details = {
      movementDate: { before: replaces?.date ?? null, after: moved === null ? null : date },
      movementKind: { before: replaces?.kind ?? null, after: moved?.kind ?? null },
      sharesAdded: { before: replaces?.shares ?? null, after: moved?.shares ?? null },
      costAdded: { before: replaces?.cost ?? null, after: moved?.cost ?? null },
    };
    this.work.event(
      actionOf('holding_movement', moved, replaces),
      'mon.holding_movement',
      id,
      row,
      details,
    );
  }

  async counts(): Promise<void> {
    const { tx } = this.work.approval;
    const [t, l] = [schema.capitalTable, schema.capitalTableLine];
    const writes = this.writesOf('count');
    const replaced = writes.flatMap(({ write }) =>
      write.outstanding === null ? [] : (write.replaces?.id ?? []),
    );
    const old = await this.setAside<CapitalTableRow>(t, replaced, 'A number of shares');
    const lines = new Map<string, CapitalTableLineRow>();
    for (const batch of inChunks(replaced))
      for (const line of await tx.select().from(l).where(inArray(l.capitalTableId, batch)))
        lines.set(line.capitalTableId, line);
    const tables: (typeof t.$inferInsert)[] = [];
    const counted: (typeof l.$inferInsert)[] = [];
    for (const { row, write } of writes) {
      const { cls, asOf, outstanding, replaces } = write;
      if (outstanding === null) {
        if (replaces !== null) await this.takeOut(t, replaces.id, row, 'A number of shares');
        this.countEvent(replaces?.id ?? null, row, write);
        continue;
      }
      const before = old.get(replaces?.id ?? '');
      const version = this.next(row, replaces);
      tables.push({
        // One class of the company, and not a table of all of them.
        isComplete: false,
        ...(before === undefined ? {} : carried(before)),
        ...version,
        ...this.at(cls),
        asOfDate: asOf,
      });
      const line = lines.get(replaces?.id ?? '');
      counted.push({
        ...(line !== undefined && replaces?.outstanding === outstanding ? heldByWhom(line) : {}),
        capitalTableId: version.id,
        ...this.at(cls),
        securityClassId: cls.id,
        outstanding,
      });
      this.countEvent(version.id, row, write);
    }
    for (const batch of inChunks(tables)) await tx.insert(t).values(batch);
    for (const batch of inChunks(counted)) await tx.insert(l).values(batch);
  }

  private countEvent(id: Text, row: ApprovedRow, write: CountWrite): void {
    if (id === null) return;
    const { cls, asOf, outstanding, replaces } = write;
    this.work.event(
      actionOf('capital_table', outstanding, replaces),
      'mon.capital_table',
      id,
      row,
      {
        securityClass: cls.name,
        termsFrom: { before: replaces?.asOf ?? null, after: outstanding === null ? null : asOf },
        sharesOutstanding: { before: replaces?.outstanding ?? null, after: outstanding },
      },
    );
  }

  /* ---- Its rights ---- */

  async rights(): Promise<void> {
    const { tx } = this.work.approval;
    const t = schema.securityRight;
    const rights = this.together(
      this.writesOf('right'),
      ({ cls, right, replaces }) =>
        replaces?.id ?? rightKey(cls, right.rightType ?? null, right.summary ?? null),
      ({ right }) => right,
    );
    const old = await this.setAside<SecurityRightRow>(
      t,
      rights.flatMap(({ first }) => first.write.replaces?.id ?? []),
      'A right of a class',
    );
    const rows: (typeof t.$inferInsert)[] = [];
    for (const { first, facts, said } of rights) {
      const { cls, replaces } = first.write;
      const before = old.get(replaces?.id ?? '');
      const version = this.next(first.row, replaces);
      this.became(said, version.id, replaces?.id ?? null);
      for (const by of said)
        this.rightEvent(version.id, by, { replaces, isFirst: by.row === first.row });
      rows.push({
        rightType: '',
        summary: '',
        ...(before === undefined ? {} : carried(before)),
        ...columnsOfRight(facts),
        ...version,
        ...this.at(cls),
        securityClassId: cls.id,
      });
    }
    for (const batch of inChunks(rows)) await tx.insert(t).values(batch);
  }

  private rightEvent(
    id: string,
    { row, facts }: { row: ApprovedRow; facts: Facts },
    { replaces, isFirst }: { replaces: RightWrite['replaces']; isFirst: boolean },
  ): void {
    const details: Record<string, { before: Text; after: Text }> = {};
    for (const [field, after] of Object.entries(facts))
      details[field] = { before: replaces?.right[field] ?? null, after };
    if (Object.keys(details).length === 0) return;
    const action = isFirst && replaces === null ? 'create' : 'update';
    this.work.event(`security_right.${action}`, 'mon.security_right', id, row, details);
  }
}

/** What is done to a figure of a class, for the audit trail. */
const actionOf = (record: string, after: unknown, replaces: unknown): string =>
  `${record}.${after === null ? 'withdraw' : replaces === null ? 'create' : 'update'}`;

/** Who holds the shares of a class, in groups that add up to them: kept while their number stands. */
const heldByWhom = ({
  heldBySponsor,
  heldByManagement,
  heldByCoInvestors,
  heldByOthers,
}: CapitalTableLineRow): Partial<CapitalTableLineRow> => ({
  heldBySponsor,
  heldByManagement,
  heldByCoInvestors,
  heldByOthers,
});
