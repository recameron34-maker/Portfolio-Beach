import { RefusedError } from './server.js';

/*
 * A picture somebody has of a logo, made into what the pages show (decision 0044): cut to what is
 * seen of it, small, and a PNG, whatever it was. It is drawn here, in the browser, so that the store
 * is never sent a drawing (SVG), which can hold more than a picture, and nobody has to know which
 * kinds and sizes are taken.
 */

/** A file that is no picture, or shows nothing. */
export class PictureError extends RefusedError {}

/** The most a kept logo measures: a page shows it at 160 by 32, and a sharp screen has three points for one. */
const WIDEST = 480;
const HIGHEST = 192;
/** The longest side a picture is looked at with. */
const LOOKED_AT = 2400;
/** What a drawing without a size of its own is opened at. */
const DRAWN = 1200;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Two points further apart than this (over red, green, blue and how solid they are) are two colours. */
const APART = 40;
const LIGHT = 200;
const DARK = 110;

/**
 * Where the logo is in a picture, and whether it needs a dark ground: light letters on nothing. The
 * ground is what the four corners share; a picture whose corners differ is taken whole. Null when
 * nothing can be seen.
 */
export function lookOf({ data, width, height }: Pixels): (Box & { isForDark: boolean }) | null {
  const at = (x: number, y: number): number => (y * width + x) * 4;
  /** A colour counts as far as it is solid: what is clear has none. */
  const apart = (one: number, other: number): number => {
    const solid = (data[one + 3] ?? 0) / 255;
    const otherSolid = (data[other + 3] ?? 0) / 255;
    let sum = Math.abs(solid - otherSolid) * 255;
    for (let part = 0; part < 3; part += 1)
      sum += Math.abs((data[one + part] ?? 0) * solid - (data[other + part] ?? 0) * otherSolid);
    return sum;
  };
  const brightness = (point: number): number =>
    0.3 * (data[point] ?? 0) + 0.59 * (data[point + 1] ?? 0) + 0.11 * (data[point + 2] ?? 0);
  const [ground, ...corners] = [
    at(0, 0),
    at(width - 1, 0),
    at(0, height - 1),
    at(width - 1, height - 1),
  ] as const;
  if (corners.some((corner) => apart(ground, corner) > APART))
    return { left: 0, top: 0, width, height, isForDark: false };

  const seen = { left: width, top: height, right: -1, bottom: -1, points: 0, light: 0, dark: 0 };
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const point = at(x, y);
      if (apart(ground, point) <= APART) continue;
      seen.left = Math.min(seen.left, x);
      seen.right = Math.max(seen.right, x);
      seen.top = Math.min(seen.top, y);
      seen.bottom = y;
      seen.points += 1;
      const bright = brightness(point);
      if (bright > LIGHT) seen.light += 1;
      else if (bright < DARK) seen.dark += 1;
    }
  if (seen.points === 0) return null;
  const isClear = (data[ground + 3] ?? 0) < APART;
  const hasColour = !isClear && brightness(ground) < 240;
  const edge = hasColour ? Math.round((seen.bottom - seen.top + 1) / 8) : 0;
  const left = Math.max(0, seen.left - edge);
  const top = Math.max(0, seen.top - edge);
  return {
    left,
    top,
    width: Math.min(width, seen.right + 1 + edge) - left,
    height: Math.min(height, seen.bottom + 1 + edge) - top,
    isForDark: isClear && seen.light > seen.dark && seen.light * 5 > seen.points,
  };
}

/** A drawing (SVG) that says its shape and not its size is given one: some browsers open none without. */
export function withSize(drawing: string): string {
  const root = new DOMParser().parseFromString(drawing, 'image/svg+xml').documentElement;
  const [, , width = 0, height = 0] = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!(width > 0 && height > 0)) return drawing;
  const size = Math.min(DRAWN / width, DRAWN / height);
  root.setAttribute('width', String(Math.max(1, Math.round(width * size))));
  root.setAttribute('height', String(Math.max(1, Math.round(height * size))));
  return new XMLSerializer().serializeToString(root);
}
const isDrawing = ({ name, type }: File): boolean =>
  type === 'image/svg+xml' || name.toLowerCase().endsWith('.svg');

async function opened(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  await new Promise((done, failed) => {
    image.onload = done;
    image.onerror = failed;
    image.src = src;
  });
  return image;
}

/** A part of a picture on a canvas of its own, no larger than `within`. */
function drawnAs(
  picture: CanvasImageSource,
  { left, top, width, height }: Box,
  within: { width: number; height: number },
): CanvasRenderingContext2D {
  const size = Math.min(1, within.width / width, within.height / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * size));
  canvas.height = Math.max(1, Math.round(height * size));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('This browser draws no pictures.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return context;
}

/** A picture of somebody's own as a logo: its bytes for the store, and the ground it stands on. */
export async function asLogo(file: File): Promise<{ bytes: Uint8Array; isForDark: boolean }> {
  const src = URL.createObjectURL(
    isDrawing(file) ? new Blob([withSize(await file.text())], { type: 'image/svg+xml' }) : file,
  );
  try {
    const image = await opened(src);
    const whole = { left: 0, top: 0, width: image.naturalWidth, height: image.naturalHeight };
    const drawing = drawnAs(image, whole, { width: LOOKED_AT, height: LOOKED_AT });
    const { canvas } = drawing;
    const look = lookOf(drawing.getImageData(0, 0, canvas.width, canvas.height));
    if (look === null) throw new Error('Nothing can be seen in it.');
    const cut = drawnAs(canvas, look, { width: WIDEST, height: HIGHEST }).canvas;
    const kept = await new Promise<Blob | null>((done) => {
      cut.toBlob(done, 'image/png');
    });
    if (kept === null) throw new Error('This browser writes no pictures.');
    return { bytes: new Uint8Array(await kept.arrayBuffer()), isForDark: look.isForDark };
  } catch {
    throw new PictureError(
      `${file.name} does not open as a picture here, so it was not taken. Save it as a PNG or a JPEG file, and use that.`,
    );
  } finally {
    URL.revokeObjectURL(src);
  }
}
