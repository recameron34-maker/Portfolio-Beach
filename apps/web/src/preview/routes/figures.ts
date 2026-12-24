import { figureTrace, figureTraceQuery, investmentSummary } from '@pb/contracts';
import type { FigureTrace, TraceLine } from '@pb/contracts';
import { recordMiss } from '../monitor.js';
import { jsonResponse, problem } from '../problems.js';
import { canOpen, defineSimRoute } from './common.js';

/*
 * Where a figure comes from (decision 0041, D28), in the demo: as the API answered it, for every
 * figure a page can follow. A position that a simulated close created is in no recording. Nothing
 * was paid into it and it has no value yet, so each of its figures is open with nothing under it.
 */

/** What is on record of a figure of a position with no payment and no value. */
const nothingOf = (figure: FigureTrace['figure']): TraceLine[] => {
  const sum = (...figures: ('distributions' | 'nav' | 'invested')[]): TraceLine[] =>
    figures.map((one) => ({ kind: 'figure', figure: one, amount: null }));
  if (figure === 'dpi') return sum('distributions', 'invested');
  if (figure === 'rvpi') return sum('nav', 'invested');
  return figure === 'grossMoic' || figure === 'tvpi' ? sum('distributions', 'nav', 'invested') : [];
};

/** GET /api/v1/figures/trace: as recorded, and with nothing on record for a position of this session. */
export const figureTraceRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/figures/trace',
  what: 'query',
  body: null,
  query: figureTraceQuery,
  handle: ({ credential, url, query }, ctx) => {
    const created = query.id === undefined ? undefined : ctx.state.investments.get(query.id);
    if (created !== undefined) {
      const { detail } = created;
      if (!canOpen(ctx, credential, detail.id))
        return problem(404, 'not-found', 'Investment not found', {
          instance: url.pathname,
          simulated: true,
        });
      return jsonResponse(
        200,
        figureTrace.parse({
          asOf: ctx.recordings.asOf,
          of: { kind: 'position', position: investmentSummary.parse(detail) },
          figure: query.figure,
          value: null,
          lines: nothingOf(query.figure),
          withNothing: 0,
          calcVersion: detail.calcVersion,
        }),
        { simulated: true },
      );
    }
    const key = `${credential}|GET ${url.pathname}${url.search}`;
    const recorded = ctx.recordings.byKey(key);
    if (recorded === undefined) {
      recordMiss(key);
      return problem(404, 'not-found', 'This request is outside the recorded preview', {
        instance: url.pathname,
      });
    }
    return new Response(recorded.text, {
      status: recorded.status,
      headers: { 'content-type': recorded.contentType, 'x-request-id': 'preview' },
    });
  },
});
