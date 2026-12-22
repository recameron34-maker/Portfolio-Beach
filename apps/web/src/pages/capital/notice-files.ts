import type { CapitalNoticePage, CapitalNoticeRow } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import { noticeState, paymentNote } from '../../lib/notices.js';
import { tableFile } from '../../lib/table-file.js';
import type { TableFile } from '../../lib/table-file.js';
import { noticeSubject } from './notices.js';

/** The notices that ask for something soon as a file (decision 0041, D31), for their page and Home. */
export const attentionFile = (
  rows: readonly CapitalNoticeRow[],
  page: CapitalNoticePage,
): TableFile =>
  tableFile(
    'notices.attention',
    [
      ['Due', 'day', (n) => n.dueDate],
      ['Payment', 'text', (n) => paymentNote(n, page)],
      ['Type', 'text', (n) => labelOf(n.noticeType)],
      ['Company or fund', 'text', noticeSubject],
      ['Currency', 'text', (n) => n.currency],
      ['Amount', 'money', (n) => n.amount],
      ['State', 'text', (n) => noticeState(n.state).word],
    ],
    rows,
    { asOf: page.asOf },
  );
