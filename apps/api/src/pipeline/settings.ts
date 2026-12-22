import type { SplitPolicy } from '@pb/contracts';
import { splitBasis } from '@pb/contracts';
import {
  configDecimal,
  configError,
  configInteger,
  configStringList,
} from '../common/definitions.js';

/*
 * What the pipeline reads of config/definitions.json > pipeline (decision 0041, D33), each checked
 * where it is read so that a bad one names its key (rule 9).
 */

export interface PipelineDefinitions {
  pipeline?: unknown;
}

const group = (definitions: PipelineDefinitions, name: string): Record<string, unknown> => {
  const pipeline = definitions.pipeline;
  const found =
    typeof pipeline === 'object' && pipeline !== null
      ? (pipeline as Record<string, unknown>)[name]
      : undefined;
  return typeof found === 'object' && found !== null ? (found as Record<string, unknown>) : {};
};

const flagOf = (definitions: PipelineDefinitions, name: string): boolean => {
  const value = group(definitions, name).requiredForIc;
  if (typeof value !== 'boolean') throw configError(`pipeline.${name}.requiredForIc`);
  return value;
};

/** How many days before its day a date of a deal is said to be due soon. */
export const dueSoonDaysOf = (definitions: PipelineDefinitions): number =>
  configInteger(group(definitions, 'reminders').dueSoonDays, 'pipeline.reminders.dueSoonDays');

/** Whether the way to the committee needs somebody to have looked for a conflict. */
export const conflictCheckRequired = (definitions: PipelineDefinitions): boolean =>
  flagOf(definitions, 'conflictCheck');

/** Whether the task of a background check holds the way to the committee. */
export const backgroundCheckRequired = (definitions: PipelineDefinitions): boolean =>
  flagOf(definitions, 'backgroundChecks');

/** The share of its members a committee's quorum is more than, when nobody sets another. */
export function quorumAboveOf(definitions: PipelineDefinitions): string {
  const key = 'pipeline.committee.quorumAbove';
  const share = configDecimal(group(definitions, 'committee').quorumAbove, key);
  if (share.isNegative() || share.gte(1)) throw configError(key);
  return share.toFixed();
}

/** How a deal is shared between our vehicles. */
export function splitPolicyOf(definitions: PipelineDefinitions): SplitPolicy {
  const split = group(definitions, 'split');
  const order = configStringList(split.order, 'pipeline.split.order').map((basis) => {
    const known = splitBasis.safeParse(basis);
    if (!known.success) throw configError('pipeline.split.order');
    return known.data;
  });
  const roundTo = configDecimal(split.roundTo, 'pipeline.split.roundTo');
  if (roundTo.lte(0) || roundTo.decimalPlaces() > 2) throw configError('pipeline.split.roundTo');
  return { order, roundTo: roundTo.toFixed(2) };
}

/** How many months before its day a fund is said to come back soon. */
export const comingBackMonthsOf = (definitions: PipelineDefinitions): number =>
  configInteger(group(definitions, 'comingBack').soonMonths, 'pipeline.comingBack.soonMonths');

/** Reads every one of them once, so that the API refuses to start with a bad one (rule 9). */
export function checkPipelineSettings(definitions: PipelineDefinitions): void {
  dueSoonDaysOf(definitions);
  conflictCheckRequired(definitions);
  backgroundCheckRequired(definitions);
  quorumAboveOf(definitions);
  splitPolicyOf(definitions);
  comingBackMonthsOf(definitions);
}
