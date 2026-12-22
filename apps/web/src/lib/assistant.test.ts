import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyticsSummary,
  capitalNoticePage,
  wallList,
  watchlist,
  weeklyReport,
} from '@pb/contracts';
import type { CapitalNoticeRow } from '@pb/contracts';
import {
  analyticsFixture,
  capitalNoticesFixture,
  wallListFixture,
  watchlistFixture,
  weeklyReportFixture,
} from '../pages/assistants/test-support.js';
import { answerQuestion, matchQuestion, QUESTIONS, tokenize } from './assistant.js';
import type { AssistantInputs, QuestionId } from './assistant.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../app/env.js', () => env);

const EM_DASH = String.fromCharCode(0x2014);

const inputs = (): AssistantInputs => ({
  analytics: analyticsFixture(),
  watchlist: watchlistFixture(),
  capitalNotices: capitalNoticesFixture(),
  weeklyReport: weeklyReportFixture(),
  walls: wallListFixture(),
});

const empty: AssistantInputs = {
  analytics: null,
  watchlist: null,
  capitalNotices: null,
  weeklyReport: null,
  walls: null,
};

describe('mock assistant fixtures follow the contracts', () => {
  it('parses every fixture with its zod schema', () => {
    expect(() => analyticsSummary.parse(analyticsFixture())).not.toThrow();
    expect(() => watchlist.parse(watchlistFixture())).not.toThrow();
    expect(() => capitalNoticePage.parse(capitalNoticesFixture())).not.toThrow();
    expect(() => weeklyReport.parse(weeklyReportFixture())).not.toThrow();
    expect(() => wallList.parse(wallListFixture())).not.toThrow();
  });
});

describe('matching a typed question onto a fixed one', () => {
  it('tokenizes to stems without stop words', () => {
    expect(tokenize('Which positions need attention?')).toEqual(['position', 'need', 'attention']);
    expect(tokenize('What is the portfolio NAV?')).toEqual(['nav']);
    expect(tokenize('class walls')).toEqual(['class', 'wall']);
  });

  it('maps common phrasings to the expected question', () => {
    const cases: [string, QuestionId][] = [
      ['which deals are stale', 'stale'],
      ['What is the NAV?', 'nav'],
      ['who can see project dune', 'walls'],
      ['what are our biggest holdings', 'largest'],
      ['how much capital is due next week', 'capital'],
      ['exposure to healthcare', 'sector'],
      ['realized multiples', 'realized'],
      ['which positions need attention', 'attention'],
      ['any covenant breaches?', 'attention'],
    ];
    for (const [text, id] of cases) expect(matchQuestion(text)?.question.id, text).toBe(id);
  });

  it('returns null when nothing overlaps and keeps the earlier question on a tie', () => {
    expect(matchQuestion('zzz qqq')).toBeNull();
    expect(matchQuestion('')).toBeNull();
    // "position" alone is shared by three questions; the first in the list wins.
    expect(matchQuestion('positions')?.question.id).toBe('attention');
  });

  it('matches each fixed question text to itself', () => {
    for (const q of QUESTIONS) expect(matchQuestion(q.text)?.question.id).toBe(q.id);
  });
});

describe('answers assembled from the recorded figures', () => {
  it('lists flagged positions, bad flags first, with the counts', () => {
    const a = answerQuestion('attention', inputs());
    expect(a.complete).toBe(true);
    expect(a.paragraphs[0]).toBe(
      'As of Jun 30, 2025, 1 position carries a bad flag, 0 a watch flag and 2 have none.',
    );
    expect(a.paragraphs[1]).toContain(
      'PB-0012 Dune Logistics (Beach Co-Invest Fund I): Locked fair value',
    );
    expect(a.sources.map((s) => s.to)).toEqual(['/portfolio/watchlist', '/portfolio']);
  });

  it('states NAV, the quarter move and the largest movers', () => {
    const a = answerQuestion('nav', inputs());
    expect(a.paragraphs[0]).toContain(
      'Portfolio NAV is $40.0M across 3 active positions as of Jun 30, 2025',
    );
    expect(a.paragraphs[1]).toBe(
      'NAV was $38.0M at Mar 31, 2025 and $40.0M at Jun 30, 2025, a change of 5.3%.',
    );
    expect(a.paragraphs[2]).toBe(
      'The largest Locked fair value moves against the prior quarter are Harbor Analytics (12.0%) and Dune Logistics (-8.0%).',
    );
  });

  it('says the move is not calculable with fewer than two NAV points', () => {
    const a = answerQuestion('nav', {
      ...inputs(),
      analytics: analyticsFixture({ navSeries: [{ periodEnd: '2025-06-30', value: '1' }] }),
    });
    expect(a.paragraphs[1]).toContain('not calculable');
  });

  it('says the move is not calculable when a quarter end has a held position with no mark', () => {
    const a = answerQuestion('nav', {
      ...inputs(),
      analytics: analyticsFixture({
        navSeries: [
          { periodEnd: '2025-03-31', value: null },
          { periodEnd: '2025-06-30', value: '40000000' },
        ],
      }),
    });
    expect(a.paragraphs[1]).toBe(
      'The quarter-over-quarter NAV move is not calculable: a position held at Mar 31, 2025 has no Locked valuation for it yet.',
    );
  });

  it('names the largest moves by size, a markdown as much as a gain', () => {
    const report = weeklyReportFixture();
    const mover = (n: number, name: string, changePct: string) => ({
      ...report.movers[0]!,
      investmentNumber: `PB-00${n}`,
      companyName: name,
      changePct,
    });
    // The API lists movers gainers first, as the weekly report prints them.
    const movers = [
      mover(41, 'Gain Small', '0.03'),
      mover(42, 'Gain Mid', '0.05'),
      mover(43, 'Loss Mid', '-0.06'),
      mover(44, 'Loss Big', '-0.117'),
      mover(45, 'Loss Bigger', '-0.15'),
    ];
    const a = answerQuestion('nav', { ...inputs(), weeklyReport: { ...report, movers } });
    expect(a.paragraphs[2]).toBe(
      'The largest Locked fair value moves against the prior quarter are Loss Bigger (-15.0%), Loss Big (-11.7%) and Loss Mid (-6.0%).',
    );
  });

  it('answers capital activity from the notices, and from the weekly report when the notices are unavailable', () => {
    const fromNotices = answerQuestion('capital', inputs());
    expect(fromNotices.paragraphs[0]).toContain(
      '1 capital notice needs attention as of Jun 30, 2025',
    );
    expect(fromNotices.paragraphs[0]).toContain(': not yet reconciled (from the capital notices).');
    expect(fromNotices.paragraphs[1]).toBe(
      'Capital call of $2.5M for Harbor Analytics, due Jul 5, 2025.',
    );
    const fallback = answerQuestion('capital', { ...inputs(), capitalNotices: null });
    expect(fallback.complete).toBe(true);
    expect(fallback.paragraphs[0]).toContain(
      ": not yet reconciled, or due within the alert window (from the weekly report's capital activity section).",
    );
    const none = answerQuestion('capital', {
      ...inputs(),
      capitalNotices: null,
      weeklyReport: null,
    });
    expect(none.complete).toBe(false);
    expect(none.paragraphs[0]).toContain('not available');
  });

  describe('on what is overdue', () => {
    afterEach(() => {
      env.privateMode = false;
    });
    const [soon, past] = capitalNoticesFixture().items as [CapitalNoticeRow, CapitalNoticeRow];
    const overdue = { ...past, state: 'Reviewed', amount: '1000000.00' } as const;
    const answer = (attention: CapitalNoticeRow[], toConfirm: string[] = []): string[] =>
      answerQuestion('capital', {
        ...inputs(),
        capitalNotices: capitalNoticesFixture({ attention, toConfirm }),
      }).paragraphs;

    it('marks overdue notices and never adds money paid to money received', () => {
      const said = answer([soon, overdue]);
      expect(said[1]).toContain('(overdue by 20 days, no payment on record).');
      expect(said.join(' ')).not.toContain('total');
    });

    it('says that a payment on record waits to be confirmed', () => {
      const said = answer([soon, overdue], [soon.id, overdue.id]);
      expect(said[1]).toContain('(overdue by 20 days, payment to confirm).');
      expect(said[2]).toBe(
        'Capital call of $2.5M for Harbor Analytics, due Jul 5, 2025 (payment to confirm).',
      );
    });

    it('never calls a settled notice overdue, wherever it is listed', () => {
      const fallback = answerQuestion('capital', {
        ...inputs(),
        capitalNotices: null,
        weeklyReport: weeklyReportFixture({ capitalActivity: [past, overdue] }),
      });
      expect(fallback.paragraphs.slice(1).filter((line) => line.includes('overdue'))).toEqual([
        // The report does not say what is on record of a payment, so neither does the answer.
        expect.stringMatching(/\(overdue by 20 days\)\.$/),
      ]);
    });

    it('asks for payments, not for reconciling, in the private portal', () => {
      env.privateMode = true;
      expect(answer([soon])[0]).toBe(
        '1 capital notice needs attention as of Jun 30, 2025: not yet shown as paid (from the capital notices).',
      );
    });
  });

  it('lists stale valuations with their footnotes', () => {
    const a = answerQuestion('stale', inputs());
    expect(a.paragraphs[0]).toBe(
      '1 active position has no Locked valuation for Jun 30, 2025 as of Jun 30, 2025.',
    );
    expect(a.paragraphs[1]).toContain(
      'PB-0015 Tidewater Foods: Carried at the latest Locked valuation',
    );
    const clean = answerQuestion('stale', {
      ...inputs(),
      weeklyReport: weeklyReportFixture({ staleValuations: [] }),
    });
    expect(clean.paragraphs[0]).toContain('Every active position has a Locked valuation');
  });

  it('ranks sectors by NAV share', () => {
    const a = answerQuestion('sector', inputs());
    expect(a.paragraphs[0]).toBe(
      'By NAV as of Jun 30, 2025, the largest sectors are Healthcare at 75.0% ($30.0M, 2 positions) and Software at 25.0% ($10.0M, 1 position).',
    );
  });

  it('reports realized positions with pooled multiples and NM where the IRR is flagged', () => {
    const a = answerQuestion('realized', inputs());
    expect(a.paragraphs[0]).toContain('1 position is realized as of Jun 30, 2025.');
    expect(a.paragraphs[0]).toContain(
      'the gross MOIC is 1.85x, DPI is 1.85x and the gross IRR is 21.0%',
    );
    const flagged = answerQuestion('realized', {
      ...inputs(),
      analytics: analyticsFixture({
        realized: { ...analyticsFixture().realized, irrFlag: 'multiple_irr' },
      }),
    });
    expect(flagged.paragraphs[0]).toContain('the gross IRR is NM');
  });

  it('numbers the largest positions and sums their shares', () => {
    const a = answerQuestion('largest', inputs());
    expect(a.paragraphs[1]).toBe(
      '1. Harbor Analytics (Beach Co-Invest Fund I): $11.2M, 28.0% of NAV, gross MOIC 1.60x.',
    );
    expect(a.paragraphs[3]).toBe('Together they hold 46.4% of NAV.');
  });

  it('names wall members and never a record label the caller cannot see', () => {
    const a = answerQuestion('walls', inputs());
    expect(a.paragraphs[0]).toBe(
      'Project Dune: 2 members visible to you (Deal Three and Head One), covering 2 records: Dune Logistics and a record you cannot see.',
    );
    const none = answerQuestion('walls', { ...inputs(), walls: wallListFixture({ walls: [] }) });
    expect(none.paragraphs[0]).toBe('No wall is visible to you.');
  });

  it('says what is missing when a source did not load, for every question', () => {
    for (const q of QUESTIONS) {
      const a = answerQuestion(q.id, empty);
      expect(a.complete, q.id).toBe(false);
      expect(a.paragraphs[0], q.id).toContain('is not available right now');
      expect(a.sources.length, q.id).toBeGreaterThan(0);
    }
  });

  it('never writes an em dash and never invents a number for a missing input', () => {
    const texts: string[] = [];
    for (const q of QUESTIONS) {
      texts.push(...answerQuestion(q.id, inputs()).paragraphs);
      texts.push(...answerQuestion(q.id, empty).paragraphs);
    }
    for (const t of texts) expect(t.includes(EM_DASH), t).toBe(false);
    const noNav = answerQuestion('nav', {
      ...inputs(),
      analytics: analyticsFixture({
        active: { ...analyticsFixture().active, nav: null, grossMoic: null },
      }),
    });
    expect(noNav.paragraphs[0]).toContain('Portfolio NAV is - across');
    expect(noNav.paragraphs[0]).toContain('gross MOIC is -');
  });
});
