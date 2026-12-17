import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connectionsConfig } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { ROW_SOURCES, accountingLayout } from '../layout.js';
import {
  HOLDINGS_FIELDS,
  HOLDINGS_FIGURE_UNITS,
  HOLDINGS_MONEY_FIELDS,
  HOLDINGS_SOURCES,
  TEAM_HOLDINGS_CONNECTIONS,
  TEAM_HOLDINGS_SWITCH,
  holdingsColumns,
  teamHoldingsConfig,
  teamHoldingsIsSynthetic,
  teamHoldingsSwitch,
} from './config.js';
import type { TeamHoldingsConfig } from './config.js';

/*
 * The configuration contract of the Team holdings read (decision 0034, slice A1). The two
 * committed examples are made up and sit on addresses under the reserved name "example"; every
 * other id, address and name below is invented for its case. Nothing here contacts anything.
 */

type Json = Record<string, unknown>;

function committed(name: string): Json {
  return JSON.parse(
    readFileSync(new URL(`../../../../config/${name}`, import.meta.url), 'utf8'),
  ) as Json;
}

const table = (): Json => committed('team_holdings_table.json');
const workbook = (): Json => committed('team_holdings_workbook.json');

/** The object at a path of a configuration, to change one thing about a copy of an example. */
function at(root: Json, ...path: (string | number)[]): Json {
  let node: unknown = root;
  for (const key of path) node = (node as Record<string | number, unknown>)[key];
  return node as Json;
}

/** A copy of an example with one change made to it. */
function changed(example: () => Json, change: (config: Json) => void): Json {
  const config = example();
  change(config);
  return config;
}

const accepts = (config: unknown): boolean => teamHoldingsConfig.safeParse(config).success;

/** Where a refusal points: the paths of its problems, joined by dots. */
function refusalPaths(config: unknown): string[] {
  const result = teamHoldingsConfig.safeParse(config);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

/** Everything a refusal says, as one text. */
function refusalText(config: unknown): string {
  const result = teamHoldingsConfig.safeParse(config);
  return result.success ? '' : JSON.stringify(result.error.issues);
}

const columnsOf = (config: Json): { name: string; source: string }[] =>
  at(config, 'source', 'layout', 'export').columns as { name: string; source: string }[];

describe('the two committed examples of the Team holdings configuration', () => {
  it('reads both, and both are made up', () => {
    for (const example of [table(), workbook()]) {
      const config = teamHoldingsConfig.parse(example);
      expect(teamHoldingsIsSynthetic(config)).toBe(true);
    }
    expect(teamHoldingsConfig.parse(table()).source.connection).toBe('team_tables');
    expect(teamHoldingsConfig.parse(workbook()).source.connection).toBe('team_workbooks');
  });

  it('names two connections the registry has, each with nothing built for the service', () => {
    const registry = connectionsConfig.parse(committed('connections.json'));
    for (const key of TEAM_HOLDINGS_CONNECTIONS) {
      const entry = registry.connections.find((connection) => connection.key === key);
      expect(entry, key).toBeDefined();
      expect(entry?.slot, key).toBeNull();
      expect(
        entry?.implementations.every((implementation) => !implementation.built),
        key,
      ).toBe(true);
    }
  });

  it('holds only invented ids and addresses under the reserved name', () => {
    const text = JSON.stringify([table(), workbook()]);
    // An address of Microsoft's own cloud would be a real organization or a real file host.
    expect(text).not.toMatch(/dynamics\.com|sharepoint\.com|microsoft\.com/);
    expect(at(table(), 'source').organization).toMatch(/\.example$/);
    expect(at(workbook(), 'source').fileHost).toMatch(/\.example$/);
    for (const example of [table(), workbook()])
      for (const id of Object.values(at(example, 'signIn')))
        // One digit repeated: plainly not an id anything issued.
        expect(String(id).replaceAll('-', '')).toMatch(/^(\d)\1*4\1*8\1*$/);
  });

  it("signs the workbook's header as the operations workbook intake does", () => {
    const template = at(workbook(), 'source', 'template');
    const header = template.header as string[];
    const hash = createHash('sha256').update(header.join('\u001f'), 'utf8').digest('hex');
    expect(template.headerHash).toBe(hash);
  });

  it('writes each layout in the form of the accounting layout', () => {
    for (const example of [table(), workbook()]) {
      const layout = at(example, 'source', 'layout');
      const asCsv = { ...layout, export: { ...at(layout, 'export'), format: 'csv' } };
      expect(accountingLayout.safeParse(asCsv).success).toBe(true);
    }
  });

  it('gives the column that carries each field', () => {
    expect(holdingsColumns(teamHoldingsConfig.parse(table()).source.layout)).toEqual({
      investmentNumber: 'synth_investmentnumber',
      companyName: 'synth_companyname',
      periodEnd: 'synth_asof',
      fairValue: 'synth_fairvalue',
      vehicle: 'synth_vehicle',
      currency: 'synth_currency',
      cost: 'synth_cost',
    });
    expect(holdingsColumns(teamHoldingsConfig.parse(workbook()).source.layout)).toEqual({
      investmentNumber: 'InvestmentNumber',
      companyName: 'CompanyName',
      periodEnd: 'PeriodEnd',
      fairValue: 'FairValue',
      vehicle: 'Vehicle',
      currency: 'Currency',
      cost: 'Cost',
    });
  });

  it('refuses to give the columns of a layout the contract has not read', () => {
    const layout = teamHoldingsConfig.parse(table()).source.layout;
    const without = {
      ...layout,
      export: {
        ...layout.export,
        columns: layout.export.columns.filter((column) => column.source !== HOLDINGS_SOURCES.cost),
      },
    };
    expect(() => holdingsColumns(without)).toThrow('The layout has no column for cost');
  });
});

describe('the fields of a holdings row', () => {
  it('are seven, four of them the accounting row already has', () => {
    expect(HOLDINGS_FIELDS).toEqual([
      'investmentNumber',
      'companyName',
      'periodEnd',
      'fairValue',
      'vehicle',
      'currency',
      'cost',
    ]);
    for (const field of ['investmentNumber', 'companyName', 'periodEnd', 'fairValue'] as const)
      expect(HOLDINGS_SOURCES[field]).toBe(ROW_SOURCES[field]);
    expect(new Set(Object.values(HOLDINGS_SOURCES)).size).toBe(HOLDINGS_FIELDS.length);
    expect(HOLDINGS_MONEY_FIELDS).toEqual(['cost', 'fairValue']);
  });
});

describe('a malformed id is refused', () => {
  const MALFORMED = [
    '',
    'not-an-id',
    '11111111-1111-4111-8111-11111111111',
    '11111111-1111-4111-8111-1111111111111',
    '11111111111141118111111111111111',
    '{11111111-1111-4111-8111-111111111111}',
    '11111111-1111-4111-8111-11111111111g',
    ' 11111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-8111-111111111111\n',
    'common',
    'organizations',
    'synthetic.example',
  ];

  it.each(MALFORMED)('the tenant id %j', (id) => {
    const config = changed(table, (c) => (at(c, 'signIn').tenantId = id));
    expect(refusalPaths(config)).toEqual(['signIn.tenantId']);
  });

  it.each(MALFORMED)('the client id %j', (id) => {
    const config = changed(workbook, (c) => (at(c, 'signIn').clientId = id));
    expect(refusalPaths(config)).toEqual(['signIn.clientId']);
  });

  it('an id that is not text, or a sign-in with a key the contract does not know', () => {
    expect(accepts(changed(table, (c) => (at(c, 'signIn').tenantId = 1)))).toBe(false);
    expect(accepts(changed(table, (c) => delete at(c, 'signIn').clientId))).toBe(false);
    // A page under the reader's own sign-in holds no secret: a key that carries one is refused.
    const withSecret = changed(table, (c) => (at(c, 'signIn').clientSecret = 'made-up'));
    expect(accepts(withSecret)).toBe(false);
    expect(refusalText(withSecret)).not.toContain('made-up');
  });

  it('reads an id in upper case', () => {
    const upper = changed(
      table,
      (c) => (at(c, 'signIn').tenantId = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'),
    );
    expect(accepts(upper)).toBe(true);
  });

  const MALFORMED_GRAPH = [
    '',
    'two words',
    'drive/item',
    'drives/b!x/items/01x',
    '../root',
    'a:b',
    "a'b",
    'a%2Fb',
    'a?b=c',
    'a#b',
    'a.b',
    'x'.repeat(201),
  ];

  it.each(MALFORMED_GRAPH)('the drive id %j', (id) => {
    const config = changed(workbook, (c) => (at(c, 'source').driveId = id));
    expect(refusalPaths(config)).toEqual(['source.driveId']);
  });

  it.each(MALFORMED_GRAPH)('the item id %j', (id) => {
    const config = changed(workbook, (c) => (at(c, 'source').itemId = id));
    expect(refusalPaths(config)).toEqual(['source.itemId']);
  });
});

describe('an address that is not a Dataverse organization is refused', () => {
  const NOT_AN_ORGANIZATION = [
    '',
    'synthetic-team.crm.dynamics.com',
    'http://synthetic-team.crm.dynamics.com',
    'ftp://synthetic-team.crm.dynamics.com',
    'https://synthetic-team.crm.dynamics.com/',
    'https://synthetic-team.crm.dynamics.com/api/data/v9.2',
    'https://synthetic-team.crm.dynamics.com:443',
    'https://synthetic-team.crm.dynamics.com?x=1',
    'https://synthetic-team.crm.dynamics.com#x',
    // A sign-in part before the host, which a reserved name does not excuse.
    'https://someone@synthetic.example',
    'https://Synthetic-Team.crm.dynamics.com',
    'HTTPS://synthetic-team.crm.dynamics.com',
    ' https://synthetic-team.crm.dynamics.com',
    'https://synthetic-team.crm.dynamics.com ',
    'https://synthetic-team.crm.dynamics.com\n',
    // A name that only looks like one: the real suffix followed by another, or sitting below it.
    'https://synthetic-team.crm.dynamics.com.synthetic.net',
    'https://crm.dynamics.com.synthetic.net',
    'https://synthetic-team.crm.dynamics.com.',
    'https://crm.dynamics.com',
    'https://a.b.crm.dynamics.com',
    'https://synthetic-team.crmx.dynamics.com',
    'https://synthetic-team.crm0.dynamics.com',
    'https://synthetic-team.crm1.dynamics.com',
    'https://synthetic-team.crm04.dynamics.com',
    'https://synthetic-team.crm100.dynamics.com',
    'https://synthetic-team.crm.dynamics.net',
    'https://synthetic-team.crm.dynamic.com',
    'https://synthetic-team.xcrm.dynamics.com',
    'https://synthetic-team-crm.dynamics.com',
    'https://-synthetic.crm.dynamics.com',
    'https://synthetic-.crm.dynamics.com',
    'https://synthetic_team.crm.dynamics.com',
    'https://*.crm.dynamics.com',
    'https://.crm.dynamics.com',
    // An address in numbers, and a host with no dot.
    'https://192.0.2.10',
    'https://localhost',
    'https://[2001:db8::1]',
    // Another cloud's address waits for a reviewed change of the contract.
    'https://synthetic-team.crm.microsoftdynamics.us',
    'https://synthetic-team.crm.dynamics.cn',
    'https://synthetic-team.crm.microsoftdynamics.de',
    // crm9 is the government community cloud.
    'https://synthetic-team.crm9.dynamics.com',
    // The reserved name ends the host, or the address is not a made-up one either.
    'https://synthetic-team.example.com',
    'https://synthetic-team.crm.dynamics.example/',
    'http://synthetic-team.crm.dynamics.example',
    'https://example',
  ];

  it.each(NOT_AN_ORGANIZATION)('%j', (address) => {
    const config = changed(table, (c) => (at(c, 'source').organization = address));
    expect(refusalPaths(config)).toEqual(['source.organization']);
  });

  it('says what an organization address is, and never repeats the address it was given', () => {
    const address = 'https://synthetic-team.crm.dynamics.com.synthetic.net';
    const text = refusalText(changed(table, (c) => (at(c, 'source').organization = address)));
    expect(text).toContain('Not the address of a Dataverse organization');
    expect(text).not.toContain('synthetic.net');
  });

  it.each([
    'https://synthetic-team.crm.dynamics.com',
    'https://synthetic-team.crm4.dynamics.com',
    'https://synthetic-team.crm2.dynamics.com',
    'https://synthetic-team.crm22.dynamics.com',
    'https://synthetic-team.crm99.dynamics.com',
    'https://synthetic0team.crm.dynamics.com',
  ])('reads %j as an organization of the public cloud, and not as a made-up one', (address) => {
    const config = teamHoldingsConfig.parse(
      changed(table, (c) => (at(c, 'source').organization = address)),
    );
    expect(teamHoldingsIsSynthetic(config)).toBe(false);
  });

  it('reads any https host under the reserved name as a made-up one', () => {
    for (const address of ['https://synthetic.example', 'https://a.b.c.example']) {
      const config = teamHoldingsConfig.parse(
        changed(table, (c) => (at(c, 'source').organization = address)),
      );
      expect(teamHoldingsIsSynthetic(config)).toBe(true);
    }
  });

  it.each([
    '',
    'https://synthetic-team.sharepoint.example',
    'synthetic-team.sharepoint.example/sites/synthetic',
    'synthetic-team.sharepoint.example:443',
    'Synthetic-Team.sharepoint.example',
    '*.sharepoint.example',
    'someone@synthetic.example',
    'synthetic-team.sharepoint.example.',
    'sharepoint',
    '192.0.2.10',
    ' synthetic-team.sharepoint.example',
  ])('refuses the file host %j: a host name and nothing more', (host) => {
    const config = changed(workbook, (c) => (at(c, 'source').fileHost = host));
    expect(refusalPaths(config)).toEqual(['source.fileHost']);
  });

  it('reads a file host that is not under the reserved name as not made up', () => {
    const config = teamHoldingsConfig.parse(
      changed(workbook, (c) => (at(c, 'source').fileHost = 'synthetic-team.sharepoint.com')),
    );
    expect(teamHoldingsIsSynthetic(config)).toBe(false);
  });
});

describe('an injected name is refused', () => {
  const INJECTED = [
    '',
    ' synth_teamholdings',
    'synth_teamholdings ',
    'synth teamholdings',
    "synth_teamholdings'",
    'synth_teamholdings"',
    'synth_teamholdings,synth_other',
    'synth_teamholdings/synth_other',
    'synth_teamholdings?$top=1',
    'synth_teamholdings&$expand=synth_other',
    'synth_teamholdings($select=synth_other)',
    'synth_teamholdings;drop',
    'synth_teamholdings\u0000',
    'synth_teamholdings\n',
    'synth_teamholdings%20',
    'synth.teamholdings',
    'synth-teamholdings',
    '$metadata',
    '_synth',
    '1synth',
    '../synth',
    'synth_téam',
    'x'.repeat(121),
  ];

  it.each(INJECTED)("the table's set name %j", (name) => {
    const config = changed(table, (c) => (at(c, 'source').entitySet = name));
    expect(refusalPaths(config)).toEqual(['source.entitySet']);
  });

  it.each(INJECTED)('a column name %j', (name) => {
    const config = changed(table, (c) => (columnsOf(c)[2]!.name = name));
    expect(refusalPaths(config)).toContain('source.layout.export.columns.2.name');
  });

  it.each(INJECTED.filter((name) => name !== ''))(
    'a column name of a workbook layout %j',
    (name) => {
      const config = changed(workbook, (c) => (columnsOf(c)[3]!.name = name));
      expect(refusalPaths(config)).toContain('source.layout.export.columns.3.name');
    },
  );

  it.each([
    '',
    'vehicle',
    'vehicle.',
    '.name',
    'vehicle.name.more',
    'Vehicle.name',
    'vehicle.Name',
    'vehicle name',
    "vehicle.name'",
    'vehicle.name,investment.cost',
    'vehicle/name',
    '1vehicle.name',
  ])('a source %j', (source) => {
    const config = changed(table, (c) => (columnsOf(c)[2]!.source = source));
    expect(refusalPaths(config)).toContain('source.layout.export.columns.2.source');
  });

  it('never repeats the name it refused', () => {
    const name = "synth_made_up' or 1 eq 1";
    for (const config of [
      changed(table, (c) => (at(c, 'source').entitySet = name)),
      changed(table, (c) => (columnsOf(c)[2]!.name = name)),
    ])
      expect(refusalText(config)).not.toContain('made_up');
  });

  it('reads a name of letters, digits and underscores, 120 at most', () => {
    for (const name of ['a', 'Synth_Table_01', `s${'x'.repeat(119)}`])
      expect(accepts(changed(table, (c) => (at(c, 'source').entitySet = name)))).toBe(true);
  });
});

describe('duplicate columns are refused', () => {
  it('a column listed twice', () => {
    const config = changed(table, (c) => {
      const columns = columnsOf(c);
      columns.push({ ...columns[0]! });
    });
    const paths = refusalPaths(config);
    expect(paths).toContain('source.layout.export.columns.7.name');
    // The second copy also carries the first one's field a second time.
    expect(refusalText(config)).toContain('More than one column carries');
  });

  it('two names that differ only in case, which the source reads as one column', () => {
    const config = changed(workbook, (c) => (columnsOf(c)[3]!.name = 'VEHICLE'));
    expect(refusalPaths(config)).toContain('source.layout.export.columns.3.name');
    expect(refusalText(config)).toContain('A column is listed once');
  });

  it.each(HOLDINGS_FIELDS)('the field %s carried by two columns', (field) => {
    const config = changed(workbook, (c) => {
      // Sector is the one column of the example the read does not show.
      columnsOf(c)[3]!.source = HOLDINGS_SOURCES[field];
    });
    expect(refusalText(config)).toContain(
      `More than one column carries ${HOLDINGS_SOURCES[field]}`,
    );
  });

  it.each(HOLDINGS_FIELDS)('the field %s carried by no column', (field) => {
    const config = changed(table, (c) => {
      const columns = columnsOf(c);
      const index = columns.findIndex((column) => column.source === HOLDINGS_SOURCES[field]);
      columns.splice(index, 1);
      at(c, 'source', 'layout', 'import').keyColumns = [columns[0]!.name];
    });
    expect(refusalText(config)).toContain(`No column carries ${HOLDINGS_SOURCES[field]}`);
  });

  it('a key column listed twice, or one that is not a column that carries a field', () => {
    const twice = changed(
      table,
      (c) =>
        (at(c, 'source', 'layout', 'import').keyColumns = [
          'synth_investmentnumber',
          'synth_investmentnumber',
        ]),
    );
    expect(refusalPaths(twice)).toEqual(['source.layout.import.keyColumns']);
    const unknown = changed(
      table,
      (c) => (at(c, 'source', 'layout', 'import').keyColumns = ['synth_other']),
    );
    expect(refusalPaths(unknown)).toEqual(['source.layout.import.keyColumns.0']);
    const unread = changed(
      workbook,
      (c) => (at(c, 'source', 'layout', 'import').keyColumns = ['InvestmentNumber', 'Sector']),
    );
    expect(refusalPaths(unread)).toEqual(['source.layout.import.keyColumns.1']);
    const none = changed(table, (c) => (at(c, 'source', 'layout', 'import').keyColumns = []));
    expect(accepts(none)).toBe(false);
  });

  it("a table's column name with a capital, which the Web API never writes", () => {
    const config = changed(table, (c) => {
      const columns = columnsOf(c);
      const index = columns.findIndex((column) => column.name === 'synth_companyname');
      columns[index]!.name = 'synth_CompanyName';
    });
    expect(refusalText(config)).toContain('logical name, in lower case');
  });

  it('a table that lists a column the read does not show, which a workbook may hold', () => {
    const config = changed(table, (c) =>
      columnsOf(c).push({ name: 'synth_sector', source: 'portfolio_company.sector' }),
    );
    expect(refusalPaths(config)).toEqual(['source.layout.export.columns.7.source']);
    expect(accepts(workbook())).toBe(true);
  });

  it('more columns than a layout holds', () => {
    const config = changed(workbook, (c) => {
      const columns = columnsOf(c);
      for (let i = 0; columns.length <= 200; i += 1)
        columns.push({ name: `Unread${i}`, source: `unread.column_${i}` });
    });
    expect(refusalPaths(config)).toContain('source.layout.export.columns');
  });
});

describe('the configuration is read strictly', () => {
  it.each<[string, (config: Json) => void]>([
    ['at the top', (c) => (c.extra = true)],
    ['in the source', (c) => (at(c, 'source').extra = true)],
    ['in the layout', (c) => (at(c, 'source', 'layout').extra = true)],
    ['in the export', (c) => (at(c, 'source', 'layout', 'export').extra = true)],
    ['in the import', (c) => (at(c, 'source', 'layout', 'import').extra = true)],
    ['in a column', (c) => (at(c, 'source', 'layout', 'export', 'columns', 0).extra = true)],
  ])('refuses a key it does not know %s', (_where, change) => {
    expect(accepts(changed(table, change))).toBe(false);
    expect(accepts(changed(workbook, change))).toBe(false);
  });

  it('refuses what an accounting layout may say and a holdings layout may not', () => {
    const column = (c: Json): Json => at(c, 'source', 'layout', 'export', 'columns', 0);
    expect(accepts(changed(table, (c) => (column(c).optional = true)))).toBe(false);
    expect(accepts(changed(table, (c) => (column(c).unit = 'USD')))).toBe(false);
    expect(accepts(changed(table, (c) => (column(c).requires = 'synth_asof')))).toBe(false);
    const lenient = changed(
      table,
      (c) => (at(c, 'source', 'layout', 'import').rejectUnknownColumns = false),
    );
    expect(refusalPaths(lenient)).toEqual(['source.layout.import.rejectUnknownColumns']);
    const dated = changed(
      table,
      (c) => (at(c, 'source', 'layout', 'export').dateFormat = 'DD/MM/YYYY'),
    );
    expect(refusalPaths(dated)).toEqual(['source.layout.export.dateFormat']);
  });

  it('reads the unit a source writes its figures in, which each layout must say and no other word does', () => {
    for (const example of [table, workbook])
      expect(teamHoldingsConfig.parse(example()).source.layout.export.figuresIn).toBe('units');
    for (const unit of HOLDINGS_FIGURE_UNITS) {
      const written = changed(
        workbook,
        (c) => (at(c, 'source', 'layout', 'export').figuresIn = unit),
      );
      expect(teamHoldingsConfig.parse(written).source.layout.export.figuresIn).toBe(unit);
    }
    // No default: a page that guessed would show a figure a thousand or a million times off.
    const unsaid = changed(table, (c) => delete at(c, 'source', 'layout', 'export').figuresIn);
    expect(refusalPaths(unsaid)).toEqual(['source.layout.export.figuresIn']);
    for (const unit of ['Thousands', 'billions', 'USD', '', 1000, null, true])
      expect(
        refusalPaths(
          changed(workbook, (c) => (at(c, 'source', 'layout', 'export').figuresIn = unit)),
        ),
        String(unit),
      ).toEqual(['source.layout.export.figuresIn']);
  });

  it("refuses a layout written for the other kind of source, and one source's keys on the other", () => {
    const wrongFormat = changed(
      table,
      (c) => (at(c, 'source', 'layout', 'export').format = 'workbook'),
    );
    expect(refusalPaths(wrongFormat)).toEqual(['source.layout.export.format']);
    const csv = changed(workbook, (c) => (at(c, 'source', 'layout', 'export').format = 'csv'));
    expect(refusalPaths(csv)).toEqual(['source.layout.export.format']);
    const tableWithDrive = changed(table, (c) => (at(c, 'source').driveId = 'b!synthetic'));
    expect(accepts(tableWithDrive)).toBe(false);
    const workbookWithSet = changed(workbook, (c) => (at(c, 'source').entitySet = 'synth_x'));
    expect(accepts(workbookWithSet)).toBe(false);
  });

  it('refuses a connection that is not one of the two, and a source with none', () => {
    for (const connection of ['power_bi', 'sharepoint', 'mcp', '', 'TEAM_TABLES'])
      expect(accepts(changed(table, (c) => (at(c, 'source').connection = connection)))).toBe(false);
    expect(accepts(changed(table, (c) => delete at(c, 'source').connection))).toBe(false);
    expect(accepts(changed(table, (c) => delete c.source))).toBe(false);
    expect(accepts(changed(table, (c) => delete c.signIn))).toBe(false);
    expect(accepts(null)).toBe(false);
    expect(accepts([])).toBe(false);
  });
});

describe("the page's switch", () => {
  it('is on in both examples, and the contract reads either word', () => {
    expect(TEAM_HOLDINGS_SWITCH).toEqual(['on', 'off']);
    for (const example of [table, workbook]) {
      expect(teamHoldingsSwitch(example())).toBe('on');
      expect(teamHoldingsConfig.parse(example()).switch).toBe('on');
      const off = changed(example, (c) => (c.switch = 'off'));
      expect(teamHoldingsSwitch(off)).toBe('off');
      expect(teamHoldingsConfig.parse(off).switch).toBe('off');
    }
  });

  it('reads off whatever else the configuration holds, since it is read before the rest', () => {
    expect(teamHoldingsSwitch({ switch: 'off' })).toBe('off');
    expect(teamHoldingsSwitch({ switch: 'off', signIn: {}, source: {} })).toBe('off');
    expect(accepts({ switch: 'off', signIn: {}, source: {} })).toBe(false);
  });

  it.each<[string, unknown]>([
    ['no switch', { signIn: {}, source: {} }],
    ['a capital', { switch: 'Off' }],
    ['another word', { switch: 'disabled' }],
    ['a space', { switch: 'off ' }],
    ['a true', { switch: true }],
    ['a false', { switch: false }],
    ['a number', { switch: 0 }],
    ['a null', { switch: null }],
    ['an object', { switch: { value: 'off' } }],
    ['a list', [{ switch: 'off' }]],
    ['text', 'off'],
    ['nothing', null],
  ])('reads %s as neither word', (_what, parsed) => {
    expect(teamHoldingsSwitch(parsed)).toBeNull();
  });

  it('reads a switch the configuration holds itself, never one it inherits', () => {
    const inherited: unknown = Object.create({ switch: 'off' });
    expect(teamHoldingsSwitch(inherited)).toBeNull();
  });

  it('refuses a configuration with no switch or another word, naming the key alone', () => {
    for (const example of [table, workbook]) {
      expect(refusalPaths(changed(example, (c) => delete c.switch))).toEqual(['switch']);
      const misspelt = changed(example, (c) => (c.switch = 'of'));
      expect(refusalPaths(misspelt)).toEqual(['switch']);
      expect(refusalText(misspelt)).not.toContain('"of"');
    }
  });
});

describe("a workbook's template against its layout", () => {
  const template = (c: Json): Json => at(c, 'source', 'template');
  const mapping = (c: Json): Record<string, string> =>
    template(c).columns as Record<string, string>;

  it('reads a workbook with no template yet: the page then reads no row', () => {
    const config = teamHoldingsConfig.parse(
      changed(workbook, (c) => (at(c, 'source').template = null)),
    );
    expect(config.source.connection).toBe('team_workbooks');
    expect(teamHoldingsIsSynthetic(config)).toBe(true);
    expect(accepts(changed(workbook, (c) => delete at(c, 'source').template))).toBe(false);
  });

  it('refuses a header cell mapped onto a column the layout does not have, by its position', () => {
    const config = changed(workbook, (c) => (mapping(c).Sector = 'MadeUpColumn'));
    expect(refusalPaths(config)).toEqual(['source.template.header.3']);
    expect(refusalText(config)).not.toContain('MadeUpColumn');
  });

  it('refuses a mapping for a cell the header does not hold', () => {
    const config = changed(workbook, (c) => (mapping(c)['Made-up cell'] = 'Sector'));
    const paths = refusalPaths(config);
    expect(paths).toContain('source.template.columns');
    expect(refusalText(config)).not.toContain('Made-up cell');
  });

  it.each(HOLDINGS_FIELDS)('refuses a template that leaves the %s column unmapped', (field) => {
    const config = changed(workbook, (c) => {
      const columns = columnsOf(c);
      const column = columns.find((candidate) => candidate.source === HOLDINGS_SOURCES[field])!;
      const cell = Object.entries(mapping(c)).find(([, target]) => target === column.name)![0];
      const t = template(c);
      // Take the cell out of the header, its mapping and the totals, and sign the header again.
      t.header = (t.header as string[]).filter((candidate) => candidate !== cell);
      delete mapping(c)[cell];
      t.headerHash = createHash('sha256')
        .update((t.header as string[]).join('\u001f'), 'utf8')
        .digest('hex');
      delete t.controlTotal;
    });
    expect(refusalPaths(config)).toEqual(['source.template.columns']);
    expect(refusalText(config)).toContain(
      `No header cell maps onto the column that carries ${HOLDINGS_SOURCES[field]}`,
    );
  });

  it('refuses a control total of a column that does not hold money', () => {
    const rows = changed(
      workbook,
      (c) => (at(c, 'source', 'template', 'controlTotal').totals = ['Cost', 'Sector']),
    );
    expect(refusalPaths(rows)).toEqual(['source.template.controlTotal.totals.1']);
    const cells = changed(
      workbook,
      (c) =>
        (template(c).controlTotal = {
          kind: 'cells',
          cells: [
            { currency: 'USD', header: 'Fair value', sheet: 'Notes', cell: 'B2' },
            { currency: 'USD', header: 'As of', sheet: 'Notes', cell: 'B3' },
          ],
        }),
    );
    expect(refusalPaths(cells)).toEqual(['source.template.controlTotal.cells.1.header']);
  });

  it('reads control totals held in named cells, one per currency and money column', () => {
    const config = changed(
      workbook,
      (c) =>
        (template(c).controlTotal = {
          kind: 'cells',
          cells: [
            { currency: 'USD', header: 'Cost', sheet: 'Notes', cell: 'B2' },
            { currency: 'USD', header: 'Fair value', sheet: 'Notes', cell: 'B3' },
            { currency: 'EUR', header: 'Cost', sheet: 'Notes', cell: 'C2' },
            { currency: 'EUR', header: 'Fair value', sheet: 'Notes', cell: 'C3' },
          ],
        }),
    );
    expect(accepts(config)).toBe(true);
    expect(accepts(changed(workbook, (c) => delete template(c).controlTotal))).toBe(true);
  });

  it('refuses text that carries a control character, or more than a cell would hold', () => {
    const sign = (t: Json): void => {
      t.headerHash = createHash('sha256')
        .update((t.header as string[]).join('\u001f'), 'utf8')
        .digest('hex');
    };
    const sheet = changed(workbook, (c) => {
      (template(c).sheets as string[])[1] = 'Notes\u0007';
    });
    expect(refusalPaths(sheet)).toEqual(['source.template.sheets.1']);
    const cell = changed(workbook, (c) => {
      const t = template(c);
      const long = 'S'.repeat(201);
      (t.header as string[])[3] = long;
      delete mapping(c).Sector;
      mapping(c)[long] = 'Sector';
      sign(t);
    });
    expect(refusalPaths(cell)).toEqual(['source.template.header.3']);
    const label = changed(workbook, (c) => {
      const rows = at(c, 'source', 'template', 'controlTotal').rows as { label: string }[];
      rows[0]!.label = 'Total\u001fUSD';
    });
    expect(refusalPaths(label)).toEqual(['source.template.controlTotal.rows.0.label']);
  });

  it("keeps the workbook template's own rules", () => {
    const badHash = changed(workbook, (c) => (template(c).headerHash = 'c6'));
    expect(refusalPaths(badHash)).toEqual(['source.template.headerHash']);
    const badSheet = changed(workbook, (c) => (template(c).headerSheet = 'Made-up sheet'));
    expect(refusalPaths(badSheet)).toEqual(['source.template.headerSheet']);
    const extra = changed(workbook, (c) => (template(c).extra = true));
    expect(accepts(extra)).toBe(false);
  });
});

describe('telling a made-up configuration from a live one', () => {
  it('goes by the address of the source and by nothing else', () => {
    const live: TeamHoldingsConfig = teamHoldingsConfig.parse(
      changed(
        table,
        (c) => (at(c, 'source').organization = 'https://synthetic.crm11.dynamics.com'),
      ),
    );
    expect(teamHoldingsIsSynthetic(live)).toBe(false);
    // Ids that look made up do not make a configuration a made-up one.
    expect(live.signIn.tenantId).toBe('11111111-1111-4111-8111-111111111111');
  });
});
