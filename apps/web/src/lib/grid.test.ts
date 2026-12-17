import { describe, expect, it } from 'vitest';
import { contrastRatio, shadows, tokens } from '../app/theme.js';
import { floating } from './grid.js';

describe("the grid's floating parts (decision 0036)", () => {
  it('stands a column menu, a filter and their fields on the card', () => {
    expect(floating.menuBackgroundColor).toBe(tokens.ui.card);
    expect(floating.inputBackgroundColor).toBe(tokens.ui.card);
    expect(floating.pickerButtonBackgroundColor).toBe(tokens.ui.card);
    expect(floating.pickerListBackgroundColor).toBe(tokens.ui.card);
  });

  it('writes a placeholder in muted text: 4.5:1 on the card', () => {
    expect(floating.inputPlaceholderTextColor).toBe(tokens.ui.muted);
    expect(
      contrastRatio(floating.inputPlaceholderTextColor, floating.inputBackgroundColor),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("lifts them with the app's own shadows, never a black one", () => {
    expect(floating.popupShadow).toBe(shadows.overlay);
    expect(floating.cardShadow).toBe(shadows.raised);
    for (const shadow of [floating.popupShadow, floating.cardShadow])
      expect(shadow).not.toMatch(/rgba\(0, 0, 0|#000/);
  });
});
