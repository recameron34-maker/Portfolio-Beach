import { describe, expect, it } from 'vitest';
import { companyDetail, companyList } from '@pb/contracts';
import type { CompanyNoPart } from '@pb/contracts';
import {
  CO,
  cedarRow,
  companyDetailFixture,
  companyFundFixture,
  companyListFixture,
  elmRow,
  fernRow,
  mossRow,
  oakRow,
} from './company-fixtures.js';
import {
  companiesShown,
  companiesUnder,
  heldBy,
  ofFinalSize,
  openDirectWords,
  openPartWords,
  throughWords,
  tieWords,
} from './companies.js';
import type { CompaniesAddress } from './companies.js';

const { items } = companyListFixture();
const shown = (address: CompaniesAddress): string[] =>
  companiesShown(items, address).map(({ name }) => name.split(' ')[1]!);

describe('the companies made up for these tests', () => {
  it('are what the API answers', () => {
    expect(() => companyList.parse(companyListFixture())).not.toThrow();
    expect(() => companyDetail.parse(companyDetailFixture())).not.toThrow();
  });
});

describe('which companies are listed', () => {
  it('begins with those we hold now, themselves or through a fund', () => {
    expect(shown({})).toEqual(['Fern', 'Cedar', 'Oak']);
  });

  it('narrows to how each is held', () => {
    expect(shown({ show: 'direct' })).toEqual(['Fern', 'Cedar']);
    expect(shown({ show: 'funds' })).toEqual(['Cedar', 'Oak']);
    expect(shown({ show: 'flagged' })).toEqual(['Cedar']);
    expect(shown({ show: 'sold' })).toEqual(['Moss']);
    expect(shown({ show: 'all' })).toEqual(['Fern', 'Cedar', 'Oak', 'Elm', 'Moss']);
  });

  it('counts one that was sold and is still owed for as held, for its value is in the NAV', () => {
    const owed = mossRow({ direct: { ...mossRow().direct, value: '400000' } });
    expect(companiesShown([owed], {})).toEqual([owed]);
    expect(companiesShown([owed], { show: 'direct' })).toEqual([owed]);
    expect(companiesShown([owed], { show: 'sold' })).toEqual([owed]);
  });

  it('finds a company by its name, its sponsor, a vehicle or a fund, by how a word begins', () => {
    expect(shown({ q: 'cedar' })).toEqual(['Cedar']);
    expect(shown({ q: 'co-invest' })).toEqual(['Fern', 'Cedar']);
    expect(shown({ q: 'co-invest II' })).toEqual(['Fern']);
    expect(shown({ q: 'growth partners iv' })).toEqual(['Cedar', 'Oak']);
    expect(shown({ q: 'harvest', show: 'all' })).toEqual(['Elm']);
    expect(shown({ q: 'edar' })).toEqual([]);
  });

  it('narrows to a vehicle that has a position in it, and to a sector', () => {
    expect(shown({ vehicle: CO.coInvestTwo })).toEqual(['Fern']);
    expect(shown({ vehicle: CO.coInvestTwo, show: 'sold' })).toEqual(['Moss']);
    expect(shown({ sector: 'sector.industrials' })).toEqual(['Fern']);
    expect(shown({ sector: 'sector.industrials', vehicle: CO.fund })).toEqual([]);
  });
});

describe('what the file of the list says it is narrowed to', () => {
  it('names what the page shows by itself, for one that was sold is not among them', () => {
    expect(companiesUnder({}, [])).toEqual({ filters: {}, narrowed: [['Show', 'Held now']] });
  });

  it('names a vehicle by its name, and one that no row has as one', () => {
    const address = { show: 'sold', vehicle: CO.coInvest } as const;
    const vehicles = [{ value: CO.coInvest, label: 'Sample Beach Co-Invest I' }];
    expect(companiesUnder(address, vehicles)).toEqual({
      filters: address,
      narrowed: [
        ['Show', 'Sold'],
        ['Vehicle', 'Sample Beach Co-Invest I'],
      ],
    });
    expect(companiesUnder(address, []).narrowed[1]).toEqual(['Vehicle', 'One vehicle']);
  });
});

describe('who holds a company, in words', () => {
  it('names the vehicles, else the funds, else who sold it', () => {
    expect(heldBy(fernRow())).toEqual({
      main: 'Sample Beach Co-Invest I and Sample Beach Co-Invest II',
      sub: undefined,
    });
    expect(heldBy(oakRow())).toEqual({
      main: 'Example Growth Partners IV',
      sub: 'A fund we are in',
    });
    expect(heldBy(elmRow())).toEqual({
      main: 'Sample Harvest Fund II',
      sub: 'No commitment to it that you can see',
    });
    const two = [...elmRow().through.otherFunds, { id: 'x', name: 'X' }];
    expect(heldBy(elmRow({ through: { ...elmRow().through, otherFunds: two } })).sub).toBe(
      'No commitment to them that you can see',
    );
    expect(heldBy(mossRow())).toEqual({ main: 'Sold', sub: 'By Sample Beach Co-Invest II' });
  });

  it('says of one that was sold and is still owed for, and of one held in both ways', () => {
    const owed = mossRow({ direct: { ...mossRow().direct, value: '400000' } });
    expect(heldBy(owed)).toEqual({
      main: 'Sold, money still to come',
      sub: 'By Sample Beach Co-Invest II',
    });
    const both = oakRow({ direct: mossRow().direct });
    expect(heldBy(both)).toEqual({
      main: 'Example Growth Partners IV',
      sub: 'Sold by Sample Beach Co-Invest II',
    });
  });

  it('counts more than three instead of naming each', () => {
    const four = ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, holds: true }));
    expect(heldBy(fernRow({ direct: { ...fernRow().direct, vehicles: four } })).main).toBe(
      'A, B and 2 more',
    );
  });

  it('says how much of what is held through funds the estimate is of', () => {
    expect(throughWords(cedarRow())).toEqual({ sub: '1 fund' });
    const two = {
      ...cedarRow().through,
      funds: [...oakRow().through.funds, { id: 'x', name: 'X' }],
    };
    expect(throughWords(cedarRow({ through: two }))).toEqual({ sub: '1 of 2 funds' });
    expect(throughWords(cedarRow({ through: { ...two, estimated: 0, value: null } }))).toEqual({
      why: 'Our part cannot be estimated yet: its page says what is missing',
    });
    expect(throughWords(fernRow())).toEqual({
      why: 'No commitment you can see is to a fund that holds it',
    });
  });

  // A position or a commitment may stand behind a wall: "we are not in it" would be untrue then,
  // and "you may not see all of it" would tell of the wall.
  it('says of what the reader can see that it is not there, never of all we have (SEC-5.3)', () => {
    expect(openDirectWords(oakRow())).toEqual({
      value: 'No position you can see is in it',
      cost: 'No position you can see is in it',
      figures: 'Its quarters are kept with a position, and you can see none in it',
    });
  });
});

describe('how the list comes to the NAV of Home', () => {
  const said = (totals: Parameters<typeof companyListFixture>[1] = {}): string =>
    tieWords(companyListFixture(items, totals));

  it('adds what is held directly to our positions in funds', () => {
    expect(said()).toBe(
      'Held directly $25.0M and our position in a fund $9.5M make the NAV of $34.5M on Home.',
    );
    expect(said({ inFunds: { positions: 3, value: '9500000' } })).toBe(
      'Held directly $25.0M and our 3 positions in funds $9.5M make the NAV of $34.5M on Home.',
    );
    expect(said({ nav: '25000000', inFunds: { positions: 0, value: null } })).toBe(
      'Held directly $25.0M: that is the whole NAV on Home.',
    );
  });

  it('says how many have no value, and that Home then shows none', () => {
    expect(said({ withoutValue: 2 })).toBe(
      'Held directly $25.0M and our position in a fund $9.5M make $34.5M. 2 positions held have no value on record and are in no sum, so Home shows no NAV yet.',
    );
    expect(said({ withoutValue: 1 })).toContain(
      '1 position held has no value on record and is in no sum',
    );
    expect(said({ nav: null, withoutValue: 3, inFunds: { positions: 0, value: null } })).toBe(
      'None of the 3 positions held has a value on record yet.',
    );
    expect(said({ nav: null, inFunds: { positions: 0, value: null } })).toBe('');
  });
});

describe('our part of what a fund holds, in words', () => {
  it('is our commitment of its final size', () => {
    expect(ofFinalSize(companyFundFixture())).toBe('$20.0M of $1,000.0M');
    expect(
      ofFinalSize(
        companyFundFixture(
          { finalSize: null },
          {
            committed: [
              { amount: '5000000', currency: 'EUR' },
              { amount: '20000000', currency: 'USD' },
            ],
          },
        ),
      ),
    ).toBe('EUR 5.0M and $20.0M');
    expect(ofFinalSize(companyFundFixture({}, { committed: [] }))).toBeUndefined();
  });

  it('says why there is none, for each reason there can be', () => {
    const why = (reason: CompanyNoPart | null, over = {}): string | undefined =>
      openPartWords(companyFundFixture(over, { reason, share: null, value: null, cost: null }));
    expect(why('no_commitment')).toBe('No commitment to it that you can see');
    expect(why('no_final_size')).toBe("The fund's final size is not on record");
    expect(why('other_currency')).toBe(
      'Our commitment, the final size and the figures are not in one currency',
    );
    expect(why('above_final_size')).toBe(
      "We committed more than the fund's final size: check both",
    );
    expect(why('not_stated')).toBe('The fund has stated no value of it on or before this day');
    expect(why('no_longer_stated', { asOf: '2024-12-31', statedOn: '2025-03-31' })).toBe(
      "The fund's figures of Mar 31, 2025 leave it out: those of Dec 31, 2024 no longer count",
    );
    expect(openPartWords(companyFundFixture())).toBeUndefined();
  });
});
