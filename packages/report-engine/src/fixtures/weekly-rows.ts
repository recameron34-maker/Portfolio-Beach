import { dateWords } from '@pb/calc';
import type { FixtureContentV2 } from './weekly-content.js';

/*
 * The rows a content of version 2 makes in the new sheets of a weekly file (decision 0031, As
 * built: S38), worked out from the content alone, so a test ties a file out to its content.
 */

/** A figure as a file shows it: the workbook keeps the content's decimal string, the PDF rounds it. */
export type Shown = (value: string, kind: 'money' | 'multiple' | 'rate' | 'integer') => string;

/**
 * The pipeline section and the schedule, sheet by sheet and row by row: a stage's counts on its
 * first row alone and a row for each currency of its targets, a missing figure the placeholder,
 * a flagged IRR the content's word, and an empty string where a cell holds nothing.
 */
export function sectionRows(
  content: FixtureContentV2,
  missing: string,
  shown: Shown,
): Record<string, string[][]> {
  const { pipeline, schedule } = content.report;
  const figure = (value: string | null, kind: Parameters<Shown>[1]): string =>
    value === null ? missing : shown(value, kind);
  const count = (n: number): string => shown(String(n), 'integer');
  return {
    Pipeline: pipeline.stages.flatMap((s) =>
      s.totals.length === 0
        ? [[s.stage, count(s.count), count(s.unrecorded), '', missing]]
        : s.totals.map((t, i) => [
            s.stage,
            i === 0 ? count(s.count) : '',
            i === 0 ? count(s.unrecorded) : '',
            t.currency,
            shown(t.total, 'money'),
          ]),
    ),
    'Live deals': pipeline.opportunities.map((d) => [
      d.name,
      d.companyName,
      d.sponsorName,
      d.dealTypeLabel,
      d.stage,
      figure(d.targetCommitment, 'money'),
      d.currency,
      count(d.daysInStage),
      count(d.agingDays),
      d.aging ? 'Yes' : 'No',
    ]),
    'Closed or passed': pipeline.moves.map((m) => [
      m.name,
      m.companyName,
      m.sponsorName,
      m.fromStage ?? '',
      m.toStage,
      dateWords(m.movedOn),
      m.toStage === 'Passed' ? (m.passReason ?? missing) : '',
    ]),
    'Schedule of investments': schedule.flatMap((v) =>
      v.lines.map((l) => [
        v.vehicleName,
        l.investmentNumber,
        l.companyName,
        figure(l.invested, 'money'),
        figure(l.distributions, 'money'),
        figure(l.nav, 'money'),
        figure(l.grossMoic, 'multiple'),
        // A flagged IRR is not a figure to print (docs/06): the word of the content stands for it.
        l.irrFlag === 'short_period' || l.irrFlag === 'multiple_irr'
          ? content.words.irrNotMeaningful
          : figure(l.grossIrr, 'rate'),
      ]),
    ),
  };
}
