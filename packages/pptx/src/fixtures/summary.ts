/**
 * A small synthetic deck that uses everything the writer writes: a filled band with light bold
 * text over it, runs of each kind, each alignment and anchor, an empty paragraph, a bar in its
 * frame, a bar of no width (a figure of zero), and text XML would misread if it were not escaped.
 * Every name and colour is invented.
 */
import type { DeckInput } from '../input.js';

export const SUMMARY: DeckInput = {
  size: { width: 12_192_000, height: 6_858_000 },
  font: 'Calibri',
  colors: { ink: '1F2A37', band: '0B3954', bar: '2A9D8F', frame: 'E5E7EB', paper: 'FFFFFF' },
  slides: [
    {
      shapes: [
        {
          kind: 'rectangle',
          name: 'band',
          offset: { x: 0, y: 0 },
          extent: { width: 12_192_000, height: 1_143_000 },
          fill: 'band',
        },
        {
          kind: 'textBox',
          name: 'title',
          offset: { x: 457_200, y: 228_600 },
          extent: { width: 8_229_600, height: 685_800 },
          anchor: 'middle',
          paragraphs: [
            {
              runs: [
                { text: 'Brightkelp Example Trust', size: 'title', bold: true, color: 'paper' },
              ],
            },
          ],
        },
        {
          kind: 'textBox',
          name: 'period',
          offset: { x: 8_686_800, y: 228_600 },
          extent: { width: 3_048_000, height: 685_800 },
          paragraphs: [
            {
              align: 'right',
              runs: [
                { text: 'Quarter: ', size: 'body', bold: true, color: 'paper' },
                { text: 'Q3 2026', size: 'body', color: 'paper' },
              ],
            },
          ],
        },
        {
          kind: 'rectangle',
          name: 'bar.1.frame',
          offset: { x: 457_200, y: 1_600_200 },
          extent: { width: 6_858_000, height: 342_900 },
          fill: 'frame',
        },
        {
          kind: 'rectangle',
          name: 'bar.1',
          offset: { x: 457_200, y: 1_600_200 },
          extent: { width: 4_114_800, height: 342_900 },
          fill: 'bar',
        },
        {
          kind: 'rectangle',
          name: 'bar.2',
          offset: { x: 457_200, y: 2_057_400 },
          extent: { width: 0, height: 342_900 },
          fill: 'bar',
        },
        {
          kind: 'textBox',
          name: 'figure',
          offset: { x: 7_772_400, y: 1_600_200 },
          extent: { width: 3_962_400, height: 1_371_600 },
          anchor: 'bottom',
          paragraphs: [
            { align: 'center', runs: [{ text: '12,345,678.90', size: 'figure', color: 'ink' }] },
            { runs: [] },
            { align: 'center', runs: [{ text: 'End NAV, dollars', size: 'small' }] },
          ],
        },
      ],
    },
    {
      shapes: [
        {
          kind: 'textBox',
          name: 'heading',
          offset: { x: 457_200, y: 228_600 },
          extent: { width: 11_277_600, height: 457_200 },
          paragraphs: [{ runs: [{ text: 'Marrowstone & Sons <Holdings>', size: 'heading' }] }],
        },
        {
          kind: 'textBox',
          name: 'note',
          offset: { x: 457_200, y: 6_172_200 },
          extent: { width: 11_277_600, height: 457_200 },
          paragraphs: [
            { runs: [{ text: ' "Gross" figures; see ]]> the basis note ', size: 'small' }] },
          ],
        },
      ],
    },
  ],
};
