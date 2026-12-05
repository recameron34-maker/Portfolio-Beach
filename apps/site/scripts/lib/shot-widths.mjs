// The widths a screenshot is written at besides its 1440 and 2880 pixel files. Read by
// scripts/capture-screens.mjs, which writes them, and by the site test.
// @ts-check

/**
 * Smaller files of a shot, by its name, narrowest first. Only the hero's lead shot has them: it
 * is the largest thing the opening paints, and a phone shows it 340 to 380 pixels wide, where the
 * 1440 pixel file is three or four times what the screen can show. 720 serves a phone of up to
 * about two device pixels to the CSS pixel, 960 one of two; a denser one takes the 1440 file.
 * @type {Readonly<Record<string, readonly number[]>>}
 */
export const SMALLER_WIDTHS = { home: [720, 960] };
