/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the capture script and the site test; the shapes are written as JSDoc and read by tsc */
// Which record a screenshot shows, where the walk has more than one to choose from. A rule here
// only orders records the preview already holds; no figure is derived from it, and nothing on a
// page changes.
// @ts-check

/**
 * The parts of a position's underwriting answer (GET /api/v1/investments/:id/underwriting) that
 * the choice reads. Figures are decimal strings, as the contract carries them.
 * @typedef {{ ebitdaGrowth: string, total: string }} Drivers
 * @typedef {{
 *   form: string | null,
 *   comparison: {
 *     headline: string | null,
 *     metrics: { metric: string, status: string | null, variancePct: string | null }[],
 *     returns: { irrStatus: string | null, irrGap: string | null, moicGap: string | null },
 *     valueCreation: { planned: Drivers | null, actual: Drivers | null } | null,
 *   } | null,
 * }} UnderwritingAnswer
 */

/**
 * The position the base case shot shows. Of the equity positions whose plan grows EBITDA and
 * which have grown it so far, in this order:
 *
 * 1. EBITDA ahead of or behind plan before on plan. A tile on plan reads 0.0% against plan, and a
 *    row of such tiles looks like missing figures to a visitor.
 * 2. Fewer tiles without a figure (a metric, the IRR gap or the MOIC gap not calculable).
 * 3. More different statuses on the tiles, so the card shows its range.
 * 4. Further along the planned bridge (earned to date over planned to exit).
 *
 * @template P
 * @param {{ position: P, read: UnderwritingAnswer }[]} candidates
 * @returns {P | undefined}
 */
export function chooseBaseCase(candidates) {
  /** @type {{ position: P, offPlan: number, missing: number, statuses: number, along: number }[]} */
  const ranked = [];
  for (const { position, read } of candidates) {
    const comparison = read.comparison;
    if (read.form !== 'equity' || comparison === null || comparison.headline === null) continue;
    const bridge = comparison.valueCreation;
    if (bridge === null || bridge.planned === null || bridge.actual === null) continue;
    if (Number(bridge.planned.ebitdaGrowth) <= 0 || Number(bridge.actual.ebitdaGrowth) <= 0)
      continue;
    const { returns } = comparison;
    const gaps = [...comparison.metrics.map((m) => m.variancePct), returns.irrGap, returns.moicGap];
    const statuses = [...comparison.metrics.map((m) => m.status), returns.irrStatus];
    const planned = Number(bridge.planned.total);
    ranked.push({
      position,
      offPlan: comparison.headline === 'on_plan' ? 0 : 1,
      missing: gaps.filter((g) => g === null).length,
      statuses: new Set(statuses.filter((s) => s !== null)).size,
      along: planned > 0 ? Number(bridge.actual.total) / planned : 0,
    });
  }
  ranked.sort(
    (a, b) =>
      b.offPlan - a.offPlan ||
      a.missing - b.missing ||
      b.statuses - a.statuses ||
      b.along - a.along,
  );
  return ranked[0]?.position;
}
