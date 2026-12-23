import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limitList, limitRow as limitRowSchema } from '@pb/contracts';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { bookTaxonomy } from '../../test/book-api.js';
import {
  allowedText,
  countsText,
  limitWords,
  moreLines,
  notesOf,
  placeName,
  placePath,
  roomOf,
  saysSo,
  shareBeside,
  shareText,
  standsAside,
  whyOpen,
} from './exposure-limits.js';
import type { LimitNote } from './exposure-limits.js';
import {
  CLIENT,
  LIMIT,
  fundLimit,
  limitLine,
  limitListOf,
  limitRow,
  sectorLimit,
  sponsorLimit,
} from './limit-fixtures.js';

const said = ({ before, of, after }: LimitNote): string =>
  `${before}${of.map(({ name }) => name).join(' + ')}${after}`;

beforeEach(() => registerTaxonomyLabels(bookTaxonomy().domains.flatMap(({ terms }) => terms)));
afterEach(clearTaxonomyLabels);

describe('a limit in words', () => {
  it('says at most how much, never rounded, and in one of what', () => {
    expect(limitWords(limitRow())).toBe('At most 15.0% in one company');
    expect(limitWords(limitRow({ limit: '0.1275', measure: 'limit_measure.region' }))).toBe(
      'At most 12.75% in one region',
    );
    expect(limitWords(fundLimit())).toBe('At most 10.0% in one fund');
  });

  it('says what it comes to, and nothing where what was committed is not known', () => {
    expect(allowedText(limitRow())).toBe('$30.0M of the $200.0M committed');
    expect(allowedText(limitRow({ committed: null, allowed: null }))).toBeNull();
    expect(allowedText(limitRow({ currency: 'EUR' }))).toBe(
      'EUR 30.0M of the EUR 200.0M committed',
    );
  });

  it('names what says so by its title and its page, whichever is on record', () => {
    expect(saysSo(limitRow())).toBe('Limited partnership agreement, page 24');
    expect(saysSo({ document: 'Side letter', page: null })).toBe('Side letter');
    expect(saysSo({ document: null, page: '24' })).toBe('Page 24');
    expect(saysSo({ document: null, page: null })).toBeNull();
  });

  it('gives a share as many decimals as it takes to tell it from the limit', () => {
    expect(shareBeside('0.136', '0.15')).toBe('13.6%');
    expect(shareBeside('0.1498', '0.15')).toBe('14.98%');
    expect(shareBeside('0.150004', '0.15')).toBe('15.0004%');
    // One that is the limit reads like it.
    expect(shareBeside('0.15', '0.15')).toBe('15.0%');
  });

  it('names a sector or a region by the words of its code, and the rest by their names', () => {
    expect(placeName('limit_measure.sector', { name: 'sector.healthcare' })).toBe('Healthcare');
    expect(placeName('limit_measure.region', { name: 'geography.north_america' })).toBe(
      'North America',
    );
    expect(placeName('limit_measure.fund', { name: 'Sample Harvest Fund II' })).toBe(
      'Sample Harvest Fund II',
    );
  });

  it('leads to a company and to a sponsor, which have a page', () => {
    expect(placePath('limit_measure.company', { id: LIMIT.cedar })).toBe(
      `/portfolio/companies/${LIMIT.cedar}`,
    );
    expect(placePath('limit_measure.sponsor', { id: LIMIT.growthPartners })).toBe(
      `/sponsors/${LIMIT.growthPartners}`,
    );
    expect(placePath('limit_measure.fund', { id: LIMIT.fund })).toBeNull();
    // A company only a deal names has none.
    expect(placePath('limit_measure.company', { id: null })).toBeNull();
  });
});

describe('where a limit stands', () => {
  it('gives what counts and its share, or that it is the least that counts', () => {
    expect(countsText(limitLine(), 'USD')).toBe('$27.2M');
    expect(shareText(limitLine(), '0.15')).toBe('13.6%');
    const open = limitLine({ amount: null, room: null, reason: 'no_amount' });
    expect(countsText(open, 'USD')).toBe('$27.2M');
    expect(shareText(open, '0.15')).toBe('at least 13.6%');
    // Nothing of it is known: no figure, and not one of nothing.
    expect(countsText(limitLine({ known: '0', amount: null }), 'USD')).toBe(MISSING);
    expect(shareText(limitLine({ share: null }), '0.15')).toBeUndefined();
  });

  it('leaves all of it while nothing counts against it', () => {
    expect(roomOf(limitRow())).toBe('2800000');
    expect(roomOf(fundLimit())).toBe('20000000');
    expect(roomOf(fundLimit({ allowed: null }))).toBeNull();
  });

  it('counts the other lines, and says when some of them are near it or over', () => {
    expect(moreLines(limitRow())).toBe('4 more');
    expect(moreLines(limitRow({ lines: [limitLine(), limitLine({ id: LIMIT.fern })] }))).toBe(
      '4 more, 1 of them near it or over',
    );
    expect(moreLines(sponsorLimit())).toBeNull();
    expect(moreLines(fundLimit())).toBeNull();
  });

  it('says why it cannot be told, for a vehicle and for a client', () => {
    expect(whyOpen(limitRow())).toBeNull();
    expect(whyOpen(limitRow({ reason: 'no_base' }))).toBe(
      'What its clients committed is not all on record.',
    );
    expect(whyOpen(limitRow({ reason: 'no_base', holder: CLIENT }))).toBe(
      'What it committed is not on record.',
    );
    expect(whyOpen(limitRow({ reason: 'no_amount' }))).toBe(
      'An amount that counts is not on record.',
    );
    expect(whyOpen(sectorLimit({ reason: 'unplaced' }))).toBe(
      'The sector of something that counts is not on record.',
    );
  });
});

describe('what the limits cannot be told of', () => {
  it('is said once for each gap, with the records to put right', () => {
    const cedar = { kind: 'investment', id: LIMIT.cedar, name: 'Trial Cedar Holdings' } as const;
    const deal = { kind: 'deal', id: LIMIT.deal, name: 'Project Trial Elm' } as const;
    const notes = notesOf([
      limitRow({ withoutAmount: [cedar] }),
      sponsorLimit({ withoutAmount: [cedar, deal] }),
      sectorLimit(),
    ]);
    expect(notes.map(said)).toEqual([
      'What is not on record is what was paid for or committed to Trial Cedar Holdings + Project Trial Elm. More may count than stands here.',
      'The sector of Trial Moss Bakery is not on record: $9.0M counts in no line of the limit on one sector.',
    ]);
    expect(notes[0]?.of.map(({ path }) => path)).toEqual([
      `/portfolio/${LIMIT.cedar}`,
      `/pipeline/${LIMIT.deal}`,
    ]);
  });

  it('says what is missing under them all, and of a client whose share of a vehicle is', () => {
    expect(
      notesOf([
        limitRow({ reason: 'no_base', committed: null, allowed: null }),
        sectorLimit({
          reason: 'no_base',
          unplaced: { known: '0', items: [{ kind: 'deal', id: LIMIT.deal, name: 'Project Elm' }] },
        }),
      ]).map(said),
    ).toEqual([
      'What its clients committed is not all on record, so nothing says what these limits come to.',
      'The sector of Project Elm is not on record: what it takes counts in no line of the limit on one sector.',
    ]);
    const vehicle = { id: LIMIT.otherVehicle, name: 'Sample Beach Co-Invest II' };
    expect(
      notesOf([
        limitRow({ holder: CLIENT, withoutShare: [vehicle] }),
        sponsorLimit({ holder: CLIENT, withoutShare: [vehicle] }),
      ]).map(said),
    ).toEqual([
      'Its share of Sample Beach Co-Invest II is not on record, so nothing says what it has of what is held there.',
    ]);
    expect(notesOf([limitRow(), fundLimit()])).toEqual([]);
  });
});

describe('a limit that is not compared', () => {
  it('is said with its day: one still to come, and one that ended', () => {
    const later = limitRow({ id: LIMIT.fund, limit: '0.2', asOf: '2027-01-01' });
    const ends = limitRow({ id: LIMIT.sector, limit: '1', asOf: '2028-01-01' });
    const ended = sponsorLimit({ limit: '1', asOf: '2024-01-01' });
    expect(standsAside([ended], [later, ends]).map(({ words }) => words)).toEqual([
      'From Jan 1, 2027: 20.0% at most in one company',
      'From Jan 1, 2028: no limit on one company',
      'No limit on one sponsor since Jan 1, 2024',
    ]);
  });
});

describe('the fixtures', () => {
  it('are what the API answers', () => {
    expect(() => limitList.parse(limitListOf())).not.toThrow();
    expect(() => limitRowSchema.parse(limitRow())).not.toThrow();
  });
});
