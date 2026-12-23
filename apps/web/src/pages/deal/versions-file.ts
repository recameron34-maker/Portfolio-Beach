import type { InvestmentDetail } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import { humanizeState } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';

type RecordedVersion = InvestmentDetail['valuations'][number];
const COLUMNS: readonly FileColumn<RecordedVersion>[] = [
  ['Period', 'day', (v) => v.periodEnd],
  ['Version', 'count', (v) => v.version],
  ['State', 'text', (v) => humanizeState(v.state)],
  ['Method', 'text', (v) => labelOf(v.method)],
  ['Fair value', 'money', (v) => v.fairValue],
];

/** Every version of the position's valuation as its record carries them, for the pages that show some. */
export const recordedVersionsFile = (versions: readonly RecordedVersion[]): TableFile =>
  tableFile('deal.valuations', COLUMNS, versions);
