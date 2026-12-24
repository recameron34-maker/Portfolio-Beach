import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dealLimits } from '@pb/contracts';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { CLIENT, dealLimit, dealLimitsOf, dealMeasured } from '../portfolio/limit-fixtures.js';
import { dealLimitWords } from './deal-limits.js';

beforeEach(() => registerTaxonomyLabels(bookTaxonomy().domains.flatMap(({ terms }) => terms)));
afterEach(clearTaxonomyLabels);

const says = (over: Parameters<typeof dealLimit>[0] = {}): string =>
  dealLimitWords(dealLimit(over)).says;

describe('what a deal would do to a limit', () => {
  it('says from where to where it goes, what the limit is and the room that stays', () => {
    expect(dealLimitWords(dealLimit())).toEqual({
      word: 'Near',
      tone: 'watch',
      says: 'This would take Sample Beach Co-Invest I from 7.5% to 14.8% in one company, Trial Fern Logistics; its limit is 15.0%: $0.4M would be left.',
    });
    // The first money in it.
    expect(says({ before: dealMeasured({ known: '0', amount: '0', share: '0' }) })).toBe(
      'This would take Sample Beach Co-Invest I to 14.8% in one company, Trial Fern Logistics; its limit is 15.0%: $0.4M would be left.',
    );
  });

  it('says that nothing is left where it is reached exactly, and by how much one is over', () => {
    const at = { known: '30000000', amount: '30000000', share: '0.15' };
    expect(says({ after: dealMeasured({ ...at, room: '0' }) })).toContain(
      'to 15.0% in one company, Trial Fern Logistics; its limit is 15.0%: nothing would be left.',
    );
    const over = dealLimitWords(
      dealLimit({
        after: dealMeasured({
          known: '30000001',
          amount: '30000001',
          share: '0.150000005',
          room: '-1',
          standing: 'over',
        }),
      }),
    );
    expect(over).toMatchObject({ word: 'Over', tone: 'bad' });
    // It is told from the limit, though it is over by a dollar.
    expect(over.says).toContain('its limit is 15.0%: $1 too much.');
  });

  it('says what of it is not known, and never that there is room', () => {
    expect(
      says({
        after: dealMeasured({
          amount: null,
          room: null,
          standing: null,
          reason: 'no_amount',
          share: '0.148',
        }),
      }),
    ).toBe(
      'This would take Sample Beach Co-Invest I from 7.5% to at least 14.8% in one company, Trial Fern Logistics; its limit is 15.0%. An amount that counts is not on record.',
    );
    const noBase = dealMeasured({ share: null, room: null, standing: null, reason: 'no_base' });
    expect(says({ committed: null, allowed: null, before: noBase, after: noBase })).toBe(
      'Not all of what the clients of Sample Beach Co-Invest I committed is on record, so nothing says what its limit of 15.0% in one company comes to. With this deal it has $27.2M in Trial Fern Logistics.',
    );
    expect(
      dealLimitWords(
        dealLimit({ measure: 'limit_measure.sector', place: null, before: null, after: null }),
      ),
    ).toEqual({
      word: 'Not known',
      tone: 'neutral',
      says: 'The sector of this deal is not on record, so it is held against no line of a limit of Sample Beach Co-Invest I: at most 15.0% in one sector.',
    });
  });

  it('says where a client stands without it when its share of the vehicle is not on record', () => {
    expect(
      says({
        holder: CLIENT,
        takes: null,
        after: dealMeasured({
          known: '15000000',
          amount: null,
          share: '0.075',
          room: null,
          standing: null,
          reason: 'no_amount',
        }),
      }),
    ).toBe(
      'What Example Pension Plan has of this deal is not on record, because its share of a vehicle is not. Without it Example Pension Plan has at least 7.5% in one company, Trial Fern Logistics; its limit is 15.0%.',
    );
  });

  it('names a sector by the words of its code', () => {
    expect(
      says({
        measure: 'limit_measure.sector',
        place: { id: null, name: 'sector.healthcare' },
      }),
    ).toContain('in one sector, Healthcare; its limit');
  });
});

describe('the fixtures', () => {
  it('are what the API answers', () => {
    expect(() => dealLimits.parse(dealLimitsOf())).not.toThrow();
  });
});
