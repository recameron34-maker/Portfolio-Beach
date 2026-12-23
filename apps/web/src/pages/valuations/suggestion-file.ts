import type { SuggestionInput, ValuationSuggestionRow } from '@pb/contracts';
import { as } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import {
  flagBadges,
  inputLabel,
  inputSourceText,
  REASON_SENTENCE,
  SHARE_KEY,
  SOURCE_LABEL,
  suggestionStateWord,
  supersededText,
} from './suggestions.js';

/* The suggested marks as columns (decision 0041, D31), what a cell stacks in columns of its own. */

/** One suggestion: its quarter, its figure and what it is set against. */
export const SUGGESTED_MARK: readonly FileColumn<ValuationSuggestionRow>[] = [
  ['Quarter', 'day', (row) => row.periodEnd],
  ['Suggested mark', 'money', (row) => row.suggestedValue],
  ['Not calculable because', 'text', (row) => row.reasonCode && REASON_SENTENCE[row.reasonCode]],
  ['Current mark', 'money', (row) => row.currentMark?.value],
  ['Current mark dated', 'day', (row) => row.currentMark?.periodEnd],
  ['Change', 'money', (row) => row.comparison.change],
  ['Change in percent', 'percent', (row) => row.comparison.changePct],
  ['Net of flows', 'money', (row) => row.comparison.netOfFlows],
  ['Net of flows in percent', 'percent', (row) => row.comparison.netOfFlowsPct],
  ['Source', 'text', (row) => SOURCE_LABEL[row.basis]],
  [
    'Flags',
    'text',
    (row) =>
      flagBadges(row.flags)
        .map((b) => b.label)
        .join(', '),
  ],
];

/** The queue: which position it is for, and what became of it. */
export const SUGGESTIONS: readonly FileColumn<ValuationSuggestionRow>[] = [
  ['Inv #', 'text', (row) => row.investmentNumber],
  ['Company', 'text', (row) => row.companyName],
  ['Vehicle', 'text', (row) => row.vehicleName],
  ...SUGGESTED_MARK,
  ['State', 'text', (row) => suggestionStateWord(row.state)],
  ['Closed because', 'text', (row) => (row.state === 'Superseded' ? supersededText(row) : null)],
  ['Decided by', 'text', (row) => row.decidedBy?.name],
  ['Decided at', 'moment', (row) => row.decidedAt],
  ['Dismissed because', 'text', (row) => row.decisionReason],
];

export const INPUTS: readonly FileColumn<SuggestionInput>[] = [
  ['Input', 'text', (input) => inputLabel(input.key)],
  ['Value', 'money', (i) => as(i.key === SHARE_KEY ? 'percent' : 'money', i.value)],
  ['For', 'day', (input) => input.periodEnd],
  ['Source', 'text', inputSourceText],
];
