import type { CapitalNoticePage, CapitalNoticeRow } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import { checkNote, noticeState, paymentNote } from '../../lib/notices.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { noticeSubject } from './notices.js';

/**
 * The notices that ask for something soon as a file (decision 0041, D31). Their own page leads with
 * the day, and Home with the notice.
 */
export function attentionFile(
  rows: readonly CapitalNoticeRow[],
  page: CapitalNoticePage,
  leads: 'day' | 'notice' = 'day',
): TableFile {
  const day: readonly FileColumn<CapitalNoticeRow>[] = [
    ['Due', 'day', (n) => n.dueDate],
    ['Payment', 'text', (n) => paymentNote(n, page)],
  ];
  const notice: readonly FileColumn<CapitalNoticeRow>[] = [
    ['Type', 'text', (n) => labelOf(n.noticeType)],
    ['Company or fund', 'text', noticeSubject],
  ];
  return tableFile(
    'notices.attention',
    [
      ...(leads === 'day' ? [...day, ...notice] : [...notice, ...day]),
      ['Currency', 'text', (n) => n.currency],
      ['Amount', 'money', (n) => n.amount],
      ['State', 'text', (n) => noticeState(n.state).word],
      ['Stands out', 'text', (n) => checkNote(n.id, page)],
    ],
    rows,
    { asOf: page.asOf },
  );
}
