import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TEXT_SIZES,
  drawnScale,
  onTextSize,
  setTextSize,
  startTextSize,
  textSize,
} from './text-size.js';

const root = document.documentElement;
const factor = () => root.style.getPropertyValue('--pb-text-size');

beforeEach(() => {
  localStorage.clear();
  root.removeAttribute('style');
  startTextSize();
});
afterEach(() => vi.restoreAllMocks());

describe('the text size a person chooses (decision 0045)', () => {
  it('starts at the standard size', () => {
    expect(textSize()).toBe('standard');
    expect(factor()).toBe('1');
  });

  it('is set at once, and found again the next time', () => {
    setTextSize('large');
    expect(textSize()).toBe('large');
    expect(factor()).toBe('1.15');
    root.removeAttribute('style');
    startTextSize();
    expect(textSize()).toBe('large');
    expect(factor()).toBe('1.15');
  });

  it('offers the size as drawn, the standard and two larger ones, in order', () => {
    expect(TEXT_SIZES.map((s) => s.name)).toEqual(['Small', 'Standard', 'Large', 'Largest']);
    const factors = TEXT_SIZES.map((s) => s.factor);
    expect([...factors].sort((a, b) => a - b)).toEqual(factors);
    expect(factors[0]).toBeCloseTo(13 / 15, 3);
    expect(factors.at(-1)).toBe(1.3);
  });

  it('takes a word it does not know for the standard, and works where nothing can be kept', () => {
    localStorage.setItem('pb-text-size', 'enormous');
    startTextSize();
    expect(textSize()).toBe('standard');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    setTextSize('largest');
    expect(textSize()).toBe('largest');
    expect(factor()).toBe('1.3');
  });

  it('tells whoever draws by number, and says how much larger to draw', () => {
    const heard = vi.fn();
    const stop = onTextSize(heard);
    setTextSize('large');
    setTextSize('large');
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    setTextSize('small');
    expect(heard).toHaveBeenCalledTimes(1);
    root.style.fontSize = '16px';
    expect(drawnScale()).toBeCloseTo(15 / 13, 3);
    root.style.fontSize = '20.8px';
    expect(drawnScale()).toBeCloseTo(1.5, 3);
  });
});
