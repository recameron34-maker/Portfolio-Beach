import { describe, expect, it, vi } from 'vitest';
import {
  bandParams,
  freshness,
  isSha256,
  lakeLight,
  lakePhase,
  nextQuarterEnd,
  rimTicks,
  ringStart,
  seeded,
  sunPosition,
  viewerLongitude,
} from './geometry.js';
import type { SkyStop } from './palette.js';

const A = 'a7746167e8d1f3b0c2e9f1d4b6a8c0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c4';
const B = 'b7746167e8d1f3b0c2e9f1d4b6a8c0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c4';

describe('the seal', () => {
  it('draws only from a SHA-256 written as 64 hex characters', () => {
    expect(isSha256(A)).toBe(true);
    expect(isSha256('h-00000104')).toBe(false);
    expect(isSha256(null)).toBe(false);
  });
  it('draws the same band from the same hash, and a different one when a byte changes', () => {
    expect(bandParams(A)).toEqual(bandParams(A));
    expect(bandParams(B)).not.toEqual(bandParams(A));
  });
  it('prints one rim tick per hex digit', () => {
    expect(rimTicks(A, 100, 89.4).match(/M/g)).toHaveLength(64);
  });
  it('centres the first word of a ring at twelve o clock', () => {
    expect(ringStart('LOCKED · SEALED · PORTFOLIO BEACH · ', 6)).toBeCloseTo(-120, 6);
  });
});

describe('the postmark', () => {
  it('counts a quarter end as its own quarter, and the day before it as the quarter it ends', () => {
    expect(nextQuarterEnd('2026-09-30')).toBe('2026-12-31');
    expect(nextQuarterEnd('2026-09-29')).toBe('2026-09-30');
    expect(nextQuarterEnd('2026-08-15')).toBe('2026-09-30');
    expect(nextQuarterEnd('2026-12-30')).toBe('2026-12-31');
  });
  it('is fresh until 30 days before the next report is due, then due, then overdue', () => {
    expect(freshness('2026-09-30', '2026-12-05')).toMatchObject({
      state: 'fresh',
      due: '2027-03-01',
      daysToDue: 86,
      wear: 0,
    });
    expect(freshness('2026-09-30', '2027-01-29').state).toBe('fresh');
    expect(freshness('2026-09-30', '2027-01-30')).toMatchObject({
      state: 'due',
      daysToDue: 30,
      wear: 0,
    });
    expect(freshness('2026-09-30', '2027-02-28').state).toBe('due');
    expect(freshness('2026-09-30', '2027-03-01')).toMatchObject({ state: 'overdue', daysToDue: 0 });
    expect(freshness('2026-09-30', '2027-06-30').wear).toBe(1);
  });
  it('breaks its worn lines the same way every time', () => {
    expect(seeded('2026-09-30', 4)).toEqual(seeded('2026-09-30', 4));
  });
});

describe('the sun over the water', () => {
  // Reference values from NOAA's solar calculator method at 40 N, 75 W.
  it('stands about 73.4 degrees high at solar noon on the June solstice', () => {
    const noon = sunPosition(new Date('2027-06-21T17:02:00Z'), 40, -75);
    expect(noon.elevation).toBeGreaterThan(72.9);
    expect(noon.elevation).toBeLessThan(73.9);
    expect(Math.abs(noon.azimuth - 180)).toBeLessThan(3);
  });
  it('rises within two minutes of the published sunrise', () => {
    // Published sunrise at 40 N, 75 W: 09:32 UTC on 21 June 2027 and 12:19 UTC on 21 December 2026.
    for (const [before, after] of [
      ['2027-06-21T09:30:00Z', '2027-06-21T09:34:00Z'],
      ['2026-12-21T12:17:00Z', '2026-12-21T12:21:00Z'],
    ] as const) {
      expect(sunPosition(new Date(before), 40, -75).elevation).toBeLessThan(-0.833);
      expect(sunPosition(new Date(after), 40, -75).elevation).toBeGreaterThan(-0.833);
    }
  });
  it('rises north of east in June and south of east in December', () => {
    expect(sunPosition(new Date('2027-06-21T09:33:00Z'), 40, -75).azimuth).toBeLessThan(90);
    expect(sunPosition(new Date('2026-12-21T12:20:00Z'), 40, -75).azimuth).toBeGreaterThan(90);
  });
  const stops: SkyStop[] = [
    {
      elevation: -10,
      skyTop: '#000000',
      skyLow: '#000000',
      skyLine: '#000000',
      sea: '#000000',
      seaLine: '#000000',
    },
    {
      elevation: 10,
      skyTop: '#ffffff',
      skyLow: '#ffffff',
      skyLine: '#ffffff',
      sea: '#ffffff',
      seaLine: '#ffffff',
    },
  ];
  it('mixes the light between its stops and holds it beyond them', () => {
    expect(lakeLight(-30, stops).skyTop).toBe('#000000');
    expect(lakeLight(0, stops).skyTop).toBe('#808080');
    expect(lakeLight(40, stops).sea).toBe('#ffffff');
  });
  it('names the light by the height of the sun and the side of the sky it is on', () => {
    expect(lakePhase(-10, 90)).toBe('Night');
    expect(lakePhase(-3, 90)).toBe('Twilight');
    expect(lakePhase(-3, 270)).toBe('Twilight');
    expect(lakePhase(2, 70)).toBe('Sunrise light');
    expect(lakePhase(12, 110)).toBe('Morning light');
    expect(lakePhase(40, 150)).toBe('Daylight');
    expect(lakePhase(40, 210)).toBe('Daylight');
    expect(lakePhase(12, 250)).toBe('Afternoon light');
    expect(lakePhase(2, 290)).toBe('Sunset light');
  });
  it('takes the longitude from the standard offset of the time zone', () => {
    // Zones of a fixed offset, which name no place: Etc/GMT+5 is five hours behind UTC, Etc/GMT-10 ten ahead.
    try {
      vi.stubEnv('TZ', 'Etc/GMT+5');
      expect(viewerLongitude(new Date('2026-01-15T12:00:00Z'))).toBe(-75);
      expect(viewerLongitude(new Date('2026-07-15T12:00:00Z'))).toBe(-75);
      vi.stubEnv('TZ', 'Etc/GMT-10');
      expect(viewerLongitude(new Date('2026-07-15T12:00:00Z'))).toBe(150);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
