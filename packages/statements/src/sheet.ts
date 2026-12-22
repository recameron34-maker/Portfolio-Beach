import { datedLabels } from './dated.js';
import type { DatedLabel } from './dated.js';
import { factsOf } from './facts.js';
import type { Fact } from './facts.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import type { LabelReader, Manner, ReadLine } from './lines.js';
import type { Paper } from './paper.js';
import { periodOf } from './period.js';
import type { PaperPeriod } from './period.js';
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
}

export function sheetOf(paper: Paper, vocabulary: Vocabulary): Sheet {
  const manner = mannerOf(paper);
  const label = labelReader(vocabulary, manner.order);
  const lines = readLines(paper, manner, label);
  const tables = tablesOf(lines, label);
  const period = periodOf(paper, lines, tables, manner);
  const facts = factsOf({ paper, lines, tables, manner, clock: period });
  return { paper, manner, label, lines, tables, dated: datedLabels(lines, manner), period, facts };
}
