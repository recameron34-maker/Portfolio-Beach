import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyticsSummary,
  capitalNoticePage,
  wallList,
  watchlist,
  weeklyReport,
} from '@pb/contracts';
import type { CapitalNoticeRow, InvestmentSummary } from '@pb/contracts';
import {
  analyticsFixture,
  capitalNoticesFixture,
  wallListFixture,
  watchlistFixture,
  weeklyReportFixture,
} from '../pages/assistants/test-support.js';
import {
  COVERAGE_LINE,
  coverageFixture,
  openPooledFixture,
  openPositions,
} from '../test/fixtures.js';
import { NO_RATE } from '../test/fixtures-currency.js';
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
      ['whose quarterly figures are late', 'attention'],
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

  it('says how many positions were checked when none is flagged, and never that none is a clean book', () => {
    const none = (clear: number, unknown = 0) =>
      answerQuestion('attention', {
        ...inputs(),
        watchlist: watchlistFixture({
          items: [],
          counts: { watch: 0, bad: 0, clear, unknown },
        }),
      });
    expect(none(5).complete).toBe(true);
    expect(none(5).paragraphs).toEqual([
      'Nothing needs attention. All 5 positions you can see that were held on Jun 30, 2025 were checked and none is flagged. A limit is tested where the figures for it are on record.',
    ]);
    expect(none(0).paragraphs).toEqual(['No position you can see was held on Jun 30, 2025.']);
    expect(none(4, 1).paragraphs).toEqual([
      'No position is flagged. All 5 positions you can see that were held on Jun 30, 2025 were checked and none is flagged. One of them has no quarterly figures since entry, so what its company reports could not be checked. A limit is tested where the figures for it are on record.',
    ]);
  });

  it('says which part of the positions without a flag could not be looked at', () => {
    const a = answerQuestion('attention', {
      ...inputs(),
      watchlist: watchlistFixture({ counts: { watch: 0, bad: 1, clear: 2, unknown: 3 } }),
    });
    expect(a.paragraphs[0]).toBe(
      'As of Jun 30, 2025, 1 position carries a bad flag, 0 a watch flag and 5 have none. 3 of them have no quarterly figures since entry, so what their companies report could not be checked.',
    );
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

  it('counts what is still owed on sales in the portfolio NAV, and says which part it is', () => {
    const summary = analyticsFixture();
    const owed = {
      ...inputs(),
      analytics: {
        ...summary,
        totals: { ...summary.totals, nav: '41400000' },
        realized: { ...summary.realized, nav: '1400000' },
      },
    };
    expect(answerQuestion('nav', owed).paragraphs[0]).toContain(
      'Portfolio NAV is $41.4M as of Jun 30, 2025: $40.0M across 3 active positions, and $1.4M still owed on sales. Over the active positions, invested capital is ',
    );
    expect(answerQuestion('realized', owed).paragraphs[0]).toContain(
      ', with $1.4M still owed on sales, the gross MOIC is ',
    );
  });

  it('says why a figure of the whole book is open, and what the rest of it comes to', () => {
    const open = openPooledFixture();
    const nav = answerQuestion('nav', {
      ...inputs(),
      analytics: analyticsFixture({ active: open }),
    });
    expect(nav.paragraphs[0]).toContain('invested capital is -');
    expect(nav.paragraphs[1]).toBe(COVERAGE_LINE);
    const realized = answerQuestion('realized', {
      ...inputs(),
      analytics: analyticsFixture({ realized: open }),
    });
    expect(realized.paragraphs[1]).toBe(COVERAGE_LINE);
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
      'The quarter-over-quarter NAV move is not calculable: a position held at Mar 31, 2025, or one with no investment date on record, has no Locked valuation for it.',
    );
  });

  it('says the move waits for an exchange rate where that is why, and of which currency and day', () => {
    const a = answerQuestion('nav', {
      ...inputs(),
      analytics: analyticsFixture({
        navSeries: [
          { periodEnd: '2025-03-31', value: null, ratesMissing: NO_RATE },
          { periodEnd: '2025-06-30', value: '40000000' },
        ],
      }),
    });
    expect(a.paragraphs[1]).toBe(
      'The quarter-over-quarter NAV move is not calculable: no exchange rate for EUR on Jun 30, 2022.',
    );
  });

  it('says once that its figures are in US dollars where a position is kept in another currency', () => {
    const summary = analyticsFixture();
    const mixed = analyticsFixture({
      exposures: {
        ...summary.exposures,
        currency: summary.exposures.sector.map((b, at) => ({
          ...b,
          key: at === 0 ? 'USD' : 'EUR',
          label: at === 0 ? 'USD' : 'EUR',
        })),
      },
    });
    const said =
      'These figures are in US dollars: an amount in another currency counts at the exchange rate on record for its own day.';
    for (const question of ['nav', 'sector', 'realized', 'largest'] as const) {
      const told = (analytics: typeof summary): number =>
        answerQuestion(question, { ...inputs(), analytics }).paragraphs.filter((p) => p === said)
          .length;
      expect([question, told(mixed), told(summary)]).toEqual([question, 1, 0]);
    }
  });

  it('writes a notice in the currency it is in', () => {
    const notices = capitalNoticesFixture();
    const [first, ...others] = notices.attention;
    if (first === undefined) throw new Error('the fixture has a notice');
    const a = answerQuestion('capital', {
      ...inputs(),
      capitalNotices: { ...notices, attention: [{ ...first, currency: 'EUR' }, ...others] },
    });
    expect(a.paragraphs[1]).toBe('Capital call of EUR 2.5M for Harbor Analytics, due Jul 5, 2025.');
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

    it('says that a payment of another amount is on record, and never that none is', () => {
      const { paragraphs } = answerQuestion('capital', {
        ...inputs(),
        capitalNotices: capitalNoticesFixture({
          attention: [overdue],
          otherAmounts: [overdue.id],
        }),
      });
      expect(paragraphs[1]).toContain('(overdue by 20 days, another amount on record).');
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
    expect(clean.paragraphs).toHaveLength(1);
    const { summary } = weeklyReportFixture();
    const nothing = answerQuestion('stale', {
      ...inputs(),
      weeklyReport: weeklyReportFixture({
        summary: { ...summary, activeInvestments: 0 },
        staleValuations: [],
      }),
    });
    expect(nothing.paragraphs).toEqual(['No active position is on record as of Jun 30, 2025.']);
  });

  it("says from when the report's own quarter is due, so a value nobody can have yet is not taken for late", () => {
    // The weekly report asks for a value of its own quarter from the day it ends; the watchlist
    // asks for it from the day it is due.
    const { due } = watchlistFixture();
    const a = answerQuestion('stale', inputs());
    expect(a.paragraphs.at(-1)).toBe(
      'Values for Jun 30, 2025 are due from Sep 13, 2025; until then the watchlist does not count them as late.',
    );
    expect(a.sources.map((s) => s.to)).toEqual([
      '/reporting',
      '/valuations',
      '/portfolio/watchlist',
    ]);
    const once = (watchlist: AssistantInputs['watchlist']) =>
      answerQuestion('stale', { ...inputs(), watchlist });
    // Due already, or not known: the answer is the report's list as it is.
    const reached = { quarterEnd: '2025-06-30', since: '2025-09-13', days: 75 };
    for (const watchlist of [
      watchlistFixture({ asOf: '2025-09-13', due: { ...due, valuation: reached } }),
      null,
    ]) {
      const b = once(watchlist);
      expect(b.paragraphs.join(' ')).not.toContain('are due from');
      expect(b.sources.map((s) => s.to)).toEqual(['/reporting', '/valuations']);
    }
  });

  it('ranks sectors by NAV share', () => {
    const a = answerQuestion('sector', inputs());
    expect(a.paragraphs[0]).toBe(
      'By NAV as of Jun 30, 2025, the largest sectors are Healthcare at 75.0% ($30.0M, 2 positions) and Software at 25.0% ($10.0M, 1 position).',
    );
  });

  it('says which positions no share by sector covers', () => {
    const summary = analyticsFixture();
    const [first, ...others] = summary.exposures.sector;
    if (first === undefined) throw new Error('the fixture has a sector');
    const a = answerQuestion('sector', {
      ...inputs(),
      analytics: {
        ...summary,
        exposures: {
          ...summary.exposures,
          sector: [{ ...first, count: 3, withoutValue: 1 }, ...others],
        },
      },
    });
    expect(a.paragraphs.at(-1)).toBe(
      '1 active position has no Locked valuation, so it is in no NAV here.',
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

  it('says why a large position has no multiple, and ranks only those with a value', () => {
    // As the API gives it: a share is of the NAV of the positions that have a value.
    const line = (p: InvestmentSummary) => ({ ...p, navShare: p.nav === null ? null : '0.5' });
    const analytics = analyticsFixture({
      topPositions: openPositions().map(line),
      active: openPooledFixture({
        count: 3,
        nav: null,
        coverage: coverageFixture({ withoutValue: 1, withoutPayments: 1, withoutDistributions: 1 }),
      }),
    });
    expect(answerQuestion('largest', { ...inputs(), analytics }).paragraphs).toEqual([
      'The 2 largest positions by NAV as of Jun 30, 2025:',
      '1. Trial Elm Software (Beach Co-Invest Fund I): $27.4M, 50.0% of NAV, no gross MOIC: payments missing from the record.',
      '2. Trial Dune Foods (Beach Co-Invest Fund I): $27.4M, 50.0% of NAV, no gross MOIC: what was received is not on record.',
      'Together they hold 100.0% of NAV.',
      '1 active position has no Locked valuation, so it is in no NAV here.',
    ]);
    // With no value anywhere there is nothing to rank, and no list of blanks.
    const [, , neverValued] = openPositions();
    const none = answerQuestion('largest', {
      ...inputs(),
      analytics: { ...analytics, topPositions: [line(neverValued!)] },
    });
    expect(none.paragraphs).toEqual([
      'No position with a Locked NAV is on record among the positions you can see.',
    ]);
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
