import { datedLabels } from './dated.js';
import type { DatedLabel } from './dated.js';
import { factsOf, isOfNow } from './facts.js';
import type { Fact, Unnamed } from './facts.js';
import { titlesOf } from './kind.js';
import type { Called } from './labels.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import type { LabelReader, Manner, ReadLine } from './lines.js';
import { lastMonthOf } from './own-year.js';
import type { Paper } from './paper.js';
import { withoutParts } from './parts.js';
import { periodOf } from './period.js';
import type { PaperPeriod } from './period.js';
import { withoutStrays } from './strays.js';
import { tablesOf } from './tables.js';
import type { Table } from './tables.js';
import type { Vocabulary } from './vocabulary.js';

/** A paper read against the names of one kind: its lines, its tables, its dates and every figure in them. */
export interface Sheet {
  paper: Paper;
  manner: Manner;
  label: LabelReader;
  lines: ReadLine[];
  tables: Table[];
  dated: DatedLabel[];
  period: PaperPeriod;
  facts: Fact[];
  /** What stands beside its own total and is left out: "Class A" and "Class B". */
  parts: string[];
}

export interface SheetOptions {
  /** What a row is that its own words do not name. */
  unnamed?: Unnamed;
  /** The paper is of one day and no period, as a notice is, so no figure on it is an old one. */
  timeless?: boolean;
  /** What its manager calls lines the lists have under other names. */
  called?: Called;
}

/** The line each page is titled on. "Partner's capital account balance" is a line of a table. */
function headsOf(paper: Paper, label: LabelReader): Set<number> {
  const heads = new Map<number, number>();
  for (const { page, at, text } of titlesOf(paper))
    if (!heads.has(page) && label(text).name === null) heads.set(page, at);
  return new Set(heads.values());
}

export function sheetOf(paper: Paper, vocabulary: Vocabulary, options: SheetOptions = {}): Sheet {
  const manner = mannerOf(paper, options.called);
  const label = labelReader(vocabulary, manner.order, manner.called);
  const lines = readLines(paper, manner, label);
  const found = tablesOf(lines, label, headsOf(paper, label));
  const period = periodOf(paper, lines, found, manner);
  const { unnamed, timeless } = options;
  const clock =
    timeless === true
      ? { start: null, end: null }
      : { ...period, lastMonth: lastMonthOf(lines, found, period.end) };
  const tables =
    timeless === true ? found : withoutStrays(found, (heading) => isOfNow(heading, clock));
  const all = factsOf({ paper, lines, tables, manner, clock, unnamed });
  const { facts, parts } = withoutParts(
    timeless === true ? all.map((fact) => ({ ...fact, prior: null })) : all,
  );
  const dated = datedLabels(lines, manner);
  return { paper, manner, label, lines, tables, dated, period, facts, parts };
}
