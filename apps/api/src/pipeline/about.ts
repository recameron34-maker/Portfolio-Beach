import { and, asc, desc, eq, isNull, ne, or } from 'drizzle-orm';
import type { CompanyDeal } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { canonicalName } from './convert.js';
import { stageOf } from './rows.js';

/**
 * The deals about a company as the caller may read them, the newest first: those linked to it, and
 * those that name it. A deal is linked to its company when it closes and has only the name before
 * (convert.ts), and by that name it will be. A deal into a fund is about no company.
 */
export async function dealsAbout(tx: Tx, companyId: string): Promise<CompanyDeal[]> {
  const c = schema.portfolioCompany;
  const o = schema.opportunity;
  const s = schema.sponsor;
  const company = (
    await tx.select({ canonical: c.canonicalName }).from(c).where(eq(c.id, companyId)).limit(1)
  )[0];
  if (company === undefined) return [];
  const deals = await tx
    .select({
      id: o.id,
      name: o.name,
      stage: o.stage,
      receivedDate: o.receivedDate,
      companyId: o.portfolioCompanyId,
      companyName: o.companyName,
    })
    .from(o)
    .innerJoin(s, eq(s.id, o.sponsorId))
    .where(
      and(
        ne(o.dealType, FUND_COMMITMENT_DEAL_TYPE),
        or(eq(o.portfolioCompanyId, companyId), isNull(o.portfolioCompanyId)),
      ),
    )
    .orderBy(desc(o.receivedDate), asc(o.name));
  return deals
    .filter((d) => d.companyId !== null || canonicalName(d.companyName) === company.canonical)
    .map(({ id, name, stage, receivedDate }) => ({
      id,
      name,
      stage: stageOf(stage),
      receivedDate,
    }));
}
