import { describe, expect, it } from 'vitest';
import type { LogoIndex } from './logo-file.js';
import { fileNames, logoKey, logoMatcher } from './logo-match.js';

/** A made-up file: managers with their other names, and companies with the managers that list them. */
const index: LogoIndex = {
  made: '2026-12-24',
  pieces: Array.from({ length: 20 }, (_, at) => `piece ${String(at)}`),
  managers: [
    { name: 'Harborlight', picture: 0, others: ['Harborlight Capital Management, LLC'], by: [] },
    { name: 'Summit Partners', picture: 1, others: [], by: [] },
    { name: 'Summit Capital', picture: 2, others: [], by: [] },
    { name: 'Tidewater Ridge Investors', picture: 3, others: [], by: [] },
    { name: 'Marram', picture: null, others: ['Marram Equity Partners LP'], by: [] },
    { name: 'KLP', picture: 4, others: ['KLP Advisors'], by: [] },
    { name: 'Osprey Point', picture: 12, others: [], by: [] },
    { name: 'Osprey Point Advisors', picture: 12, others: [], by: [] },
  ],
  companies: [
    { name: 'Dunegrass Software', picture: 5, others: [], by: [1] },
    { name: 'Apex', picture: 6, others: [], by: [0] },
    { name: 'Apex', picture: 7, others: [], by: [1, 3] },
    { name: 'Saltmarsh', picture: 8, others: [], by: [0] },
    { name: 'Kelp', picture: 9, others: [], by: [0] },
    { name: 'Lantern Bay Foods', picture: 10, others: [], by: [2] },
    { name: 'Brightwater', picture: 11, others: [], by: [2] },
    { name: 'Fathom', picture: 13, others: [], by: [0] },
    { name: 'Fathom', picture: 13, others: [], by: [0, 2] },
  ],
};
const { match } = logoMatcher(index);
const sponsor = (name: string): unknown => match('sponsor', name);
const company = (name: string, ...sponsors: string[]): unknown => match('company', name, sponsors);
const sure = (piece: number): unknown =>
  expect.objectContaining({
    sure: true,
    found: [expect.objectContaining({ piece: `piece ${String(piece)}` })],
  });
const asks = (...pieces: number[]): unknown => ({
  sure: false,
  found: pieces.map((piece): unknown =>
    expect.objectContaining({ piece: `piece ${String(piece)}` }),
  ),
});

describe('the logo of a sponsor', () => {
  it('is that of the manager with this name, however its legal form is written', () => {
    for (const name of ['Harborlight', 'HARBORLIGHT', 'The Harborlight, L.P.'])
      expect(sponsor(name), name).toEqual(sure(0));
    expect(sponsor('Harborlight Capital Management')).toEqual(sure(0));
  });
  it('is found when only words every firm has are different, and no other firm could be meant', () => {
    expect(sponsor('Harborlight Partners')).toEqual(sure(0));
    expect(sponsor('Tidewater Ridge Capital')).toEqual(sure(3));
  });
  it('is asked about when another firm could be meant, or when hardly anything of the name is left', () => {
    expect(sponsor('Summit Partners')).toEqual(sure(1));
    expect(sponsor('Summit Equity')).toEqual(asks(1, 2));
    expect(sponsor('KLP Capital')).toEqual(asks(4));
  });
  it('is no question when every firm that could be meant has the same picture', () => {
    expect(sponsor('Osprey Point Partners')).toEqual(sure(12));
  });
  it('is not there for a firm without a picture in the file, nor for one the file does not know', () => {
    expect(sponsor('Marram Equity Partners')).toBeNull();
    expect(sponsor('Capital Partners')).toBeNull();
    expect(sponsor('Lighthouse Point')).toBeNull();
    expect(sponsor('')).toBeNull();
  });
});

describe('the logo of a company', () => {
  it('is that of the company with this name, when the name says enough', () => {
    expect(company('Dune Grass Software, Inc.')).toEqual(sure(5));
    expect(company('Brightwater')).toEqual(sure(11));
  });
  it('is asked about when the name is short, unless its sponsor on record lists it', () => {
    expect(company('Kelp')).toEqual(asks(9));
    expect(company('Kelp', 'Harborlight Partners')).toEqual(sure(9));
    expect(company('Apex')).toEqual(asks(7, 6));
    expect(company('Apex', 'Somebody Else', 'Harborlight')).toEqual(sure(6));
    expect(company('Apex', 'Tidewater Ridge')).toEqual(sure(7));
    // Two entries of the file with one picture are one to look at, and everybody who lists it stands there.
    expect(company('Fathom')).toEqual({
      sure: false,
      found: [{ piece: 'piece 13', name: 'Fathom', by: ['Harborlight', 'Summit Capital'] }],
    });
  });
  it('is found under a longer or a shorter name when its sponsor lists it, and asked about otherwise', () => {
    expect(company('Saltmarsh Holdings', 'Harborlight')).toEqual(sure(8));
    expect(company('Saltmarsh Holdings')).toEqual(asks(8));
    expect(company('Lantern Bay')).toBeNull();
    expect(company('Lantern Bay', 'Summit Capital')).toEqual(asks(10));
    expect(company('Kelp Marine Services', 'Harborlight')).toEqual(asks(9));
    expect(company('Kelp Marine Services')).toBeNull();
  });
  it('is found by the name before the brackets, and asked about by the one within', () => {
    expect(company('Brightwater (formerly Old Mill)')).toEqual(sure(11));
    expect(company('Project Heron (Brightwater)')).toEqual(asks(11));
  });
  it('says what the file calls it and who lists it', () => {
    expect(company('Apex', 'Summit Partners')).toEqual({
      sure: true,
      found: [
        { piece: 'piece 7', name: 'Apex', by: ['Summit Partners', 'Tidewater Ridge Investors'] },
      ],
    });
  });
});

it('looks through the names a person types, best first, and only at those with a picture', () => {
  const { search } = logoMatcher(index);
  const names = (words: string): string[] => search(words).map(({ name }) => name);
  expect(names('sum')).toEqual(['Summit Capital', 'Summit Partners']);
  expect(names('bay')).toEqual(['Lantern Bay Foods']);
  expect(names('equity marram')).toEqual([]);
  expect(names('capital harbor')).toEqual(['Harborlight']);
  expect(names(' ')).toEqual([]);
});

it('knows a name again by what is left of it without its legal form', () => {
  expect(logoKey('sponsor', 'The Harborlight Partners, L.P.')).toBe('sponsor:harborlightpartners');
  expect(logoKey('company', 'Société & Fils SA')).toBe('company:societefils');
  expect(logoKey('company', '...')).toBeNull();
});

describe('the name of a picture file', () => {
  const RECORDS = [
    { kind: 'company', name: 'Dunegrass Software, LLC' },
    { kind: 'company', name: 'Lantern Bay Foods' },
    { kind: 'company', name: 'Lantern Bay Logistics' },
    { kind: 'company', name: 'Black Kite' },
    { kind: 'company', name: 'Tern' },
    { kind: 'sponsor', name: 'Tern' },
    { kind: 'sponsor', name: 'Harborlight Partners' },
  ] as const;
  const whose = fileNames(RECORDS);

  it.each([
    ['Dunegrass Software.png', 'Dunegrass Software, LLC'],
    ['dunegrass-software_logo (1).svg', 'Dunegrass Software, LLC'],
    ['DunegrassSoftwareLLC.jpg', 'Dunegrass Software, LLC'],
    ['logo-dunegrass-white-RGB.webp', 'Dunegrass Software, LLC'],
    ['black-kite-logo.png', 'Black Kite'],
    ['Lantern Bay Foods.final.png', 'Lantern Bay Foods'],
    ['harborlight.jpg', 'Harborlight Partners'],
  ])('%s says whose it is', (file, name) => {
    expect(whose(file)?.name).toBe(name);
  });

  it.each(['lantern bay.png', 'tern.png', 'kite.png', 'logo.png', 'image001.png', 'du.png'])(
    '%s says it of nobody, or of more than one',
    (file) => {
      expect(whose(file)).toBeNull();
    },
  );
});
