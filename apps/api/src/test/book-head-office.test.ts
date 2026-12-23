import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { investmentPage } from '@pb/contracts';
import type { BookRow, CompanyHq } from '@pb/contracts';
import { bookAs, changesOf, CO_INVEST, eventsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/* Where a company has its head office, and where the map puts it (decision 0041, D22). */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
});
afterAll(async () => {
  await h.close();
});

const company = (name: string, values: GivenRow['values'] = {}): GivenRow => ({
  kind: 'company',
  values: { company: name, ...values },
});
const holding = (name: string): GivenRow => ({
  kind: 'holding',
  values: {
    company: name,
    vehicle: CO_INVEST,
    sponsor: 'Example Harbor Partners',
    dealType: 'deal_type.co_invest_equity',
    asOf: '2026-09-30',
    entryDate: '2022-03-31',
    cost: '1000000.00',
    value: '1500000.00',
  },
});
const at = (city: string | null, country: string | null): GivenRow['values'] => ({
  headOfficeCity: city,
  headOfficeCountry: country,
});
const notesOf = (row: BookRow | undefined): string[] =>
  (row?.findings ?? []).filter(({ severity }) => severity === 'note').map(({ message }) => message);

/** Each position's head office as the pages get it, by company. */
const onPages = async (): Promise<Record<string, CompanyHq | null>> => {
  const answer = await h
    .http()
    .get('/api/v1/investments?limit=50')
    .set('authorization', h.as('ops.one'))
    .expect(200);
  return Object.fromEntries(
    investmentPage.parse(answer.body).items.map((item) => [item.companyName, item.hq]),
  );
};

describe('the head office of a company', () => {
  it('is kept as given, and the city says where it stands on the map', async () => {
    const taken = await takeAndApprove(ops, [
      company('Trial Cedar Holdings', at('Austin', 'US')),
      company('Trial Birch Group', at('Columbus', 'US')),
      company('Trial Fir Labs', at('Nowhere Junction', 'US')),
      company('Trial Elm Foods', at('Leeds', null)),
      company('Trial Oak Group', at(null, 'DE')),
      company('Trial Ash Works'),
      ...['Cedar Holdings', 'Birch Group', 'Fir Labs', 'Elm Foods', 'Oak Group', 'Ash Works'].map(
        (name) => holding(`Trial ${name}`),
      ),
    ]);
    const rows = taken.rows.filter(({ kind }) => kind === 'company');
    expect(rows.map(notesOf)).toEqual([
      [],
      [
        'More than one city of the country is called "Columbus", so the company stands under "Not on the map". Write which one: Columbus, Georgia; Columbus, Indiana; Columbus, Mississippi; Columbus, Nebraska or Columbus, Ohio.',
      ],
      [
        '"Nowhere Junction" is not on the list of cities the map is drawn from, so the company stands under "Not on the map". Check how it is spelled.',
      ],
      ['A city stands on the map only with its country. Give the country of the head office too.'],
      [],
      [],
    ]);
    expect(await onPages()).toEqual({
      'Trial Cedar Holdings': {
        city: 'Austin',
        country: 'US',
        latitude: 30.27,
        longitude: -97.74,
        unplaced: null,
      },
      'Trial Birch Group': nowhere('Columbus', 'US', 'several_cities'),
      'Trial Fir Labs': nowhere('Nowhere Junction', 'US', 'city_not_listed'),
      'Trial Elm Foods': nowhere('Leeds', null, 'no_country'),
      'Trial Oak Group': nowhere(null, 'DE', 'no_city'),
      'Trial Ash Works': null,
    });
    const records = (await ops.records('company')).items;
    expect(records.find((r) => r.values.company === 'Trial Cedar Holdings')?.values).toMatchObject(
      at('Austin', 'US'),
    );
  });

  it('says the same again without changing anything, and is corrected with old and new', async () => {
    const again = await ops.read([company('Trial Cedar Holdings', at('Austin', 'US'))]);
    expect(again.rows.map(({ effect }) => effect)).toEqual(['unchanged']);
    const staged = await ops.take([company('Trial Birch Group', at('Columbus, Ohio', 'US'))]);
    expect(changesOf(staged.rows[0])).toEqual(['Head office city: Columbus to Columbus, Ohio']);
    await ops.command(staged.id, { command: 'approve' });
    expect((await onPages())['Trial Birch Group']).toEqual({
      city: 'Columbus, Ohio',
      country: 'US',
      latitude: 39.98,
      longitude: -82.99,
      unplaced: null,
    });
    const record = (await ops.records('company')).items.find(
      (r) => r.values.company === 'Trial Birch Group',
    );
    const changed = (await eventsOf(h, record?.id)).find(({ action }) => action.includes('update'));
    expect(changed?.details).toMatchObject({
      headOfficeCity: { before: 'Columbus', after: 'Columbus, Ohio' },
    });
  });

  it('gives up the coordinates a record holds when its city changes, and keeps them otherwise', async () => {
    const stored = (what: string): Promise<object[]> =>
      h.runtime.db.query(
        `select hq_city, hq_latitude, hq_longitude from core.portfolio_company where name = $1`,
        [what],
      );
    await h.runtime.db.query(
      `update core.portfolio_company set hq_city = 'Leeds', hq_country = 'GB', hq_latitude = 53.8,
         hq_longitude = -1.55 where name = 'Trial Elm Foods'`,
    );
    expect((await onPages())['Trial Elm Foods']).toMatchObject({ latitude: 53.8, unplaced: null });
    await takeAndApprove(ops, [
      company('Trial Elm Foods', { ...at('Leeds', 'GB'), description: 'Packs dried fruit' }),
    ]);
    expect((await onPages())['Trial Elm Foods']).toMatchObject({ latitude: 53.8, unplaced: null });
    await takeAndApprove(ops, [company('Trial Elm Foods', at('Bradford', 'GB'))]);
    expect(await stored('Trial Elm Foods')).toEqual([
      { hq_city: 'Bradford', hq_latitude: null, hq_longitude: null },
    ]);
    expect((await onPages())['Trial Elm Foods']).toMatchObject({
      city: 'Bradford',
      latitude: 53.8,
      longitude: -1.75,
    });
  });
});

const nowhere = (
  city: string | null,
  country: string | null,
  unplaced: CompanyHq['unplaced'],
): CompanyHq => ({ city, country, latitude: null, longitude: null, unplaced });
