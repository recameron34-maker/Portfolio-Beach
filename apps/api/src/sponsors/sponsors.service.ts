import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { CALC_VERSION } from '@pb/calc';
import { NO_FUND_HOLDINGS } from '@pb/contracts';
import type { FundCommitmentRow, SponsorDetail, Taxonomy, WallList } from '@pb/contracts';
import { schema } from '@pb/db';
import { ProblemError } from '../common/problem.js';
import { DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { commitmentTotals, loadCommitmentRows } from '../portfolio/commitments.js';
import { loadFundCompanies } from '../portfolio/fund-companies.js';
import { FUND_TERMS, fundTermsOf } from '../portfolio/fund-terms.js';
import {
  figuresInput,
  loadInvestmentRows,
  loadInvestmentsWithMetrics,
} from '../portfolio/loaders.js';
import { pooledPositionMetrics } from '../portfolio/metrics.js';
import { inBookCurrency } from '../portfolio/money.js';
import type { CurrencyDefinitions } from '../portfolio/money.js';
import {
  fundPositionCount,
  sponsorActiveInvestments,
  sponsorFundCount,
} from '../common/subqueries.js';

@Injectable()
export class SponsorsService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: CurrencyDefinitions,
  ) {}

  /**
   * Sponsor 360 (docs/04 M6): the directory row's counts, every fund with its aliases, holdings,
   * our positions and our commitment, the visible positions with their metrics pooled, and the
   * commitment rows to the sponsor's funds. RLS applies walls to sponsors and investments and
   * client entitlements to separate-account commitments (SEC-5.1 to SEC-5.3), so a sponsor the
   * caller cannot see is a 404 and every count and sum covers the caller's view only. The open is
   * an audited sensitive read: tier and description are Restricted (SEC-11.1). What is ours is in
   * the book's currency; what the fund is and holds is in the one its reports are in.
   */
  async detail(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<SponsorDetail> {
    const asked = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const s = schema.sponsor;
      const sponsor = (
        await tx
          .select({
            id: s.id,
            name: s.name,
            tier: s.tier,
            hqGeography: s.hqGeography,
            description: s.description,
            fundCount: sponsorFundCount,
            activeInvestments: sponsorActiveInvestments,
          })
          .from(s)
          .where(eq(s.id, id))
          .limit(1)
      )[0];
      if (sponsor === undefined) throw new ProblemError(404, 'not-found', 'Sponsor not found');

      const f = schema.sponsorFund;
      const funds = await tx
        .select({
          id: f.id,
          name: f.name,
          vintage: f.vintage,
          strategy: f.strategy,
          sizeTarget: f.sizeTarget,
          sizeFinal: f.sizeFinal,
          currency: f.currency,
          ...FUND_TERMS,
          ourPositions: fundPositionCount,
        })
        .from(f)
        .where(eq(f.sponsorId, sponsor.id))
        .orderBy(asc(f.vintage), asc(f.name), asc(f.id));
      const a = schema.fundAlias;
      const aliases =
        funds.length === 0
          ? []
          : await tx
              .select({ sponsorFundId: a.sponsorFundId, alias: a.alias })
              .from(a)
              .where(
                inArray(
                  a.sponsorFundId,
                  funds.map((r) => r.id),
                ),
              )
              .orderBy(asc(a.alias));

      const held = await loadFundCompanies(
        tx,
        funds.map((r) => r.id),
        asOf,
      );

      // The shared commitment loader, narrowed to this sponsor's funds (portfolio/commitments.ts).
      const commitments = await loadCommitmentRows(
        tx,
        asOf,
        asked,
        eq(schema.sponsorFund.sponsorId, sponsor.id),
      );
      const positions = await loadInvestmentsWithMetrics(
        tx,
        asOf,
        asked,
        eq(schema.investment.sponsorId, sponsor.id),
      );
      await audit({ action: 'sponsor.read', entity: 'core.sponsor', entityId: sponsor.id });

      // Our commitment per fund and in total: sums of the visible commitment rows, null when none.
      const committed = (rows: readonly FundCommitmentRow[]): string | null =>
        commitmentTotals(rows).amount;
      return {
        id: sponsor.id,
        name: sponsor.name,
        tier: sponsor.tier,
        hqGeography: sponsor.hqGeography,
        fundCount: sponsor.fundCount,
        // Held on the as-of date, like every figure below (the directory counts today).
        activeInvestments: positions.filter((p) => p.row.isActive).length,
        asOf,
        description: sponsor.description,
        funds: funds.map((r) => ({
          id: r.id,
          name: r.name,
          vintage: r.vintage,
          strategy: r.strategy,
          sizeTarget: r.sizeTarget,
          sizeFinal: r.sizeFinal,
          currency: r.currency,
          terms: fundTermsOf(r),
          aliases: aliases.filter((x) => x.sponsorFundId === r.id).map((x) => x.alias),
          // As many as are listed below it: a count that is higher would say that one is kept back.
          holdings: held.get(r.id)?.companies.length ?? 0,
          ourPositions: r.ourPositions,
          ourCommitment: committed(commitments.filter((c) => c.sponsorFundId === r.id)),
          held: held.get(r.id) ?? NO_FUND_HOLDINGS,
        })),
        positions: positions.map((p) => p.summary),
        commitments,
        metrics: pooledPositionMetrics(positions.map(figuresInput), asOf),
        totalCommitted: committed(commitments),
        calcVersion: CALC_VERSION,
      };
    });
  }

  /** Every taxonomy term grouped by domain: domains alphabetical, terms by sort order then code (codes keep their prefix). */
  async taxonomy(principal: Principal, requestId: string): Promise<Taxonomy> {
    return this.db.run(principal, requestId, async (tx) => {
      const t = schema.taxonomyTerm;
      const rows = await tx
        .select({
          domain: t.domain,
          code: t.code,
          label: t.label,
          plainWords: t.plainWords,
          parentCode: t.parentCode,
          active: t.active,
          sortOrder: t.sortOrder,
        })
        .from(t)
        .orderBy(asc(t.domain), asc(t.sortOrder), asc(t.code));
      const domains: Taxonomy['domains'] = [];
      for (const { domain, plainWords, ...row } of rows) {
        const term = plainWords === null ? row : { ...row, plainWords };
        const current = domains[domains.length - 1];
        if (current?.domain === domain) current.terms.push(term);
        else domains.push({ domain, terms: [term] });
      }
      return { domains };
    });
  }

  /**
   * Information walls the caller can see (SEC-5.3): RLS shows approvers and platform admins every
   * wall and members their own, with the membership rows RLS allows (a plain member sees their own
   * row only). A record is labelled only when the caller can see it through the normal read path.
   */
  async walls(principal: Principal, requestId: string): Promise<WallList> {
    return this.db.run(principal, requestId, async (tx) => {
      const walls = await tx
        .select({
          id: schema.wall.id,
          name: schema.wall.name,
          description: schema.wall.description,
        })
        .from(schema.wall)
        .orderBy(asc(schema.wall.name));
      if (walls.length === 0) return { walls: [] };
      const wallIds = walls.map((w) => w.id);
      const members = await tx
        .select({
          wallId: schema.wallMember.wallId,
          userId: schema.wallMember.userId,
          displayName: schema.appUser.displayName,
        })
        .from(schema.wallMember)
        .innerJoin(schema.appUser, eq(schema.appUser.id, schema.wallMember.userId))
        .where(inArray(schema.wallMember.wallId, wallIds))
        .orderBy(asc(schema.appUser.displayName), asc(schema.wallMember.userId));
      const records = await tx
        .select({
          wallId: schema.walledRecord.wallId,
          entity: schema.walledRecord.entity,
          entityId: schema.walledRecord.entityId,
        })
        .from(schema.walledRecord)
        .where(inArray(schema.walledRecord.wallId, wallIds))
        .orderBy(asc(schema.walledRecord.entity), asc(schema.walledRecord.entityId));

      const labels = new Map<string, string>();
      const investmentIds = records.filter((r) => r.entity === 'investment').map((r) => r.entityId);
      if (investmentIds.length > 0) {
        const visible = await loadInvestmentRows(tx, {
          where: inArray(schema.investment.id, investmentIds),
        });
        for (const r of visible) labels.set(r.id, `${r.investmentNumber} ${r.companyName}`);
      }
      const sponsorIds = records.filter((r) => r.entity === 'sponsor').map((r) => r.entityId);
      if (sponsorIds.length > 0) {
        const visible = await tx
          .select({ id: schema.sponsor.id, name: schema.sponsor.name })
          .from(schema.sponsor)
          .where(inArray(schema.sponsor.id, sponsorIds));
        for (const r of visible) labels.set(r.id, r.name);
      }
      // A walled opportunity (docs/04 M5, migration 0013) is labelled by its deal name and company.
      const opportunityIds = records
        .filter((r) => r.entity === 'opportunity')
        .map((r) => r.entityId);
      if (opportunityIds.length > 0) {
        const visible = await tx
          .select({
            id: schema.opportunity.id,
            name: schema.opportunity.name,
            companyName: schema.opportunity.companyName,
          })
          .from(schema.opportunity)
          .where(inArray(schema.opportunity.id, opportunityIds));
        for (const r of visible) labels.set(r.id, `${r.name} (${r.companyName})`);
      }

      return {
        walls: walls.map((w) => ({
          id: w.id,
          name: w.name,
          description: w.description,
          members: members
            .filter((m) => m.wallId === w.id)
            .map((m) => ({ userId: m.userId, displayName: m.displayName })),
          records: records
            .filter((r) => r.wallId === w.id)
            .map((r) => ({
              entity: r.entity,
              entityId: r.entityId,
              label: labels.get(r.entityId) ?? null,
            })),
        })),
      };
    });
  }
}
