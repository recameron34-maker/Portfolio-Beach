import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../app/theme.js';
import { MARK, PICTURE_PAPER, SKY } from './palette.js';

describe('the marks palette', () => {
  it('prints a fund stamp value legibly on every stamp paper (4.5:1)', () => {
    for (const paper of Object.values(PICTURE_PAPER))
      expect(contrastRatio(MARK.paper, paper)).toBeGreaterThanOrEqual(4.5);
  });
  it('letters the seal in brass legibly on its ink (4.5:1)', () => {
    expect(contrastRatio(MARK.brass, MARK.ink)).toBeGreaterThanOrEqual(4.5);
  });
  it('orders the light over the water from night to day', () => {
    const elevations = SKY.map((s) => s.elevation);
    expect(elevations).toEqual([...elevations].sort((a, b) => a - b));
  });
});
