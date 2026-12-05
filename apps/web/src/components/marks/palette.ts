import { marks } from '../../app/theme.js';

/** The marks' own colours (config/brand.json "marks", decision 0029). Only the marks paint with these. */
export const MARK = {
  ink: marks.ink,
  inkLift: marks.inkLift,
  paper: marks.paper,
  brass: marks.brass,
  brassLight: marks.brassLight,
  lakeLight: marks.lakeLight,
} as const;

export type PictureKind = 'sand-dollar' | 'quiver' | 'spyglass' | 'cairn' | 'sunset' | 'plain';
export const PICTURE_PAPER: Readonly<Record<PictureKind, string>> = marks.pictures;

/** One stop of the light over the water: elevation in degrees, then sky top, sky at the horizon, sky lines, sea, sea lines. */
export interface SkyStop {
  elevation: number;
  skyTop: string;
  skyLow: string;
  skyLine: string;
  sea: string;
  seaLine: string;
}

/** A row of config/brand.json "marks", "sky" as a stop. A row of another shape stops the app as it loads. */
function toStop(row: readonly (string | number)[]): SkyStop {
  const [elevation, skyTop, skyLow, skyLine, sea, seaLine] = row;
  if (
    typeof elevation !== 'number' ||
    typeof skyTop !== 'string' ||
    typeof skyLow !== 'string' ||
    typeof skyLine !== 'string' ||
    typeof sea !== 'string' ||
    typeof seaLine !== 'string'
  ) {
    // No file name in the message: the copy guard (lib/copy-guard.test.ts) allows one only in a comment.
    throw new Error('The light over the water: each stop is [elevation, five colours]');
  }
  return { elevation, skyTop, skyLow, skyLine, sea, seaLine };
}

export const SKY: readonly SkyStop[] = marks.sky.map(toStop);
export const SUN_LATITUDE: number = marks.sunLatitude;
