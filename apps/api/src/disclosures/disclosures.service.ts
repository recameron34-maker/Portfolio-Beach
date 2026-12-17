import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { bannedPhraseIn } from '@pb/ai';
import type { HighlightStyle } from '@pb/ai';
import { DISCLOSURE_REFUSALS, disclosureOrigin, disclosureScope } from '@pb/contracts';
import type {
  DisclosureCommandBody,
  DisclosureDraftBody,
  DisclosureLibrary,
  DisclosureVersion,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  attempt,
  disclosureCommandRecord,
  disclosureMachine,
  disclosureFieldsToKeep,
  disclosureUnapprovableFrom,
  nextDisclosureVersion,
} from '@pb/workflows';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditEntry } from '../db/db.service.js';
import { HIGHLIGHT_STYLE } from '../extraction/settings.js';

const { disclosure } = schema;
type Row = typeof disclosure.$inferSelect;
type Audit = (entry: AuditEntry) => Promise<void>;

const ENTITY = 'rpt.disclosure';

const notFound = (): ProblemError =>
  new ProblemError(404, 'not-found', DISCLOSURE_REFUSALS.notFound);

/**
 * Every write and command on a code waits for the one before it, under the lock the database's
 * own check of one version a day takes (migration 0034), so the next version number and the
 * versions in effect are read as they stand.
 */
const lockCode = (tx: Tx, code: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`rpt.disclosure:${code}`}, 0))`);

/** The names of the people who wrote and approved the versions, read once. */
async function namesOf(tx: Tx, rows: readonly Row[]): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      rows.flatMap((r) => [r.writtenBy, r.approvedBy]).filter((id): id is string => id !== null),
    ),
  ];
  if (ids.length === 0) return new Map();
  const people = await tx
    .select({ id: schema.appUser.id, name: schema.appUser.displayName })
    .from(schema.appUser)
    .where(inArray(schema.appUser.id, ids));
  return new Map(people.map((p) => [p.id, p.name]));
}

const personOf = (id: string | null, names: Map<string, string>) =>
  id === null ? null : { id, name: names.get(id) ?? '' };

function versionOf(row: Row, names: Map<string, string>): DisclosureVersion {
  return {
    id: row.id,
    code: row.code,
    version: row.version,
    text: row.text,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    appliesTo: disclosureScope.parse(row.appliesTo),
    state: row.state,
    origin: disclosureOrigin.parse(row.origin),
    writtenBy: personOf(row.writtenBy, names),
    approvedBy: personOf(row.approvedBy, names),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    rowVersion: row.rowVersion,
  };
}

/**
 * The disclosure library (docs/18 section 20, decision 0031 D25). Row-level security decides
 * what each caller reads (a Draft only investor relations and approvers) and who writes, and
 * the transition table decides each move; the database guards the wording and the rule of one
 * version a day again. Audit events name the code and the version, never the words (SEC-11.4).
 */
@Injectable()
export class DisclosuresService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(HIGHLIGHT_STYLE) private readonly style: HighlightStyle,
  ) {}

  /** Each code in the order of its name, with the versions the caller reads, newest first. */
  async list(principal: Principal, requestId: string): Promise<DisclosureLibrary> {
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await tx
        .select()
        .from(disclosure)
        .orderBy(asc(disclosure.code), desc(disclosure.version));
      const names = await namesOf(tx, rows);
      const codes = new Map<string, DisclosureVersion[]>();
      for (const row of rows)
        codes.set(row.code, [...(codes.get(row.code) ?? []), versionOf(row, names)]);
      return { codes: [...codes].map(([code, versions]) => ({ code, versions })) };
    });
  }

  /**
   * A Draft of a code the library holds, in the writer's own name, with the next version number
   * of its code. Its placeholders are those of the code's earlier versions, which the files fill
   * in; what it may be cited for is the latest version's unless the body names it.
   */
  async write(
    principal: Principal,
    requestId: string,
    body: DisclosureDraftBody,
  ): Promise<DisclosureVersion> {
    return this.unlessRaced(principal, requestId, async (tx, audit) => {
      const step = attempt(disclosureMachine, 'NotWritten', 'write', {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: { origin: 'written' },
      });
      if (!step.ok) throw workflowProblem(step);
      // The house style's banned phrases (config/style.json), as the style scan reads them.
      const banned = bannedPhraseIn(body.text, this.style.bannedPhrases);
      if (banned !== null)
        throw new ProblemError(
          422,
          'workflow-precondition',
          DISCLOSURE_REFUSALS.bannedPhrase(banned),
        );
      await lockCode(tx, body.code);
      const versions = await tx
        .select()
        .from(disclosure)
        .where(eq(disclosure.code, body.code))
        .orderBy(desc(disclosure.version));
      const latest = versions[0];
      if (latest === undefined)
        throw new ProblemError(
          422,
          'workflow-precondition',
          DISCLOSURE_REFUSALS.unknownCode(body.code),
        );
      const fields = disclosureFieldsToKeep(latest.text, body.text);
      if (fields !== null)
        throw new ProblemError(
          422,
          'workflow-precondition',
          DISCLOSURE_REFUSALS.placeholders(body.code, fields),
        );
      const never = disclosureUnapprovableFrom(body.effectiveFrom, versions);
      if (never !== null) throw new ProblemError(422, 'workflow-precondition', never);
      const row = (
        await tx
          .insert(disclosure)
          .values({
            code: body.code,
            version: nextDisclosureVersion(versions),
            text: body.text,
            effectiveFrom: body.effectiveFrom,
            appliesTo: body.appliesTo ?? latest.appliesTo,
            writtenBy: principal.userId,
          })
          .returning()
      )[0];
      if (row === undefined) throw new Error('the insert of a disclosure version returned no row');
      await audit({
        action: 'disclosure.write',
        entity: ENTITY,
        entityId: row.id,
        details: { code: row.code, version: row.version },
      });
      return versionOf(row, await namesOf(tx, [row]));
    });
  }

  /**
   * approve and retire, through disclosureMachine. An approval names the caller, never the
   * version's author, and waits until no other version of its code is in effect on one of its
   * days; a retirement names the version's last day in effect.
   */
  async command(
    principal: Principal,
    requestId: string,
    id: string,
    body: DisclosureCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<DisclosureVersion> {
    requireUuid(id, DISCLOSURE_REFUSALS.notFound);
    return this.unlessRaced(principal, requestId, async (tx, audit) => {
      const found = (
        await tx.select({ code: disclosure.code }).from(disclosure).where(eq(disclosure.id, id))
      )[0];
      if (found === undefined) throw notFound();
      await lockCode(tx, found.code);
      const versions = await tx.select().from(disclosure).where(eq(disclosure.code, found.code));
      const target = versions.find((v) => v.id === id);
      if (target === undefined) throw notFound();
      requireFreshRow(ifMatch, target.rowVersion, 'disclosure');
      const endDate = body.command === 'retire' ? body.effectiveTo : null;
      const result = attempt(disclosureMachine, target.state, body.command, {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: { ...disclosureCommandRecord(target, versions, endDate) },
      });
      if (!result.ok) throw workflowProblem(result);
      const after = result.to;
      if (after === 'NotWritten') throw new Error('no command moves a version to NotWritten');
      const written = (
        await tx
          .update(disclosure)
          .set(
            body.command === 'approve'
              ? {
                  state: after,
                  approvedBy: principal.userId,
                  approvedAt: new Date(this.adapters.clock.now()),
                }
              : { state: after, effectiveTo: body.effectiveTo },
          )
          .where(
            and(
              eq(disclosure.id, id),
              eq(disclosure.state, target.state),
              eq(disclosure.rowVersion, target.rowVersion),
            ),
          )
          .returning()
      )[0];
      if (written === undefined)
        throw new ProblemError(409, 'workflow-transition', DISCLOSURE_REFUSALS.raced);
      await audit({
        action: `disclosure.${body.command}`,
        entity: ENTITY,
        entityId: id,
        details: {
          code: target.code,
          version: target.version,
          state: { before: target.state, after },
          ...(body.command === 'retire' ? { effectiveTo: body.effectiveTo } : {}),
        },
      });
      return versionOf(written, await namesOf(tx, [written]));
    });
  }

  /** A version number two writers raced for is a 409 the caller can act on, never a 500. */
  private async unlessRaced<T>(
    principal: Principal,
    requestId: string,
    fn: (tx: Tx, audit: Audit) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.run(principal, requestId, fn);
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ProblemError(409, 'workflow-transition', DISCLOSURE_REFUSALS.raced);
      throw error;
    }
  }
}
