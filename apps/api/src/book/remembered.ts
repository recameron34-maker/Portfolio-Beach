import { eq, isNotNull } from 'drizzle-orm';
import type { BookNameChoice } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { PaperOf, RememberedLabel } from '@pb/statements';
import { NameBook } from './names.js';

/*
 * What the papers of a manager call a figure, for the reader (decision 0041, D41). Whose paper it
 * is, it says itself: by its fund, by its manager, or by a company that one manager alone brought
 * us into. A name means what it means for a row (names.ts), and one that is only close is nobody's
 * until the person has said whose it is.
 */

/** The labels in use for a paper, by what it says of itself. */
export type LabelsOf = (paper: PaperOf) => readonly RememberedLabel[];
/** The one manager whose paper it is, by its names and by what a person said about them; null where none or several answer. */
export type ManagerOf = (paper: PaperOf, names?: readonly BookNameChoice[]) => string | null;

/** The labels in use for the managers the person may see; null when there is none, and then nothing more is read. */
export async function labelsInUse(
  tx: Tx,
): Promise<((names: readonly BookNameChoice[]) => LabelsOf) | null> {
  const { rememberedLabel: label } = schema;
  const inUse = await tx
    .select({
      sponsorId: label.sponsorId,
      paperKind: label.paperKind,
      label: label.label,
      readsAs: label.readsAs,
    })
    .from(label)
    .where(eq(label.state, 'in_use'));
  if (inUse.length === 0) return null;
  const managerOf = await loadManagerOf(tx);
  return (names) => (paper) => {
    const manager = managerOf(paper, names);
    return inUse.filter((one) => one.paperKind === paper.kind && one.sponsorId === manager);
  };
}

interface Party {
  id: string;
  /** The managers it stands for: its own, or those of the investments in a company. */
  managers: ReadonlySet<string>;
}
/** Whose managers a name stands for: by the record a person said it is, or by the name alone. */
type ByName = (name: string, said: string | null | undefined) => ReadonlySet<string>;
const NOBODY: ReadonlySet<string> = new Set();

/** Tells whose paper it is, by the names on record that the person may see. */
export async function loadManagerOf(tx: Tx): Promise<ManagerOf> {
  const { companyAlias, fundAlias, investment, matchGuard, portfolioCompany, recordAlias } = schema;
  const { sponsor, sponsorFund } = schema;
  const guards = await tx
    .select({ nameA: matchGuard.nameA, nameB: matchGuard.nameB, reason: matchGuard.reason })
    .from(matchGuard);
  const byName = (
    named: readonly { id: string; name: string; managers: ReadonlySet<string> }[],
    aliases: readonly { id: string | null; name: string }[],
  ): ByName => {
    const book = new NameBook<Party>(guards);
    const byId = new Map<string, Party>();
    for (const { id, name, managers } of named) {
      const party = { id, managers };
      byId.set(id, party);
      book.add(party, name);
    }
    for (const { id, name } of aliases) {
      const party = byId.get(id ?? '');
      if (party !== undefined) book.add(party, name);
    }
    return (name, said) => {
      if (said !== undefined) return byId.get(said ?? '')?.managers ?? NOBODY;
      const exact = book.exact(name);
      const meant = exact.length > 0 ? exact : [book.inOtherForm(name, () => true)];
      return new Set(meant.flatMap((party) => [...(party?.managers ?? [])]));
    };
  };
  const broughtBy = new Map<string, Set<string>>();
  for (const { companyId, sponsorId } of await tx
    .select({ companyId: investment.portfolioCompanyId, sponsorId: investment.sponsorId })
    .from(investment))
    broughtBy.set(companyId, (broughtBy.get(companyId) ?? new Set()).add(sponsorId));
  const sponsors = await tx.select({ id: sponsor.id, name: sponsor.name }).from(sponsor);
  const funds = await tx
    .select({ id: sponsorFund.id, name: sponsorFund.name, sponsorId: sponsorFund.sponsorId })
    .from(sponsorFund);
  const companies = await tx
    .select({ id: portfolioCompany.id, name: portfolioCompany.name })
    .from(portfolioCompany);
  const byFund = byName(
    funds.map(({ sponsorId, ...one }) => ({ ...one, managers: new Set([sponsorId]) })),
    await tx.select({ id: fundAlias.sponsorFundId, name: fundAlias.alias }).from(fundAlias),
  );
  const bySponsor = byName(
    sponsors.map((one) => ({ ...one, managers: new Set([one.id]) })),
    await tx
      .select({ id: recordAlias.sponsorId, name: recordAlias.alias })
      .from(recordAlias)
      .where(isNotNull(recordAlias.sponsorId)),
  );
  const byCompany = byName(
    companies.map((one) => ({ ...one, managers: broughtBy.get(one.id) ?? NOBODY })),
    await tx
      .select({ id: companyAlias.portfolioCompanyId, name: companyAlias.alias })
      .from(companyAlias),
  );
  return ({ fund, company, manager }, names = []) => {
    const said = (party: string, name: string): string | null | undefined =>
      names.find((one) => one.party === party && one.name === name)?.recordId;
    const found = [
      fund === null ? NOBODY : byFund(fund, said('fund', fund)),
      manager === null ? NOBODY : bySponsor(manager, said('sponsor', manager)),
      company === null ? NOBODY : byCompany(company, said('company', company)),
    ].find((managers) => managers.size > 0);
    const [only, ...others] = found ?? NOBODY;
    return only === undefined || others.length > 0 ? null : only;
  };
}
