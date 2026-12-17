import definitions from '../../../../../config/definitions.json';
import tableConfig from '../../../../../config/team_holdings_table.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import {
  holdingsLimitsFrom,
  probeAddress,
  probeAnswered,
  teamHoldingsConfig,
  workbookItemAddress,
} from '@pb/validation';
import type {
  HoldingsReadOutcome,
  TeamHoldingsConfig,
  TeamHoldingsTableSource,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { describe, expect, it } from 'vitest';
import type { HoldingsFetch } from '../../lib/holdings/request.js';
import { platformSha256Hex } from '../../lib/sha256.js';
import { readTeamTable } from '../../lib/holdings/table.js';
import { readWorkbookShape } from '../../lib/holdings/template.js';
import { readTeamWorkbook } from '../../lib/holdings/workbook.js';
import { holdingsResponder, STAND_IN_TOKEN, SYNTHETIC_AS_OF } from './responder.js';
import type { ResponderScenario } from './responder.js';

/*
 * The synthetic responder (decision 0034, slice A6) read by the page's own readers, as the
 * preview and the end-to-end walk read it: every scenario, for the table and for the workbook.
 * Nothing here reaches a network.
 */

const TABLE = teamHoldingsConfig.parse(tableConfig);
const WORKBOOK = teamHoldingsConfig.parse(workbookConfig);
const LIMITS = holdingsLimitsFrom(definitions);

/** The responder, with every request it is asked and every wait the read makes. */
function recorded(config: TeamHoldingsConfig, scenario: ResponderScenario) {
  const calls: { address: string; headers: Headers; method: string | undefined }[] = [];
  const waits: number[] = [];
  const respond = holdingsResponder(config, scenario);
  const fetch: HoldingsFetch = (address, init) => {
    calls.push({ address, headers: new Headers(init.headers), method: init.method });
    return respond(address, init);
  };
  const deps = {
    fetch,
    wait: (ms: number) => (waits.push(ms), Promise.resolve()),
    now: () => '2026-01-06T09:00:00Z',
  };
  return { calls, waits, deps };
}

const token = () => Promise.resolve(STAND_IN_TOKEN);

function readTable(scenario: ResponderScenario, asOf = SYNTHETIC_AS_OF) {
  const run = recorded(TABLE, scenario);
  const source = TABLE.source as TeamHoldingsTableSource;
  return {
    run,
    outcome: readTeamTable(source, asOf, LIMITS, { ...run.deps, dataverseToken: token }),
  };
}

function readWorkbook(scenario: ResponderScenario) {
  const run = recorded(WORKBOOK, scenario);
  const source = WORKBOOK.source as TeamHoldingsWorkbookSource;
  const outcome = readTeamWorkbook(source, SYNTHETIC_AS_OF, LIMITS, {
    ...run.deps,
    graphToken: token,
    inflateRaw: nodeInflateRaw,
    sha256Hex: platformSha256Hex(),
  });
  return { run, outcome };
}

const companies = (outcome: HoldingsReadOutcome): (string | null)[] =>
  outcome.ok ? outcome.read.check.rows.map((r) => r.row.companyName) : [];

describe('the synthetic responder', () => {
  it('answers the table in one page, and over pages of two rows, each next page unchanged', async () => {
    const one = readTable('rows');
    const whole = await one.outcome;
    expect(whole.ok && whole.read.source).toEqual({ connection: 'team_tables', pages: 1 });
    expect(companies(whole)).toEqual([
      'Meridian Data Partners',
      'Saltmarsh Analytics',
      'Harbor Logistics Group',
      'Kelpwood Health',
    ]);
    // The blank fair value is a finding with the placeholder, never 0.
    expect(whole.ok && whole.read.check.rows[3]?.row.fairValue).toBeNull();

    const paged = readTable('paging');
    const pages = await paged.outcome;
    expect(pages.ok && pages.read.source).toEqual({ connection: 'team_tables', pages: 2 });
    expect(companies(pages)).toEqual(companies(whole));
    expect(
      paged.run.calls[1]?.address.startsWith(`${paged.run.calls[0]?.address}&$skiptoken=`),
    ).toBe(true);
    for (const call of [...one.run.calls, ...paged.run.calls]) {
      expect(call.method).toBe('GET');
      expect(call.headers.get('Authorization')).toBe(`Bearer ${STAND_IN_TOKEN}`);
    }

    // Another date holds no row of the made-up table.
    const none = await readTable('rows', '2025-09-30').outcome;
    expect(none.ok && none.read.check.rows).toEqual([]);
  });

  it('answers the workbook: the item with its download address, then the bytes, with no bearer', async () => {
    const { run, outcome } = readWorkbook('rows');
    const read = await outcome;
    expect(companies(read)).toEqual([
      'Meridian Data Partners',
      'Saltmarsh Analytics',
      'Harbor Logistics Group',
      'Kelpwood Health',
    ]);
    expect(read.ok && read.read.source).toMatchObject({
      connection: 'team_workbooks',
      name: 'synthetic-team-holdings.xlsx',
    });
    const source = WORKBOOK.source as TeamHoldingsWorkbookSource;
    expect(run.calls.map((call) => call.address)).toEqual([
      workbookItemAddress(source),
      `https://${source.fileHost}/download/synthetic-team-holdings.xlsx`,
    ]);
    expect(run.calls.map((call) => call.headers.get('Authorization'))).toEqual([
      `Bearer ${STAND_IN_TOKEN}`,
      null,
    ]);
    // The template view reads the same file's layout.
    const shape = await readWorkbookShape(source, LIMITS, {
      ...recorded(WORKBOOK, 'rows').deps,
      graphToken: token,
      inflateRaw: nodeInflateRaw,
      sha256Hex: platformSha256Hex(),
    });
    expect(shape.ok && shape.shape.sheets.map((sheet) => sheet.name)).toEqual([
      'Holdings',
      'Notes',
    ]);
  });

  it.each([
    ['sign_in', 'sign_in', 'sign_in'],
    ['denied', 'denied', 'denied'],
    ['busy', 'busy', 'busy'],
    ['changed_schema', 'changed_columns', 'header_changed'],
    ['not_found', 'not_found', 'not_found'],
    ['cors', 'unreachable', 'unreachable'],
    ['unreachable', 'unreachable', 'unreachable'],
  ] as const)(
    'answers %s, which each reader refuses as its own reason',
    async (scenario, table, book) => {
      const read = await readTable(scenario).outcome;
      expect(read.ok || read.refusal.reason).toBe(table);
      const workbook = await readWorkbook(scenario).outcome;
      expect(workbook.ok || workbook.refusal.reason).toBe(book);
    },
  );

  it('asks a busy service again only as the limits allow, waiting as it asks', async () => {
    const { run, outcome } = readTable('busy');
    expect((await outcome).ok).toBe(false);
    expect(run.calls).toHaveLength(LIMITS.maxRetries + 1);
    expect(run.waits).toEqual(Array<number>(LIMITS.maxRetries).fill(1000));
  });

  it('refuses a stranger: no bearer, a bearer on the download, another method, a stopped read', async () => {
    const respond = holdingsResponder(WORKBOOK);
    const source = WORKBOOK.source as TeamHoldingsWorkbookSource;
    expect((await respond(workbookItemAddress(source), { method: 'GET' })).status).toBe(401);
    const download = `https://${source.fileHost}/download/synthetic-team-holdings.xlsx`;
    const bearer = { Authorization: `Bearer ${STAND_IN_TOKEN}` };
    expect((await respond(download, { method: 'GET', headers: bearer })).status).toBe(401);
    expect((await respond(download, { method: 'POST' })).status).toBe(405);
    const stopped = new AbortController();
    stopped.abort();
    await expect(respond(download, { signal: stopped.signal })).rejects.toThrow('stopped');
  });

  it("answers the page's check: WhoAmI for the table and the item's id for the workbook, refused as a read is", async () => {
    const bearer = { Authorization: `Bearer ${STAND_IN_TOKEN}` };
    for (const config of [TABLE, WORKBOOK]) {
      const address = probeAddress(config.source);
      const answer = await holdingsResponder(config)(address, { method: 'GET', headers: bearer });
      expect(answer.status).toBe(200);
      expect(probeAnswered(await answer.text(), config.source)).toBe(true);
      for (const [scenario, status] of [
        ['sign_in', 401],
        ['denied', 403],
        ['busy', 429],
        ['not_found', 404],
      ] as const) {
        const refused = await holdingsResponder(config, scenario)(address, {
          method: 'GET',
          headers: bearer,
        });
        expect(refused.status, `${config.source.connection} ${scenario}`).toBe(status);
      }
      // A schema that changed under the read leaves the check as it was.
      const changed = holdingsResponder(config, 'changed_schema');
      expect((await changed(address, { method: 'GET', headers: bearer })).status).toBe(200);
      // No bearer, no answer.
      expect((await holdingsResponder(config)(address, { method: 'GET' })).status).toBe(401);
    }
  });

  it('fails a request as the browser does for a host closed to other origins, and for one not reached', async () => {
    for (const config of [TABLE, WORKBOOK]) {
      const address = probeAddress(config.source);
      const bearer = { Authorization: `Bearer ${STAND_IN_TOKEN}` };
      const closed = holdingsResponder(config, 'cors');
      await expect(closed(address, { method: 'GET', headers: bearer })).rejects.toThrow(TypeError);
      // In the mode whose answer a page may not read, the host's answer comes back, empty.
      const opaque = await closed(address, { method: 'GET', mode: 'no-cors' });
      expect(await opaque.text()).toBe('');
      const silent = holdingsResponder(config, 'unreachable');
      await expect(silent(address, { method: 'GET', headers: bearer })).rejects.toThrow(TypeError);
      await expect(silent(address, { method: 'GET', mode: 'no-cors' })).rejects.toThrow(TypeError);
    }
  });

  it('answers a made-up source alone', () => {
    const real = teamHoldingsConfig.parse({
      ...tableConfig,
      source: { ...tableConfig.source, organization: 'https://synthetic-team.crm.dynamics.com' },
    });
    expect(() => holdingsResponder(real)).toThrow('made-up source alone');
  });
});
