import { useCallback, useState, useSyncExternalStore } from 'react';
import type { RefCallback } from 'react';
import { drawnScale, onTextSize } from '../../app/text-size.js';

/**
 * How many times larger than the design a drawing stands on this page (decision 0045). A chart is
 * laid out in the design's own px and its frame is drawn this much larger, so its words, bars and
 * gaps grow with the page's text and no label meets another that did not before.
 */
export function useDrawnScale(): number {
  return useSyncExternalStore(onTextSize, drawnScale);
}

/** The frame of a drawing laid out at `width` by `height`. */
export function drawn(
  width: number,
  height: number,
  scale: number,
): { width: number; height: number; viewBox: string } {
  return { width: width * scale, height: height * scale, viewBox: `0 0 ${width} ${height}` };
}

/**
 * Measured width of a chart canvas, in the drawing's own px. The ref is a callback
 * that observes whichever element is mounted, so a canvas that remounts (after "Show table" and
 * "Show chart") is measured again; the fallback stands in where ResizeObserver is absent.
 * `measured` turns true with the first real measurement and stays true, so a chart's entrance
 * waits for its real width and never plays at the fallback first. The last value is the scale.
 */
export function useWidth(fallback = 640): [RefCallback<HTMLDivElement>, number, boolean, number] {
  const [room, setRoom] = useState<number | null>(null);
  const scale = useDrawnScale();
  const ref = useCallback<RefCallback<HTMLDivElement>>((el) => {
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w !== undefined && w > 0) setRoom(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, room === null ? fallback : Math.floor(room / scale), room !== null, scale];
}
