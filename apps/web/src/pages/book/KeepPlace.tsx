import { Component, createRef } from 'react';
import type { ReactNode, RefObject } from 'react';

/** What the person has before them, and how far down the window it stands. */
interface Place {
  el: Element;
  top: number;
}

const topOf = (el: Element): number => el.getBoundingClientRect().top;

/** The element with the focus when it is in view, else the one at the top of what is in view. */
function placeIn(frame: Element): Place | null {
  const focused = document.activeElement;
  if (focused !== null && focused !== frame && frame.contains(focused)) {
    const top = topOf(focused);
    if (top >= 0 && top < window.innerHeight) return { el: focused, top };
  }
  const { left, top, width } = frame.getBoundingClientRect();
  // Above the frame the page is at its start: there is no place to keep.
  if (top >= 0 || typeof document.elementFromPoint !== 'function') return null;
  const bar = Number.parseInt(getComputedStyle(frame).scrollMarginTop, 10) || 0;
  const el = document.elementFromPoint(left + width / 2, bar + 8);
  return el === null || !frame.contains(el) ? null : { el, top: topOf(el) };
}

/**
 * Keeps what the person is looking at where it is while the page changes above it: an answer reads
 * the file again, and what comes back can be longer or shorter anywhere on the page. A class,
 * because only one can measure the page just before it changes. The browser's own way of doing this
 * is switched off for it in book.css: it does not know which control has the focus, and one
 * browser has none.
 */
export class KeepPlace extends Component<{ children: ReactNode }, object, Place | null> {
  private readonly frame: RefObject<HTMLDivElement | null> = createRef();

  override getSnapshotBeforeUpdate(): Place | null {
    return this.frame.current === null ? null : placeIn(this.frame.current);
  }

  override componentDidUpdate(_props: unknown, _state: unknown, place: Place | null): void {
    if (place?.el.isConnected !== true) return;
    const moved = topOf(place.el) - place.top;
    if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
  }

  override render(): ReactNode {
    return (
      <div ref={this.frame} className="pb-book-place">
        {this.props.children}
      </div>
    );
  }
}
