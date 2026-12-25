import { Component, createRef } from 'react';
import type { ReactNode, RefObject } from 'react';

/** What the person has before them, and how far down the window it stands. */
interface Place {
  el: Element;
  top: number;
  /** What can take the focus when what has it goes, the nearest first. */
  heirs: readonly HTMLElement[];
}

const CONTROLS = 'button:enabled, input:enabled, textarea:enabled, a[href]';

const topOf = (el: Element): number => el.getBoundingClientRect().top;

/** The controls after the one with the focus, then those before it, and of both its own card's first. */
function heirsOf(frame: Element, focused: Element): HTMLElement[] {
  const others = [...frame.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => el !== focused);
  const isAfter = (el: Element): boolean =>
    (focused.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const after = others.filter(isAfter);
  const inTurn = [...after, ...others.slice(0, others.length - after.length).reverse()];
  const card = focused.closest('.pb-card');
  const isNear = (el: Element): boolean => card?.contains(el) === true;
  return [...inTurn.filter(isNear), ...inTurn.filter((el) => !isNear(el))];
}

/** The element with the focus when it is in view, else the one at the top of what is in view. */
function placeIn(frame: Element): Place | null {
  const focused = document.activeElement;
  if (focused !== null && focused !== frame && frame.contains(focused)) {
    const top = topOf(focused);
    if (top >= 0 && top < window.innerHeight)
      return { el: focused, top, heirs: heirsOf(frame, focused) };
  }
  const { left, top, width } = frame.getBoundingClientRect();
  // Above the frame the page is at its start: there is no place to keep.
  if (top >= 0 || typeof document.elementFromPoint !== 'function') return null;
  const bar = Number.parseInt(getComputedStyle(frame).scrollMarginTop, 10) || 0;
  const el = document.elementFromPoint(left + width / 2, bar + 8);
  return el === null || !frame.contains(el) ? null : { el, top: topOf(el), heirs: [] };
}

/** Gives the first that is still there the focus, unless the page has given it a place itself. */
function takeFocus(heirs: readonly HTMLElement[]): HTMLElement | undefined {
  return heirs.find((el) => {
    if (document.activeElement === document.body && el.isConnected)
      el.focus({ preventScroll: true });
    return document.activeElement === el;
  });
}

/**
 * Keeps what the person is looking at where it is while the page changes above it: an answer reads
 * the file again, and what comes back can be longer or shorter anywhere on the page. When it takes
 * away what has the focus, such as a row that was left out, the next one stands in its place. A page
 * at its very top cannot be scrolled back: there it gets room over it for what went. A class, because
 * only one can measure the page just before it changes. The browser's own way of doing this is
 * switched off for it in styles.css: it does not know which control has the focus, and one browser has
 * none.
 */
export class KeepPlace extends Component<{ children: ReactNode }, object, Place | null> {
  private readonly frame: RefObject<HTMLDivElement | null> = createRef();
  /** The room over the page, in pixels. */
  private room = 0;

  override getSnapshotBeforeUpdate(): Place | null {
    return this.frame.current === null ? null : placeIn(this.frame.current);
  }

  override componentDidUpdate(_props: unknown, _state: unknown, place: Place | null): void {
    if (place === null) return;
    const el = place.el.isConnected ? place.el : takeFocus(place.heirs);
    if (el === undefined) return;
    const moved = topOf(el) - place.top;
    if (Math.abs(moved) < 0.1) return;
    // A window scrolls by whole pixels and not over its start. So it is scrolled as if there were no
    // room, until this stands where it stood or a little over it; the room is what is then missing.
    // The part of a pixel left over at each change would add up, and the page would drift.
    window.scrollBy(0, Math.ceil(moved - this.room));
    this.room = Math.max(0, this.room + place.top - topOf(el));
    if (this.frame.current !== null) this.frame.current.style.paddingTop = `${this.room}px`;
  }

  override render(): ReactNode {
    return (
      <div ref={this.frame} className="pb-place">
        {this.props.children}
      </div>
    );
  }
}
