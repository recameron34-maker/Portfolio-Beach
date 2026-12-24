import { describe, expect, it } from 'vitest';
import { capitalStructure } from '@pb/contracts';
import type { CapitalStructure } from '@pb/contracts';
import { SALE_PATH, saleFixture } from '../../pages/securities/securities.fixtures.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { USERS, buildWorld, send } from '../test-fixtures.js';

/*
 * The simulated sale (routes/capitalStructure.ts): the recorded stack of a company through the
 * waterfall the API works with, at the value somebody types.
 */

const never: typeof fetch = () =>
  Promise.reject(new Error('real fetch must not be called for API routes'));
const who = USERS.ops.externalId;

function world(answer: unknown = saleFixture(), status = 200): typeof fetch {
  const { fixtures } = buildWorld();
  fixtures.bodies.sale = JSON.stringify(answer);
  fixtures.responses[getKey(who, SALE_PATH)] = {
    status,
    contentType: 'application/json',
    body: 'sale',
  };
  return createPreviewFetch(fixtures, never);
}

const ask = async (over: typeof fetch, query = ''): Promise<CapitalStructure> => {
  const answer = await send(over, who, 'GET', `${SALE_PATH}${query}`);
  expect(answer.status).toBe(200);
  return capitalStructure.parse(answer.json);
};

/** A sale's figures as numbers, since the fixture writes them short and an answer to ten places. */
const figures = ({ sale }: CapitalStructure) => ({
  price: Number(sale.waterfall?.price),
  ours: Number(sale.waterfall?.ourPayout),
  multiple: Number(sale.multiple),
  classes: sale.waterfall?.classes.map((cls) => [
    cls.converted,
    Number(cls.claimPaid),
    Number(cls.shared),
    Number(cls.payout),
    Number(cls.perUnit),
  ]),
});

describe('preview: a sale at a value somebody types', () => {
  it('replays the recorded answer while no value is typed', async () => {
    expect(await ask(world())).toEqual(saleFixture());
  });

  it('gives the recorded figures again at the recorded value', async () => {
    const answer = await ask(world(), '?value=60000000');
    expect(answer.sale.from).toBe('asked');
    expect(figures(answer)).toEqual(figures(saleFixture()));
    // What does not turn on the value stays as it was recorded.
    expect({ ...answer, sale: null }).toEqual({ ...saleFixture(), sale: null });
  });

  it('pays the preference alone at a value the class does not convert at', async () => {
    // $10 a share on 2,000,000 preferred, then $20.0M over 6,000,000 common.
    const { sale } = await ask(world(), '?value=40000000');
    expect(Number(sale.value)).toBe(40_000_000);
    expect(sale.waterfall?.converted).toEqual([]);
    const [preferred, common] = sale.waterfall?.classes ?? [];
    expect(Number(preferred?.claimPaid)).toBe(20_000_000);
    expect(Number(common?.perUnit)).toBeCloseTo(3.3333333333, 9);
    expect(Number(sale.waterfall?.ourPayout)).toBe(12_500_000);
    expect(Number(sale.multiple)).toBe(1);
  });

  it('says why there is no multiple where the cost is not on record', async () => {
    const { sale } = saleFixture();
    const uncosted = saleFixture({ sale: { ...sale, cost: null, multiple: null } });
    const answer = await ask(world(uncosted), '?value=40000000');
    expect(answer.sale.multiple).toBeNull();
    expect(answer.sale.multipleReason).toBe('cost_not_recorded');
  });

  it('replays what the API refused, and an answer that lacks a term, as they are', async () => {
    const refused = await send(
      world({ type: 'about:blank', title: 'Not found', status: 404 }, 404),
      who,
      'GET',
      `${SALE_PATH}?value=40000000`,
    );
    expect(refused.status).toBe(404);
    const open = saleFixture({ reason: 'stack_incomplete' });
    expect(await ask(world(open), '?value=40000000')).toEqual(open);
  });

  it('answers no other date, no terms without their rights and no value the contract refuses', async () => {
    const over = world();
    const status = async (query: string): Promise<number> =>
      (await send(over, who, 'GET', `${SALE_PATH}${query}`)).status;
    expect(await status(`?asOf=${saleFixture().asOf}`)).toBe(200);
    expect(await status('?asOf=2020-01-31')).toBe(404);
    expect(await status('?withoutRights=true')).toBe(404);
    expect(await status('?value=about+40')).toBe(400);
  });
});
