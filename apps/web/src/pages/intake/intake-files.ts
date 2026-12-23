import type { IntakeChange, IntakeFinding, IntakeRow } from '@pb/contracts';
import { plainWords } from '../../components/plain-words.js';
import { humanizeState } from '../../lib/states.js';
import type { FileColumn } from '../../lib/table-file.js';
import {
  candidatesText,
  DIFF_WORDS,
  FIELD_LABELS,
  findingDetail,
  linkNote,
  rowSubject,
} from './intake.js';

/*
 * The staged rows of a file as columns (decision 0041, D31). What a cell of the page folds away or
 * stacks under its first line (the messages of the findings, the candidates of a link, who decided)
 * has a column of its own.
 */

type Staged = Pick<
  IntakeRow,
  'rowNo' | 'investmentNumber' | 'companyName' | 'link' | 'findings' | 'status'
>;

/** Which row it is and what it is about. */
export const SUBJECT: readonly FileColumn<Staged>[] = [
  ['Row', 'count', (r) => r.rowNo],
  ['Company', 'text', (r) => rowSubject(r).companyName],
  ['Inv #', 'text', (r) => rowSubject(r).investmentNumber],
  ['Link', 'text', (r) => linkNote(r.link)],
  ['Candidates', 'text', (r) => candidatesText(r.link.candidates)],
];

const findingWords = (f: IntakeFinding): string => {
  const detail = findingDetail(f);
  return `${f.ruleId}: ${plainWords(f.message)}${detail === null ? '' : ` (${detail})`}`;
};
export const OUTCOME: readonly FileColumn<Staged>[] = [
  ['Findings', 'text', (r) => r.findings.map(findingWords).join('; ')],
  ['Status', 'text', (r) => humanizeState(r.status)],
];

/** Every figure some row changes, with what is on record beside what the file holds. */
export function stagedRowColumns(rows: readonly IntakeRow[]): FileColumn<IntakeRow>[] {
  const changed = new Set(rows.flatMap((r) => r.diff.changes.map((c) => c.field)));
  const of = (row: IntakeRow, field: string): IntakeChange | undefined =>
    row.diff.changes.find((c) => c.field === field);
  return [
    ...SUBJECT,
    ['Period end', 'day', (r) => r.periodEnd],
    ['Change', 'text', (r) => DIFF_WORDS[r.diff.kind]],
    ...Object.entries(FIELD_LABELS)
      .filter(([field]) => (changed as ReadonlySet<string>).has(field))
      .flatMap(([field, label]): FileColumn<IntakeRow>[] => [
        [`${label} on record`, 'money', (r) => of(r, field)?.before],
        [`${label} in the file`, 'money', (r) => of(r, field)?.after],
      ]),
    ...OUTCOME,
    ['Decision', 'text', (r) => r.decision],
    ['Decided by', 'text', (r) => r.decidedBy],
    ['Promoted at', 'moment', (r) => r.promotedAt],
  ];
}
