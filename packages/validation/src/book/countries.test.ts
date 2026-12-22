import { describe, expect, it } from 'vitest';
import { COUNTRY_NAMES, countryNameOf, countryOf } from './countries.js';

describe('a country in a file or a form', () => {
  it.each([
    ['United States', 'US'],
    ['united states of america', 'US'],
    ['USA', 'US'],
    ['U.S.A.', 'US'],
    ['U.S.', 'US'],
    ['US', 'US'],
    ['us', 'US'],
    ['UK', 'GB'],
    ['United Kingdom', 'GB'],
    ['Great Britain', 'GB'],
    ['England', 'GB'],
    ['Scotland', 'GB'],
    ['GB', 'GB'],
    ['Germany', 'DE'],
    ['Deutschland', 'DE'],
    ['DE', 'DE'],
    ['The Netherlands', 'NL'],
    ['Holland', 'NL'],
    ['Republic of Ireland', 'IE'],
    ['Czech Republic', 'CZ'],
    ['Czechia', 'CZ'],
    ['South Korea', 'KR'],
    ['Korea, Republic of', 'KR'],
    ['Turkey', 'TR'],
    ['Hong Kong', 'HK'],
    ['UAE', 'AE'],
    ["Cote d'Ivoire", 'CI'],
    ['Trinidad and Tobago', 'TT'],
    [' France ', 'FR'],
  ])('%s is %s', (text, code) => {
    expect(countryOf(text)).toBe(code);
  });

  it.each(['', '-', 'Texas', 'North America', 'ZZ', 'UE', 'Europe', 'Austin'])(
    '"%s" is no country, and none is guessed',
    (text) => {
      expect(countryOf(text)).toBeNull();
    },
  );

  it('is shown by its name, and by its code where the list has none', () => {
    expect(countryNameOf('US')).toBe('United States');
    expect(countryNameOf('GB')).toBe('United Kingdom');
    expect(countryNameOf('HK')).toBe('Hong Kong');
    expect(countryNameOf('QQ')).toBe('QQ');
    expect(countryNameOf('not a code')).toBe('not a code');
  });

  it('is offered by name, each name once and each read as its own country', () => {
    expect(COUNTRY_NAMES.length).toBe(249);
    expect(new Set(COUNTRY_NAMES).size).toBe(249);
    for (const name of COUNTRY_NAMES) expect(countryNameOf(countryOf(name) ?? ''), name).toBe(name);
    expect(COUNTRY_NAMES.slice(0, 2)).toEqual(['Afghanistan', 'Åland Islands']);
  });
});
