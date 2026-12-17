import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { teamHoldingsConfig } from './config.js';
import type { TeamHoldingsTableSource } from './config.js';
import { readTablePage, tableErrorReason, tableHeaders, tableQueryAddress } from './table.js';

/*
 * The table reader's pure half (decision 0034, slice A3) on the made-up example of the
 * configuration. Every organization, table, company and figure below is invented.
 */

const TABLE = teamHoldingsConfig.parse(
  JSON.parse(
    readFileSync(new URL('../../../../config/team_holdings_table.json', import.meta.url), 'utf8'),
  ),
).source as TeamHoldingsTableSource;
const BASE = 'https://synthetic-team.crm.dynamics.example/api/data/v9.2/synth_teamholdings';

const RECORD = {
  '@odata.etag': 'W/"1"',
  synth_investmentnumber: 'INV-0001',
  synth_companyname: 'Meridian Data Partners',
  synth_vehicle: 'Synthetic Co-Invest Fund I',
  synth_currency: 'USD',
  synth_asof: '2025-12-31',
  synth_teamholdingid: '00000000-0000-4000-8000-000000000001',
};
/** A page with the figures written as JSON numbers, exactly as given. */
const page = (extra = '', cost = '1000000.0000', fair = '1250000.5000'): string =>
  `{"@odata.count":1,"value":[{${JSON.stringify(RECORD).slice(1, -1)},"synth_cost":${cost},"synth_fairvalue":${fair}}]${extra}}`;

describe('tableQueryAddress', () => {
  it('selects the layout columns, filters the one date, orders by the keys, counts', () => {
    expect(tableQueryAddress(TABLE, '2025-12-31')).toBe(
      `${BASE}?$select=synth_investmentnumber,synth_companyname,synth_vehicle,synth_currency,synth_cost,synth_fairvalue,synth_asof` +
        '&$filter=synth_asof%20eq%202025-12-31' +
        '&$orderby=synth_investmentnumber%20asc%2Csynth_asof%20asc&$count=true',
    );
  });
  it('never uses $top or $skip, which paging forbids', () => {
    expect(tableQueryAddress(TABLE, '2025-12-31')).not.toMatch(/\$top|\$skip/);
  });
  it('refuses a date that is not one', () => {
    expect(() => tableQueryAddress(TABLE, "2025-12-31' or 1 eq 1")).toThrow();
  });
  it('asks for pages of the size given, on OData 4.0', () => {
    expect(tableHeaders(500)).toEqual({
      Accept: 'application/json',
      'OData-MaxVersion': '4.0',
      'OData-Version': '4.0',
      Prefer: 'odata.maxpagesize=500',
    });
  });
});

describe('readTablePage', () => {
  it('reads the records by column, figures exactly as written, and the count', () => {
    const read = readTablePage(page(), TABLE);
    if (!read.ok) throw new Error(read.reason);
    expect(read.page.count).toBe(1);
    expect(read.page.next).toBeNull();
    const record = read.page.records[0]!;
    expect(record.get('synth_cost')).toBe('1000000.0000');
    expect(record.get('synth_fairvalue')).toBe('1250000.5000');
    expect(record.has('synth_teamholdingid')).toBe(false);
    expect(record.has('@odata.etag')).toBe(false);
  });
  it('keeps a figure of more digits than a float holds', () => {
    const read = readTablePage(page('', '12345678901234567.89'), TABLE);
    expect(read.ok && read.page.records[0]!.get('synth_cost')).toBe('12345678901234567.89');
  });
  it('takes a blank cell as null', () => {
    const read = readTablePage(page('', 'null'), TABLE);
    expect(read.ok && read.page.records[0]!.get('synth_cost')).toBeNull();
  });
  it('takes the next page address of this table, unchanged', () => {
    const next = `${BASE}?$select=x&$skiptoken=%3Ccookie%20pagenumber=%222%22%20/%3E`;
    const read = readTablePage(page(`,"@odata.nextLink":${JSON.stringify(next)}`), TABLE);
    expect(read.ok && read.page.next).toBe(next);
  });
  it.each([
    ['text that is not JSON', 'nope', 'unreadable'],
    ['no value list', '{"value":{}}', 'unreadable'],
    ['a record that is no object', '{"value":[1]}', 'unreadable'],
    ['a record without a column', '{"value":[{"synth_cost":1}]}', 'changed_columns'],
    ['a cell that is true', page('', 'true'), 'unreadable'],
    [
      'a count that is text',
      page().replace('"@odata.count":1', '"@odata.count":"1"'),
      'unreadable',
    ],
    [
      'a next page on another host',
      page(',"@odata.nextLink":"https://other.example/api/data/v9.2/synth_teamholdings?x"'),
      'wrong_address',
    ],
    ['a next page of another table', page(`,"@odata.nextLink":"${BASE}x?y"`), 'wrong_address'],
    ['a next page that is no text', page(',"@odata.nextLink":3'), 'unreadable'],
  ])('refuses %s', (_case, text, reason) => {
    expect(readTablePage(text, TABLE)).toEqual({ ok: false, reason });
  });
});

describe('tableErrorReason', () => {
  /** An error answer of the Web API's shape, with the code and the message given. */
  const answer = (code: unknown, message: unknown): string =>
    JSON.stringify({ error: { code, message } });

  it("reads Microsoft's answer for a column the table lacks as a changed column", () => {
    // The body Microsoft's page on the Web API's client errors gives for such a $select.
    const missing =
      "Could not find a property named 'synth_cost' on type 'Microsoft.Dynamics.CRM.synth_teamholding'.";
    expect(tableErrorReason(answer('0x0', missing))).toBe('changed_columns');
  });

  it.each([
    [
      'another message of the same code',
      answer('0x0', 'Made up: the query is not one this table answers.'),
    ],
    [
      'a next page the table did not give',
      answer('0x0', 'Made up: the next page is not one this table gave.'),
    ],
    [
      'the message under another code',
      answer('0x80060888', "Could not find a property named 'x' on type 'y'."),
    ],
    ['a code that is a number', answer(0, "Could not find a property named 'x' on type 'y'.")],
    ['a message that is no text', answer('0x0', ['Could not find a property named'])],
    [
      'the words inside another message',
      answer('0x0', "Syntax error: Could not find a property named 'x'."),
    ],
    ['an error that is text', '{"error":"Could not find a property named \'x\'"}'],
    ['no error at all', '{}'],
    ['a list', '[]'],
    ['text that is not JSON', 'Bad Request'],
    ['an empty answer', ''],
    [
      'an error that holds its key twice',
      '{"error":{"code":"0x0","code":"0x0","message":"Could not find a property named \'x\'"}}',
    ],
  ])('reads %s as unexpected', (_case, text) => {
    expect(tableErrorReason(text)).toBe('unexpected');
  });
});
