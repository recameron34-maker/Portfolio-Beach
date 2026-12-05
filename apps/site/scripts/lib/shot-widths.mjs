// The widths a screenshot is written at besides its 1440 and 2880 pixel files. Read by
// scripts/capture-screens.mjs, which writes them, and by the site test.
// @ts-check

/**
 * Smaller files of a shot, by its name, narrowest first. Only the hero's lead shot has them: it
 * is the largest thing the opening paints, and a phone shows it 340 to 380 pixels wide, where the
 * 1440 pixel file is three or four times what the screen can show. 720 serves a phone of up to
 * about two device pixels to the CSS pixel, 960 one of two, and 1200 one of about three up to
 * about 412 pixels wide (an iPhone at 390 pixels, a Pixel at 412 and 2.625). A desktop at
 * standard density takes the 1200 file too, since the page never shows the shot wider than 1180
 * pixels; a screen that needs more device pixels takes the 1440 or 2880 file.
 * @type {Readonly<Record<string, readonly number[]>>}
 */
export const SMALLER_WIDTHS = { home: [720, 960, 1200] };
