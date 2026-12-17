/** The types of live-page.mjs, for the end-to-end walk and the test that checks the checks. */
export const LIVE_PAGE: string;
export const SIMULATION_MARKERS: readonly string[];
export const STAND_IN_MARKERS: readonly string[];
export const RESPONDER_MARKERS: readonly string[];
export const PORTAL_MARKERS: readonly string[];
export function exampleMarkers(): string[];
export const LIVE_GATES: readonly string[];
export function liveBuildRefusal(
  file: unknown,
  installation: string | undefined,
  clientData: string | undefined,
): string | null;
export function buildLivePage(outDir: string, options: { standIn: boolean }): void;
export interface LiveBundleReport {
  problems: string[];
  notes: string[];
}
export function checkLiveBundle(outDir: string, options: { standIn: boolean }): LiveBundleReport;
