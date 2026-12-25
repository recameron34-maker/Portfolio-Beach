import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { KeepPlace } from './KeepPlace.js';

/** How far the window is scrolled. */
let scrolled = 0;

/** Where something stands is what stands over it: jsdom lays nothing out. */
const standsAt = (el: Element): number => {
  const over = [...document.querySelectorAll<HTMLElement>('[data-height]')].filter(
    (it) => (it.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
  const room = document.querySelector<HTMLElement>('.pb-place')?.style.paddingTop ?? '';
  const heights = over.reduce((sum, it) => sum + Number(it.dataset.height), 0);
  return heights + (room === '' ? 0 : Number.parseFloat(room)) - scrolled;
};

beforeEach(() => {
  scrolled = 0;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { top: standsAt(this), left: 0, width: 300 } as DOMRect;
  });
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrolled);
  // A window is scrolled by whole pixels, and never over its start.
  window.scrollBy = ((_x: number, y: number) => {
    scrolled = Math.max(0, Math.round(scrolled + y));
  }) as typeof window.scrollBy;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A page with lines of these heights over the button a person is on. */
const page = (...heights: number[]): ReactElement => (
  <KeepPlace>
    {heights.map((height, i) => (
      <p key={i} data-height={height} />
    ))}
    <button type="button">Here</button>
  </KeepPlace>
);

/** Shows a page, puts a person on its button, changes it, and says how far the button moved. */
function movedBy(from: ReactElement, down: number, ...to: ReactElement[]): number {
  const { rerender } = render(from);
  scrolled = down;
  const here = screen.getByRole('button', { name: 'Here' });
  here.focus();
  const before = standsAt(here);
  for (const next of to) rerender(next);
  return Math.abs(standsAt(here) - before);
}

it('gives a page at its very top room for a line that went', () => {
  expect(movedBy(page(40, 41.6), 0, page(40))).toBeCloseTo(0, 6);
});

it('scrolls a page back by what went over it, to the part of a pixel', () => {
  expect(movedBy(page(400, 41.6), 200, page(400))).toBeCloseTo(0, 6);
});

it('leaves no part of a pixel over that adds up with the next', () => {
  // An answer adds two lines and what was read again takes most of them away. A window scrolls by
  // whole pixels: 0.16 and 0.47 of one were left, and the button stood 0.6 lower than before.
  const answered = page(100, 86.15625);
  expect(movedBy(page(100, 40), 0, answered, page(100, 44.625))).toBeCloseTo(0, 6);
});

it('leaves no room over a page that is long scrolled away from its start', () => {
  const steps = Array.from({ length: 40 }, (_, i) => page(900 - 5.3 * (i + 1), 40));
  expect(movedBy(page(900, 40), 600, ...steps)).toBeCloseTo(0, 6);
  const room = document.querySelector<HTMLElement>('.pb-place')?.style.paddingTop ?? '';
  expect(Number.parseFloat(room)).toBeLessThan(1);
});

it('lets no small changes add up: each moves the page by a part of a pixel', () => {
  const steps = [page(40, 39.4), page(40, 38.8), page(40, 38.2)];
  expect(movedBy(page(40, 40), 0, ...steps)).toBeLessThan(0.1);
});
