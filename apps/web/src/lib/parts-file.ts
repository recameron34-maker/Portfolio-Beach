import type { PartSold, PartsSoldView } from '@pb/contracts';
import type { FileColumn } from './table-file.js';

/*
 * The parts of investments that were sold as files (docs/08 rule 27.2; decision 0041, D27): one
 * investment's on its own page, and those of everything still held under Realizations.
 */

type Money = Pick<PartSold, 'costSold' | 'received' | 'toCome' | 'gain' | 'multiple'>;
/** What the two tables say of a part alike; several together are no share of anything. */
const FIGURES: readonly FileColumn<Money & Partial<Pick<PartSold, 'shareSold'>>>[] = [
  ['Part sold', 'percent', (part) => part.shareSold],
  ['Cost of the part', 'money', (part) => part.costSold],
  ['Received', 'money', (part) => part.received],
  ['Still to come', 'money', (part) => part.toCome],
  ['Gain', 'money', (part) => part.gain],
  ['Multiple', 'multiple', (part) => part.multiple],
];

export const PARTS_OF_ONE: readonly FileColumn<PartSold>[] = [
  ['Sold on', 'day', (part) => part.soldOn],
  ...FIGURES,
  ['Remaining cost', 'money', (part) => part.costLeft],
];

/** A part, or under all of them what they come to. */
type PartLine = Money & Partial<PartsSoldView['items'][number]>;

/** Whose money the sum under the parts is. */
export const togetherWords = ({ count, withProceeds }: PartsSoldView['together']): string =>
  withProceeds === count
    ? 'Together'
    : `Together, the ${withProceeds} of ${count} whose money is on record`;

export const partLines = ({ items, together }: PartsSoldView): PartLine[] => [
  ...items,
  ...(together.withProceeds === 0
    ? []
    : [{ ...together, investmentNumber: togetherWords(together) }]),
];

export const PARTS_SOLD: readonly FileColumn<PartLine>[] = [
  ['Inv #', 'text', (part) => part.investmentNumber],
  ['Company', 'text', (part) => part.companyName],
  ['Vehicle', 'text', (part) => part.vehicleName],
  ['Sold on', 'day', (part) => part.soldOn],
  ...FIGURES,
  ['Remaining cost', 'money', (part) => part.stillAtCost],
  ['NAV', 'money', (part) => part.nav],
];
