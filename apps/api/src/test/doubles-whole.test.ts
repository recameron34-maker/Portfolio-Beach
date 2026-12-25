import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookValues, DoubleKind } from '@pb/contracts';
import { linkName, linksOf } from '../join/tables.js';
import { bookAs, rowsReader } from './book-kit.js';
import { doublesAs, settle } from './doubles-kit.js';
import type { Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, trailOf, wholeBook } from './take-back-kit.js';

/*
 * Two records that are one, in a whole portfolio (decision 0041 D39): one of each kind is entered
 * a second time under another name, and everything of the first goes to the second. The whole
 * database is compared with what it was before, and again once the join is undone.
 */

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ bookReader: rowsReader });
}, 250_000);
afterAll(async () => {
  await h.close();
});

const rowsOf = <T extends object>(text: string, values: unknown[] = []): Promise<T[]> =>
  h.runtime.db.query<T>(text, values);

interface OnFile {
  id: string;
  name: string;
  sponsor: string | null;
}
const TABLES: Readonly<Record<DoubleKind, string>> = {
  sponsor: `select id::text, name, null as sponsor from core.sponsor where name <> 'Not stated'`,
  fund: `select f.id::text, f.name, s.name as sponsor from core.sponsor_fund f join core.sponsor s on s.id = f.sponsor_id`,
  company: `select id::text, name, null as sponsor from core.portfolio_company where description is distinct from 'Stands for the fund in a fund commitment.'`,
  client: `select id::text, name, null as sponsor from core.client`,
  contact: `select c.id::text, c.full_name as name, s.name as sponsor from rel.contact c join core.sponsor s on s.id = c.sponsor_id`,
};
/** What its form asks for of a second one, with nothing said but its name. */
const again = (kind: DoubleKind, { name, sponsor }: OnFile): BookValues => {
  const twin = `${name} Again`;
  switch (kind) {
    case 'sponsor':
      return { sponsor: twin };
    case 'fund':
      return { fund: twin, sponsor };
    case 'company':
      return { company: twin };
    case 'client':
      return { client: twin };
    case 'contact':
      return {
        fullName: name,
        sponsor,
        email: `again.${name.toLowerCase().replaceAll(' ', '.')}@twin.example`,
      };
  }
};

/** How many rows of each link name a record of the kind, for the record most of them name. */
async function linksHeld(kind: DoubleKind, id: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const { table, column } of linksOf(kind)) {
    const [row] = await rowsOf<{ n: number }>(
      `select count(*)::int as n from ${table} where ${column} = $1::uuid`,
      [id],
    );
    if (row !== undefined && row.n > 0) out[linkName({ table, column })] = row.n;
  }
  return out;
}

/** The link columns that were carried over by one of the joins below. */
const carried = new Set<string>();

/**
 * A row on each link the made-up portfolio has none of, for the record that is entered twice. They
 * are written past the guards: only that a join carries them matters here.
 */
const ONE_MORE: Readonly<Record<string, string>> = {
  'core.record_alias.sponsor_id': `(sponsor_id, alias) values ($1, 'An earlier name of the sponsor')`,
  'core.record_alias.client_id': `(client_id, alias) values ($1, 'An earlier name of the client')`,
  'core.company_alias.portfolio_company_id': `(portfolio_company_id, alias) values ($1, 'An earlier name of the company')`,
  'core.fund_alias.sponsor_fund_id': `(sponsor_fund_id, alias) values ($1, 'An earlier name of the fund')`,
  'doc.document.sponsor_id': `(sponsor_id, source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at)
      values ($1, 'test', 'of a sponsor', 'a.pdf', 'Test', 'A paper of the sponsor', 'a', 1, now())`,
  'doc.document.sponsor_fund_id': `(sponsor_fund_id, source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at)
      values ($1, 'test', 'of a fund', 'b.pdf', 'Test', 'A paper of the fund', 'b', 1, now())`,
  'doc.expected_document.sponsor_fund_id': `(sponsor_fund_id, period_end, doc_type, due_date)
      values ($1, '2016-03-31', 'doc_type.pcap', '2016-05-15')`,
  'mon.fund_holding_value.sponsor_fund_id': `(sponsor_fund_id, portfolio_company_id, as_of, value, status)
      select $1::uuid, portfolio_company_id, '2016-03-31', 1000000, 'record_status.approved'
        from core.fund_holding where sponsor_fund_id = $1::uuid limit 1`,
  'mon.fund_holding_value.portfolio_company_id': `(sponsor_fund_id, portfolio_company_id, as_of, value, status)
      select sponsor_fund_id, $1::uuid, '2016-06-30', 1000000, 'record_status.approved'
        from core.fund_holding where portfolio_company_id = $1::uuid limit 1`,
  'mon.capital_event.portfolio_company_id': `(id, record_key, version, investment_id, portfolio_company_id, event_date, event_kind, pool_after,
         reason, source_note, intake_row_id, entered_by, approved_by, approved_at)
      select u, u, 1, i.id, $1::uuid, '2016-03-31', 'capital_event_kind.pool_change', 1000, 'A test', 'A test', u, u, u, now()
        from core.investment i, gen_random_uuid() u where i.portfolio_company_id = $1::uuid limit 1`,
  'mon.vehicle_interest.portfolio_company_id': `(id, record_key, version, investment_id, portfolio_company_id, as_of_date, share_of_vehicle,
         source_note, intake_row_id, entered_by, approved_by, approved_at)
      select u, u, 1, i.id, $1::uuid, '2016-03-31', 0.5, 'A test', u, u, u, now()
        from core.investment i, gen_random_uuid() u where i.portfolio_company_id = $1::uuid limit 1`,
  'rel.client_person.client_id': `(client_id, full_name) values ($1, 'Alex Example')`,
  'rel.client_record.client_id': `(client_id, kind, type_code, on_date, subject)
      values ($1, 'meeting', 'client_contact_kind.meeting', '2016-03-31', 'Annual review')`,
  'ops.task.regarding_id': `(regarding_entity, regarding_id, title) values ('{table}', $1, 'Ask about it')`,
  'ops.data_exception.entity_id': `(source, entity, entity_id, rule_id, severity) values ('test', '{table}', $1, 'a-test', 'exception_severity.low')`,
  'ops.comment.entity_id': `(entity, entity_id, body, created_by) select '{table}', $1::uuid, 'They called', id from core.app_user limit 1`,
  'ops.schedule_entry.regarding_id': `(kind, title, first_day, last_day, regarding_entity, regarding_id)
      values ('meeting', 'A call', '2016-03-31', '2016-03-31', '{table}', $1)`,
  'doc.expected_reminder.sponsor_id': `(sending_id, sponsor_id, sponsor_fund_id, period_end, doc_type, sent_on, created_by)
      select gen_random_uuid(), $1::uuid, f.id, '2016-03-31', 'doc_type.pcap', '2016-05-01', u.id
        from core.sponsor_fund f, core.app_user u where f.sponsor_id = $1::uuid limit 1`,
  'doc.expected_reminder.sponsor_fund_id': `(sending_id, sponsor_id, sponsor_fund_id, period_end, doc_type, sent_on, created_by)
      select gen_random_uuid(), f.sponsor_id, $1::uuid, '2016-03-31', 'doc_type.pcap', '2016-05-01', u.id
        from core.sponsor_fund f, core.app_user u where f.id = $1::uuid limit 1`,
  'deal.opportunity.previous_fund_id': `(name, company_name, sponsor_id, sponsor_fund_id, deal_type, stage, received_date, owner_id, previous_fund_id)
      select 'Their next fund', f.name, f.sponsor_id, null, 'deal_type.primary_fund', 'Screening', '2016-03-31', u.id, $1::uuid
        from core.sponsor_fund f, core.app_user u where f.id = $1::uuid limit 1`,
  'deal.background_check.contact_id': `(opportunity_id, subject_kind, contact_id, requested_by)
      select o.id, 'contact', $1::uuid, u.id from deal.opportunity o, core.app_user u limit 1`,
  'doc.expected_reminder.contact_id': `(sending_id, sponsor_id, contact_id, investment_id, period_end, doc_type, sent_on, created_by)
      select gen_random_uuid(), c.sponsor_id, c.id, i.id, '2016-03-31', 'doc_type.pcap', '2016-05-01', u.id
        from rel.contact c, core.investment i, core.app_user u where c.id = $1::uuid limit 1`,
};
/** The table of each kind, as what is noted about a record names it. */
const TABLE_OF: Readonly<Record<DoubleKind, string>> = {
  sponsor: 'core.sponsor',
  fund: 'core.sponsor_fund',
  company: 'core.portfolio_company',
  client: 'core.client',
  contact: 'rel.contact',
};
async function fillLinks(kind: DoubleKind, id: string): Promise<Record<string, number>> {
  const held = await linksHeld(kind, id);
  await rowsOf(`set session_replication_role = replica`);
  for (const link of linksOf(kind)) {
    const more = ONE_MORE[linkName(link)];
    // Nothing is noted about a person: what there is to do is noted about the sponsor or the deal.
    if (more === undefined || (kind === 'contact' && more.includes('{table}'))) continue;
    if (held[linkName(link)] === undefined)
      await rowsOf(`insert into ${link.table} ${more.replace('{table}', TABLE_OF[kind])}`, [id]);
  }
  await rowsOf(`set session_replication_role = origin`);
  return linksHeld(kind, id);
}

describe.each(['sponsor', 'fund', 'company', 'client', 'contact'] as const)(
  'a %s entered twice',
  (kind) => {
    let pair: Pair;
    let first: OnFile;
    let held: Record<string, number>;
    let before: Awaited<ReturnType<typeof wholeBook>>;

    it('is found, with what would move', async () => {
      const all = await rowsOf<OnFile>(TABLES[kind]);
      const counted = await Promise.all(
        all.map(async (one) => ({ one, links: await linksHeld(kind, one.id) })),
      );
      const sorted = counted.sort(
        (a, b) =>
          Object.keys(b.links).length - Object.keys(a.links).length ||
          Object.values(b.links).reduce((n, m) => n + m, 0) -
            Object.values(a.links).reduce((n, m) => n + m, 0),
      );
      const as = doublesAs(h, 'ops.one');
      for (const { one } of sorted) {
        const other = sorted.find((o) => o.one.id !== one.id)?.one.id ?? '';
        const answer = await as.get([kind, one.id, other]);
        // What a join may not carry is tested by itself (doubles.test.ts).
        const never = await rowsOf(
          `select 1 from mon.wire_instruction where sponsor_fund_id = $1`,
          [one.id],
        );
        if (answer.status !== 200 || never.length > 0) continue;
        first = one;
        break;
      }
      held = await fillLinks(kind, first.id);
      const entered = await bookAs(h, 'ops.one').enter({ kind, values: again(kind, first) });
      const twin = (
        await rowsOf<{ id: string }>(
          kind === 'contact'
            ? `select id::text from rel.contact where email like 'again.%'`
            : `select id::text from ${TABLE_OF[kind]} where name = $1`,
          kind === 'contact' ? [] : [`${first.name} Again`],
        )
      )[0];
      expect(entered.status).toBe('promoted');
      pair = [kind, twin?.id ?? '', first.id];
      const shown = await as.show(pair);
      expect(shown.stays.holds).toEqual([]);
      expect(shown.stops).toEqual([]);
      expect(shown.leaves.holds.length).toBeGreaterThan(0);
    });

    it('is one once a second person approved, and nothing else in the book is another', async () => {
      before = await wholeBook(h);
      await settle(h, pair);
      const after = await wholeBook(h);
      const [, stays, leaves] = pair;
      const moves = differences(before, after).filter(
        (line) => !line.endsWith(`: "${leaves}" became "${stays}"`),
      );
      // Beside the links: the record that closed, the name it had, and what the other one took.
      const table = TABLE_OF[kind];
      for (const line of moves)
        expect(line).toMatch(
          new RegExp(
            `^(${table}\\|${leaves} is gone|${table}\\|${stays} \\w+: |core\\.(record|fund|company)_alias\\|\\S+ is new|core\\.portfolio_company\\|\\S+ is (new|gone)|core\\.investment\\|\\S+ portfolio_company_id: )`,
          ),
        );
      expect(moves.some((line) => line.startsWith(`${table}|${leaves} is gone`))).toBe(true);
      for (const [link, n] of Object.entries(held)) {
        const [column] = link.split('.').slice(-1);
        const [of] = [link.slice(0, link.lastIndexOf('.'))];
        const [left] = await rowsOf<{ n: number }>(
          `select count(*)::int as n from ${of} where ${column} = $1::uuid`,
          [stays],
        );
        expect(left?.n, link).toBeGreaterThanOrEqual(n);
        carried.add(link);
      }
      expect(await linksHeld(kind, leaves)).toEqual({});
      // The trail says of everything that moved what it is, and not an id.
      const told = await trailOf(h, 'record.move', 'audit.one');
      expect(told.length).toBeGreaterThan(0);
      expect(
        new Set(told.filter(({ record }) => record === null).map(({ entity }) => entity)),
      ).toEqual(new Set());
    });

    it('is two again once that is undone, and the book is what it was', async () => {
      const undone = await settle(h, pair);
      expect(undone.isJoined).toBe(false);
      expect(differences(before, await wholeBook(h))).toEqual([]);
    });
  },
);

it('carried over every link there is a row for', () => {
  const all = ['sponsor', 'fund', 'company', 'client', 'contact'].flatMap((kind) =>
    linksOf(kind as DoubleKind).map(linkName),
  );
  expect([...new Set(all)].filter((link) => !carried.has(link)).sort()).toEqual([]);
});
