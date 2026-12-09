import { describe, expect, it } from 'vitest';
import { FIXED_CONTENT } from './fixtures/package-content.js';
import { contentVehicles, soleVehicle, vehicleContent } from './vehicles.js';

/*
 * The vehicles of a package's content (decision 0031, "As built: S21"): a file made for one
 * vehicle is cut from the content by the vehicle's name, and told by its place among the
 * content's vehicles. The fixture is the workbook's: two vehicles of two lines each.
 */

describe('the vehicles of a content', () => {
  it('are numbered from 1 in the order the lines first name them, by name alone', () => {
    expect(contentVehicles(FIXED_CONTENT)).toEqual([
      { ref: '1', name: 'Harbor Co-Invest Fund I' },
      { ref: '2', name: 'Harbor Continuation Fund II' },
    ]);
    const turned = { ...FIXED_CONTENT, lines: [...FIXED_CONTENT.lines].reverse() };
    expect(contentVehicles(turned).map((v) => v.name)).toEqual([
      'Harbor Continuation Fund II',
      'Harbor Co-Invest Fund I',
    ]);
    expect(contentVehicles({ ...FIXED_CONTENT, lines: [] })).toEqual([]);
  });

  it("the content of one vehicle holds that vehicle's lines, shares, notes and names, and no other's", () => {
    const one = vehicleContent(FIXED_CONTENT, 'Harbor Co-Invest Fund I');
    expect(one.lines.map((l) => l.ref)).toEqual(['INV-0101', 'INV-0102']);
    expect(one.clientLines.map((l) => l.ref)).toEqual(['INV-0101', 'INV-0102']);
    expect(one.footnotes).toEqual([{ ref: 'INV-0102', code: 'stale_valuation' }]);
    expect(one.movers).toEqual(['INV-0101']);
    expect(Object.keys(one.names.lines)).toEqual(['INV-0101', 'INV-0102']);
    const two = vehicleContent(FIXED_CONTENT, 'Harbor Continuation Fund II');
    expect(two.lines.map((l) => l.ref)).toEqual(['INV-0103', 'INV-0104']);
    expect(two.footnotes).toEqual([]);
    expect(two.periodEnd).toBe(FIXED_CONTENT.periodEnd);
  });

  it('the vehicle of a file is the one every line names, and none when the lines name several', () => {
    expect(soleVehicle(FIXED_CONTENT)).toBeNull();
    const two = vehicleContent(FIXED_CONTENT, 'Harbor Continuation Fund II');
    expect(soleVehicle(two)).toBe('Harbor Continuation Fund II');
    expect(soleVehicle({ ...FIXED_CONTENT, lines: [] })).toBeNull();
  });
});
