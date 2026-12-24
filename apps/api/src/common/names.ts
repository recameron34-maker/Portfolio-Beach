import { ne, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { schema } from '@pb/db';
import { NOT_STATED } from '../book/model.js';
import { namesHold } from './text-search.js';

/*
 * What each kind of record is found by: its own name and every other name of it on record, and
 * the names a person looks under (its sponsor, its vehicle). A kind's page, its record list and
 * the search box of the shell read the one list, so all of them find the same records and say the
 * same number of them (decision 0041, D31).
 */

type Name = AnyColumn | SQL;

const { vehicle: v, client: cl, sponsor: s, sponsorFund: f, portfolioCompany: c } = schema;
const { investment: i, contact: ct, opportunity: o, diligenceTask: t, document: d } = schema;
const { interaction: note, task: step } = schema;

/** A column by its whole name, for a query that reads a table of its own beside it. */
export function whole(column: PgColumn): SQL {
  const { schema: of, name } = getTableConfig(column.table);
  return sql.raw(`"${of ?? 'public'}"."${name}"."${column.name}"`);
}

/** The other names a record goes by, from the table that keeps them. */
const alsoCalled = (table: string, by: string, id: PgColumn): SQL =>
  sql`(select string_agg(a.alias, ' ') from core.${sql.raw(table)} a where a.${sql.raw(by)} = ${whole(id)})`;

/** What a note is about and whom it is with: people look for it, and for what came out of it, by both. */
const ABOUT_A_NOTE: readonly Name[] = [o.name, i.investmentNumber, c.name, s.name];

interface Names {
  /** What the record itself is called. */
  own: readonly Name[];
  /** What it is looked for under as well. */
  under?: readonly Name[];
}

const NAMES = {
  vehicle: { own: [v.name, alsoCalled('record_alias', 'vehicle_id', v.id)] },
  client: { own: [cl.name, alsoCalled('record_alias', 'client_id', cl.id)] },
  sponsor: { own: [s.name, alsoCalled('record_alias', 'sponsor_id', s.id)] },
  fund: { own: [f.name, alsoCalled('fund_alias', 'sponsor_fund_id', f.id)], under: [s.name] },
  company: { own: [c.name, alsoCalled('company_alias', 'portfolio_company_id', c.id)] },
  investment: {
    own: [i.investmentNumber, c.name, alsoCalled('company_alias', 'portfolio_company_id', c.id)],
    under: [v.name, f.name, s.name],
  },
  contact: {
    own: [ct.fullName, ct.email, sql`array_to_string(${whole(ct.otherEmails)}, ' ')`],
    under: [s.name],
  },
  // Not its sponsor: a reader outside that sponsor's wall is not given the name (decision 0033).
  deal: { own: [o.name, o.companyName] },
  notice: { own: [i.investmentNumber, c.name, f.name, v.name] },
  document: { own: [d.title, d.fileName] },
  note: { own: [note.note], under: ABOUT_A_NOTE },
  step: { own: [step.title], under: ABOUT_A_NOTE },
  task: { own: [step.title] },
  diligence: { own: [t.title], under: [o.name] },
} satisfies Record<string, Names>;

export type Named = keyof typeof NAMES;

/** Every name a record of the kind is found by; its query joins the tables they stand in. */
export const namesOf = (kind: Named): readonly Name[] => {
  const { own, under = [] }: Names = NAMES[kind];
  return [...own, ...under];
};

/** The sponsor that stands for "nobody has said" is nobody to find. */
const isNamed = ne(s.name, NOT_STATED);

/** Records of the kind that the words find. */
export function found(kind: Named, words: string): SQL {
  const held = namesHold(namesOf(kind), words);
  return kind === 'sponsor' ? sql`(${held} and ${isNamed})` : held;
}

/** Those that are themselves called so before those that only belong to what is. */
export const itselfFirst = (kind: Named, words: string): SQL =>
  sql`${namesHold(NAMES[kind].own, words)} desc`;
