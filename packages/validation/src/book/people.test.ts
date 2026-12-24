import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { firmsFromAbove, hostOf } from './people.js';
import type { PersonLine } from './people.js';
import type { BookFileReading } from './reading.js';

/*
 * People on a list (decision 0041, D51): names in two columns, a firm written once over its people,
 * and the mark of a footnote behind a name. Every name and every address is invented.
 */

const valuesOf = (reading: BookFileReading, ...fields: string[]): unknown[][] =>
  reading.rows.map(({ values }) => fields.map((field) => values[field]));
const errorsOf = (reading: BookFileReading): string[] =>
  reading.rows.flatMap(({ findings }) =>
    findings.flatMap(({ severity, message }) => (severity === 'error' ? [message] : [])),
  );

describe('a first and a last name in two columns', () => {
  it('are one name in the order it is said, whichever stands first', () => {
    for (const [head, one, two] of [
      ['First name | Last name', 'Sample | Anders', 'Demo | Okafor'],
      ['Last name | First name', 'Anders | Sample', 'Okafor | Demo'],
      ['Surname | Forename', 'Anders | Sample', 'Okafor | Demo'],
      ['Family name | Given name', 'Anders | Sample', 'Okafor | Demo'],
    ] as const) {
      const reading = readSheets(
        drawnSheet(
          'People',
          `
          ${head} | Organisation | Position | Email
          ${one} | Example Growth Partners | Partner | anders@example.com
          ${two} | Example Growth Partners | Vice President | okafor@example.com
          `,
        ),
      );
      expect(sheetOf(reading).kind, head).toBe('contact');
      expect(valuesOf(reading, 'fullName', 'sponsor'), head).toEqual([
        ['Sample Anders', 'Example Growth Partners'],
        ['Demo Okafor', 'Example Growth Partners'],
      ]);
    }
  });

  it('have the middle name between them, and stand alone where one is all there is', () => {
    const reading = readSheets(
      drawnSheet(
        'People',
        `
        Last name | First name | Middle name | Firm                    | Email
        Anders    | Sample     | Q.          | Example Growth Partners | anders@example.com
        Okafor    |            |             | Example Growth Partners | okafor@example.com
        `,
      ),
    );
    expect(valuesOf(reading, 'fullName')).toEqual([['Sample Q. Anders'], ['Okafor']]);
  });

  it('are told where the last one is only called "Name"', () => {
    const list = (one: string, two: string): unknown[][] =>
      valuesOf(
        readSheets(
          drawnSheet(
            'People',
            `
            Name   | First name | Firm                    | Email
            ${one} | Sample     | Example Growth Partners | anders@example.com
            ${two} | Demo       | Example Growth Partners | okafor@example.com
            `,
          ),
        ),
        'fullName',
      );
    expect(list('Anders', 'Okafor')).toEqual([['Sample Anders'], ['Demo Okafor']]);
    // The whole name stands there already, and the first one is there for a letter.
    expect(list('Sample Anders', 'Demo Okafor')).toEqual([['Sample Anders'], ['Demo Okafor']]);
  });

  it('go by what a person chose for one of them', () => {
    const list = (columns: Record<string, string | null>): unknown[][] =>
      valuesOf(
        readSheets(
          drawnSheet(
            'People',
            `
            First name | Last name | Firm                    | Email
            Sample     | Anders    | Example Growth Partners | anders@example.com
            `,
          ),
          [{ sheet: 'People', use: true, columns }],
        ),
        'fullName',
        'email',
      );
    expect(list({ A: null })).toEqual([['Anders', 'anders@example.com']]);
    expect(list({ B: 'fullName' })).toEqual([['Sample Anders', 'anders@example.com']]);
  });

  it('leave one full name and two remarks as they are', () => {
    const reading = readSheets(
      drawnSheet(
        'People',
        `
        Name          | Firm                    | Email              | Note       | Comment
        Sample Anders | Example Growth Partners | anders@example.com | Met at AGM | Call in May
        `,
      ),
    );
    expect(valuesOf(reading, 'fullName')).toEqual([['Sample Anders']]);
  });
});

describe('a firm written once over its people', () => {
  const line = (row: number, firm: string, email: string): PersonLine => ({ row, firm, email });

  it('is found by where their addresses are', () => {
    expect(hostOf('D.BRATT@DEMOKESTREL.EXAMPLE')).toBe('demokestrel.example');
    expect(hostOf('m.ferrante@mockalder.example; office@mockalder.example')).toBe(
      'mockalder.example',
    );
    for (const text of ['', 'n/a', '@example.com']) expect(hostOf(text), text).toBe('');
    // Anybody can have an address there, whatever firm they are at.
    for (const host of ['gmail.com', 'yahoo.co.uk']) expect(hostOf(`person@${host}`)).toBe('');
    const { from, sure } = firmsFromAbove([
      line(1, '', 'nobody@example.com'),
      line(2, 'Example Partners', 'one@example.com'),
      line(3, '', 'two@example.com'),
      line(4, '', ''),
      line(5, '', 'three@example.org'),
      line(6, '', 'four@example.com'),
      line(7, 'Sample Capital', ''),
      line(8, '', 'five@example.com'),
    ]);
    expect([[...from], sure]).toEqual([
      [
        [3, 2],
        [6, 2],
      ],
      true,
    ]);
  });

  it('has to be written so where the people of two firms have their addresses at one place', () => {
    const lines = (...more: string[]): PersonLine[] => [
      line(1, 'Example Partners', 'one@example.com'),
      line(2, '', 'two@example.com'),
      ...more.map((firm, i) => line(i + 3, firm, `more${String(i)}@example.com`)),
    ];
    // Each firm is written once: the blank cell is one of the firm over it, to be checked.
    const once = firmsFromAbove(lines('Sample Capital', 'Trial Equity'));
    expect([[...once.from], once.sure]).toEqual([[[2, 1]], false]);
    // A firm is written on each row of its people: the blank cell is a gap.
    const each = firmsFromAbove(lines('Sample Capital', 'Sample Capital'));
    expect([...each.from]).toEqual([]);
    // The people of one firm alone are at that place, however it is written.
    const own = firmsFromAbove(lines('Example Partners', 'Example Partners'));
    expect([[...own.from], own.sure]).toEqual([[[2, 1]], true]);
  });

  it('is said to be checked where the addresses do not tell the firms apart', () => {
    const reading = readSheets(
      drawnSheet(
        'Contacts',
        `
        Sponsor                 | Contact       | Role                | Email
        Example Ridge Partners  | Sample Taylor | Portfolio reporting | taylor@example.com
                                | Sample Jordan | CFO                 | jordan@example.com
        Example Harbor Capital  | Sample Morgan | Investor relations  | morgan@example.com
        Mock Lantern Capital    | Sample Casey  | Associate           | casey@example.com
                                |               | Shared mailbox      | reporting@example.com
        Example Tidewater       | Demo Avery    | Associate           |
        `,
      ),
    );
    expect(valuesOf(reading, 'fullName', 'sponsor')).toEqual([
      ['Sample Taylor', 'Example Ridge Partners'],
      ['Sample Jordan', 'Example Ridge Partners'],
      ['Sample Morgan', 'Example Harbor Capital'],
      ['Sample Casey', 'Mock Lantern Capital'],
      // A mailbox is no second address of the person over it.
      [null, 'Mock Lantern Capital'],
      ['Demo Avery', 'Example Tidewater'],
    ]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: Column A gives a sponsor once over its people: a blank cell is read as the one above it. Check that this is right.',
    ]);
  });

  it('is given to the ones under it, and said, though a name or an address is missing', () => {
    const reading = readSheets(
      drawnSheet(
        'Contacts',
        `
        Reporting contacts at sponsors
        Sponsor                 | Contact       | Role                | Email
        Example Ridge Partners  | Sample Taylor | Portfolio reporting | taylor@ridge.example
                                | Sample Jordan | CFO                 | jordan@RIDGE.example
        Example Harbor Capital  | Sample Morgan | Investor relations  | morgan@harbor.example
                                |               | Shared mailbox      | reporting@harbor.example
        Mock Lantern Capital    | Sample Casey  | Associate           |
        `,
      ),
    );
    expect(valuesOf(reading, 'fullName', 'sponsor')).toEqual([
      ['Sample Taylor', 'Example Ridge Partners'],
      ['Sample Jordan', 'Example Ridge Partners'],
      ['Sample Morgan', 'Example Harbor Capital'],
      [null, 'Example Harbor Capital'],
      ['Sample Casey', 'Mock Lantern Capital'],
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: Column A gives a sponsor once over its people: a blank cell is read as the one above it where the address is at the same place.',
    );
    expect(errorsOf(reading)).toEqual([
      'Name is missing. Cell B6 is empty.',
      'Email is missing. Cell D7 is empty.',
    ]);
  });

  it('is not made up for a person with an address elsewhere, or with none', () => {
    const reading = readSheets(
      drawnSheet(
        'Contacts',
        `
        Full name           | Title     | Firm                    | Email
        Demo Bratt          | Partner   | Demo Kestrel Partners   | bratt@demokestrel.example
        Placeholder Nkemelu | Principal |                         | nkemelu@placeholdersummit.example
        Mock Oduya          | Associate |                         |
        Sample Harlan       | Partner   | Example Ridge Partners  | harlan@exampleridge.example
        `,
      ),
    );
    expect(valuesOf(reading, 'fullName', 'sponsor').slice(1, 3)).toEqual([
      ['Placeholder Nkemelu', null],
      ['Mock Oduya', null],
    ]);
    expect(
      errorsOf(reading).filter((message) => message.startsWith('Sponsor is missing')),
    ).toHaveLength(2);
  });
});

describe('the mark of a footnote behind the name of a deal', () => {
  const pipeline = (name: string, ...notes: string[]): BookFileReading =>
    readSheets(
      drawnSheet(
        'Pipeline',
        `
Project     | Company                | GP                      | Our ticket | Stage
Demo Falcon | Trial Birch Holdings   | Example Growth Partners | 60         | Closing
${name}     | Sample Clinic Software | Mock Ridge Capital      | 40         | Diligence
${notes.map((note) => `\n${note}`).join('')}
`,
      ),
    );

  it('is left off, and said, where the sheet has the note', () => {
    for (const [name, note] of [
      ['Demo Heron (1)', '(1) Ticket could go to 50 if the next vehicle holds its first close.'],
      ['Demo Heron*', '* Ticket could go to 50.'],
      ['Demo Heron [2]', '[2] Ticket could go to 50.'],
      ['Demo Heron (a)', '(a) Ticket could go to 50.'],
    ] as const) {
      const reading = pipeline(name, note);
      expect(valuesOf(reading, 'name'), name).toEqual([['Demo Falcon'], ['Demo Heron']]);
      const mark = name.slice('Demo Heron'.length).trim();
      expect(
        reading.rows[1]?.findings.map(({ message }) => message),
        name,
      ).toContain(
        `The mark "${mark}" after "Demo Heron" is taken for a footnote and left off the name.`,
      );
    }
  });

  it('is part of the name where no note has it, or where it tells two deals apart', () => {
    expect(valuesOf(pipeline('Demo Heron (1)'), 'name')[1]).toEqual(['Demo Heron (1)']);
    expect(valuesOf(pipeline('Demo Heron (2)', '(1) Something else.'), 'name')[1]).toEqual([
      'Demo Heron (2)',
    ]);
    expect(valuesOf(pipeline('Demo Heron (UK)', '(1) Something else.'), 'name')[1]).toEqual([
      'Demo Heron (UK)',
    ]);
    const twice = readSheets(
      drawnSheet(
        'Pipeline',
        `
        Project        | Company                | GP                      | Stage
        Demo Heron (1) | Trial Birch Holdings   | Example Growth Partners | Closing
        Demo Heron (2) | Sample Clinic Software | Mock Ridge Capital      | Diligence

        (1) The first of the two.
        `,
      ),
    );
    expect(valuesOf(twice, 'name')).toEqual([['Demo Heron (1)'], ['Demo Heron (2)']]);
  });
});
