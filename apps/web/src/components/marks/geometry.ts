/**
 * Geometry of the marks of record (decision 0029). Pure functions: the same input always draws the same
 * mark. Nothing here reads the clock or the network; callers pass hashes and dates in.
 */
import type { SkyStop } from './palette.js';

const f = (v: number): string => (Math.round(v * 100) / 100).toString();

/** True for a SHA-256 written as 64 hexadecimal characters. */
export function isSha256(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);
}

export function hexBytes(hex: string): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

export type BandFamily = 'braid' | 'rope' | 'chain' | 'lattice';
export interface BandParams {
  lobes: number;
  strands: number;
  family: BandFamily;
  spread: number;
  harmonic: number;
  mix: number;
  shift: number;
  turn: number;
}

const LOBES = [9, 11, 12, 14, 16, 18, 20, 23, 26, 30] as const;
const STRANDS = [4, 5, 6, 8, 10] as const;
const FAMILIES = ['braid', 'rope', 'chain', 'lattice'] as const;
const SPREAD: Readonly<Record<BandFamily, number>> = {
  braid: 1,
  rope: 0.2,
  chain: 0.5,
  lattice: 1,
};

function pick<T>(list: readonly T[], byte: number): T {
  const item = list[byte % list.length];
  if (item === undefined) throw new Error('pick from an empty list');
  return item;
}

/** The engraved band's parameters, chosen from seven bytes of the hash within ranges that always look right. */
export function bandParams(hex: string, offset = 0): BandParams {
  const b = hexBytes(hex);
  const byte = (i: number): number => b[offset + i] ?? 0;
  const family = pick(FAMILIES, byte(2));
  const lobes = pick(LOBES, byte(0));
  return {
    lobes,
    strands: pick(STRANDS, byte(1)),
    family,
    spread: SPREAD[family],
    harmonic: (byte(3) & 1) === 1 ? 2 : 3,
    mix: family === 'lattice' ? 0.3 + (byte(4) / 255) * 0.18 : (byte(4) / 255) * 0.34,
    shift: (byte(5) / 255) * Math.PI * 2,
    turn: ((byte(6) / 255) * Math.PI * 2) / lobes,
  };
}

/** One closed path per strand of the band: r(t) = radius + amplitude * g(t), g mixing two harmonics. */
export function bandStrands(
  cx: number,
  cy: number,
  radius: number,
  amplitude: number,
  p: BandParams,
): string[] {
  const points = Math.max(240, p.lobes * 14);
  const out: string[] = [];
  for (let s = 0; s < p.strands; s++) {
    const phase = (2 * Math.PI * p.spread * s) / p.strands;
    let d = '';
    for (let i = 0; i <= points; i++) {
      const t = (i / points) * 2 * Math.PI;
      const g =
        (1 - p.mix) * Math.sin(p.lobes * (t - p.turn) + phase) +
        p.mix * Math.sin(p.harmonic * p.lobes * (t - p.turn) + 2 * phase + p.shift);
      const r = radius + amplitude * g;
      d += `${i === 0 ? 'M' : 'L'}${(cx + r * Math.cos(t)).toFixed(1)} ${(cy + r * Math.sin(t)).toFixed(1)}`;
    }
    out.push(`${d}Z`);
  }
  return out;
}

/** The hash itself around the rim: one tick per hex digit, the higher the digit the longer the tick. */
export function rimTicks(hex: string, c: number, r0: number): string {
  let d = '';
  for (let i = 0; i < 64; i++) {
    const v = parseInt(hex.charAt(i), 16);
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 64;
    const len = 0.8 + ((Number.isNaN(v) ? 0 : v) / 15) * 3.6;
    d += `M${(c + r0 * Math.cos(a)).toFixed(2)} ${(c + r0 * Math.sin(a)).toFixed(2)}L${(c + (r0 + len) * Math.cos(a)).toFixed(2)} ${(c + (r0 + len) * Math.sin(a)).toFixed(2)}`;
  }
  return d;
}

/** A scalloped edge: `teeth` points alternating between two radii. */
export function teethPath(c: number, outer: number, inner: number, teeth: number): string {
  let d = '';
  for (let i = 0; i < 2 * teeth; i++) {
    const a = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? outer : inner;
    d += `${i === 0 ? 'M' : 'L'}${f(c + r * Math.cos(a))} ${f(c + r * Math.sin(a))}`;
  }
  return `${d}Z`;
}

/** A circle as a path for text, starting at `startDeg` (-90 is twelve o'clock) and running clockwise. */
export function ringPath(cx: number, cy: number, r: number, startDeg: number): string {
  const a = (startDeg * Math.PI) / 180;
  const x0 = cx + r * Math.cos(a);
  const y0 = cy + r * Math.sin(a);
  const x1 = cx - r * Math.cos(a);
  const y1 = cy - r * Math.sin(a);
  return `M${f(x0)} ${f(y0)}A${r} ${r} 0 1 1 ${f(x1)} ${f(y1)}A${r} ${r} 0 1 1 ${f(x0)} ${f(y0)}`;
}

/** Where a ring of text must start so that its first `lead` characters sit centred at twelve o'clock. */
export function ringStart(text: string, lead: number): number {
  return -90 - (180 * lead) / Array.from(text).length;
}

export function wavePath(
  x0: number,
  x1: number,
  y: number,
  amp: number,
  wavelength: number,
  phase = 0,
  stepsPerWave = 16,
): string {
  const n = Math.max(8, Math.round(((x1 - x0) / wavelength) * stepsPerWave));
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    pts.push(`${f(x)} ${f(y + amp * Math.sin((2 * Math.PI * (x - x0)) / wavelength + phase))}`);
  }
  return `M${pts.join('L')}`;
}

/** Centres of a stamp's perforation holes around the rectangle (x, y, w, h), about `step` apart. */
export function perforationHoles(
  x: number,
  y: number,
  w: number,
  h: number,
  step: number,
): [number, number][] {
  const holes: [number, number][] = [];
  const nx = Math.round(w / step);
  const ny = Math.round(h / step);
  for (let i = 0; i <= nx; i++) {
    const cx = x + (w * i) / nx;
    holes.push([cx, y], [cx, y + h]);
  }
  for (let j = 1; j < ny; j++) {
    const cy = y + (h * j) / ny;
    holes.push([x, cy], [x + w, cy]);
  }
  return holes;
}

/** Small deterministic numbers from text (FNV-1a, then xorshift), for a worn postmark's broken lines. */
export function seeded(text: string, count: number): number[] {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= h << 13;
    h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5;
    h >>>= 0;
    out.push(h % 256);
  }
  return out;
}

/* ---------- freshness ---------- */

export type FreshnessState = 'fresh' | 'due' | 'overdue';
export interface Freshness {
  state: FreshnessState;
  ageDays: number;
  /** The day the next report is due, YYYY-MM-DD. */
  due: string;
  daysToDue: number;
  /** 0 when fresh, rising to 1 well after the next report is late. */
  wear: number;
}

const DAY = 86_400_000;
function noonOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
}
const isoOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The quarter end after `iso`; when `iso` is itself a quarter end, the one after it. */
export function nextQuarterEnd(iso: string): string {
  const t = noonOf(iso);
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const q = Math.floor(d.getUTCMonth() / 3);
  let end = Date.UTC(y, q * 3 + 3, 0, 12);
  if (end <= t) end = Date.UTC(y, q * 3 + 6, 0, 12);
  return isoOf(end);
}

/**
 * How fresh data dated `asOf` is on `today` (both YYYY-MM-DD): the next report is due `lagDays` after the
 * next quarter end. Fresh until 30 days before that, due in those 30 days, overdue after.
 */
export function freshness(asOf: string, today: string, lagDays = 60): Freshness {
  const due = noonOf(nextQuarterEnd(asOf)) + lagDays * DAY;
  const now = noonOf(today);
  const daysToDue = Math.round((due - now) / DAY);
  const ageDays = Math.max(0, Math.round((now - noonOf(asOf)) / DAY));
  const state: FreshnessState = daysToDue > 30 ? 'fresh' : daysToDue > 0 ? 'due' : 'overdue';
  const wear =
    state === 'fresh'
      ? 0
      : state === 'due'
        ? ((30 - daysToDue) / 30) * 0.45
        : Math.min(1, 0.45 + (-daysToDue / 45) * 0.55);
  return { state, ageDays, due: isoOf(due), daysToDue, wear };
}

/* ---------- the sun over the water ---------- */

export interface SunPosition {
  elevation: number;
  azimuth: number;
}

/** Solar elevation and azimuth in degrees (NOAA's method; good to a fraction of a degree). */
export function sunPosition(at: Date, latitude: number, longitude: number): SunPosition {
  const rad = Math.PI / 180;
  const jd = at.getTime() / DAY + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C =
    Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * rad) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps =
    23 +
    (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 +
    0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const y = Math.tan((eps * rad) / 2) ** 2;
  const eqTime =
    (4 / rad) *
    (y * Math.sin(2 * L0 * rad) -
      2 * e * Math.sin(M * rad) +
      4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) -
      0.5 * y * y * Math.sin(4 * L0 * rad) -
      1.25 * e * e * Math.sin(2 * M * rad));
  const minutes = at.getUTCHours() * 60 + at.getUTCMinutes() + at.getUTCSeconds() / 60;
  const solarMinutes = (((minutes + eqTime + 4 * longitude) % 1440) + 1440) % 1440;
  const hourAngle = solarMinutes / 4 - 180;
  const cosZen =
    Math.sin(latitude * rad) * Math.sin(decl) +
    Math.cos(latitude * rad) * Math.cos(decl) * Math.cos(hourAngle * rad);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)));
  const cosAz =
    (Math.sin(latitude * rad) * Math.cos(zen) - Math.sin(decl)) /
    (Math.cos(latitude * rad) * Math.sin(zen));
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) / rad;
  az = hourAngle > 0 ? (az + 180) % 360 : (540 - az) % 360;
  return { elevation: 90 - zen / rad, azimuth: az };
}

/** A longitude for the viewer's own clock: their time zone's standard offset, 15 degrees an hour (summer time ignored). */
export function viewerLongitude(at: Date): number {
  const y = at.getFullYear();
  const standard = Math.max(
    new Date(y, 0, 1).getTimezoneOffset(),
    new Date(y, 6, 1).getTimezoneOffset(),
  );
  return -(standard / 60) * 15;
}

function mixHex(a: string, b: string, t: number): string {
  const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${ca
    .map((v, i) =>
      Math.round(v + ((cb[i] ?? v) - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export type LakeLight = Omit<SkyStop, 'elevation'>;

/** The light for a solar elevation, mixed between the configured stops. */
export function lakeLight(elevation: number, stops: readonly SkyStop[]): LakeLight {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (first === undefined || last === undefined) throw new Error('no sky stops');
  const strip = ({ elevation: _e, ...rest }: SkyStop): LakeLight => rest;
  if (elevation <= first.elevation) return strip(first);
  for (let i = 1; i < stops.length; i++) {
    const lo = stops[i - 1];
    const hi = stops[i];
    if (lo === undefined || hi === undefined) continue;
    if (elevation <= hi.elevation) {
      const t = (elevation - lo.elevation) / (hi.elevation - lo.elevation);
      return {
        skyTop: mixHex(lo.skyTop, hi.skyTop, t),
        skyLow: mixHex(lo.skyLow, hi.skyLow, t),
        skyLine: mixHex(lo.skyLine, hi.skyLine, t),
        sea: mixHex(lo.sea, hi.sea, t),
        seaLine: mixHex(lo.seaLine, hi.seaLine, t),
      };
    }
  }
  return strip(last);
}

export type LakePhase =
  | 'Night'
  | 'Twilight'
  | 'Sunrise light'
  | 'Morning light'
  | 'Daylight'
  | 'Afternoon light'
  | 'Sunset light';

/**
 * The light's name, by the sun's elevation and by the side of the sky it is on: an azimuth under 180
 * degrees is before solar noon at any latitude, so a low sun after noon is never called a sunrise.
 */
export function lakePhase(elevation: number, azimuth: number): LakePhase {
  const morning = azimuth < 180;
  if (elevation < -6) return 'Night';
  if (elevation < -0.83) return 'Twilight';
  if (elevation < 6) return morning ? 'Sunrise light' : 'Sunset light';
  if (elevation < 20) return morning ? 'Morning light' : 'Afternoon light';
  return 'Daylight';
}

export { mixHex };
