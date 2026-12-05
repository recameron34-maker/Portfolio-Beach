/** The engraved pictures of the fund stamps as data, each drawn on a 64 unit tile. A colour that starts with "@" is a role the stamp fills in. */
import type { PictureKind } from './palette.js';

export type ColorRole = '@paper' | '@surface' | '@brassLight' | '@lakeLight';
export interface PictureNode {
  tag: 'rect' | 'circle' | 'ellipse' | 'path' | 'g';
  a: Readonly<Record<string, string | number>>;
  c?: readonly PictureNode[];
}

export const PICTURES: Readonly<Record<Exclude<PictureKind, 'plain'>, readonly PictureNode[]>> = {
  'sand-dollar': [
    { tag: 'rect', a: { width: 64, height: 64, rx: 12, fill: '@paper' } },
    { tag: 'circle', a: { cx: 32, cy: 32, r: 25, fill: '@surface' } },
    {
      tag: 'path',
      a: {
        fill: '@brassLight',
        transform: 'translate(32 32) rotate(0)',
        d: 'M0 -5C3.3 -9 3.3 -15.5 0 -19.5C-3.3 -15.5 -3.3 -9 0 -5Z',
      },
    },
    {
      tag: 'path',
      a: {
        fill: '@brassLight',
        transform: 'translate(32 32) rotate(72)',
        d: 'M0 -5C3.3 -9 3.3 -15.5 0 -19.5C-3.3 -15.5 -3.3 -9 0 -5Z',
      },
    },
    {
      tag: 'path',
      a: {
        fill: '@brassLight',
        transform: 'translate(32 32) rotate(144)',
        d: 'M0 -5C3.3 -9 3.3 -15.5 0 -19.5C-3.3 -15.5 -3.3 -9 0 -5Z',
      },
    },
    {
      tag: 'path',
      a: {
        fill: '@brassLight',
        transform: 'translate(32 32) rotate(216)',
        d: 'M0 -5C3.3 -9 3.3 -15.5 0 -19.5C-3.3 -15.5 -3.3 -9 0 -5Z',
      },
    },
    {
      tag: 'path',
      a: {
        fill: '@brassLight',
        transform: 'translate(32 32) rotate(288)',
        d: 'M0 -5C3.3 -9 3.3 -15.5 0 -19.5C-3.3 -15.5 -3.3 -9 0 -5Z',
      },
    },
    { tag: 'circle', a: { cx: 32, cy: 32, r: 2, fill: '@paper' } },
  ],
  quiver: [
    { tag: 'rect', a: { width: 64, height: 64, rx: 12, fill: '@paper' } },
    {
      tag: 'path',
      a: {
        fill: '@surface',
        d: 'M19 6C24.51 15.18 24.25 34.05 23.83 52.27C23.46 57 14.54 57 14.17 52.27C13.75 34.05 13.49 15.18 19 6Z',
      },
    },
    {
      tag: 'path',
      a: {
        d: 'M19 9V55',
        fill: 'none',
        stroke: '@paper',
        strokeWidth: 1.6,
        strokeLinecap: 'butt',
        strokeLinejoin: 'round',
      },
    },
    {
      tag: 'path',
      a: {
        fill: '@brassLight',
        d: 'M32 15C37.51 22.56 37.25 38.1 36.83 52.27C36.46 57 27.54 57 27.17 52.27C26.75 38.1 26.49 22.56 32 15Z',
      },
    },
    {
      tag: 'path',
      a: {
        d: 'M32 18V55',
        fill: 'none',
        stroke: '@paper',
        strokeWidth: 1.6,
        strokeLinecap: 'butt',
        strokeLinejoin: 'round',
      },
    },
    {
      tag: 'path',
      a: {
        fill: '@surface',
        d: 'M45 24C50.51 29.94 50.25 42.15 49.83 52.27C49.46 57 40.54 57 40.17 52.27C39.75 42.15 39.49 29.94 45 24Z',
      },
    },
    {
      tag: 'path',
      a: {
        d: 'M45 27V55',
        fill: 'none',
        stroke: '@paper',
        strokeWidth: 1.6,
        strokeLinecap: 'butt',
        strokeLinejoin: 'round',
      },
    },
  ],
  spyglass: [
    { tag: 'rect', a: { width: 64, height: 64, rx: 12, fill: '@paper' } },
    {
      tag: 'path',
      a: { fill: '@lakeLight', d: 'M0 50H64V52A12 12 0 0 1 52 64H12A12 12 0 0 1 0 52Z' },
    },
    {
      tag: 'g',
      a: { transform: 'rotate(-16 32 32) translate(0 -2)' },
      c: [
        {
          tag: 'rect',
          a: { x: 4, y: 29.4, width: 4.5, height: 5.2, rx: 0.94, fill: '@brassLight' },
        },
        {
          tag: 'rect',
          a: { x: 7, y: 28.2, width: 11, height: 7.6, rx: 1.37, fill: '@brassLight' },
        },
        {
          tag: 'rect',
          a: { x: 16.5, y: 26.5, width: 15, height: 11, rx: 1.98, fill: '@brassLight' },
        },
        { tag: 'rect', a: { x: 30, y: 24, width: 25, height: 16, rx: 2.88, fill: '@brassLight' } },
        {
          tag: 'rect',
          a: { x: 53.5, y: 22.5, width: 4, height: 19, rx: 1.2, fill: '@brassLight' },
        },
        { tag: 'path', a: { d: 'M7 28.8V35.2', stroke: '@paper', strokeWidth: 1.1 } },
        { tag: 'path', a: { d: 'M16.5 27.1V36.9', stroke: '@paper', strokeWidth: 1.1 } },
        { tag: 'path', a: { d: 'M30 24.6V39.4', stroke: '@paper', strokeWidth: 1.1 } },
        { tag: 'path', a: { d: 'M53.5 23.1V40.9', stroke: '@paper', strokeWidth: 1.1 } },
        {
          tag: 'path',
          a: {
            d: 'M18.5 28H30M32 25.6H52',
            stroke: '@paper',
            strokeWidth: 0.9,
            strokeLinecap: 'round',
            opacity: 0.7,
          },
        },
      ],
    },
  ],
  cairn: [
    { tag: 'rect', a: { width: 64, height: 64, rx: 12, fill: '@paper' } },
    {
      tag: 'ellipse',
      a: { cx: 32, cy: 50, rx: 20, ry: 7.5, fill: '@surface', stroke: '@paper', strokeWidth: 1.6 },
    },
    {
      tag: 'ellipse',
      a: {
        cx: 30,
        cy: 38.5,
        rx: 14.5,
        ry: 5.6,
        fill: '@lakeLight',
        stroke: '@paper',
        strokeWidth: 1.6,
      },
    },
    {
      tag: 'ellipse',
      a: {
        cx: 33.5,
        cy: 28.5,
        rx: 9.5,
        ry: 4.6,
        fill: '@brassLight',
        stroke: '@paper',
        strokeWidth: 1.6,
      },
    },
    {
      tag: 'ellipse',
      a: {
        cx: 31,
        cy: 20.6,
        rx: 5.6,
        ry: 3.4,
        fill: '@surface',
        stroke: '@paper',
        strokeWidth: 1.6,
      },
    },
  ],
  sunset: [
    { tag: 'rect', a: { width: 64, height: 64, rx: 12, fill: '@paper' } },
    { tag: 'circle', a: { cx: 32, cy: 40, r: 15, fill: '@brassLight' } },
    { tag: 'path', a: { fill: '@paper', d: 'M0 40H64V52A12 12 0 0 1 52 64H12A12 12 0 0 1 0 52Z' } },
    {
      tag: 'path',
      a: {
        d: 'M14 49q6 -5 12 0 t12 0 t12 0',
        fill: 'none',
        stroke: '@surface',
        strokeWidth: 3.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      },
    },
    {
      tag: 'path',
      a: {
        d: 'M20 57q6 -5 12 0 t12 0',
        fill: 'none',
        stroke: '@surface',
        strokeWidth: 3.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      },
    },
  ],
};
