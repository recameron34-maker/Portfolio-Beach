import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';
import { isLastFirst, severalPeople } from './main-contact.js';
import type { BookFileReading } from './reading.js';

/*
 * The people on a list with a firm on each line (decision 0041, D51). A list of whom to call at each
 * manager was read as a list of managers: the people were lost, and "Assistant: Mock Kim" became the
 * description of a firm. Every name and every address here is made up.
 */

const read = (lines: string, tab = 'Contacts', choices: BookChoices['sheets'] = []) =>
  readSheets([drawnSheet(tab, lines)], choices, 'GP contacts.xlsx');
const people = ({ rows }: BookFileReading): string[] =>
  rows.map(({ kind, values: { fullName, sponsor, title, email } }) =>
    [kind, fullName, sponsor, title, email].map((one) => one ?? 'none').join(', '),
  );

describe('a list with a person at each manager', () => {
  const BOTH = `
    GP contacts

    GP | Main contact | Title | Email | IR contact | IR email | Comment
    Example Northgate Partners | Example Drew | Partner | drew@northgate.example.com | Example Lee | ir@northgate.example.com |
    Mock Harborview Capital | Mock Blair | Managing Director | blair@harborview.example.com | Mock Robin | robin@harborview.example.com | Assistant: Mock Kim
    Trial Meridian Partners | Trial Kai, Trial Noa | Partners | kai@meridian.example.com; noa@meridian.example.com | Trial Eden | eden@meridian.example.com |
  `;

  it('is read as one of people, each with their own title and address', () => {
    const reading = read(BOTH);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'contact', needs: [] });
    expect(people(reading)).toEqual([
      'contact, Example Drew, Example Northgate Partners, Partner, drew@northgate.example.com',
      'contact, Mock Blair, Mock Harborview Capital, Managing Director, blair@harborview.example.com',
    ]);
  });

  it('says that a second person on a line is left out, and that a line with two is of nobody', () => {
    const sheet = sheetOf(read(BOTH));
    const said = sheet.findings.map(({ message }) => message).join('\n');
    for (const heading of ['IR contact', 'IR email'])
      expect(said).toContain(
        `"${heading}", is not read: it is of a second person on the line, and a line is read for one.`,
      );
    expect(skippedLines(sheet).at(-1)).toBe(
      '6: "Trial Kai, Trial Noa" names more than one person, and a line is read for one. Give each a line of their own to have them read.',
    );
  });

  it.each([
    'Primary contact',
    'Key contact',
    'KEY CONTACT',
    'Lead contact name',
    'Contact person',
    'Our contact',
    'Contact 1',
  ])('is known by any heading for a person: %s', (heading) => {
    const reading = read(`
      Firm | ${heading} | Email
      Example Northgate Partners | Example Drew | drew@northgate.example.com
      Mock Harborview Capital | Mock Blair | blair@harborview.example.com
    `);
    expect(people(reading)).toEqual([
      'contact, Example Drew, Example Northgate Partners, none, drew@northgate.example.com',
      'contact, Mock Blair, Mock Harborview Capital, none, blair@harborview.example.com',
    ]);
  });

  it.each(['Partner', 'Lead partner', 'Partner name'])(
    'takes "%s" for a person whose address stands beside the name',
    (heading) => {
      const reading = read(`
        GP | ${heading} | Email
        Example Northgate Partners | Example Drew | edrew@northgate.example.com
        Mock Harborview Capital | Mock Blair | blair.mock@harborview.example.com
      `);
      expect(people(reading).map((line) => line.split(', ')[1])).toEqual([
        'Example Drew',
        'Mock Blair',
      ]);
    },
  );
});

describe('what stays as it was', () => {
  it('is a list of managers with facts about them, which says where the people went', () => {
    const reading = read(
      `
      Sponsor | Region | Main contact | Email
      Example Northgate Partners | North America | Example Drew | drew@northgate.example.com
      Mock Harborview Capital | Europe | Mock Blair | blair@harborview.example.com
      `,
      'Sponsors',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'sponsor', needs: [] });
    expect(reading.rows).toHaveLength(2);
    expect(sheetOf(reading).findings.map(({ message }) => message)).toContain(
      'Column C, "Main contact", is not read: it names a person at each sponsor. To have them, load the file once more and say that its rows are contacts. It holds 2 cells.',
    );
  });

  it('is a partner that is a firm', () => {
    const alone = read(
      `
      Partner | Country | Email
      Example Northgate Partners | United States | ir@northgate.example.com
      Mock Harborview Capital | United Kingdom | ir@harborview.example.com
      `,
      'GPs',
    );
    const beside = read(`
      GP | Partner | Email
      Example Northgate Partners | Trial Meridian Partners | ir@northgate.example.com
      Mock Harborview Capital | Demo Summit Equity | ir@harborview.example.com
    `);
    for (const reading of [alone, beside]) {
      expect(reading.rows.map(({ kind }) => kind)).toEqual(['sponsor', 'sponsor']);
      expect(columnLines(sheetOf(reading)).join()).not.toContain('fullName');
    }
  });

  it('is the person on a deal, and the one at a client', () => {
    const deals = read(
      `
      Deal | Sponsor | Stage | Date received | Key contact | Email
      Trial Birch Holdings | Example Northgate Partners | Screening | 2026-11-03 | Example Drew | drew@northgate.example.com
      `,
      'Pipeline',
    );
    expect(deals.rows.map(({ kind }) => kind)).toEqual(['deal']);
    const clients = read(
      `
      Client | Main contact | Email
      Placeholder Teachers Pension | Demo Casey | casey@teachers.example.com
      Mock City Employees Retirement System | Mock Taylor | taylor@city.example.com
      `,
      'Clients',
    );
    expect(clients.rows).toEqual([]);
  });
});

describe('a line that names several people', () => {
  const two = (fullName: string, email = 'a@example.com', isTurned = false): boolean =>
    severalPeople(
      [
        { field: 'fullName', text: fullName },
        { field: 'email', text: email },
      ],
      isTurned,
    ) !== null;

  it.each([
    'Trial Kai, Trial Noa',
    'Trial Kai and Trial Noa',
    'Trial Kai & Trial Noa',
    'Trial Kai / Trial Noa',
    'Trial Kai\nTrial Noa',
    'Kai & Noa Trial',
    'Trial Kai, Trial Noa and Trial Eden',
  ])('is of nobody: %s', (name) => {
    expect(two(name)).toBe(true);
  });

  it.each([
    'Trial Kai',
    'Kai, Trial',
    'Trial Kai, CFA',
    'Trial Kai, Managing Director',
    'Trial Kai, Investor Relations',
    'Trial Kai / IR',
    'Investor Relations and Finance',
    'Mock O\u2019Brien-Smith',
    'Demo T. Taylor Jr.',
    '',
  ])('is no name of one: %s', (name) => {
    expect(two(name)).toBe(false);
  });

  it('is told from a last name that stands first by how the list writes them, or by two addresses', () => {
    expect(isLastFirst(['De La Cruz, Maria Elena', 'Blair, Mock', 'Demo Sky'])).toBe(true);
    expect(isLastFirst(['Trial Kai, Trial Noa', 'Mock Blair', 'Demo Sky'])).toBe(false);
    expect(two('De La Cruz, Maria Elena', 'maria@example.com', true)).toBe(false);
    expect(two('Trial Kai, Trial Noa', 'kai@example.com; noa@example.com', true)).toBe(true);
  });
});
