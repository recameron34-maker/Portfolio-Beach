import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Fragment } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { generateDataset } from '@pb/synthetic';
import { pictureFor } from './fund-picture.js';
import { freshness } from './geometry.js';
import { LakeScene } from './LakeScene.js';
import { PICTURE_PAPER } from './palette.js';
import { Postmark } from './Postmark.js';
import { LockedSeal } from './Seal.js';
import { FundStamp, Stamp } from './Stamp.js';

const A = 'a7746167e8d1f3b0c2e9f1d4b6a8c0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c4';
const B = 'b7746167e8d1f3b0c2e9f1d4b6a8c0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c4';

/** The markup with the ids each render takes from useId made alike, so two renders compare. */
const markup = (container: HTMLElement): string =>
  container.innerHTML.replace(/(pb-(?:seal|lake))\w+/g, '$1');

/** The migrations folder, whether the tests run from the repository root or from apps/web. */
const MIGRATIONS = [
  resolve('packages/db/migrations'),
  resolve('../../packages/db/migrations'),
].find((dir) => existsSync(join(dir, '0002_core.sql')));

/** The marks' stylesheet, found the same way. */
const MARKS_CSS = [
  resolve('apps/web/src/components/marks/marks.css'),
  resolve('src/components/marks/marks.css'),
].find((path) => existsSync(path));

/** Every vehicle type the migrations seed into the taxonomy, read as AdminFlags.test.tsx reads the seeded flags. */
function taxonomyVehicleTypes(): string[] {
  if (MIGRATIONS === undefined)
    throw new Error('the migrations folder was not found from the working directory');
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .flatMap((name) =>
      [
        ...readFileSync(join(MIGRATIONS, name), 'utf8').matchAll(
          /\(\s*'vehicle_type',\s*'(vehicle_type\.\w+)'/g,
        ),
      ].map(([, code = '']) => code),
    );
}

afterEach(cleanup);

describe('the locked seal', () => {
  it('draws nothing unless the hash is 64 hexadecimal characters', () => {
    for (const hash of [null, 'h-00000104', A.slice(1), `${A}0`]) {
      const { container, unmount } = render(<LockedSeal hash={hash} />);
      expect(container, String(hash)).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('draws a mark named in a sentence, with the whole hash on its inner ring', () => {
    const { container } = render(<LockedSeal hash={A} />);
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Seal of the lock, drawn from its hash, which begins a7746167',
    );
    expect(container.querySelector('textPath')?.textContent?.replaceAll(' ', '')).toContain(
      A.toUpperCase(),
    );
  });

  it('engraves the same seal from the same hash, and another from another hash', () => {
    const first = render(<LockedSeal hash={A} />).container;
    const again = render(<LockedSeal hash={A} />).container;
    const other = render(<LockedSeal hash={B} />).container;
    expect(markup(again)).toBe(markup(first));
    const band = (c: HTMLElement) => c.querySelector('g[fill="none"]')?.innerHTML;
    const rim = (c: HTMLElement) => c.querySelector('path[stroke-width="1.15"]')?.getAttribute('d');
    expect(band(first)).toContain('<path');
    expect(band(other)).not.toBe(band(first));
    expect(rim(other)).not.toBe(rim(first));
  });

  it('presses in only when told to', () => {
    const { container, rerender } = render(<LockedSeal hash={A} />);
    expect(container.querySelector('svg')).toHaveClass('pb-mark', { exact: true });
    rerender(<LockedSeal hash={A} press />);
    expect(container.querySelector('svg')).toHaveClass('pb-mark pb-mark-press', { exact: true });
  });
});

describe('the stamps', () => {
  /** The standard drawing carries the "pb" outline; the small one leaves it out. */
  const drawing = (c: HTMLElement): string =>
    c.querySelector('path[transform="translate(15.2 20.6)"]') === null ? 'small' : 'standard';

  it('draws the small stamp below 48px and the standard one from 48px', () => {
    const expected = { 16: 'small', 32: 'small', 47: 'small', 48: 'standard', 112: 'standard' };
    for (const [size, drawn] of Object.entries(expected)) {
      const { container, unmount } = render(<Stamp size={Number(size)} />);
      expect(drawing(container), `${size}px`).toBe(drawn);
      unmount();
    }
    expect(drawing(render(<Stamp size={64} drawing="small" />).container)).toBe('small');
  });

  it('is decoration unless it is given a name', () => {
    const { container } = render(<Stamp />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    render(<Stamp label="Portfolio Beach" />);
    expect(screen.getByRole('img')).toHaveAccessibleName('Portfolio Beach');
  });

  it('leaves a fund stamp to decoration unless it is given a name', () => {
    const { container } = render(<FundStamp picture="cairn" vintage={2021} size={20} />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    render(<FundStamp picture="cairn" vintage={2021} label="A fund of 2021" />);
    expect(screen.getByRole('img')).toHaveAccessibleName('A fund of 2021');
  });

  it('prints a fund stamp vintage from 48px, and draws the plain paper for a type it does not know', () => {
    const cairn = pictureFor('vehicle_type.cv');
    const { container, rerender } = render(<FundStamp picture={cairn} vintage={2021} size={48} />);
    expect(container).toHaveTextContent('2021');
    expect(container.querySelector('g[clip-path]')).not.toBeNull();
    rerender(<FundStamp picture={cairn} vintage={2021} size={20} />);
    expect(container).not.toHaveTextContent('2021');
    const unknown = pictureFor('vehicle_type.not_in_the_taxonomy');
    expect(unknown).toBe('plain');
    rerender(<FundStamp picture={unknown} vintage={2021} size={48} />);
    expect(container.querySelector('rect[x="8"]')).toHaveAttribute('fill', PICTURE_PAPER.plain);
    expect(container.querySelector('g[clip-path]')).toBeNull();
    expect(container).toHaveTextContent('2021');
  });

  it('prints the vintage as 6px type at 48px, in the band between the picture and the frame', () => {
    const { container } = render(<FundStamp picture="spyglass" vintage={2022} size={48} />);
    const text = container.querySelector('text');
    const [size, y] = [Number(text?.getAttribute('font-size')), Number(text?.getAttribute('y'))];
    expect([size, y, text?.getAttribute('letter-spacing')]).toEqual([8, 53, '0.16']);
    // Plex's figures stand 0.698 of the size: under the picture's tile and over the frame (53.55).
    expect(y - 0.698 * size).toBeGreaterThan(13 + 64 * 0.5312);
  });

  it('gives every vehicle type of the taxonomy and of the synthetic book a picture', () => {
    const taxonomy = taxonomyVehicleTypes();
    const book = generateDataset({ profile: 'small', seed: 42 }).vehicles.map((v) => v.vehicleType);
    expect(taxonomy.length).toBeGreaterThan(1);
    expect(book.length).toBeGreaterThan(1);
    for (const type of new Set([...taxonomy, ...book]))
      expect(pictureFor(type), type).not.toBe('plain');
  });
});

describe('the postmark', () => {
  const AS_OF = '2025-06-30';
  const LABEL = 'Reports for the quarter ended Jun 30, 2025.';
  /** The day freshness() says the next quarter's reports are due, and the day so many days from it. */
  const { due } = freshness(AS_OF, AS_OF);
  const from = (days: number): string =>
    new Date(Date.parse(`${due}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

  it('carries its label as its name, and draws its lines only when fresh and told to', () => {
    const { container, rerender } = render(
      <Postmark asOf={AS_OF} today={from(-45)} label={LABEL} draw />,
    );
    const svg = (): Element | null => container.querySelector('svg');
    expect(screen.getByRole('img')).toHaveAccessibleName(LABEL);
    expect(svg()).toHaveClass('pb-mark pb-mark-press pb-postmark-draw', { exact: true });
    rerender(<Postmark asOf={AS_OF} today={from(-45)} label={LABEL} />);
    expect(svg()).toHaveClass('pb-mark', { exact: true });
    rerender(<Postmark asOf={AS_OF} today={from(-10)} label={LABEL} draw />);
    expect(svg()).toHaveClass('pb-mark', { exact: true });
  });

  it('is drawn in the ink of the page it stands on, so that it shows on a dark one', () => {
    const { container } = render(<Postmark asOf={AS_OF} today={from(-45)} label={LABEL} />);
    const inks = [...container.querySelectorAll('circle, path, text')].flatMap((el) =>
      ['fill', 'stroke'].map((of) => el.getAttribute(of)).filter((ink) => ink !== null),
    );
    expect(new Set(inks)).toEqual(new Set(['none', 'currentColor']));
  });

  it('shows fresh, due and overdue by the dates freshness gives, the date always sharp', () => {
    const seen = [from(-45), from(-10), from(20)].map((today) => {
      const { container, unmount } = render(<Postmark asOf={AS_OF} today={today} label={LABEL} />);
      const line = container.querySelector('.pb-postmark-line');
      const shown = {
        state: freshness(AS_OF, today).state,
        opacity: Number(line?.getAttribute('stroke-opacity')),
        broken: line?.hasAttribute('stroke-dasharray'),
        // The date's two lines, and whether either is faded (no opacity of their own: sharp).
        date: [...container.querySelectorAll('text[text-anchor="middle"]')]
          .map((t) => {
            const faded = t.hasAttribute('opacity') || t.hasAttribute('fill-opacity');
            return `${t.textContent ?? ''}${faded ? ' faded' : ''}`;
          })
          .join(' '),
      };
      unmount();
      return shown;
    });
    expect(seen.map((s) => s.state)).toEqual(['fresh', 'due', 'overdue']);
    expect(seen.map((s) => s.broken)).toEqual([false, true, true]);
    const [fresh, wearing, faded] = seen.map((s) => s.opacity);
    expect(fresh).toBe(1);
    expect(wearing).toBeLessThan(1);
    expect(faded).toBeLessThan(wearing!);
    expect(seen.map((s) => s.date)).toEqual(['30 JUN 2025', '30 JUN 2025', '30 JUN 2025']);
  });

  it('draws whole lines: the dash covers a cancellation line, so none shows early or ends short', () => {
    if (MARKS_CSS === undefined)
      throw new Error('the marks stylesheet was not found from the working directory');
    const css = readFileSync(MARKS_CSS, 'utf8');
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const dash = Number(/stroke-dasharray:\s*(\d+)/.exec(rules)?.[1]);
    const start = Number(/stroke-dashoffset:\s*(\d+)/.exec(rules)?.[1]);
    const { container } = render(<Postmark asOf={AS_OF} today={from(-45)} label={LABEL} draw />);
    const lengths = [...container.querySelectorAll('.pb-postmark-line')].map((line) => {
      const points = (line.getAttribute('d') ?? '')
        .slice(1)
        .split('L')
        .map((p) => p.split(' ').map(Number));
      return points.slice(1).reduce((sum, [x = 0, y = 0], i) => {
        const [px = 0, py = 0] = points[i] ?? [];
        return sum + Math.hypot(x - px, y - py);
      }, 0);
    });
    expect(lengths).toHaveLength(6);
    expect(Math.min(...lengths)).toBeGreaterThan(100);
    expect(dash).toBeGreaterThanOrEqual(Math.max(...lengths));
    expect(start).toBe(dash);
  });
});

describe('the sign-in picture', () => {
  const drawn = (at: Date): { name: string | null; sun: boolean; html: string } => {
    const { container, unmount } = render(<LakeScene at={at} longitude={0} />);
    const shown = {
      name: container.querySelector('svg')!.getAttribute('aria-label'),
      // The sun's disc, drawn only while the sun is in the view east.
      sun: container.querySelector('circle[r="19"]') !== null,
      html: markup(container),
    };
    unmount();
    return shown;
  };
  const midsummer = (time: string): Date => new Date(`2026-06-21T${time}:00Z`);

  it('draws the same picture for the same moment, and night differs from noon', () => {
    const noon = drawn(midsummer('12:00'));
    expect(drawn(midsummer('12:00'))).toEqual(noon);
    const night = drawn(midsummer('00:00'));
    expect(night.html).not.toBe(noon.html);
    expect([night.name, noon.name]).toEqual(['Night over the water', 'Daylight over the water']);
  });

  it('shows the sun over the water in the morning, and not once it is behind the viewer', () => {
    expect(drawn(midsummer('09:00')).sun).toBe(true);
    expect(drawn(midsummer('15:00')).sun).toBe(false);
  });

  it('names a low sun by the side of the sky it is on, so an evening is never called a morning', () => {
    const names = ['05:00', '05:45', '18:30', '19:15'].map((time) => drawn(midsummer(time)).name);
    expect(names).toEqual([
      'Sunrise light over the water',
      'Morning light over the water',
      'Afternoon light over the water',
      'Sunset light over the water',
    ]);
  });
});

describe('marks on one page', () => {
  it('take ids of their own, and every reference resolves inside its own drawing', () => {
    const { container } = render(
      <>
        {[1, 2].map((n) => (
          <Fragment key={n}>
            <Stamp />
            <Stamp size={48} />
            <FundStamp picture="cairn" vintage={2021} size={48} />
            <LockedSeal hash={A} />
            <Postmark asOf="2025-06-30" today="2025-08-15" label={`Postmark ${n}`} />
            <LakeScene at={new Date('2026-06-21T09:00:00Z')} longitude={0} />
          </Fragment>
        ))}
      </>,
    );
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    const drawings = [...container.querySelectorAll('svg')];
    expect(drawings).toHaveLength(12);
    for (const svg of drawings) {
      // Every "#id" and "url(#id)" its attributes hold: masks, clips, the gradient, the rings for text.
      const refs = [...svg.querySelectorAll('*')].flatMap((el) =>
        [...el.attributes].flatMap(
          ({ name, value }) =>
            (name === 'href' ? /^#(.+)$/ : /^url\(#(.+)\)$/).exec(value)?.[1] ?? [],
        ),
      );
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs) expect(svg.querySelector(`[id="${ref}"]`), ref).not.toBeNull();
    }
  });
});
