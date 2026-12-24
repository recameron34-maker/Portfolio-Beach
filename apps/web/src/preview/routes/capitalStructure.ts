import { allocateWaterfall, D, figuresAsTheyTravel } from '@pb/calc';
import { capitalStructure, capitalStructureQuery, saleMultiple } from '@pb/contracts';
import { getKey } from '../keys.js';
import { jsonResponse, problem } from '../problems.js';
import { defineSimRoute } from './common.js';

/*
 * What a sale of a company brings at a value somebody types (docs/04, decision 0041 D21). The
 * recording holds the answer at the value the record starts from. For another one the waterfall of
 * @pb/calc runs over the recorded stack, the rule and the figures the API works with, so nothing
 * is decided here. Another date, or the terms without the rights that change them, needs records
 * the preview does not carry, and is said to be outside it.
 */

/** GET /api/v1/investments/{id}/capital-structure: as recorded, or with its sale at the value asked for. */
export const capitalStructureRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/investments/{id}/capital-structure',
  what: 'query',
  body: null,
  query: capitalStructureQuery,
  handle: ({ credential, url, query }, ctx) => {
    const instance = url.pathname;
    const recorded = ctx.recordings.byKey(getKey(credential, instance));
    const answer = ctx.recordings.read(credential, instance, capitalStructure);
    const isOther =
      query.withoutRights === 'true' || (query.asOf !== undefined && query.asOf !== answer?.asOf);
    if (recorded === undefined || (answer !== undefined && isOther))
      return problem(404, 'not-found', 'This request is outside the recorded preview', {
        instance,
      });
    // A refusal is the API's own, and so is an answer that a value changes nothing of.
    if (answer === undefined || query.value === undefined || answer.reason !== null)
      return new Response(recorded.text, {
        status: recorded.status,
        headers: { 'content-type': recorded.contentType, 'x-request-id': 'preview' },
      });
    const value = D(query.value);
    const waterfall = allocateWaterfall({ value, classes: answer.stack });
    const cost = answer.sale.cost === null ? null : D(answer.sale.cost);
    return jsonResponse(200, {
      ...answer,
      sale: figuresAsTheyTravel({
        value,
        from: 'asked',
        waterfall,
        cost,
        ...saleMultiple(waterfall, cost),
      }),
    });
  },
});
