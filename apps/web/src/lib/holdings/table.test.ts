import definitions from '../../../../../config/definitions.json';
import tableConfig from '../../../../../config/team_holdings_table.json';
import { holdingsLimitsFrom, teamHoldingsConfig } from '@pb/validation';
import type { TeamHoldingsTableSource } from '@pb/validation';
import { describe, expect, it } from 'vitest';
import type { HoldingsFetch } from './request.js';
import { readTeamTable } from './table.js';

/*
 * The table reader's fetch loop (decision 0034, slice A3) against a fake Web API: nothing here
 * reaches a network. Every organization, table, company and figure is invented.
 */

const SOURCE = teamHoldingsConfig.parse(tableConfig).source as TeamHoldingsTableSource;
const LIMITS = holdingsLimitsFrom(definitions);
const BASE = 'https://synthetic-team.crm.dynamics.example/api/data/v9.2/synth_teamholdings';

const record = (n: number, cost: string, currency = 'USD'): string =>
  `{"synth_investmentnumber":"INV-${String(n).padStart(4, '0')}","synth_companyname":"Synthetic Company ${n}",` +
  `"synth_vehicle":"Synthetic Co-Invest Fund I","synth_currency":"${currency}","synth_cost":${cost},` +
  `"synth_fairvalue":${cost},"synth_asof":"2025-12-31"}`;
const pageOf = (records: string[], next?: string, count?: number): string =>
  `{${count === undefined ? '' : `"@odata.count":${count},`}"value":[${records.join(',')}]` +
  `${next === undefined ? '' : `,"@odata.nextLink":${JSON.stringify(next)}`}}`;

function fake(pages: Response[]): {
  fetch: HoldingsFetch;
  calls: { address: string; init: RequestInit }[];
} {
  const calls: { address: string; init: RequestInit }[] = [];
  return {
    calls,
    fetch: (address, init) => {
      calls.push({ address, init });
      const next = pages.shift();
      return next === undefined ? Promise.reject(new TypeError('none')) : Promise.resolve(next);
    },
  };
}

const deps = (fetch: HoldingsFetch, token: string | null = 'made-up-token') => ({
  fetch,
  wait: () => Promise.resolve(),
  dataverseToken: () => Promise.resolve(token),
  now: () => '2026-01-06T09:00:00Z',
});

describe('readTeamTable', () => {
  it('follows every next page unchanged, with the same headers, and reads every row', async () => {
    const second = `${BASE}?$select=x&$skiptoken=%3Ccookie%20pagenumber=%222%22%20/%3E`;
    const { fetch, calls } = fake([
      new Response(pageOf([record(1, '1000000.0000'), record(2, '2000000.0000')], second, 3)),
      new Response(pageOf([record(3, '500000.0000', 'EUR')])),
    ]);
    const outcome = await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch));
    if (!outcome.ok) throw new Error(outcome.refusal.reason);
    expect(outcome.read.source).toEqual({ connection: 'team_tables', pages: 2 });
    expect(outcome.read.check.rows.map((r) => r.row.cost)).toEqual([
      '1000000.0000',
      '2000000.0000',
      '500000.0000',
    ]);
    expect(outcome.read.check.rows.every((r) => r.findings.length === 0)).toBe(true);
    expect(calls.map((c) => c.address)[1]).toBe(second);
    for (const call of calls) {
      const headers = new Headers(call.init.headers);
      expect(headers.get('Authorization')).toBe('Bearer made-up-token');
      expect(headers.get('Prefer')).toBe(`odata.maxpagesize=${LIMITS.pageSize}`);
      expect(call.init.redirect).toBe('manual');
    }
  });

  it('refuses the whole read past the row ceiling, by the count or by the rows', async () => {
    const byCount = fake([new Response(pageOf([record(1, '1')], undefined, LIMITS.maxRows + 1))]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(byCount.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'over_ceiling' },
    });
    const small = { ...LIMITS, maxRows: 1 };
    const byRows = fake([new Response(pageOf([record(1, '1'), record(2, '2')]))]);
    expect(await readTeamTable(SOURCE, '2025-12-31', small, deps(byRows.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'over_ceiling' },
    });
  });

  it('refuses a next page that points back to one already read', async () => {
    const again = `${BASE}?$skiptoken=1`;
    const { fetch } = fake([
      new Response(pageOf([record(1, '1')], again)),
      new Response(pageOf([record(2, '2')], again)),
    ]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'unexpected' },
    });
  });

  it('refuses a next page elsewhere, and asks for nothing without a sign-in or a date', async () => {
    const elsewhere = fake([new Response(pageOf([record(1, '1')], 'https://other.example/x?y'))]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(elsewhere.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'wrong_address' },
    });
    const none = fake([]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(none.fetch, null))).toMatchObject(
      { ok: false, refusal: { reason: 'sign_in' } },
    );
    expect(await readTeamTable(SOURCE, '31/12/2025', LIMITS, deps(none.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'bad_date' },
    });
    expect(none.calls).toHaveLength(0);
  });

  it('refuses a page larger than the cap', async () => {
    const { fetch } = fake([new Response(new Uint8Array(LIMITS.maxPageBytes + 1))]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'too_large' },
    });
  });

  it('refuses a service that keeps sending next pages, empty ones included, past what the ceiling needs', async () => {
    let n = 0;
    const calls: string[] = [];
    const fetch: HoldingsFetch = (address) => {
      calls.push(address);
      n += 1;
      if (n > 50) return Promise.reject(new TypeError('the read never stopped'));
      return Promise.resolve(new Response(pageOf([], `${BASE}?$skiptoken=${n}`)));
    };
    const small = { ...LIMITS, maxRows: 10, pageSize: 5 };
    expect(await readTeamTable(SOURCE, '2025-12-31', small, deps(fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'over_ceiling' },
    });
    expect(calls).toHaveLength(3);
  });

  it('refuses an impossible date before asking anything', async () => {
    const none = fake([]);
    expect(await readTeamTable(SOURCE, '2025-02-30', LIMITS, deps(none.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'bad_date' },
    });
    expect(none.calls).toHaveLength(0);
  });

  it('refuses a read the service denies', async () => {
    const { fetch } = fake([new Response(null, { status: 403 })]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'denied' },
    });
  });

  it('refuses as changed columns a query the Web API answers 400 for a column the table lacks', async () => {
    // The body Microsoft's page on the Web API's client errors gives for such a $select.
    const body =
      '{"error":{"code":"0x0","message":"Could not find a property named \'synth_cost\' on type \'Microsoft.Dynamics.CRM.synth_teamholding\'."}}';
    const { fetch } = fake([new Response(body, { status: 400 })]);
    expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'changed_columns' },
    });
  });

  it('refuses any other 400 as unexpected, the message of a query the service does not take among them', async () => {
    for (const body of [
      '{"error":{"code":"0x0","message":"Made up: the query is not one this table answers."}}',
      '{"error":{"code":"0x80060888","message":"Made up: a query option the service refuses."}}',
      'Bad Request',
      '',
    ]) {
      const { fetch } = fake([new Response(body, { status: 400 })]);
      expect(await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch)), body).toMatchObject({
        ok: false,
        refusal: { reason: 'unexpected' },
      });
    }
  });

  it('refuses as a timeout a page that never comes', async () => {
    const stalled: HoldingsFetch = (_address, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      });
    const quick = { ...LIMITS, requestTimeoutMs: 20 };
    expect(await readTeamTable(SOURCE, '2025-12-31', quick, deps(stalled))).toMatchObject({
      ok: false,
      refusal: { reason: 'timeout' },
    });
  });

  it('reports a row of another date and a repeated key from what the service sent', async () => {
    const offDate = record(2, '2').replace('"2025-12-31"', '"2025-09-30"');
    const { fetch } = fake([new Response(pageOf([record(1, '1'), offDate, record(1, '1')]))]);
    const outcome = await readTeamTable(SOURCE, '2025-12-31', LIMITS, deps(fetch));
    if (!outcome.ok) throw new Error(outcome.refusal.reason);
    const fired = outcome.read.check.rows.map((r) => r.findings.map((f) => f.ruleId));
    expect(fired[1]).toContain('TH-PERIOD-01');
    expect(fired[2]).toContain('TH-DUP-01');
  });
});
