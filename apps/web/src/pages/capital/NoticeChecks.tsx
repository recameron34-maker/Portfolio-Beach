import type { ReactNode } from 'react';
import type { CapitalNoticeCheck, CapitalNoticeDetail } from '@pb/contracts';
import { Badge, SectionHeader } from '../../components/ui.js';
import type { Tone } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate } from '../../lib/format.js';

/*
 * What our record says of a notice before it is paid (docs/18 section 3, decision 0041 D41), and
 * who reviewed it. Each line is a word and its sentence, which the API writes: the page adds none
 * of its own.
 */

const ANSWERS: Readonly<Record<CapitalNoticeCheck['answer'], { word: string; tone: Tone }>> = {
  stands_out: { word: 'Stands out', tone: 'watch' },
  not_known: { word: 'Not known', tone: 'neutral' },
  fits: { word: 'Fits', tone: 'good' },
};

export function NoticeChecks({
  notice: { checks, review },
}: {
  notice: Pick<CapitalNoticeDetail, 'checks' | 'review'>;
}): ReactNode {
  if (checks.length === 0 && review === null) return null;
  return (
    <section
      className="pb-cap-holds"
      aria-label="Checked before it is paid"
      data-testid="notice-checks"
    >
      {checks.length === 0 ? null : (
        <>
          <SectionHeader>Checked before it is paid</SectionHeader>
          <ul className="pb-cap-alert-list" aria-label="What our record says of it">
            {checks.map(({ rule, answer, says }) => (
              <li key={rule}>
                <Badge tone={ANSWERS[answer].tone}>{ANSWERS[answer].word}</Badge>
                <span>{says}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {review === null ? null : (
        <p className="pb-meta" data-testid="notice-review">
          Reviewed by {review.by.name} on {formatDate(dayOf(review.at))}
          {review.reason === null ? '.' : `: ${review.reason}`}
        </p>
      )}
    </section>
  );
}
