import { readFileSync } from 'node:fs';
import { HOLDINGS_PROBE_OUTCOMES, HOLDINGS_PROBE_RECORDS } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { teamHoldingsConfig } from './config.js';
import type { TeamHoldingsSource } from './config.js';
import {
  HOLDINGS_PROBE_OPENINGS,
  HOLDINGS_PROBE_WORDS,
  PROBE_MAX_BYTES,
  holdingsProbePassed,
  probeAddress,
  probeAnswered,
  probeHeaders,
} from './probe.js';

/*
 * The part of the Team holdings page's check of its connection that needs no network (decision
 * 0034, slice A8): where it asks, what it sends beside the token, how it reads the answer and
 * what the page says. The two committed examples are made up; nothing here contacts anything.
 */

function example(name: string): TeamHoldingsSource {
  const text = readFileSync(new URL(`../../../../config/${name}`, import.meta.url), 'utf8');
  return teamHoldingsConfig.parse(JSON.parse(text)).source;
}

const TABLE = example('team_holdings_table.json');
const WORKBOOK = example('team_holdings_workbook.json');

/** WhoAmI's answer, as Microsoft's page shows it, with made-up ids. */
const WHO_AM_I = JSON.stringify({
  '@odata.context':
    'https://synthetic-team.crm.dynamics.example/api/data/v9.2/$metadata#Microsoft.Dynamics.CRM.WhoAmIResponse',
  BusinessUnitId: '44444444-4444-4444-8444-444444444444',
  UserId: '55555555-5555-4555-8555-555555555555',
  OrganizationId: '66666666-6666-4666-8666-666666666666',
});

describe('where the check asks', () => {
  it("asks a table's organization for WhoAmI, on the organization's own address", () => {
    expect(probeAddress(TABLE)).toBe(
      'https://synthetic-team.crm.dynamics.example/api/data/v9.2/WhoAmI',
    );
    if (TABLE.connection !== 'team_tables') throw new Error('the table example');
    expect(new URL(probeAddress(TABLE)).origin).toBe(TABLE.organization);
  });

  it("asks for a workbook's id alone, never its address to download from or its name", () => {
    const address = probeAddress(WORKBOOK);
    expect(address).toBe(
      'https://graph.microsoft.com/v1.0/drives/b!synthetic-drive-0001/items/01SYNTHETICWORKBOOK0001?$select=id',
    );
    expect(address).not.toContain('downloadUrl');
    expect(address).not.toContain('name');
  });

  it('escapes what an id could carry into the path', () => {
    if (WORKBOOK.connection !== 'team_workbooks') throw new Error('the workbook example');
    const odd = { ...WORKBOOK, driveId: 'b!a/b', itemId: '01A?B' };
    expect(probeAddress(odd)).toContain('/drives/b!a%2Fb/items/01A%3FB?$select=id');
  });

  it('sends the headers a Web API function asks for, or JSON alone, and never a token of its own', () => {
    expect(probeHeaders(TABLE)).toEqual({
      Accept: 'application/json',
      'OData-MaxVersion': '4.0',
      'OData-Version': '4.0',
    });
    expect(probeHeaders(WORKBOOK)).toEqual({ Accept: 'application/json' });
    expect(PROBE_MAX_BYTES).toBeLessThanOrEqual(65_536);
  });
});

describe('how the check reads an answer', () => {
  it("takes WhoAmI's answer for a table, and an item's id for a workbook", () => {
    expect(probeAnswered(WHO_AM_I, TABLE)).toBe(true);
    expect(probeAnswered('{"id":"01SYNTHETICWORKBOOK0001"}', WORKBOOK)).toBe(true);
  });

  it.each([
    ['not JSON', '<html>'],
    ['an empty answer', ''],
    ['a list', '[]'],
    ['a null', 'null'],
    ['no user id', '{"BusinessUnitId":"44444444-4444-4444-8444-444444444444"}'],
    ['a user id that is not a GUID', '{"UserId":"reader@synthetic-team.example"}'],
    ['a user id that is not text', '{"UserId":5}'],
    ["an item's answer", '{"id":"01SYNTHETICWORKBOOK0001"}'],
  ])('refuses %s for a table', (_case, text) => {
    expect(probeAnswered(text, TABLE)).toBe(false);
  });

  it.each([
    ['not JSON', '{'],
    ['no id', '{"name":"synthetic.xlsx"}'],
    ['an empty id', '{"id":" "}'],
    ['an id that is not text', '{"id":1}'],
    ["WhoAmI's answer", WHO_AM_I],
  ])('refuses %s for a workbook', (_case, text) => {
    expect(probeAnswered(text, WORKBOOK)).toBe(false);
  });
});

describe('what the page says of each outcome', () => {
  it('has one sentence for every outcome, opening with what it is in the registry terms', () => {
    expect(Object.keys(HOLDINGS_PROBE_WORDS).sort()).toEqual([...HOLDINGS_PROBE_OUTCOMES].sort());
    for (const outcome of HOLDINGS_PROBE_OUTCOMES) {
      const opening = HOLDINGS_PROBE_OPENINGS[HOLDINGS_PROBE_RECORDS[outcome].outcome];
      expect(HOLDINGS_PROBE_WORDS[outcome].startsWith(`${opening}: `), outcome).toBe(true);
      expect(holdingsProbePassed(outcome)).toBe(outcome === 'connected');
    }
  });

  it('names no code, number, id or address, uses no dash, and says no word of the trade', () => {
    const sentences = Object.values(HOLDINGS_PROBE_WORDS);
    expect(new Set(sentences).size).toBe(sentences.length);
    for (const sentence of sentences) {
      expect(sentence).not.toMatch(/\d/);
      expect(sentence).not.toMatch(/[\u2013\u2014]/);
      expect(sentence).not.toMatch(/https?:|\.example|@/);
      expect(sentence).not.toMatch(/\b(?:CORS|AADSTS|OData|WhoAmI|Graph|Dataverse|token)\b/i);
    }
  });

  it('tells the reader who can help when a person must fix it', () => {
    const itFixes = ['consent', 'sign_in_cors', 'sign_in', 'denied', 'cors'] as const;
    for (const outcome of itFixes) expect(HOLDINGS_PROBE_WORDS[outcome]).toContain('IT team');
    for (const outcome of ['not_found', 'unexpected'] as const)
      expect(HOLDINGS_PROBE_WORDS[outcome]).toContain("site's administrator");
  });
});
