import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import { actors, contextOf, ids, loadFixture } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * What a package keeps beside its lines (migration 0045, issue 67 review): a tie-out explanation
 * for a position that later left the quarter, and an image of its history from before it held a
 * walled position. Neither may show a package to a reader outside the wall the package is behind.
 */
describe('a package keeps nothing a reader outside the wall reads', () => {
  let handle: DbHandle;
  const INSIDE: readonly ActorName[] = ['wall_member(deal_team)', 'service'];
  const explained = 'c0000000-0000-4000-8000-0000000045a1';
  const drafted = 'c0000000-0000-4000-8000-0000000045a2';

  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
    const text = 'The holding was written down after the covenant breach.';
    // A package that holds only an open line, explaining a walled position from an earlier run.
    await handle.query(
      `insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, content, tie_out_explanations) values
        ('${explained}', '${ids.clientA}', '2021-12-31', '2022-02-10', 'gross', 'final', 'QAPassed', '${ids.users.wallMember}',
         '${JSON.stringify({ lines: [{ ref: 'INV-0001' }], priorRelease: { endNav: { 'INV-0001': '5' }, explanations: { 'INV-0002': text } } })}'::jsonb,
         '${JSON.stringify({ 'INV-0002': text })}'::jsonb)`,
    );
    // A Draft, created with no content, then generated onto the position of a walled sponsor.
    await handle.query(
      `insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, content) values
        ('${drafted}', '${ids.clientA}', '2021-09-30', '2021-11-10', 'gross', 'preliminary', 'Draft', '${ids.users.investorRelationsA}', null)`,
    );
    await handle.query(
      `update rpt.package set state = 'Generated', content = '{"lines": [{"ref": "INV-0001"}, {"ref": "INV-0004"}]}'::jsonb where id = '${drafted}'`,
    );
  });
  afterAll(async () => {
    await handle.close();
  });

  const idsAs = async (name: ActorName, query: string, roles?: readonly string[]) => {
    const actor = actors.find((a) => a.name === name);
    if (!actor) throw new Error(`no actor ${name}`);
    const ctx = contextOf(actor);
    return withUserContext(
      handle.db,
      { ...ctx, roles: (roles ?? ctx.roles) as typeof ctx.roles },
      async (tx) => {
        const r = await tx.execute<{ id: string }>(sql.raw(query));
        return r.rows.map((x) => x.id);
      },
    );
  };

  for (const name of ACTOR_NAMES) {
    const inside = INSIDE.includes(name);
    it(`${name} ${inside ? 'may read' : 'does not read'} a package that explains a walled position it no longer holds`, async () => {
      const rows = await idsAs(name, `select id from rpt.package where id = '${explained}'`);
      if (!inside) expect(rows).toEqual([]);
    });

    it(`${name} reads no image of a package's history while the package is hidden from them`, async () => {
      const images = await idsAs(
        name,
        `select row_id as id from rpt.package_history where row_id = '${drafted}'`,
      );
      if (!inside) expect(images).toEqual([]);
    });
  }

  it('an approver inside the wall still reads the history and the explained package', async () => {
    expect(
      await idsAs(
        'wall_member(deal_team)',
        `select distinct row_id as id from rpt.package_history where row_id = '${drafted}'`,
        ['approver'],
      ),
    ).toEqual([drafted]);
    expect(
      await idsAs(
        'wall_member(deal_team)',
        `select id from rpt.package where id = '${explained}'`,
        ['approver'],
      ),
    ).toEqual([explained]);
  });
});
