import type { Blocks, Part } from './across-blocks.js';
import type { Contents } from './contents.js';
import { figureOf } from './figures.js';
import type { Words } from './figures.js';
import { isOverFigures, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { TableColumn } from './table.js';
import { partiesUnder } from './whose.js';

/*
 * The word in the corner of a table with names across where it is of the figures (decision 0041,
 * D51): "Fair value" over the companies, with a column for each vehicle. It is no heading of the
 * names under it, which go by what they are then, and nothing else has to say what the amounts are.
 */

/** What the word over the first column says of the figures beside it; null for any other heading. */
export function figureInTheCorner(
  column: TableColumn | undefined,
  cells: Contents | undefined,
): Words | null {
  if (column === undefined || cells === undefined || cells.filled === 0) return null;
  const { heading, cell } = column;
  // Over figures or days it is the heading of its own column, whatever stands beside it.
  if (Math.max(cells.numbers, cells.dates) * 2 > cells.filled) return null;
  if (partiesUnder(heading).length > 0 || figureOf(heading) === null) return null;
  return { text: heading.text, from: `the heading in ${cell}`, loose: false };
}

/**
 * Whether the words in the corner are over the names of figures, so that every row says itself what
 * the amounts under the names are: "LTM 30 September 2026, $m" over revenue, EBITDA and net debt.
 * Where no record keeps any of them, there is nothing to read: margins and cover ratios.
 */
export function isOverItsFigures(corner: Heading, labels: Iterable<string>): boolean {
  if (!isOverFigures(corner)) return false;
  const figures = [...labels].flatMap((label) => figureOf(readHeading(label)) ?? []);
  return figures.length > 1 && figures.some(({ is }) => is !== 'left out');
}

/**
 * The same with several columns under each name that say only what their amounts are in, or the
 * day they are of: "EUR m" and "USD m" under every vehicle. The figure of the corner is theirs.
 */
export function withFigureOfCorner(
  blocks: Blocks,
  contents: ReadonlyMap<number, Contents>,
): Blocks {
  const [column] = blocks.shared.keys();
  if (column === undefined) return blocks;
  const corner = figureInTheCorner(column, contents.get(column.index));
  if (corner === null || blocks.parts.some(({ heading }) => heading.core !== '')) return blocks;
  const parts = new Map(
    blocks.parts.map((part): [Part, Part] => {
      const { text } = part.heading;
      return [part, { ...part, heading: { ...readHeading(`${corner.text} (${text})`), text } }];
    }),
  );
  const named = (part: Part): Part => parts.get(part) ?? part;
  return {
    ...blocks,
    names: blocks.names.map((block) => ({
      ...block,
      columns: new Map([...block.columns].map(([part, own]) => [named(part), own])),
    })),
    parts: [...parts.values()],
    shared: new Map([...blocks.shared, [column, readHeading('')]]),
    beside: blocks.beside.map((one) => ({
      ...one,
      columns: new Map(
        [...one.columns].map(([own, part]) => [own, part === null ? null : named(part)]),
      ),
    })),
    twins: new Map([...blocks.twins].map(([own, part]) => [own, named(part)])),
  };
}
