import { eq } from 'drizzle-orm';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { normalizeName } from '@pb/validation';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';

/*
 * Whether two records go by one name (decision 0041, D7 and D33): the same without case, accents,
 * spaces and punctuation, by the name on record or by another name on record. A name that is
 * merely close is no match here either. Everything is read under the caller's own access.
 */

/** The name of a record and the others it goes by. */
export interface Names {
  own: string[];
  others: string[];
}

export type SameBy = 'name' | 'other_name';

const keysOf = (names: readonly string[]): string[] =>
  names.map(normalizeName).filter((key) => key !== '');

/** How two sets of names are the same: by the names themselves, else by another name of either. */
export function sameName(a: Names, b: Names): SameBy | null {
  const own = new Set(keysOf(a.own));
  if (keysOf(b.own).some((key) => own.has(key))) return 'name';
  const all = new Set([...own, ...keysOf(a.others)]);
  return keysOf([...b.own, ...b.others]).some((key) => all.has(key)) ? 'other_name' : null;
}

/** The records of one kind by each name they go by. */
export class NameIndex {
  private readonly held = new Map<string, Names>();
  private readonly byKey = new Map<string, Set<string>>();

  add(id: string, name: string, isOther = false): void {
    const names = this.held.get(id) ?? { own: [], others: [] };
    (isOther ? names.others : names.own).push(name);
    this.held.set(id, names);
    for (const key of keysOf([name]))
      this.byKey.set(key, (this.byKey.get(key) ?? new Set()).add(id));
  }

  namesOf(id: string): Names {
    return this.held.get(id) ?? { own: [], others: [] };
  }

  /** The records that go by one of these names, each with how. */
  same(names: Names): Map<string, SameBy> {
    const ids = new Set(
      keysOf([...names.own, ...names.others]).flatMap((key) => [...(this.byKey.get(key) ?? [])]),
    );
    const found = new Map<string, SameBy>();
    for (const id of ids) {
      const by = sameName(names, this.namesOf(id));
      if (by !== null) found.set(id, by);
    }
    return found;
  }
}

/** Every company with the names it goes by. */
export async function loadCompanyNames(tx: Tx): Promise<NameIndex> {
  const index = new NameIndex();
  const c = schema.portfolioCompany;
  const a = schema.companyAlias;
  for (const row of await tx.select({ id: c.id, name: c.name }).from(c))
    index.add(row.id, row.name);
  for (const row of await tx.select({ id: a.portfolioCompanyId, name: a.alias }).from(a))
    index.add(row.id, row.name, true);
  return index;
}

/** Every fund with the names it goes by, of the sponsors the caller may read. */
export async function loadFundNames(tx: Tx): Promise<NameIndex> {
  const index = new NameIndex();
  const f = schema.sponsorFund;
  const a = schema.fundAlias;
  const readable = await tx
    .select({ id: f.id, name: f.name })
    .from(f)
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, f.sponsorId));
  const known = new Set(readable.map((row) => row.id));
  for (const row of readable) index.add(row.id, row.name);
  for (const row of await tx.select({ id: a.sponsorFundId, name: a.alias }).from(a))
    if (known.has(row.id)) index.add(row.id, row.name, true);
  return index;
}

/** One sponsor and the names it goes by; none when the caller may not read it. */
export async function loadSponsorNames(tx: Tx, id: string): Promise<Names> {
  const s = schema.sponsor;
  const a = schema.recordAlias;
  const own = await tx.select({ name: s.name }).from(s).where(eq(s.id, id));
  if (own.length === 0) return { own: [], others: [] };
  const others = await tx.select({ name: a.alias }).from(a).where(eq(a.sponsorId, id));
  return { own: own.map((r) => r.name), others: others.map((r) => r.name) };
}

export interface NamedDeal {
  dealType: string;
  companyName: string;
  portfolioCompanyId: string | null;
  sponsorFundId: string | null;
}

export const isFundDeal = (deal: { dealType: string }): boolean =>
  deal.dealType === FUND_COMMITMENT_DEAL_TYPE;

/**
 * What a deal is into, by name: its company as it was given, with the names of the company on
 * record once it has one. A deal into a fund is into the fund: the company it names only stands
 * for it, so the fund's names are read, or the name given while the fund is not on record.
 */
export function targetNames(deal: NamedDeal, companies: NameIndex, funds: NameIndex): Names {
  const recordId = isFundDeal(deal) ? deal.sponsorFundId : deal.portfolioCompanyId;
  if (recordId === null) return { own: [deal.companyName], others: [] };
  const names = (isFundDeal(deal) ? funds : companies).namesOf(recordId);
  if (isFundDeal(deal))
    return names.own.length === 0 ? { own: [deal.companyName], others: [] } : names;
  return { own: [deal.companyName, ...names.own], others: names.others };
}
