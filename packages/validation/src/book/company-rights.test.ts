import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Which rights we have in each company, ticked off (decision 0041, D51). The list says beside each
 * company which of our vehicles holds it, and that made sponsors' funds of our own vehicles. Every
 * name here is made up.
 */

const read = (tab: string, lines: string, file = `${tab}.xlsx`): BookFileReading =>
  readSheets([drawnSheet(tab, lines)], [], file);

describe('a list of the rights we have in each company', () => {
  const NAMED = `
    Rights we have, by company
    Y = yes, N = no, blank = not checked

    Company | Held by | Board seat | Observer | Information | Pre-emption | Tag | Drag | Veto matters | Source
    Mock Juniper Software | SBCI III | N | Y | Y | Y | Y | Y | 4 | SHA 2024-05-17, cl. 7-12
    Demo Cobalt Dental | SBCI II | N | N | Y | Y | Y | Y | none | SHA 2022
    Trial Bluewater Logistics |  |  |  |  |  |  |  |  | in negotiation
  `;
  const BARE = `
    Portfolio company | Board seat | Observer | Information rights | Tag-along | Drag-along | ROFR
    Mock Juniper Software | N | Y | Y | Y | Y | Y
    Demo Cobalt Dental | N | N | Y | Y | Y | N
  `;

  it.each([
    ['Rights', NAMED],
    ['Rights', NAMED.replace('Held by', 'Vehicle').replaceAll('SBCI', 'Sample Beach Co-Invest')],
    ['Sheet1', BARE],
    ['Governance matrix', BARE.toUpperCase()],
    ['Sheet1', BARE.replaceAll(' Y ', ' x ').replaceAll(' N ', '  ')],
  ])('gives no record, and says why: %s', (tab, lines) => {
    const reading = read(tab, lines, 'Book.xlsx');
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading, tab)).join('\n')).toContain(
      'this is a list of which rights we have in each company. The book keeps a right with the class of security that has it and in words, and not as a yes or a no beside a company, so nothing on it is read.',
    );
  });

  it('is no list of positions with a mark for a right beside each', () => {
    const reading = read(
      'Holdings',
      `
      As of 30 September 2026
      Company | Held by | Cost ($m) | Fair value ($m) | Board seat | Tag | Drag
      Mock Juniper Software | Sample Beach Co-Invest III | 25.0 | 31.0 | N | Y | Y
      Demo Cobalt Dental | Sample Beach Co-Invest II | 15.0 | 14.0 | N | Y | Y
      `,
    );
    expect(sheetOf(reading, 'Holdings')).toMatchObject({ use: true, kind: 'holding', needs: [] });
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Beach Co-Invest III',
      'Sample Beach Co-Invest II',
    ]);
  });

  it('is no list of companies that says of each who sits on its board', () => {
    const reading = read(
      'Companies',
      `
      Company | Sector | Country | Board seat | Observer
      Mock Juniper Software | Software | United States | Y | N
      Demo Cobalt Dental | Healthcare | United States | N | Y
      `,
    );
    expect(sheetOf(reading, 'Companies')).toMatchObject({ use: true, kind: 'company' });
    expect(reading.rows).toHaveLength(2);
  });

  it('is no list of rights in words, each with its class of security', () => {
    const reading = read(
      'Rights',
      `
      Company | Security class | Right | Summary
      Mock Juniper Software | Series B Preferred | Board seat | One seat while above 5 percent
      Demo Cobalt Dental | Class A | Tag along | Pro rata on any sale by the sponsor
      `,
    );
    expect(sheetOf(reading, 'Rights')).toMatchObject({ use: true, kind: 'security_right' });
    expect(reading.rows).toHaveLength(2);
  });
});

describe('companies that a vehicle of ours holds', () => {
  const list = (heading: string, one: string, two: string): string => `
    Company | ${heading} | Sector
    Mock Juniper Software | ${one} | Software
    Demo Cobalt Dental | ${two} | Healthcare
  `;

  it.each(['Held by', 'Held through', 'HELD BY'])(
    'are companies, whose vehicle is no fund of a sponsor: %s',
    (heading) => {
      const reading = read(
        'Companies',
        list(heading, 'Sample Beach Co-Invest III', 'Sample Beach CV I'),
      );
      expect(sheetOf(reading, 'Companies')).toMatchObject({ use: true, kind: 'company' });
      expect(reading.rows.map(({ kind, values }) => [kind, values.fund])).toEqual([
        ['company', undefined],
        ['company', undefined],
      ]);
    },
  );

  it('are asked about where nothing tells whose the names are', () => {
    const reading = read('Companies', list('Held by', 'SBCI III', 'SBCI II'));
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Companies')).join()).toContain(
      'The rows could be fund holdings or companies',
    );
  });
});
